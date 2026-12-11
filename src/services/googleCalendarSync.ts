import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import { Assignment } from '@/models/Assignment';
import { TimeBlock } from '@/models/TimeBlock';
import { getCategories, getTimeBlocks } from '@/storage/database';
import { Category } from '@/models/Category';
import { sortByPriority } from '@/services/priorityScoring';

WebBrowser.maybeCompleteAuthSession();

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const DISCOVERY = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

const CLIENT_ID_WEB = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID_WEB as string;
const CLIENT_SECRET_WEB = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_SECRET_WEB as string;
const REDIRECT_URI =
  process.env.EXPO_PUBLIC_REDIRECT_URL ||
  'https://derrickaddei.github.io/Taskflow/auth-redirect.html';

function parseQueryParams(url: string): Record<string, string> {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return {};
  const params: Record<string, string> = {};
  for (const pair of url.slice(queryStart + 1).split('&')) {
    const [key, value] = pair.split('=');
    if (key) params[decodeURIComponent(key)] = decodeURIComponent(value ?? '');
  }
  return params;
}

const SECURE_STORE_KEY = 'google_oauth_tokens';

/**
 * Thrown when Google has permanently rejected the stored refresh token
 * (revoked, expired from inactivity, etc.) — as opposed to a transient
 * network/server failure. The caller (UI layer) should treat this as
 * "the user needs to sign in again," not "retry later."
 */
export class GoogleReauthRequiredError extends Error {}

interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

let cachedTokens: StoredTokens | null = null;

async function saveTokens(tokens: StoredTokens): Promise<void> {
  cachedTokens = tokens;
  await SecureStore.setItemAsync(SECURE_STORE_KEY, JSON.stringify(tokens));
}

async function loadTokens(): Promise<StoredTokens | null> {
  if (cachedTokens) return cachedTokens;
  const raw = await SecureStore.getItemAsync(SECURE_STORE_KEY);
  if (!raw) return null;
  cachedTokens = JSON.parse(raw);
  return cachedTokens;
}

async function clearTokens(): Promise<void> {
  cachedTokens = null;
  await SecureStore.deleteItemAsync(SECURE_STORE_KEY);
}

export async function refreshGoogleToken(
  refreshToken: string
): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const res = await fetch(DISCOVERY.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID_WEB,
      client_secret: CLIENT_SECRET_WEB,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
  });
  if (!res.ok) {
    const bodyText = await res.text();
    // A 400 / invalid_grant means Google has permanently rejected this
    // refresh token (revoked, expired from inactivity, etc.) — no amount
    // of retrying fixes that, so clear it now rather than leaving a dead
    // token stuck in Keychain, which survives even an app reinstall.
    // Other failures (500s, network blips) are treated as transient:
    // the token stays, and the next sync attempt just tries again.
    const isDeadRefreshToken = res.status === 400 || bodyText.includes('invalid_grant');
    if (isDeadRefreshToken) {
      await clearTokens();
      throw new GoogleReauthRequiredError(
        'Your Google Calendar connection is no longer valid. Please reconnect.'
      );
    }
    throw new Error(`Token refresh failed: ${res.status} ${bodyText}`);
  }
  const data = await res.json();
  return { accessToken: data.access_token, expiresInSeconds: data.expires_in ?? 3600 };
}

async function ensureFreshAccessToken(): Promise<string | null> {
  const tokens = await loadTokens();
  if (!tokens) return null;
  if (Date.now() < tokens.expiresAt - 60_000) return tokens.accessToken;
  const refreshed = await refreshGoogleToken(tokens.refreshToken);
  const updated: StoredTokens = {
    accessToken: refreshed.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: Date.now() + refreshed.expiresInSeconds * 1000,
  };
  await saveTokens(updated);
  return updated.accessToken;
}

async function calendarFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = await ensureFreshAccessToken();
  if (!token) throw new Error('Not signed in to Google Calendar.');

  const doFetch = (t: string) =>
    fetch(`${CALENDAR_API_BASE}${path}`, {
      ...options,
      headers: { ...(options.headers ?? {}), Authorization: `Bearer ${t}` },
    });

  let res = await doFetch(token);
  if (res.status === 401) {
    const tokens = await loadTokens();
    if (!tokens) throw new Error('Not signed in to Google Calendar.');
    const refreshed = await refreshGoogleToken(tokens.refreshToken);
    const updated: StoredTokens = {
      accessToken: refreshed.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: Date.now() + refreshed.expiresInSeconds * 1000,
    };
    await saveTokens(updated);
    res = await doFetch(updated.accessToken);
  }
  return res;
}

export function useGoogleAuth() {
  const appRedirectUri = AuthSession.makeRedirectUri({ scheme: 'assignmenttracker' });
  console.log('EXPO REDIRECT URI:', appRedirectUri);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authRequest, setAuthRequest] = useState<AuthSession.AuthRequest | null>(null);

  useEffect(() => {
    loadTokens().then((tokens) => {
      if (tokens) setAccessToken(tokens.accessToken);
    });
  }, []);

  useEffect(() => {
    const request = new AuthSession.AuthRequest({
      clientId: CLIENT_ID_WEB,
      redirectUri: REDIRECT_URI,
      scopes: ['https://www.googleapis.com/auth/calendar'],
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
      state: appRedirectUri,
      extraParams: {
        access_type: 'offline',
        prompt: 'consent',
      },
    });
    request.makeAuthUrlAsync(DISCOVERY).then(() => setAuthRequest(request));
  }, [appRedirectUri]);

  const promptAsync = useCallback(async () => {
    if (!authRequest?.url) return;
    const result = await WebBrowser.openAuthSessionAsync(authRequest.url, appRedirectUri);
    if (result.type !== 'success' || !result.url) return;

    const { code, error } = parseQueryParams(result.url);
    if (error || !code || !authRequest.codeVerifier) {
      console.warn('Google sign-in did not return a usable code', error);
      return;
    }

    const tokenResponse = await AuthSession.exchangeCodeAsync(
      {
        clientId: CLIENT_ID_WEB,
        clientSecret: CLIENT_SECRET_WEB,
        code,
        redirectUri: REDIRECT_URI,
        extraParams: { code_verifier: authRequest.codeVerifier },
      },
      DISCOVERY
    );

    if (!tokenResponse.refreshToken) {
      console.warn('Google did not return a refresh_token — sign-in may expire again in about an hour.');
    }
    await saveTokens({
      accessToken: tokenResponse.accessToken,
      refreshToken: tokenResponse.refreshToken ?? '',
      expiresAt: Date.now() + (tokenResponse.expiresIn ?? 3600) * 1000,
    });
    setAccessToken(tokenResponse.accessToken);
  }, [authRequest, appRedirectUri]);

  const signOut = useCallback(async () => {
    await clearTokens();
    setAccessToken(null);
  }, []);

  return { request: authRequest, promptAsync, accessToken, signOut };
}

interface BusyInterval {
  start: string;
  end: string;
}

const MINUTE_MS = 60 * 1000;
const QUARTER_HOUR_MS = 15 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MANAGED_BY = 'assignment-tracker';

const BREAK_MINUTES = 15;

interface CalendarEvent {
  id: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  extendedProperties?: { private?: Record<string, string> };
}

function toQueryString(params: Record<string, string>): string {
  return Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&');
}

async function listCalendarEvents(
  timeMin: Date,
  timeMax: Date,
  onlyOurs = false,
  extraPrivateProperty?: string
): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  let pageToken = '';
  do {
    const params: Record<string, string> = {
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      singleEvents: 'true',
      maxResults: '250',
    };
    if (pageToken) params.pageToken = pageToken;
    let query = toQueryString(params);
    if (onlyOurs) query += `&privateExtendedProperty=${encodeURIComponent(`managedBy=${MANAGED_BY}`)}`;
    if (extraPrivateProperty) query += `&privateExtendedProperty=${encodeURIComponent(extraPrivateProperty)}`;

    const res = await calendarFetch(`/calendars/primary/events?${query}`);
    if (!res.ok) {
      throw new Error(`Listing calendar events failed: ${res.status} ${await res.text()}`);
    }
    const data = await res.json();
    events.push(...(data.items ?? []));
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);
  return events;
}

function eventsToBusyIntervals(events: CalendarEvent[]): BusyInterval[] {
  return events
    .filter((e) => {
      if (e.status === 'cancelled') return false;
      if (e.transparency === 'transparent') return false;
      if (!e.start?.dateTime || !e.end?.dateTime) return false;
      if (e.extendedProperties?.private?.managedBy === MANAGED_BY) return false;
      if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return false;
      return true;
    })
    .map((e) => ({ start: e.start!.dateTime as string, end: e.end!.dateTime as string }));
}

function isMovedByUser(event: CalendarEvent, now: Date): boolean {
  const props = event.extendedProperties?.private;
  if (!props?.plannedStart || !props?.plannedEnd) return false;
  if (!event.start?.dateTime || !event.end?.dateTime) return false;
  const start = new Date(event.start.dateTime).getTime();
  const end = new Date(event.end.dateTime).getTime();
  const moved =
    Math.abs(start - new Date(props.plannedStart).getTime()) > MINUTE_MS ||
    Math.abs(end - new Date(props.plannedEnd).getTime()) > MINUTE_MS;
  return moved && end > now.getTime();
}
/**
 * Time blocks are recurring (a weekday pattern, or "every day"); the
 * scheduler works in concrete dates. This turns each block into one real
 * {start, end} interval per matching calendar day within the given range,
 * so they can be mixed into the same busy-interval list as real calendar
 * events — findNextAvailableSlot doesn't need to know the difference.
 */
function expandTimeBlocksToBusyIntervals(
  blocks: TimeBlock[],
  rangeStart: Date,
  rangeEnd: Date
): BusyInterval[] {
  const intervals: BusyInterval[] = [];
  if (blocks.length === 0) return intervals;
  const cursor = new Date(rangeStart);
  cursor.setHours(0, 0, 0, 0);
  while (cursor <= rangeEnd) {
    const weekday = cursor.getDay(); // 0 = Sunday ... 6 = Saturday, matches TimeBlock.dayOfWeek
    for (const block of blocks) {
      if (block.dayOfWeek !== null && block.dayOfWeek !== weekday) continue;
      const start = new Date(cursor);
      start.setHours(0, block.startMinute, 0, 0); // JS Date normalizes minutes > 59 into hours correctly
      const end = new Date(cursor);
      end.setHours(0, block.endMinute, 0, 0);
      intervals.push({ start: start.toISOString(), end: end.toISOString() });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return intervals;
}

const WORKING_HOURS = { startHour: 9, endHour: 21 };

function findNextAvailableSlot(
  busy: BusyInterval[],
  durationMinutes: number,
  searchStart: Date,
  notAfter: Date
): { start: Date; end: Date } | null {
  const sortedBusy = [...busy]
    .map((b) => ({ start: new Date(b.start), end: new Date(b.end) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  let cursor = clampToWorkingHours(roundUpToQuarterHour(searchStart));

  while (cursor < notAfter) {
    const candidateEnd = new Date(cursor.getTime() + durationMinutes * MINUTE_MS);
    const dayEnd = new Date(cursor);
    dayEnd.setHours(WORKING_HOURS.endHour, 0, 0, 0);

    if (candidateEnd > dayEnd) {
      cursor = startOfNextWorkingDay(cursor);
      continue;
    }

    const conflict = sortedBusy.find((b) => overlaps(cursor, candidateEnd, b.start, b.end));
    if (!conflict) {
      if (candidateEnd > notAfter) return null;
      return { start: cursor, end: candidateEnd };
    }
    cursor = clampToWorkingHours(roundUpToQuarterHour(conflict.end));
  }
  return null;
}

function roundUpToQuarterHour(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS);
}

function clampToWorkingHours(date: Date): Date {
  const d = new Date(date);
  if (d.getHours() < WORKING_HOURS.startHour) d.setHours(WORKING_HOURS.startHour, 0, 0, 0);
  if (d.getHours() >= WORKING_HOURS.endHour) {
    d.setDate(d.getDate() + 1);
    d.setHours(WORKING_HOURS.startHour, 0, 0, 0);
  }
  return d;
}

function startOfNextWorkingDay(date: Date): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + 1);
  d.setHours(WORKING_HOURS.startHour, 0, 0, 0);
  return d;
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function toLocalDateString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function requireValidDateTime(value: string | null, field: string): string {
  if (!value || !Number.isFinite(new Date(value).getTime())) {
    throw new Error(`${field} must be a valid date and time.`);
  }
  return value;
}

function requireValidDuration(assignment: Assignment): number {
  const duration = assignment.estimatedMinutes;
  if (duration === null || !Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Floating task "${assignment.title}" must have a positive estimated duration.`);
  }
  return duration;
}

function requireValidDifficulty(assignment: Assignment): number {
  const difficulty = assignment.difficulty;
  if (difficulty === null || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) {
    throw new Error(`Floating task "${assignment.title}" must have a difficulty from 1 to 5.`);
  }
  return difficulty;
}

function validateAssignmentsForSync(assignments: Assignment[]): void {
  for (const assignment of assignments) {
    if (assignment.taskType === 'fixed') {
      const start = requireValidDateTime(assignment.startTime, `Fixed task "${assignment.title}" startTime`);
      const end = requireValidDateTime(assignment.endTime, `Fixed task "${assignment.title}" endTime`);
      if (new Date(end) <= new Date(start)) {
        throw new Error(`Fixed task "${assignment.title}" must end after it starts.`);
      }
    } else {
      requireValidDateTime(assignment.dueDate, `Floating task "${assignment.title}" dueDate`);
      requireValidDuration(assignment);
      requireValidDifficulty(assignment);
    }
  }
}

export function getFloatingMetricLabel(
  categoryId: string,
  categories?: Category[]
): 'Difficulty' | 'Priority' {
  const category = categories?.find((item) => item.id === categoryId);
  if (category) return category.formStyle === 'academic' ? 'Difficulty' : 'Priority';
  return categoryId === 'school' ? 'Difficulty' : 'Priority';
}

function buildBlockEvent(
  assignment: Assignment,
  slot: { start: Date; end: Date },
  categories?: Category[]
) {
  const dueDate = requireValidDateTime(
    assignment.dueDate,
    `Floating task "${assignment.title}" dueDate`
  );
  const difficulty = requireValidDifficulty(assignment);
  if (
    !Number.isFinite(slot.start.getTime()) ||
    !Number.isFinite(slot.end.getTime()) ||
    slot.end <= slot.start
  ) {
    throw new Error(`Floating task "${assignment.title}" has an invalid calendar slot.`);
  }
  return {
    summary: `📚 ${assignment.title}`,
    description: [
      assignment.subject ? `Subject: ${assignment.subject}` : null,
      `${getFloatingMetricLabel(assignment.categoryId, categories)}: ${difficulty}/5`,
      `Due: ${new Date(dueDate).toLocaleString()}`,
      assignment.notes ? `Notes: ${assignment.notes}` : null,
      '',
      '(Auto-scheduled by Assignment Tracker. Drag it to a new time and the app will leave it there.)',
    ]
      .filter((line) => line !== null)
      .join('\n'),
    start: { dateTime: slot.start.toISOString() },
    end: { dateTime: slot.end.toISOString() },
    extendedProperties: {
      private: {
        assignmentTrackerId: assignment.id,
        managedBy: MANAGED_BY,
        kind: 'block',
        plannedStart: slot.start.toISOString(),
        plannedEnd: slot.end.toISOString(),
      },
    },
  };
}

/**
 * A rigid, directly-mapped event — no slot-finding, no algorithm. Unlike
 * a floating block, this is force-synced to match the app's stored
 * startTime/endTime on every sync, not respected if manually dragged in
 * Google Calendar — for a Fixed task, the app's stored time IS the
 * source of truth by definition.
 */
function buildFixedEvent(assignment: Assignment) {
  const startTime = requireValidDateTime(
    assignment.startTime,
    `Fixed task "${assignment.title}" startTime`
  );
  const endTime = requireValidDateTime(
    assignment.endTime,
    `Fixed task "${assignment.title}" endTime`
  );
  if (new Date(endTime) <= new Date(startTime)) {
    throw new Error(`Fixed task "${assignment.title}" must end after it starts.`);
  }
  return {
    summary: `📌 ${assignment.title}`,
    description: [
      assignment.notes ? `Notes: ${assignment.notes}` : null,
      '',
      "(Fixed event — managed by Assignment Tracker. Edit the time in the app, not here; this event is overwritten to match on every sync.)",
    ]
      .filter((l) => l !== null)
      .join('\n'),
    start: { dateTime: startTime },
    end: { dateTime: endTime },
    extendedProperties: {
      private: { assignmentTrackerId: assignment.id, managedBy: MANAGED_BY, kind: 'fixed' },
    },
  };
}

function buildWarningEvent(assignment: Assignment, now: Date, reason: string) {
  const due = new Date(
    requireValidDateTime(assignment.dueDate, `Floating task "${assignment.title}" dueDate`)
  );
  const markerDay = due > now ? due : now;
  const nextDay = new Date(markerDay);
  nextDay.setDate(nextDay.getDate() + 1);
  return {
    summary: `⚠️ Couldn't schedule: ${assignment.title}`,
    description: [
      reason,
      `Due: ${due.toLocaleString()}`,
      `Estimated time: ${assignment.estimatedMinutes} min`,
      '',
      '(Auto-added by Assignment Tracker. This goes away once the assignment fits on your calendar.)',
    ].join('\n'),
    start: { date: toLocalDateString(markerDay) },
    end: { date: toLocalDateString(nextDay) },
    transparency: 'transparent',
    colorId: '11',
    extendedProperties: {
      private: { assignmentTrackerId: assignment.id, managedBy: MANAGED_BY, kind: 'warning' },
    },
  };
}

async function saveCalendarEvent(
  body: object,
  existingEventId?: string
): Promise<{ id: string; created: boolean }> {
  const headers = { 'Content-Type': 'application/json' };

  if (existingEventId) {
    const patchRes = await calendarFetch(`/calendars/primary/events/${existingEventId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
    });
    if (patchRes.ok) {
      const data = await patchRes.json();
      if (data.status !== 'cancelled') return { id: data.id, created: false };
    } else if (patchRes.status !== 404 && patchRes.status !== 410) {
      throw new Error(`Calendar event update failed: ${patchRes.status} ${await patchRes.text()}`);
    }
  }

  const createRes = await calendarFetch(`/calendars/primary/events`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!createRes.ok) {
    throw new Error(`Calendar event create failed: ${createRes.status} ${await createRes.text()}`);
  }
  const data = await createRes.json();
  return { id: data.id, created: true };
}

async function deleteCalendarEvent(eventId: string): Promise<void> {
  const res = await calendarFetch(`/calendars/primary/events/${eventId}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Calendar event delete failed: ${res.status} ${await res.text()}`);
  }
}

export interface SyncResult {
  title: string;
  status: 'created' | 'updated' | 'kept' | 'skipped' | 'failed';
  reason?: string;
}

export interface SyncSummary {
  results: SyncResult[];
  removed: number;
}

/**
 * Main entry point: takes a list of assignments — BOTH fixed and
 * floating, unsorted — and syncs them to Google Calendar.
 *  - Fixed tasks are mapped directly to a rigid event, force-synced to
 *    the app's stored startTime/endTime on every sync, and their time
 *    is marked busy before floating scheduling runs.
 *  - Floating tasks are sorted internally by priority, then scheduled
 *    into open time exactly as before (working hours, breaks, and your
 *    Do Not Disturb time blocks all still apply).
 *  - Blocks you moved by hand in Google Calendar are left exactly where
 *    you put them (floating only — fixed events are never "pinned").
 *  - Floating assignments that don't fit get a red all-day warning.
 *  - Events for completed/deleted assignments are cleaned up.
 * This only ever edits or deletes events that carry this app's own tag.
 */
export async function syncAssignmentsToCalendar(
  assignments: Assignment[],
  onEventLinked: (assignmentId: string, googleCalendarEventId: string) => void,
  now: Date = new Date(),
  categories?: Category[],
  keepManuallyMovedTasksPinned = true
): Promise<SyncSummary> {
  validateAssignmentsForSync(assignments);
  const categoryMap =
    categories ??
    (typeof getCategories === 'function' ? getCategories() : undefined);

  const results: SyncResult[] = [];
  const fixedAssignments = assignments.filter((a) => a.taskType === 'fixed');
  const prioritizedAssignments = sortByPriority(assignments.filter((a) => a.taskType === 'floating'));
  const idsBeingSynced = new Set(assignments.map((a) => a.id));

  const relevantTimes = [
    ...prioritizedAssignments.map((a) =>
      new Date(requireValidDateTime(a.dueDate, `Floating task "${a.title}" dueDate`)).getTime()
    ),
    ...fixedAssignments.map((a) =>
      new Date(requireValidDateTime(a.endTime, `Fixed task "${a.title}" endTime`)).getTime()
    ),
  ];
  const latestRelevant = relevantTimes.length > 0 ? Math.max(...relevantTimes) : 0;
  const windowEnd = new Date(Math.max(latestRelevant, now.getTime() + DAY_MS));

  const upcomingEvents = await listCalendarEvents(now, windowEnd);
  const busyWorkingCopy = eventsToBusyIntervals(upcomingEvents);
  busyWorkingCopy.push(...expandTimeBlocksToBusyIntervals(getTimeBlocks(), now, windowEnd));

  const managedWindowEnd = new Date(
    Math.max(now.getTime() + 365 * DAY_MS, windowEnd.getTime() + DAY_MS)
  );
  const ourEvents = await listCalendarEvents(
    new Date(now.getTime() - 90 * DAY_MS),
    managedWindowEnd,
    true
  );
  const blockByAssignment = new Map<string, CalendarEvent>();
  const warningIdsByAssignment = new Map<string, string[]>();
  const pinnedByAssignment = new Map<string, CalendarEvent>();
  const orphans: CalendarEvent[] = [];

  for (const event of ourEvents) {
    const props = event.extendedProperties?.private;
    if (props?.managedBy !== MANAGED_BY || !props.assignmentTrackerId) continue;
    const assignmentId = props.assignmentTrackerId;
    if (!idsBeingSynced.has(assignmentId)) {
      orphans.push(event);
    } else if (props.kind === 'warning') {
      const warningIds = warningIdsByAssignment.get(assignmentId) ?? [];
      warningIds.push(event.id);
      warningIdsByAssignment.set(assignmentId, warningIds);
    } else {
      blockByAssignment.set(assignmentId, event);
      // A fixed event is never "pinned" by a manual drag — it's always
      // force-synced back to the app's stored time (see buildFixedEvent).
      if (props.kind !== 'fixed' && isMovedByUser(event, now)) {
        pinnedByAssignment.set(assignmentId, event);
      }
    }
  }

  for (const event of keepManuallyMovedTasksPinned ? pinnedByAssignment.values() : []) {
    busyWorkingCopy.push({
      start: event.start!.dateTime as string,
      end: new Date(
        new Date(event.end!.dateTime as string).getTime() + BREAK_MINUTES * MINUTE_MS
      ).toISOString(),
    });
  }

  // Fixed first: a 7-9pm Ministry event must block a School assignment
  // from being placed into the same window by the floating loop below,
  // not just appear alongside it on the calendar.
  for (const assignment of fixedAssignments) {
    try {
      const existingBlock = blockByAssignment.get(assignment.id);
      const { id, created } = await saveCalendarEvent(buildFixedEvent(assignment), existingBlock?.id);
      onEventLinked(assignment.id, id);
      const warningIds = warningIdsByAssignment.get(assignment.id) ?? [];
      for (const warningId of warningIds) {
        await deleteCalendarEvent(warningId).catch((error) => {
          console.warn(
            `Failed to delete stale warning event ${warningId} for fixed task "${assignment.title}":`,
            error
          );
        });
      }
      busyWorkingCopy.push({
        start: requireValidDateTime(assignment.startTime, `Fixed task "${assignment.title}" startTime`),
        end: requireValidDateTime(assignment.endTime, `Fixed task "${assignment.title}" endTime`),
      });
      results.push({ title: assignment.title, status: created ? 'created' : 'updated' });
    } catch (e: any) {
      results.push({ title: assignment.title, status: 'failed', reason: e.message ?? String(e) });
    }
  }

  for (const assignment of prioritizedAssignments) {
    try {
      const staleWarningIds = warningIdsByAssignment.get(assignment.id) ?? [];
      const existingBlock = blockByAssignment.get(assignment.id);

      const pinned = keepManuallyMovedTasksPinned
        ? pinnedByAssignment.get(assignment.id)
        : undefined;
      if (pinned) {
        onEventLinked(assignment.id, pinned.id);
        for (const staleWarningId of staleWarningIds) {
          await deleteCalendarEvent(staleWarningId).catch((error) => {
            console.warn(
              `Failed to delete stale warning event ${staleWarningId} for pinned floating task "${assignment.title}":`,
              error
            );
          });
        }
        results.push({
          title: assignment.title,
          status: 'kept',
          reason: 'You moved this block, so it stays where you put it.',
        });
        continue;
      }

      const dueDate = new Date(
        requireValidDateTime(assignment.dueDate, `Floating task "${assignment.title}" dueDate`)
      );
      const slot = findNextAvailableSlot(busyWorkingCopy, requireValidDuration(assignment), now, dueDate);

      if (slot) {
        const { id, created } = await saveCalendarEvent(buildBlockEvent(assignment, slot, categoryMap), existingBlock?.id);
        onEventLinked(assignment.id, id);
        busyWorkingCopy.push({
          start: slot.start.toISOString(),
          end: new Date(slot.end.getTime() + BREAK_MINUTES * MINUTE_MS).toISOString(),
        });
        for (const staleWarningId of staleWarningIds) {
          await deleteCalendarEvent(staleWarningId).catch((error) => {
            console.warn(
              `Failed to delete stale warning event ${staleWarningId} for floating task "${assignment.title}":`,
              error
            );
          });
        }
        results.push({ title: assignment.title, status: created ? 'created' : 'updated' });
      } else {
        const reason =
          dueDate <= now ? 'Already past its due time.' : 'No open time before the due date.';
        await saveCalendarEvent(buildWarningEvent(assignment, now, reason), staleWarningIds[0]);
        for (const duplicateWarningId of staleWarningIds.slice(1)) {
          await deleteCalendarEvent(duplicateWarningId).catch((error) => {
            console.warn(
              `Failed to delete duplicate warning event ${duplicateWarningId} for floating task "${assignment.title}":`,
              error
            );
          });
        }
        if (existingBlock?.end?.dateTime && new Date(existingBlock.end.dateTime) > now) {
          await deleteCalendarEvent(existingBlock.id).catch((error) => {
            console.warn(
              `Failed to delete existing calendar block ${existingBlock.id} for floating task "${assignment.title}":`,
              error
            );
          });
        }
        results.push({ title: assignment.title, status: 'skipped', reason });
      }
    } catch (e: any) {
      results.push({ title: assignment.title, status: 'failed', reason: e.message ?? String(e) });
    }
  }

  let removed = 0;
  for (const event of orphans) {
    const isWarning = event.extendedProperties?.private?.kind === 'warning';
    const endsInFuture = !!event.end?.dateTime && new Date(event.end.dateTime) > now;
    if (!isWarning && !endsInFuture) continue;
    try {
      await deleteCalendarEvent(event.id);
      removed++;
    } catch (error) {
      if (isWarning) {
        console.warn(`Failed to delete orphan warning event ${event.id}:`, error);
      }
      // Best effort: the next sync will try again.
    }
  }

  return { results, removed };
}

export async function removeAssignmentFromCalendar(assignmentId: string): Promise<void> {
  const events = await listCalendarEvents(
    new Date(Date.now() - 365 * DAY_MS),
    new Date(Date.now() + 365 * DAY_MS),
    true,
    `assignmentTrackerId=${assignmentId}`
  );
  await Promise.all(
    events.map((event) =>
      deleteCalendarEvent(event.id).catch((error) => {
        console.warn(
          `Failed to delete calendar event ${event.id} for removed assignment ${assignmentId}:`,
          error
        );
      })
    )
  );
}
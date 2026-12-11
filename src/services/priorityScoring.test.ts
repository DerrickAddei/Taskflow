import { describe, expect, jest, test } from '@jest/globals';
import {
  Assignment,
  NewAssignmentInput,
  validateNewAssignment,
} from '@/models/Assignment';
import {
  computeDisplayPriorityScore,
  formatDueBadge,
  daysUntilDue,
  secondaryScore,
  sortByPriority,
  sortAssignmentsForDisplay,
  urgencyBucket,
  DEFAULT_PRIORITY_CONFIG,
  PriorityConfig,
} from './priorityScoring';
import { filterAssignmentsForScope } from './notificationService';
import { getFloatingMetricLabel, syncAssignmentsToCalendar } from './googleCalendarSync';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));
jest.mock('@/storage/database', () => ({ getTimeBlocks: () => [] }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'offline-test-token',
      refreshToken: 'offline-test-refresh',
      expiresAt: 4102444800000,
    })
  ),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const NOW = new Date('2026-10-01T09:00:00');

function makeAssignment(overrides: Partial<Assignment>): Assignment {
  return {
    id: overrides.id ?? Math.random().toString(36),
    title: overrides.title ?? 'Untitled',
    categoryId: overrides.categoryId ?? 'school',
    taskType: overrides.taskType ?? 'floating',
    dueDate: overrides.dueDate === undefined ? '2026-10-05T23:59:00' : overrides.dueDate,
    estimatedMinutes: overrides.estimatedMinutes === undefined ? 60 : overrides.estimatedMinutes,
    difficulty: overrides.difficulty === undefined ? 3 : overrides.difficulty,
    startTime: overrides.startTime === undefined ? null : overrides.startTime,
    endTime: overrides.endTime === undefined ? null : overrides.endTime,
    completed: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function mockOfflineCalendar(events: object[]) {
  const deletedIds: string[] = [];
  const patchedIds: string[] = [];
  let createdId = 0;

  const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (method === 'GET') {
        const items = url.includes('privateExtendedProperty') ? events : [];
        return new Response(JSON.stringify({ items }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'DELETE') {
        deletedIds.push(url.split('/').pop() ?? '');
        return new Response(null, { status: 204 });
      }

      if (method === 'PATCH') {
        const id = url.split('/').pop() ?? '';
        patchedIds.push(id);
        return new Response(JSON.stringify({ id, status: 'confirmed' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'POST') {
        createdId++;
        const id = `created-${createdId}`;
        return new Response(JSON.stringify({ id, status: 'confirmed' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      throw new Error(`Unexpected offline test request: ${method} ${url}`);
    }
  );

  return { fetchSpy, deletedIds, patchedIds };
}

describe('priorityScoring', () => {
  test('due date dominates across different buckets, regardless of difficulty', () => {
    const dueSoonEasy = makeAssignment({
      id: 'a',
      dueDate: '2026-10-02T23:59:00', // 1 day out
      difficulty: 1,
      estimatedMinutes: 15,
    });
    const dueLaterHard = makeAssignment({
      id: 'b',
      dueDate: '2026-10-10T23:59:00', // 9 days out
      difficulty: 5,
      estimatedMinutes: 240,
    });
    const sorted = sortByPriority([dueLaterHard, dueSoonEasy], DEFAULT_PRIORITY_CONFIG, NOW);
    expect(sorted[0].id).toBe('a'); // near due date wins even though it's easy/short
  });

  test('within the same due-date bucket, harder/longer sorts first', () => {
    const sameDayEasy = makeAssignment({
      id: 'easy',
      dueDate: '2026-10-02T10:00:00',
      difficulty: 1,
      estimatedMinutes: 20,
    });
    const sameDayHard = makeAssignment({
      id: 'hard',
      dueDate: '2026-10-02T18:00:00', // still in the same 1-day urgency bucket
      difficulty: 5,
      estimatedMinutes: 200,
    });
    const sorted = sortByPriority([sameDayEasy, sameDayHard], DEFAULT_PRIORITY_CONFIG, NOW);
    expect(sorted[0].id).toBe('hard');
  });

  test('overdue assignments sort before everything due today or later', () => {
    const overdue = makeAssignment({ id: 'overdue', dueDate: '2026-09-28T23:59:00' });
    const dueToday = makeAssignment({ id: 'today', dueDate: '2026-10-01T23:59:00' });
    const sorted = sortByPriority([dueToday, overdue], DEFAULT_PRIORITY_CONFIG, NOW);
    expect(sorted[0].id).toBe('overdue');
  });

  test('a wider urgencyBucketDays groups nearby due dates for difficulty reordering', () => {
    const dueTomorrowEasy = makeAssignment({
      id: 'tomorrow-easy',
      dueDate: '2026-10-02T23:59:00',
      difficulty: 1,
      estimatedMinutes: 15,
    });
    const dueIn3DaysHard = makeAssignment({
      id: 'plus3-hard',
      dueDate: '2026-10-04T08:00:00',
      difficulty: 5,
      estimatedMinutes: 240,
    });
    const wideConfig: PriorityConfig = { ...DEFAULT_PRIORITY_CONFIG, urgencyBucketDays: 4 };
    const sorted = sortByPriority([dueTomorrowEasy, dueIn3DaysHard], wideConfig, NOW);
    // With a 4-day bucket both fall in the same bucket, so difficulty breaks the tie.
    expect(sorted[0].id).toBe('plus3-hard');
  });

  test('fixed and nullable assignments remain safe in priority calculations and display sorting', () => {
    const fixed = makeAssignment({
      id: 'fixed',
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: '2026-10-01T10:00:00.000Z',
      endTime: '2026-10-01T11:00:00.000Z',
    });

    expect(daysUntilDue(null, NOW)).toBeNull();
    expect(urgencyBucket(fixed, DEFAULT_PRIORITY_CONFIG, NOW)).toBe(Number.POSITIVE_INFINITY);
    expect(secondaryScore(fixed)).toBe(0);
    expect(computeDisplayPriorityScore(fixed, DEFAULT_PRIORITY_CONFIG, NOW)).toBe(
      Number.POSITIVE_INFINITY
    );
    expect(sortByPriority([fixed], DEFAULT_PRIORITY_CONFIG, NOW)).toEqual([fixed]);
    expect(sortAssignmentsForDisplay([fixed], DEFAULT_PRIORITY_CONFIG, NOW)).toEqual([fixed]);
  });

  test('invalid floating due dates safely sort after valid due dates', () => {
    const invalidDate = makeAssignment({ id: 'invalid', dueDate: null });
    const validDate = makeAssignment({ id: 'valid', dueDate: '2026-10-02T09:00:00.000Z' });

    expect(daysUntilDue('not-a-date', NOW)).toBeNull();
    expect(sortByPriority([invalidDate, validDate], DEFAULT_PRIORITY_CONFIG, NOW).map((a) => a.id))
      .toEqual(['valid', 'invalid']);
  });

  test('daily digest handles nullable fixed dates and includes fixed tasks scheduled today', () => {
    const fixedToday = makeAssignment({
      id: 'fixed-today',
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: '2026-10-01T10:00:00',
      endTime: '2026-10-01T11:00:00',
    });
    const fixedWithoutStart = makeAssignment({
      id: 'fixed-no-start',
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: null,
      endTime: null,
    });
    const floatingToday = makeAssignment({
      id: 'floating-today',
      dueDate: '2026-10-01T12:00:00',
    });

    expect(
      filterAssignmentsForScope([fixedToday, fixedWithoutStart, floatingToday], 'today', NOW).map(
        (assignment) => assignment.id
      )
    ).toEqual(['fixed-today', 'floating-today']);
  });

  test('validateNewAssignment accepts valid fixed and floating task inputs', () => {
    const fixed: NewAssignmentInput = {
      title: 'Meeting',
      categoryId: 'ministry',
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: '2026-10-01T10:00:00.000Z',
      endTime: '2026-10-01T11:00:00.000Z',
    };
    const floating: NewAssignmentInput = {
      title: 'Essay',
      categoryId: 'school',
      taskType: 'floating',
      dueDate: '2026-10-05T23:59:00.000Z',
      estimatedMinutes: 60,
      difficulty: 4,
      startTime: null,
      endTime: null,
    };

    expect(validateNewAssignment(fixed)).toEqual([]);
    expect(validateNewAssignment(floating)).toEqual([]);
    expect(validateNewAssignment({ ...fixed, endTime: fixed.startTime })).toContain(
      'End time must be after start time.'
    );
    expect(validateNewAssignment({ ...floating, dueDate: null })).toContain(
      'A valid due date is required for a floating task.'
    );
    expect(validateNewAssignment({ ...floating, estimatedMinutes: null })).toContain(
      'Estimated time (minutes) is required and must be > 0 for a floating task.'
    );
  });

  test('calendar sync rejects missing fixed and floating dates before API requests', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const fixedWithoutTime = makeAssignment({
      taskType: 'fixed',
      startTime: null,
      endTime: null,
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
    });
    const floatingWithoutDueDate = makeAssignment({
      taskType: 'floating',
      dueDate: null,
    });

    try {
      await expect(syncAssignmentsToCalendar([fixedWithoutTime], () => {}, NOW)).rejects.toThrow(
        'startTime must be a valid date and time.'
      );
      await expect(syncAssignmentsToCalendar([floatingWithoutDueDate], () => {}, NOW)).rejects.toThrow(
        'dueDate must be a valid date and time.'
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('fixed task success deletes all existing warning events for that assignment', async () => {
    const fixed = makeAssignment({
      id: 'fixed-warning-task',
      title: 'Fixed warning cleanup',
      taskType: 'fixed',
      dueDate: null,
      estimatedMinutes: null,
      difficulty: null,
      startTime: '2026-10-01T10:00:00.000Z',
      endTime: '2026-10-01T11:00:00.000Z',
    });
    const warnings = [
      {
        id: 'fixed-warning-1',
        status: 'confirmed',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: fixed.id,
            kind: 'warning',
          },
        },
      },
      {
        id: 'fixed-warning-2',
        status: 'confirmed',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: fixed.id,
            kind: 'warning',
          },
        },
      },
    ];
    const { fetchSpy, deletedIds } = mockOfflineCalendar(warnings);

    try {
      await syncAssignmentsToCalendar([fixed], () => {}, NOW);
      expect(deletedIds).toEqual(
        expect.arrayContaining(['fixed-warning-1', 'fixed-warning-2'])
      );
      expect(deletedIds).toHaveLength(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('floating task success deletes all duplicate warning events', async () => {
    const floating = makeAssignment({
      id: 'floating-warning-task',
      title: 'Floating warning cleanup',
      dueDate: '2026-10-05T23:59:00.000Z',
      estimatedMinutes: 60,
      difficulty: 3,
    });
    const warnings = [
      {
        id: 'floating-warning-1',
        status: 'confirmed',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: floating.id,
            kind: 'warning',
          },
        },
      },
      {
        id: 'floating-warning-2',
        status: 'confirmed',
        start: { date: '2026-10-02' },
        end: { date: '2026-10-03' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: floating.id,
            kind: 'warning',
          },
        },
      },
    ];
    const { fetchSpy, deletedIds } = mockOfflineCalendar(warnings);

    try {
      await syncAssignmentsToCalendar([floating], () => {}, NOW);
      expect(deletedIds).toEqual(
        expect.arrayContaining(['floating-warning-1', 'floating-warning-2'])
      );
      expect(deletedIds).toHaveLength(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('floating task that still fails patches first warning and deletes duplicates', async () => {
    const floating = makeAssignment({
      id: 'floating-failed-task',
      title: 'Floating failed cleanup',
      dueDate: '2026-09-30T23:59:00.000Z',
      estimatedMinutes: 60,
      difficulty: 3,
    });
    const warnings = [
      {
        id: 'failed-warning-1',
        status: 'confirmed',
        start: { date: '2026-09-30' },
        end: { date: '2026-10-01' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: floating.id,
            kind: 'warning',
          },
        },
      },
      {
        id: 'failed-warning-2',
        status: 'confirmed',
        start: { date: '2026-09-29' },
        end: { date: '2026-09-30' },
        extendedProperties: {
          private: {
            managedBy: 'assignment-tracker',
            assignmentTrackerId: floating.id,
            kind: 'warning',
          },
        },
      },
    ];
    const { fetchSpy, deletedIds, patchedIds } = mockOfflineCalendar(warnings);

    try {
      await syncAssignmentsToCalendar([floating], () => {}, NOW);
      expect(patchedIds).toContain('failed-warning-1');
      expect(deletedIds).toEqual(['failed-warning-2']);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('category form style controls floating calendar metric labels', () => {
    expect(getFloatingMetricLabel('school', [
      { id: 'school', name: 'School', color: '#8B5CF6', defaultTaskType: 'floating',
        formStyle: 'academic', isProtected: false, sortOrder: 0, createdAt: '', updatedAt: '' },
    ])).toBe('Difficulty');
    expect(getFloatingMetricLabel('work', [
      { id: 'work', name: 'Work', color: '#EF4444', defaultTaskType: 'fixed',
        formStyle: 'simple', isProtected: false, sortOrder: 1, createdAt: '', updatedAt: '' },
    ])).toBe('Priority');
    expect(getFloatingMetricLabel('school')).toBe('Difficulty');
  });

  test('formatDueBadge returns plain-English dynamic due labels', () => {
    expect(formatDueBadge('2026-09-29T23:59:00', NOW)).toBe('Overdue 2d');
    expect(formatDueBadge('2026-10-01T23:59:00', NOW)).toBe('Due today');
    expect(formatDueBadge('2026-10-02T23:59:00', NOW)).toBe('Due tomorrow');
    expect(formatDueBadge('2026-10-06T23:59:00', NOW)).toBe('Due in 5d');
    expect(formatDueBadge('2026-11-15T23:59:00', NOW)).toBe('Due in 45d');
  });

  test('moved floating blocks stay pinned or reschedule based on the pinning option', async () => {
    const floating = makeAssignment({
      id: 'moved-floating',
      title: 'Moved task',
      dueDate: '2026-10-05T23:59:00.000Z',
      estimatedMinutes: 60,
      difficulty: 3,
    });
    const movedEvent = {
      id: 'moved-event',
      status: 'confirmed',
      start: { dateTime: '2026-10-05T20:00:00.000Z' },
      end: { dateTime: '2026-10-05T21:00:00.000Z' },
      extendedProperties: {
        private: {
          managedBy: 'assignment-tracker',
          assignmentTrackerId: floating.id,
          kind: 'block',
          plannedStart: '2026-10-02T10:00:00.000Z',
          plannedEnd: '2026-10-02T11:00:00.000Z',
        },
      },
    };

    const pinnedRun = mockOfflineCalendar([movedEvent]);
    try {
      await syncAssignmentsToCalendar([floating], () => {}, NOW, undefined, true);
      expect(pinnedRun.patchedIds).toHaveLength(0);
      expect(pinnedRun.deletedIds).toHaveLength(0);
    } finally {
      pinnedRun.fetchSpy.mockRestore();
    }

    const rescheduleRun = mockOfflineCalendar([movedEvent]);
    try {
      await syncAssignmentsToCalendar([floating], () => {}, NOW, undefined, false);
      expect(rescheduleRun.patchedIds).toContain('moved-event');
      expect(rescheduleRun.deletedIds).toHaveLength(0);
    } finally {
      rescheduleRun.fetchSpy.mockRestore();
    }
  });
});

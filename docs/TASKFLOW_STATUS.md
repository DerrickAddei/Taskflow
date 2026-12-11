# TaskFlow V2 Roadmap Status

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Infrastructure & Stabilization | Complete |
| 2 | The Polymorphic Router (Input), including Phase 2.5 stabilization and stale-warning cleanup | Complete |
| 3A | Dynamic Categories, Custom Colors & Settings Hub | Complete |
| 3B | Dual-Axis Dashboard (30-day horizontal Macro + vertical Micro agenda) | Next |
| 4 | Gatekeeper Integrations (Deferred visual conflicts, Canvas iCal listener, Google Calendar Pending Approval Flow) | Queued |
| 5 | Agentic Upgrades (Reconnect Quick Voice Add `geminiParser.ts`, optional AI toggle, Socratic Negotiator) | Queued |
| 6 | Standalone iOS Transition (Native build, permanent SQLite storage, reliable 1 PM background digests) | Queued |

## SQLite schema

Database file: `assignment_tracker.db`.

`assignments`:

| Column | SQLite type | Nullability / default |
|---|---|---|
| `id` | TEXT | PRIMARY KEY, NOT NULL |
| `title` | TEXT | NOT NULL |
| `categoryId` | TEXT | NOT NULL, DEFAULT `'school'` |
| `taskType` | TEXT | NOT NULL, DEFAULT `'floating'` |
| `dueDate` | TEXT | NULL |
| `estimatedMinutes` | INTEGER | NULL |
| `difficulty` | INTEGER | NULL |
| `startTime` | TEXT | NULL |
| `endTime` | TEXT | NULL |
| `subject` | TEXT | NULL |
| `notes` | TEXT | NULL |
| `completed` | INTEGER | NOT NULL, DEFAULT `0` |
| `createdAt` | TEXT | NOT NULL |
| `updatedAt` | TEXT | NOT NULL |
| `googleCalendarEventId` | TEXT | NULL |

`time_blocks`:

| Column | SQLite type | Nullability / default |
|---|---|---|
| `id` | TEXT | PRIMARY KEY, NOT NULL |
| `dayOfWeek` | INTEGER | NULL |
| `startMinute` | INTEGER | NOT NULL |
| `endMinute` | INTEGER | NOT NULL |
| `label` | TEXT | NULL |
| `createdAt` | TEXT | NOT NULL |
| `updatedAt` | TEXT | NOT NULL |

`categories`:

| Column | SQLite type | Nullability / default |
|---|---|---|
| `id` | TEXT | PRIMARY KEY, NOT NULL |
| `name` | TEXT | NOT NULL |
| `color` | TEXT | NOT NULL, UNIQUE |
| `defaultTaskType` | TEXT | NOT NULL |
| `formStyle` | TEXT | NOT NULL |
| `isProtected` | INTEGER | NOT NULL, DEFAULT `0` |
| `sortOrder` | INTEGER | NOT NULL, DEFAULT `0` |
| `createdAt` | TEXT | NOT NULL |
| `updatedAt` | TEXT | NOT NULL |

Fresh databases seed `school` (`School`, `#8B5CF6`), `work` (`Work`, `#EF4444`),
and `personal` (`Personal`, `#EAB308`, protected). Legacy category IDs found on
existing assignment rows are preserved as non-protected categories with a
distinct fallback color. Category colors are unique in the UI and database
CRUD paths.

`custom_colors`:

| Column | SQLite type | Nullability / default |
|---|---|---|
| `id` | TEXT | PRIMARY KEY, NOT NULL |
| `name` | TEXT | NOT NULL |
| `hex` | TEXT | NOT NULL, UNIQUE |
| `createdAt` | TEXT | NOT NULL |

The V1-to-V2 assignments table rebuild runs in a SQLite transaction.

## OAuth and calendar guardrails

- Keep the current manual `AuthRequest` authorization-code + PKCE flow in
  `src/services/googleCalendarSync.ts`; do not replace it with
  `useAuthRequest` in this pass.
- `docs/auth-redirect.html` intentionally reads OAuth `state` as the app
  deep-link destination, then forwards `code`/`error` without forwarding
  `state`. Preserve this handoff.
- Do not change the app `slug`, URL `scheme`, or iOS `bundleIdentifier`
  until the OAuth/Expo links are deliberately migrated.
- Preserve `MANAGED_BY = 'assignment-tracker'`: calendar discovery and
  orphan cleanup rely on this private event metadata value.
- Calendar sync validates required task dates before making calendar API
  requests. Fixed event dates must be valid and ordered; floating due dates
  must be valid.

## Recent bug fixes

- Stale `kind='warning'` events are now tracked as a list per assignment so
  duplicate warnings are not overwritten or stranded. Fixed and successfully
  scheduled floating tasks remove all stale warnings; floating tasks that
  still cannot fit patch one warning and remove duplicates.
- Managed calendar discovery uses an upper bound of at least 365 days after
  `now` and one day beyond the sync scheduling window, keeping distant
  warning events visible to cleanup.

## Open items and manual verification

- Reconnect Quick Voice Add to a user-facing input flow in a later pass.
- Define and implement the Phase 3 Dual-Axis Dashboard and Settings Hub.
- Complete Expo Go / iPhone QA for app startup and migration, fixed/floating
  create/edit, Google OAuth and calendar sync, and local notification display.
- Background notification refresh is best-effort; iOS does not guarantee its
  execution time.

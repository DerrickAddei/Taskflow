# TaskFlow V2 Stabilization Status

This is the working-tree baseline for V2 stabilization. The repository did
not previously define a complete Phase 1–6 roadmap; this status groups the
observed implementation and requested deferrals for tracking.

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Assignment model, validation, SQLite storage, and priority scoring | Implemented |
| 2 | Fixed/floating forms, assignment list, and Google Calendar scheduling | Implemented |
| 3 | Dual-Axis Dashboard and Settings Hub | Deferred; the existing Do Not Disturb screen is not this hub |
| 4 | Daily digest notifications and background refresh | Implemented; background delivery remains opportunistic |
| 5 | Recurring Do Not Disturb time blocks | Implemented and used by calendar scheduling |
| 6 | Quick Voice Add | Deferred; `src/services/geminiParser.ts` exists but is not connected to the active UI |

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

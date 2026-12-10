import { describe, expect, jest, test } from '@jest/globals';
import {
  Assignment,
  NewAssignmentInput,
  validateNewAssignment,
} from '@/models/Assignment';
import {
  computeDisplayPriorityScore,
  daysUntilDue,
  secondaryScore,
  sortByPriority,
  sortAssignmentsForDisplay,
  urgencyBucket,
  DEFAULT_PRIORITY_CONFIG,
  PriorityConfig,
} from './priorityScoring';
import { filterAssignmentsForScope } from './notificationService';
import { syncAssignmentsToCalendar } from './googleCalendarSync';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));
jest.mock('@/storage/database', () => ({ getTimeBlocks: () => [] }));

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
});

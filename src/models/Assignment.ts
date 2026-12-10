export type Category = 'school' | 'ministry' | 'personal';
export type TaskType = 'fixed' | 'floating';
export type Difficulty = 1 | 2 | 3 | 4 | 5;

export interface Assignment {
  id: string;
  title: string;
  categoryId: Category;
  taskType: TaskType;

  // Floating-only — null for fixed tasks.
  dueDate: string | null;
  estimatedMinutes: number | null;
  difficulty: Difficulty | null;

  // Fixed-only — null for floating tasks.
  startTime: string | null;
  endTime: string | null;

  subject?: string;
  notes?: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
  googleCalendarEventId?: string;
}

export type NewAssignmentInput = Omit<
  Assignment,
  'id' | 'completed' | 'createdAt' | 'updatedAt' | 'googleCalendarEventId'
>;

export function isValidDifficulty(value: number): value is Difficulty {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

export function validateNewAssignment(input: NewAssignmentInput): string[] {
  const errors: string[] = [];
  if (!input.title || !input.title.trim()) errors.push('Title is required.');
  if (!input.categoryId) errors.push('A category is required.');
  if (!input.taskType) errors.push('Task type is required.');

  if (input.taskType === 'floating') {
    if (!input.dueDate || Number.isNaN(new Date(input.dueDate).getTime())) {
      errors.push('A valid due date is required for a floating task.');
    }
    if (!input.estimatedMinutes || input.estimatedMinutes <= 0) {
      errors.push('Estimated time (minutes) is required and must be > 0 for a floating task.');
    }
    if (!input.difficulty || !isValidDifficulty(input.difficulty)) {
      errors.push('Difficulty is required and must be an integer 1–5 for a floating task.');
    }
  } else if (input.taskType === 'fixed') {
    if (!input.startTime || Number.isNaN(new Date(input.startTime).getTime())) {
      errors.push('A valid start time is required for a fixed task.');
    }
    if (!input.endTime || Number.isNaN(new Date(input.endTime).getTime())) {
      errors.push('A valid end time is required for a fixed task.');
    }
    if (input.startTime && input.endTime && new Date(input.endTime) <= new Date(input.startTime)) {
      errors.push('End time must be after start time.');
    }
  }
  return errors;
}
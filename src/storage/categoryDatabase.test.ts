import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const mockState = {
  categories: [] as any[],
  customColors: [] as any[],
  assignments: [] as any[],
  appSettings: [] as any[],
};

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    const db = {
      execSync: jest.fn(() => undefined),
      withTransactionSync: jest.fn((callback: () => void) => callback()),
      getAllSync: jest.fn((sql: string) => {
        if (sql.includes('PRAGMA table_info(assignments)')) {
          return [{ name: 'categoryId' }];
        }
        if (sql.includes('FROM assignments') && sql.includes('LEFT JOIN categories')) {
          const ids = new Set(mockState.categories.map((category) => category.id));
          return Array.from(new Set(
            mockState.assignments
              .map((assignment) => assignment.categoryId)
              .filter((categoryId) => !ids.has(categoryId))
          )).map((categoryId) => ({ categoryId }));
        }
        if (sql.includes('SELECT color FROM categories')) {
          return mockState.categories.map((category) => ({ color: category.color }));
        }
        if (sql.startsWith('SELECT * FROM categories')) return mockState.categories;
        if (sql.startsWith('SELECT * FROM custom_colors')) return mockState.customColors;
        if (sql.startsWith('SELECT * FROM assignments')) return mockState.assignments;
        if (sql.includes('FROM app_settings WHERE key = ?')) return mockState.appSettings;
        return [];
      }),
      getFirstSync: jest.fn((sql: string, params: any[] = []) => {
        if (sql.includes('COUNT(*) AS count FROM categories')) {
          return { count: mockState.categories.length };
        }
        if (sql.includes('COUNT(*) AS count FROM assignments')) {
          return { count: mockState.assignments.filter((item) => item.categoryId === params[0]).length };
        }
        if (sql.includes('FROM categories WHERE id = ?')) {
          return mockState.categories.find((category) => category.id === params[0]) ?? null;
        }
        if (sql.includes('FROM categories WHERE color = ? AND id != ?')) {
          return mockState.categories.find((category) => category.color === params[0] && category.id !== params[1]) ?? null;
        }
        if (sql.includes('FROM categories WHERE color = ?')) {
          return mockState.categories.find((category) => category.color === params[0]) ?? null;
        }
        if (sql.includes('FROM custom_colors WHERE hex = ?')) {
          return mockState.customColors.find((color) => color.hex === params[0]) ?? null;
        }
        if (sql.includes('FROM assignments WHERE id = ?')) {
          return mockState.assignments.find((assignment) => assignment.id === params[0]) ?? null;
        }
        if (sql.includes('FROM app_settings WHERE key = ?')) {
          return mockState.appSettings.find((setting) => setting.key === params[0]) ?? null;
        }
        return null;
      }),
      runSync: jest.fn((sql: string, params: any[] = []) => {
        if (sql.includes('INSERT OR IGNORE INTO categories') || sql.includes('INSERT INTO categories')) {
          mockState.categories.push({
            id: params[0], name: params[1], color: params[2], defaultTaskType: params[3],
            formStyle: params[4], isProtected: !!params[5], sortOrder: params[6],
            createdAt: params[7], updatedAt: params[8],
          });
        } else if (sql.includes('INSERT INTO custom_colors')) {
          mockState.customColors.push({ id: params[0], name: params[1], hex: params[2], createdAt: params[3] });
        } else if (sql.includes('INSERT INTO assignments')) {
          mockState.assignments.push({ id: params[0], title: params[1], categoryId: params[2], taskType: params[3],
            dueDate: params[4], estimatedMinutes: params[5], difficulty: params[6], startTime: params[7],
            endTime: params[8], subject: params[9], notes: params[10], completed: !!params[11],
            createdAt: params[12], updatedAt: params[13], googleCalendarEventId: params[14] });
        } else if (sql.includes('UPDATE categories SET')) {
          const category = mockState.categories.find((item) => item.id === params[7]);
          if (category) Object.assign(category, {
            name: params[0], color: params[1], defaultTaskType: params[2], formStyle: params[3],
            isProtected: !!params[4], sortOrder: params[5], updatedAt: params[6],
          });
        } else if (sql.includes('UPDATE assignments SET categoryId')) {
          mockState.assignments
            .filter((item) => item.categoryId === params[2])
            .forEach((item) => { item.categoryId = params[0]; item.updatedAt = params[1]; });
        } else if (sql.includes('DELETE FROM categories')) {
          mockState.categories = mockState.categories.filter((category) => category.id !== params[0]);
        } else if (sql.includes('DELETE FROM custom_colors')) {
          mockState.customColors = mockState.customColors.filter((color) => color.id !== params[0]);
        } else if (sql.includes('INSERT INTO app_settings')) {
          const existing = mockState.appSettings.find((setting) => setting.key === params[0]);
          if (existing) {
            existing.value = params[1];
            existing.updatedAt = params[2];
          } else {
            mockState.appSettings.push({ key: params[0], value: params[1], updatedAt: params[2] });
          }
        }
      }),
    };
    return db;
  },
}));

import {
  createCategory,
  createCustomColor,
  deleteCategoryAndReassign,
  getCategories,
  getBooleanSetting,
  initDatabase,
  setBooleanSetting,
  updateCategory,
} from './database';

beforeEach(() => {
  mockState.categories = [];
  mockState.customColors = [];
  mockState.assignments = [];
  mockState.appSettings = [];
  jest.clearAllMocks();
});

describe('category database lifecycle', () => {
  test('fresh database seeds School, Work, and Personal only', () => {
    initDatabase();
    expect(getCategories().map((category) => [category.id, category.name])).toEqual([
      ['school', 'School'], ['work', 'Work'], ['personal', 'Personal'],
    ]);
  });

  test('legacy ministry tasks preserve a category with a distinct fallback color', () => {
    initDatabase();
    mockState.assignments.push({ id: 'legacy-1', title: 'Legacy', categoryId: 'ministry' });
    initDatabase();
    const ministry = getCategories().find((category) => category.id === 'ministry');
    expect(ministry).toBeDefined();
    expect(ministry?.name).toBe('Ministry');
    expect(ministry?.color).not.toBe('#EF4444');
  });

  test('category colors are unique on create and update, except keeping the same category color', () => {
    initDatabase();
    expect(() => createCategory('Duplicate', '#ef4444', 'fixed', 'simple')).toThrow('already used');
    expect(() => createCategory('Hobbies', '#22C55E', 'fixed', 'simple')).not.toThrow();
    expect(() => updateCategory('school', { color: '#EF4444' })).toThrow('already used');
    expect(updateCategory('school', { color: '#8B5CF6' }).color).toBe('#8B5CF6');
  });

  test('deletion reassigns tasks and protected Personal cannot be deleted', () => {
    initDatabase();
    createCategory('Hobbies', '#22C55E', 'fixed', 'simple');
    mockState.assignments.push({ id: 'task-1', categoryId: 'hobbies', title: 'Read' });
    expect(deleteCategoryAndReassign('hobbies', 'personal')).toBe(1);
    expect(mockState.assignments[0].categoryId).toBe('personal');
    expect(() => deleteCategoryAndReassign('personal')).toThrow('protected');
  });

  test('custom colors reject built-in preset hex codes', () => {
    initDatabase();
    expect(() => createCustomColor('Teal preset', '#14b8a6')).toThrow('built-in presets');
  });

  test('calendar pin setting defaults true and persists false', () => {
    initDatabase();
    expect(getBooleanSetting('keepManuallyMovedTasksPinned', true)).toBe(true);
    setBooleanSetting('keepManuallyMovedTasksPinned', false);
    expect(getBooleanSetting('keepManuallyMovedTasksPinned', true)).toBe(false);
  });
});

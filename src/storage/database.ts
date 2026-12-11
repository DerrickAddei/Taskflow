import * as SQLite from 'expo-sqlite';
import { Assignment, NewAssignmentInput, validateNewAssignment } from '@/models/Assignment';
import { TaskType } from '@/models/Assignment';
import { TimeBlock, NewTimeBlockInput, validateNewTimeBlock } from '@/models/TimeBlock';
import { BUILT_IN_PRESET_COLORS, Category, CustomColor, FormStyle, normalizeHex, titleCaseCategoryId } from '@/models/Category';

const db = SQLite.openDatabaseSync('assignment_tracker.db');

function tableHasColumn(table: string, column: string): boolean {
  const rows = db.getAllSync(`PRAGMA table_info(${table})`) as any[];
  return rows.some((row) => row.name === column);
}

function seedCategoriesAndPreserveLegacy(): void {
  db.withTransactionSync(() => {
    const countRow = db.getFirstSync('SELECT COUNT(*) AS count FROM categories') as { count: number };
    if (!countRow || countRow.count === 0) {
      const now = new Date().toISOString();
      db.runSync(
        `INSERT OR IGNORE INTO categories
          (id, name, color, defaultTaskType, formStyle, isProtected, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['school', 'School', '#8B5CF6', 'floating', 'academic', 0, 0, now, now]
      );
      db.runSync(
        `INSERT OR IGNORE INTO categories
          (id, name, color, defaultTaskType, formStyle, isProtected, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['work', 'Work', '#EF4444', 'fixed', 'simple', 0, 1, now, now]
      );
      db.runSync(
        `INSERT OR IGNORE INTO categories
          (id, name, color, defaultTaskType, formStyle, isProtected, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['personal', 'Personal', '#EAB308', 'fixed', 'simple', 1, 2, now, now]
      );
    }

    const missingRows = db.getAllSync(`
      SELECT DISTINCT a.categoryId AS categoryId
      FROM assignments a
      LEFT JOIN categories c ON c.id = a.categoryId
      WHERE c.id IS NULL
    `) as { categoryId: string }[];
    const usedColors = new Set(
      (db.getAllSync('SELECT color FROM categories') as { color: string }[])
        .map((row) => row.color.toUpperCase())
    );
    const fallbackColors = ['#14B8A6', '#0EA5E9', '#F97316', '#EC4899', '#22C55E', '#6366F1', '#A855F7'];
    let fallbackIndex = 0;
    const now = new Date().toISOString();
    for (const row of missingRows) {
      if (!row.categoryId) continue;
      let color = fallbackColors[fallbackIndex++ % fallbackColors.length];
      while (usedColors.has(color)) {
        color = fallbackColors[fallbackIndex++ % fallbackColors.length];
      }
      usedColors.add(color);
      db.runSync(
        `INSERT OR IGNORE INTO categories
          (id, name, color, defaultTaskType, formStyle, isProtected, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.categoryId, titleCaseCategoryId(row.categoryId), color, 'fixed', 'simple', 0, 100 + fallbackIndex, now, now]
      );
    }
  });
}

export function initDatabase(): void {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      categoryId TEXT NOT NULL DEFAULT 'school',
      taskType TEXT NOT NULL DEFAULT 'floating',
      dueDate TEXT,
      estimatedMinutes INTEGER,
      difficulty INTEGER,
      startTime TEXT,
      endTime TEXT,
      subject TEXT,
      notes TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      googleCalendarEventId TEXT
    );
  `);
  db.execSync(`
    CREATE TABLE IF NOT EXISTS time_blocks (
      id TEXT PRIMARY KEY NOT NULL,
      dayOfWeek INTEGER,
      startMinute INTEGER NOT NULL,
      endMinute INTEGER NOT NULL,
      label TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
  `);
  db.execSync(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL UNIQUE,
      defaultTaskType TEXT NOT NULL,
      formStyle TEXT NOT NULL,
      isProtected INTEGER NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
  `);
  db.execSync(`
    CREATE TABLE IF NOT EXISTS custom_colors (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      hex TEXT NOT NULL UNIQUE,
      createdAt TEXT NOT NULL
    );
  `);
  db.execSync(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
  `);

  if (!tableHasColumn('assignments', 'categoryId')) {
    db.withTransactionSync(() => {
      db.execSync('ALTER TABLE assignments RENAME TO assignments_pre_v2');
      db.execSync(`
        CREATE TABLE assignments (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          categoryId TEXT NOT NULL DEFAULT 'school',
          taskType TEXT NOT NULL DEFAULT 'floating',
          dueDate TEXT,
          estimatedMinutes INTEGER,
          difficulty INTEGER,
          startTime TEXT,
          endTime TEXT,
          subject TEXT,
          notes TEXT,
          completed INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          googleCalendarEventId TEXT
        );
      `);
      db.execSync(`
        INSERT INTO assignments
          (id, title, categoryId, taskType, dueDate, estimatedMinutes, difficulty, startTime, endTime, subject, notes, completed, createdAt, updatedAt, googleCalendarEventId)
        SELECT
          id, title, 'school', 'floating', dueDate, estimatedMinutes, difficulty, NULL, NULL, subject, notes, completed, createdAt, updatedAt, googleCalendarEventId
        FROM assignments_pre_v2;
      `);
      db.execSync('DROP TABLE assignments_pre_v2');
    });
  }
  seedCategoriesAndPreserveLegacy();
}

function rowToAssignment(row: any): Assignment {
  return {
    id: row.id,
    title: row.title,
    categoryId: row.categoryId,
    taskType: row.taskType,
    dueDate: row.dueDate ?? null,
    estimatedMinutes: row.estimatedMinutes ?? null,
    difficulty: row.difficulty ?? null,
    startTime: row.startTime ?? null,
    endTime: row.endTime ?? null,
    subject: row.subject ?? undefined,
    notes: row.notes ?? undefined,
    completed: !!row.completed,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    googleCalendarEventId: row.googleCalendarEventId ?? undefined,
  };
}

export function getAllAssignments(): Assignment[] {
  return (db.getAllSync('SELECT * FROM assignments ORDER BY COALESCE(dueDate, startTime) ASC') as any[])
    .map(rowToAssignment);
}

export function getIncompleteAssignments(): Assignment[] {
  return (db.getAllSync(
    'SELECT * FROM assignments WHERE completed = 0 ORDER BY COALESCE(dueDate, startTime) ASC'
  ) as any[]).map(rowToAssignment);
}

export function getIncompleteFloatingAssignments(): Assignment[] {
  return (db.getAllSync(
    "SELECT * FROM assignments WHERE completed = 0 AND taskType = 'floating' ORDER BY dueDate ASC"
  ) as any[]).map(rowToAssignment);
}

export function getCompletedAssignments(): Assignment[] {
  return (db.getAllSync(
    'SELECT * FROM assignments WHERE completed = 1 ORDER BY updatedAt DESC'
  ) as any[]).map(rowToAssignment);
}

export function createAssignment(input: NewAssignmentInput): Assignment {
  const errors = validateNewAssignment(input);
  if (errors.length > 0) throw new Error(`Invalid assignment: ${errors.join(' ')}`);
  const now = new Date().toISOString();
  const assignment: Assignment = { ...input, id: cryptoRandomId(), completed: false, createdAt: now, updatedAt: now };
  db.runSync(
    `INSERT INTO assignments
      (id, title, categoryId, taskType, dueDate, estimatedMinutes, difficulty, startTime, endTime, subject, notes, completed, createdAt, updatedAt, googleCalendarEventId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [assignment.id, assignment.title, assignment.categoryId, assignment.taskType, assignment.dueDate,
      assignment.estimatedMinutes, assignment.difficulty, assignment.startTime, assignment.endTime,
      assignment.subject ?? null, assignment.notes ?? null, assignment.completed ? 1 : 0,
      assignment.createdAt, assignment.updatedAt, assignment.googleCalendarEventId ?? null]
  );
  return assignment;
}

export function updateAssignment(id: string, patch: Partial<Assignment>): void {
  const existing = getAllAssignments().find((assignment) => assignment.id === id);
  if (!existing) throw new Error(`Assignment ${id} not found`);
  const merged: Assignment = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  db.runSync(
    `UPDATE assignments SET
      title = ?, categoryId = ?, taskType = ?, dueDate = ?, estimatedMinutes = ?, difficulty = ?,
      startTime = ?, endTime = ?, subject = ?, notes = ?, completed = ?, updatedAt = ?, googleCalendarEventId = ?
     WHERE id = ?`,
    [merged.title, merged.categoryId, merged.taskType, merged.dueDate, merged.estimatedMinutes, merged.difficulty,
      merged.startTime, merged.endTime, merged.subject ?? null, merged.notes ?? null, merged.completed ? 1 : 0,
      merged.updatedAt, merged.googleCalendarEventId ?? null, id]
  );
}

export function deleteAssignment(id: string): void {
  db.runSync('DELETE FROM assignments WHERE id = ?', [id]);
}

function rowToCategory(row: any): Category {
  return {
    id: row.id,
    name: row.name,
    color: normalizeHex(row.color),
    defaultTaskType: row.defaultTaskType,
    formStyle: row.formStyle,
    isProtected: !!row.isProtected,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getCategories(): Category[] {
  return (db.getAllSync('SELECT * FROM categories ORDER BY sortOrder ASC, name ASC') as any[])
    .map(rowToCategory);
}

export function getCategoryById(id: string): Category | null {
  const row = db.getFirstSync('SELECT * FROM categories WHERE id = ?', [id]) as any;
  return row ? rowToCategory(row) : null;
}

export interface CreateCategoryInput {
  id?: string;
  name: string;
  color: string;
  defaultTaskType: TaskType;
  formStyle: FormStyle;
  isProtected?: boolean;
  sortOrder?: number;
}

export function createCategory(
  inputOrName: CreateCategoryInput | string,
  colorArg?: string,
  defaultTaskTypeArg: TaskType = 'fixed',
  formStyleArg: FormStyle = 'simple',
  isProtectedArg = false,
  sortOrderArg = 100
): Category {
  const input: CreateCategoryInput = typeof inputOrName === 'string'
    ? { name: inputOrName, color: colorArg ?? '', defaultTaskType: defaultTaskTypeArg, formStyle: formStyleArg,
        isProtected: isProtectedArg, sortOrder: sortOrderArg }
    : inputOrName;
  if (!input.name.trim()) throw new Error('Category name is required.');
  const color = normalizeHex(input.color);
  if (db.getFirstSync('SELECT id FROM categories WHERE color = ?', [color])) {
    throw new Error(`The color ${color} is already used by another category.`);
  }
  if (!['fixed', 'floating'].includes(input.defaultTaskType)) throw new Error('Default task type must be fixed or floating.');
  if (!['academic', 'simple'].includes(input.formStyle)) throw new Error('Floating form style must be academic or simple.');
  const id = input.id?.trim() || input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!id) throw new Error('Category id is required.');
  if (getCategoryById(id)) throw new Error(`A category named "${input.name}" already exists.`);
  const now = new Date().toISOString();
  const category: Category = {
    id, name: input.name.trim(), color, defaultTaskType: input.defaultTaskType,
    formStyle: input.formStyle, isProtected: !!input.isProtected,
    sortOrder: input.sortOrder ?? 100, createdAt: now, updatedAt: now,
  };
  db.runSync(
    `INSERT INTO categories
      (id, name, color, defaultTaskType, formStyle, isProtected, sortOrder, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [category.id, category.name, category.color, category.defaultTaskType, category.formStyle,
      category.isProtected ? 1 : 0, category.sortOrder, category.createdAt, category.updatedAt]
  );
  return category;
}

export function updateCategory(id: string, patch: Partial<Omit<Category, 'id' | 'createdAt'>>): Category {
  const existing = getCategoryById(id);
  if (!existing) throw new Error(`Category ${id} not found.`);
  const merged = { ...existing, ...patch, id: existing.id, createdAt: existing.createdAt,
    updatedAt: new Date().toISOString() };
  if (!merged.name.trim()) throw new Error('Category name is required.');
  merged.color = normalizeHex(merged.color);
  if (!['fixed', 'floating'].includes(merged.defaultTaskType)) throw new Error('Default task type must be fixed or floating.');
  if (!['academic', 'simple'].includes(merged.formStyle)) throw new Error('Floating form style must be academic or simple.');
  if (db.getFirstSync('SELECT id FROM categories WHERE color = ? AND id != ?', [merged.color, id])) {
    throw new Error(`The color ${merged.color} is already used by another category.`);
  }
  db.runSync(
    `UPDATE categories SET name = ?, color = ?, defaultTaskType = ?, formStyle = ?, isProtected = ?, sortOrder = ?, updatedAt = ? WHERE id = ?`,
    [merged.name.trim(), merged.color, merged.defaultTaskType, merged.formStyle,
      merged.isProtected ? 1 : 0, merged.sortOrder, merged.updatedAt, id]
  );
  return merged;
}

export function getCategoryTaskCount(categoryId: string): number {
  const row = db.getFirstSync('SELECT COUNT(*) AS count FROM assignments WHERE categoryId = ?', [categoryId]) as { count: number };
  return row?.count ?? 0;
}

export function deleteCategoryAndReassign(categoryId: string, fallbackCategoryId = 'personal'): number {
  const category = getCategoryById(categoryId);
  if (!category) throw new Error(`Category ${categoryId} not found.`);
  if (category.isProtected) throw new Error(`The protected category "${category.name}" cannot be deleted.`);
  if (!getCategoryById(fallbackCategoryId)) throw new Error(`Fallback category ${fallbackCategoryId} not found.`);
  let reassigned = 0;
  db.withTransactionSync(() => {
    reassigned = getCategoryTaskCount(categoryId);
    db.runSync('UPDATE assignments SET categoryId = ?, updatedAt = ? WHERE categoryId = ?',
      [fallbackCategoryId, new Date().toISOString(), categoryId]);
    db.runSync('DELETE FROM categories WHERE id = ?', [categoryId]);
  });
  return reassigned;
}

function rowToCustomColor(row: any): CustomColor {
  return { id: row.id, name: row.name, hex: normalizeHex(row.hex), createdAt: row.createdAt };
}

export function getCustomColors(): CustomColor[] {
  return (db.getAllSync('SELECT * FROM custom_colors ORDER BY createdAt ASC') as any[])
    .map(rowToCustomColor);
}

export function createCustomColor(nameOrInput: string | { name: string; hex: string }, hexArg?: string): CustomColor {
  const name = typeof nameOrInput === 'string' ? nameOrInput.trim() : nameOrInput.name.trim();
  const hex = normalizeHex(typeof nameOrInput === 'string' ? (hexArg ?? '') : nameOrInput.hex);
  if (!name) throw new Error('Custom color name is required.');
  if (BUILT_IN_PRESET_COLORS.includes(hex as (typeof BUILT_IN_PRESET_COLORS)[number])) {
    throw new Error(`The color ${hex} is already one of the built-in presets.`);
  }
  if (db.getFirstSync('SELECT id FROM custom_colors WHERE hex = ?', [hex])) {
    throw new Error(`The custom color ${hex} is already saved.`);
  }
  const now = new Date().toISOString();
  const id = cryptoRandomId();
  db.runSync('INSERT INTO custom_colors (id, name, hex, createdAt) VALUES (?, ?, ?, ?)', [id, name, hex, now]);
  return { id, name, hex, createdAt: now };
}

export function deleteCustomColor(id: string): void {
  db.runSync('DELETE FROM custom_colors WHERE id = ?', [id]);
}

export function getBooleanSetting(key: string, defaultValue: boolean): boolean {
  const row = db.getFirstSync(
    'SELECT value FROM app_settings WHERE key = ?',
    [key]
  ) as { value: string } | null;
  if (!row) return defaultValue;
  return row.value === 'true';
}

export function setBooleanSetting(key: string, value: boolean): void {
  db.runSync(
    `INSERT INTO app_settings (key, value, updatedAt)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
    [key, value ? 'true' : 'false', new Date().toISOString()]
  );
}

function cryptoRandomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTimeBlocks(): TimeBlock[] {
  return (db.getAllSync('SELECT * FROM time_blocks ORDER BY dayOfWeek, startMinute') as any[])
    .map((row) => ({
      id: row.id,
      dayOfWeek: row.dayOfWeek === null || row.dayOfWeek === undefined ? null : row.dayOfWeek,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      label: row.label ?? undefined,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
}

export function addTimeBlock(input: NewTimeBlockInput): TimeBlock {
  const errors = validateNewTimeBlock(input);
  if (errors.length > 0) throw new Error(`Invalid time block: ${errors.join(' ')}`);
  const now = new Date().toISOString();
  const block: TimeBlock = { ...input, id: cryptoRandomId(), createdAt: now, updatedAt: now };
  db.runSync(
    'INSERT INTO time_blocks (id, dayOfWeek, startMinute, endMinute, label, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [block.id, block.dayOfWeek, block.startMinute, block.endMinute, block.label ?? null, block.createdAt, block.updatedAt]
  );
  return block;
}

export function deleteTimeBlock(id: string): void {
  db.runSync('DELETE FROM time_blocks WHERE id = ?', [id]);
}

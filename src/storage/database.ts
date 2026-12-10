import * as SQLite from 'expo-sqlite';
import { Assignment, NewAssignmentInput, validateNewAssignment } from '@/models/Assignment';
import { TimeBlock, NewTimeBlockInput, validateNewTimeBlock } from '@/models/TimeBlock';

const db = SQLite.openDatabaseSync('assignment_tracker.db');

function tableHasColumn(table: string, column: string): boolean {
  const rows = db.getAllSync(`PRAGMA table_info(${table})`) as any[];
  return rows.some((r) => r.name === column);
}

export function initDatabase(): void {
  // Fresh installs get the current (V2, polymorphic) shape directly.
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

  // Existing installs from before V2: rebuild `assignments` into the new
  // shape, preserving every row. SQLite can't relax a NOT NULL constraint
  // on an existing column via ALTER TABLE, so this does the standard
  // rename -> recreate -> copy -> drop sequence instead.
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
  const rows = db.getAllSync('SELECT * FROM assignments ORDER BY COALESCE(dueDate, startTime) ASC');
  return rows.map(rowToAssignment);
}

export function getIncompleteAssignments(): Assignment[] {
  const rows = db.getAllSync(
    "SELECT * FROM assignments WHERE completed = 0 ORDER BY COALESCE(dueDate, startTime) ASC"
  );
  return rows.map(rowToAssignment);
}

/**
 * Only 'floating' tasks — this is what the existing priority-scoring and
 * Google Calendar sync pipeline should be fed going forward. Those
 * functions assume dueDate/estimatedMinutes/difficulty are always
 * present, which is only true for floating tasks now. 'fixed' tasks are
 * rigid, user-placed events — routing them into their own calendar path
 * is deliberately not done in this pass.
 */
export function getIncompleteFloatingAssignments(): Assignment[] {
  const rows = db.getAllSync(
    "SELECT * FROM assignments WHERE completed = 0 AND taskType = 'floating' ORDER BY dueDate ASC"
  );
  return rows.map(rowToAssignment);
}

export function getCompletedAssignments(): Assignment[] {
  const rows = db.getAllSync("SELECT * FROM assignments WHERE completed = 1 ORDER BY updatedAt DESC");
  return rows.map(rowToAssignment);
}

export function createAssignment(input: NewAssignmentInput): Assignment {
  const errors = validateNewAssignment(input);
  if (errors.length > 0) {
    throw new Error(`Invalid assignment: ${errors.join(' ')}`);
  }
  const now = new Date().toISOString();
  const assignment: Assignment = { ...input, id: cryptoRandomId(), completed: false, createdAt: now, updatedAt: now };
  db.runSync(
    `INSERT INTO assignments
      (id, title, categoryId, taskType, dueDate, estimatedMinutes, difficulty, startTime, endTime, subject, notes, completed, createdAt, updatedAt, googleCalendarEventId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      assignment.id, assignment.title, assignment.categoryId, assignment.taskType,
      assignment.dueDate, assignment.estimatedMinutes, assignment.difficulty,
      assignment.startTime, assignment.endTime,
      assignment.subject ?? null, assignment.notes ?? null,
      assignment.completed ? 1 : 0, assignment.createdAt, assignment.updatedAt,
      assignment.googleCalendarEventId ?? null,
    ]
  );
  return assignment;
}

export function updateAssignment(id: string, patch: Partial<Assignment>): void {
  const existing = getAllAssignments().find((a) => a.id === id);
  if (!existing) throw new Error(`Assignment ${id} not found`);
  const merged: Assignment = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  db.runSync(
    `UPDATE assignments SET
      title = ?, categoryId = ?, taskType = ?, dueDate = ?, estimatedMinutes = ?, difficulty = ?,
      startTime = ?, endTime = ?, subject = ?, notes = ?, completed = ?, updatedAt = ?, googleCalendarEventId = ?
     WHERE id = ?`,
    [
      merged.title, merged.categoryId, merged.taskType, merged.dueDate, merged.estimatedMinutes, merged.difficulty,
      merged.startTime, merged.endTime, merged.subject ?? null, merged.notes ?? null,
      merged.completed ? 1 : 0, merged.updatedAt, merged.googleCalendarEventId ?? null, id,
    ]
  );
}

export function deleteAssignment(id: string): void {
  db.runSync('DELETE FROM assignments WHERE id = ?', [id]);
}

function cryptoRandomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// -----------------------------------------------------------------------
// TIME BLOCKS — unchanged from Phase 2/3
// -----------------------------------------------------------------------

function rowToTimeBlock(row: any): TimeBlock {
  return {
    id: row.id,
    dayOfWeek: row.dayOfWeek === null || row.dayOfWeek === undefined ? null : row.dayOfWeek,
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    label: row.label ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getTimeBlocks(): TimeBlock[] {
  const rows = db.getAllSync('SELECT * FROM time_blocks ORDER BY dayOfWeek, startMinute');
  return rows.map(rowToTimeBlock);
}

export function addTimeBlock(input: NewTimeBlockInput): TimeBlock {
  const errors = validateNewTimeBlock(input);
  if (errors.length > 0) throw new Error(`Invalid time block: ${errors.join(' ')}`);
  const now = new Date().toISOString();
  const block: TimeBlock = { ...input, id: cryptoRandomId(), createdAt: now, updatedAt: now };
  db.runSync(
    `INSERT INTO time_blocks (id, dayOfWeek, startMinute, endMinute, label, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [block.id, block.dayOfWeek, block.startMinute, block.endMinute, block.label ?? null, block.createdAt, block.updatedAt]
  );
  return block;
}

export function deleteTimeBlock(id: string): void {
  db.runSync('DELETE FROM time_blocks WHERE id = ?', [id]);
}
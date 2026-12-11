import { TaskType } from './Assignment';

export type FormStyle = 'academic' | 'simple';

export interface Category {
  id: string;
  name: string;
  color: string;
  defaultTaskType: TaskType;
  formStyle: FormStyle;
  isProtected: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomColor {
  id: string;
  name: string;
  hex: string;
  createdAt: string;
}

export const BUILT_IN_PRESET_COLORS = [
  '#8B5CF6', '#EF4444', '#EAB308', '#22C55E', '#0EA5E9',
  '#14B8A6', '#F97316', '#EC4899', '#6366F1', '#64748B',
] as const;

export function normalizeHex(hex: string): string {
  const value = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error('Color must be a valid 6-digit hex value (for example #8B5CF6).');
  }
  return `#${value.toUpperCase()}`;
}

export function isValidHex(hex: string): boolean {
  try {
    normalizeHex(hex);
    return true;
  } catch {
    return false;
  }
}

export function titleCaseCategoryId(id: string): string {
  return id
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

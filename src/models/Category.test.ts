import { describe, expect, test } from '@jest/globals';
import { isValidHex, normalizeHex } from './Category';

describe('Category helpers', () => {
  test('normalizes valid hex values to uppercase #RRGGBB', () => {
    expect(normalizeHex('8b5cf6')).toBe('#8B5CF6');
    expect(normalizeHex('#ef4444')).toBe('#EF4444');
  });

  test('rejects invalid custom hex values', () => {
    expect(isValidHex('#123')).toBe(false);
    expect(isValidHex('GGGGGG')).toBe(false);
    expect(() => normalizeHex('nope')).toThrow('valid 6-digit hex');
  });
});

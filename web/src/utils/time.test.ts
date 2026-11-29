import { describe, expect, it } from 'vitest';
import { formatIST } from './time';

describe('IST time formatting', () => {
  it('formats timestamps in Asia/Kolkata IST', () => {
    const formatted = formatIST('2026-11-28T10:30:00.000Z');
    expect(formatted).toContain('IST');
    expect(formatted).toContain('4:00');
  });
});

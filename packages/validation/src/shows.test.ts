import { describe, expect, it } from 'vitest';
import { addDaysIso, formatDateRange, formatDay, formatTime12, tzAbbreviation, weekStartOf } from './index.js';

describe('show date helpers', () => {
  it('weeks start on Sunday', () => {
    expect(weekStartOf('2026-11-28')).toBe('2026-11-22'); // Saturday → previous Sunday
    expect(weekStartOf('2026-11-29')).toBe('2026-11-29'); // Sunday
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('formats ranges, days and times', () => {
    expect(formatDateRange('2026-12-05', '2026-12-07')).toBe('Dec 5–7, 2026');
    expect(formatDateRange('2026-12-30', '2027-01-01')).toBe('Dec 30, 2026 – Jan 1, 2027');
    expect(formatDateRange('2026-11-30', '2026-12-01')).toBe('Nov 30 – Dec 1, 2026');
    expect(formatDay('2026-12-05')).toBe('Sat, Dec 5');
    expect(formatTime12('09:00:00')).toBe('9 AM');
    expect(formatTime12('17:30')).toBe('5:30 PM');
    expect(formatTime12('12:00')).toBe('12 PM');
  });
  it('time-zone labels are per show', () => {
    expect(tzAbbreviation('America/Chicago', '2026-12-05')).toBe('CST');
    expect(tzAbbreviation('America/Toronto', '2026-07-05')).toBe('EDT');
  });
});

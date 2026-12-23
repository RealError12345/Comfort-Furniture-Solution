import test from 'node:test';
import assert from 'node:assert/strict';
import { daysOfMonth, dayByDay, effectiveStatus, expectedDays, isWeeklyOff, summarizeStaffMonth, weekdayOf } from './attendance';
import { AttendanceRecord } from '../types';

const rec = (staffId: string, workDate: string, over: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: `${staffId}-${workDate}`,
  staffId,
  staffName: 'S',
  showroomCode: 'DHK',
  workDate,
  status: 'present',
  source: 'self',
  verification: 'verified',
  ...over,
});

test('Fridays are the weekly off day', () => {
  assert.equal(weekdayOf('2026-12-18'), 5);
  assert.ok(isWeeklyOff('2026-12-18'));
  assert.ok(!isWeeklyOff('2026-12-19'));
});

test('December 2026 has 31 days and 4 Fridays => 27 working days when the month is over', () => {
  assert.equal(daysOfMonth('2026-12').length, 31);
  assert.equal(expectedDays('2026-12', '2026-12-31').length, 27);
});

test('future days and days before joining are not expected', () => {
  assert.equal(expectedDays('2026-12', '2026-12-10').length, 9); // 1..10 minus Fri 4th
  assert.equal(expectedDays('2026-12', '2026-12-31', '2026-12-20').length, 11); // 20..31 minus Fri 25th
});

test('summary: missing days are absent, rejected check-ins are absent, half days and leave counted', () => {
  const member = { id: 'a', name: 'Rahim', showroomCode: 'DHK', createdAtIso: '2026-12-01' };
  const records = [
    rec('a', '2026-12-01'),
    rec('a', '2026-12-02'),
    rec('a', '2026-12-03', { verification: 'rejected' }),
    rec('a', '2026-12-05', { status: 'half_day', source: 'admin', verification: 'manual' }),
    rec('a', '2026-12-06', { status: 'leave', source: 'admin', verification: 'manual' }),
    rec('b', '2026-12-07'), // someone else's record must be ignored
  ];
  const s = summarizeStaffMonth(member, records, '2026-12', '2026-12-07');
  assert.equal(s.workingDays, 5); // Dec 1,2,3,5,6 — today (7th) is pending, Fri the 4th is off
  assert.equal(s.present, 2);
  assert.equal(s.halfDay, 1);
  assert.equal(s.leave, 1);
  assert.equal(s.absent, 1); // rejected 3rd; today (no check-in yet) is not absent
  const later = summarizeStaffMonth(member, records, '2026-12', '2026-12-08');
  assert.equal(later.absent, 2); // once the day is over, the missing 7th is absent
  assert.equal(s.present + s.halfDay + s.leave + s.absent, s.workingDays);
});

test('flagged check-ins still count as present until the admin rejects them', () => {
  assert.equal(effectiveStatus(rec('a', '2026-12-01', { verification: 'flagged' })), 'present');
  assert.equal(effectiveStatus(rec('a', '2026-12-01', { verification: 'rejected' })), 'absent');
  assert.equal(effectiveStatus(undefined), 'absent');
});

test('day-by-day marks weekly off and absences and never lists future days', () => {
  const rows = dayByDay({ id: 'a', createdAtIso: '2026-12-01' }, [rec('a', '2026-12-01')], '2026-12', '2026-12-05');
  assert.equal(rows.length, 5);
  assert.equal(rows[0].label, 'Present');
  assert.equal(rows[3].label, 'Weekly off'); // Fri 4th
  assert.equal(rows[1].label, 'Absent');
});

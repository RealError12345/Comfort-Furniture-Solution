import { AttendanceRecord, StaffMember } from '../types';
import type { AttendanceDayRow, AttendanceSummaryRow } from './documents/builders';

/**
 * Attendance rules (kept in one place so the screen, the PDFs and the tests agree):
 *  - Each staff member has their own weekly off day(s), set by the Admin. Friday until changed.
 *  - A working day counts for a staff member only from the day their account was created, and never in the future.
 *  - A working day with no record is ABSENT. A check-in that the Admin rejected also counts as absent.
 *  - Half day counts as 0.5 present.
 */
export const WEEKLY_OFF_DAYS: readonly number[] = [5]; // 0 = Sunday … 5 = Friday

/** Calendar day in Bangladesh (Asia/Dhaka), independent of the device's own time zone. */
export function todayIsoDhaka(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const monthOf = (iso: string) => iso.slice(0, 7);

const parts = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
};

/** Weekday (0 = Sunday) of a YYYY-MM-DD day, computed without time-zone drift. */
export function weekdayOf(iso: string): number {
  const { y, m, d } = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The off weekdays in force on a given date (rules are ordered oldest first). */
export function offDaysOn(iso: string, rules?: StaffMember['weeklyOff']): readonly number[] {
  const rule = [...(rules || [])].reverse().find((r) => r.from <= iso);
  return rule ? rule.days : WEEKLY_OFF_DAYS;
}

export const isWeeklyOff = (iso: string, rules?: StaffMember['weeklyOff']) => offDaysOn(iso, rules).includes(weekdayOf(iso));

/** Every date (YYYY-MM-DD) of a YYYY-MM month. */
export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** Days that count for this person this month: not weekly-off, not before they joined, not in the future. */
export function expectedDays(month: string, todayIso: string, joinedIso?: string, rules?: StaffMember['weeklyOff']): string[] {
  return daysOfMonth(month).filter((d) => d <= todayIso && (!joinedIso || d >= joinedIso) && !isWeeklyOff(d, rules));
}

/** What a record counts as, after admin review. */
export function effectiveStatus(rec: AttendanceRecord | undefined): 'present' | 'half_day' | 'leave' | 'absent' {
  if (!rec) return 'absent';
  if (rec.verification === 'rejected') return 'absent';
  return rec.status;
}

export function summarizeStaffMonth(
  member: Pick<StaffMember, 'id' | 'name' | 'showroomCode' | 'createdAtIso' | 'weeklyOff'>,
  records: AttendanceRecord[],
  month: string,
  todayIso: string
): AttendanceSummaryRow {
  const byDate = new Map(records.filter((r) => r.staffId === member.id).map((r) => [r.workDate, r]));
  // Today is not "absent" until the day is over: with no record yet it is simply pending.
  const days = expectedDays(month, todayIso, member.createdAtIso, member.weeklyOff).filter((d) => d !== todayIso || byDate.has(d));
  const row: AttendanceSummaryRow = {
    staffId: member.id,
    name: member.name,
    showroomCode: member.showroomCode,
    workingDays: days.length,
    present: 0,
    halfDay: 0,
    leave: 0,
    absent: 0,
    flagged: 0,
  };
  for (const d of days) {
    const rec = byDate.get(d);
    const st = effectiveStatus(rec);
    if (st === 'present') row.present += 1;
    else if (st === 'half_day') row.halfDay += 1;
    else if (st === 'leave') row.leave += 1;
    else row.absent += 1;
    if (rec?.verification === 'flagged') row.flagged += 1;
  }
  return row;
}

const STATUS_LABEL = { present: 'Present', half_day: 'Half day', leave: 'On leave', absent: 'Absent' } as const;

/** Every calendar day of the month for one person, for the staff report and the profile calendar. */
export function dayByDay(
  member: Pick<StaffMember, 'id' | 'createdAtIso' | 'weeklyOff'>,
  records: AttendanceRecord[],
  month: string,
  todayIso: string
): AttendanceDayRow[] {
  const byDate = new Map(records.filter((r) => r.staffId === member.id).map((r) => [r.workDate, r]));
  return daysOfMonth(month)
    .filter((d) => d <= todayIso)
    .map((d) => {
      const weekday = WEEKDAY_NAMES[weekdayOf(d)];
      const rec = byDate.get(d);
      if (isWeeklyOff(d, member.weeklyOff) && !rec) return { date: d, weekday, label: 'Weekly off', tone: 'neutral' as const, detail: '' };
      if (member.createdAtIso && d < member.createdAtIso && !rec) {
        return { date: d, weekday, label: '—', tone: 'neutral' as const, detail: 'Before account was created' };
      }
      if (d === todayIso && !rec) return { date: d, weekday, label: 'Not yet', tone: 'neutral' as const, detail: 'Has not checked in yet today' };
      const st = effectiveStatus(rec);
      const detailParts: string[] = [];
      if (rec?.checkInAt) {
        detailParts.push(
          `Checked in ${new Date(rec.checkInAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}`
        );
      }
      if (rec?.source === 'admin') detailParts.push('Set by Admin');
      if (rec?.verification === 'flagged') detailParts.push(`Under review: ${rec.flagReason || 'flagged'}`);
      if (rec?.verification === 'rejected') detailParts.push('Check-in rejected by Admin');
      if (rec?.verification === 'approved') detailParts.push('Approved by Admin');
      if (rec?.note) detailParts.push(rec.note);
      return {
        date: d,
        weekday,
        label: STATUS_LABEL[st],
        tone: st === 'present' ? ('success' as const) : st === 'absent' ? ('error' as const) : ('warning' as const),
        detail: detailParts.join(' · '),
      };
    });
}

/** Last N months (YYYY-MM), newest first, ending with the current one. */
export function recentMonths(todayIso: string, count = 13): string[] {
  const { y, m } = parts(todayIso);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * Extracts a (latitude, longitude) pair from pasted "lat, lng" text or common Google Maps URLs.
 * Returns null if the string does not contain two valid geographic numbers.
 */
export function parseCoordinatesInput(raw: string): { latitude: number; longitude: number } | null {
  const text = (raw || '').trim();
  if (!text) return null;
  const pairMatch = text.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (!pairMatch) return null;
  const latitude = Number(pairMatch[1]);
  const longitude = Number(pairMatch[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

export function validateShowroomLocationInput(
  latRaw: string,
  lngRaw: string,
  radiusRaw: string
): { ok: true; latitude: number; longitude: number; radiusM: number } | { ok: false; error: string } {
  const latitude = Number((latRaw || '').trim());
  const longitude = Number((lngRaw || '').trim());
  if (latRaw.trim() === '' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return { ok: false, error: 'Enter a valid latitude between -90 and 90 (e.g. 23.7925).' };
  }
  if (lngRaw.trim() === '' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { ok: false, error: 'Enter a valid longitude between -180 and 180 (e.g. 90.4078).' };
  }
  const parsedRadius = radiusRaw.trim() === '' ? 150 : Math.round(Number(radiusRaw));
  if (!Number.isFinite(parsedRadius) || parsedRadius < 30 || parsedRadius > 2000) {
    return { ok: false, error: 'Allowed attendance range must be between 30 and 2000 meters.' };
  }
  return { ok: true, latitude, longitude, radiusM: parsedRadius };
}

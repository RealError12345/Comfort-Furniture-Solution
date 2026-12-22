import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, FileDown, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { openAdhocPreview } from '../components/documents/documentStore';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  HeaderBar,
  Notice,
  PageContainer,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
  Table,
  TableCard,
  TBody,
  Td,
  THead,
  Th,
  Tone,
  inputCls,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { getCurrentPosition, getDailyCodeStatusDb, getMyDailyCodeDb, releaseDailyCodeDb } from '../services/phase2Data';
import { AttendanceRecord, AttendanceStatus, Showroom } from '../types';
import { WEEKDAY_NAMES, dayByDay, effectiveStatus, isWeeklyOff, recentMonths, summarizeStaffMonth, todayIsoDhaka, weekdayOf } from '../utils/attendance';
import { AttendanceSummaryRow, buildAttendanceStaffDocument, buildAttendanceSummaryDocument } from '../utils/documents/builders';

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const STATUS_TONE: Record<string, Tone> = { present: 'success', half_day: 'warning', leave: 'info', absent: 'error' };
const STATUS_TEXT: Record<string, string> = { present: 'Present', half_day: 'Half day', leave: 'On leave', absent: 'Absent' };

/* ------------------------------ Staff: mark present ------------------------------ */

const MarkPresentCard: React.FC<{ today: string; mine?: AttendanceRecord; showroom: Showroom }> = ({ today, mine, showroom }) => {
  const { markMyAttendance, phase2Ready } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const off = isWeeklyOff(today);
  const [sent, setSent] = useState<{ released: boolean; code: string | null }>({ released: false, code: null });
  useEffect(() => {
    if (!phase2Ready || mine) return;
    let alive = true;
    const load = () => getMyDailyCodeDb().then((r) => alive && setSent(r)).catch(() => undefined);
    void load();
    const t = window.setInterval(load, 30000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [phase2Ready, mine]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await markMyAttendance(code.trim());
    setBusy(false);
    if (ok) setCode('');
  };

  return (
    <Card>
      <CardHeader title="Today" hint={`${WEEKDAY_NAMES[weekdayOf(today)]}, ${today}`} icon={CalendarCheck} />
      <div className="p-5 flex flex-col gap-4">
        {!phase2Ready && (
          <Notice tone="warning" title="Attendance is not set up yet">
            The Admin needs to apply the latest database update before attendance can be recorded.
          </Notice>
        )}
        {mine ? (
          <Notice tone={mine.verification === 'flagged' ? 'warning' : 'success'} icon={mine.verification === 'flagged' ? ShieldAlert : ShieldCheck} title={`Marked ${STATUS_TEXT[effectiveStatus(mine)].toLowerCase()} today`}>
            {mine.checkInAt && `Checked in at ${new Date(mine.checkInAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}. `}
            {mine.verification === 'flagged' ? 'This check-in is waiting for the Admin to review.' : 'Recorded and visible to the Admin.'}
          </Notice>
        ) : off ? (
          <Notice tone="info" title="Weekly off">Today is a weekly day off. You can still check in if you are working.</Notice>
        ) : null}
        {!mine && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <p className="text-[13px] text-on-surface-variant">
              You must be at <strong className="text-on-surface">{showroom.name}</strong> to mark present. Your phone's location is checked against the showroom
              {showroom.attendanceCodeRequired ? ', and you need today\'s code sent by the Admin.' : '.'}
            </p>
            {showroom.attendanceCodeRequired && sent.released && sent.code && (
              <p className="text-[13px] text-on-surface-variant">
                Today's code: <strong className="font-mono text-[20px] tracking-[0.25em] text-on-surface">{sent.code}</strong>
              </p>
            )}
            {showroom.attendanceCodeRequired && (
              <Field label="Today's code" hint={sent.released ? 'The Admin has sent today\'s code — type it below' : 'Waiting for the Admin to send today\'s code'}>
                <input className={`${inputCls} font-mono tracking-[0.3em] max-w-[11rem]`} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
              </Field>
            )}
            <div>
              <Button type="submit" variant="primary" icon={MapPin} disabled={busy || !phase2Ready || (showroom.attendanceCodeRequired && code.length !== 6)}>
                {busy ? 'Checking location…' : 'Mark present'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
};

/* ------------------------------ Admin: showroom setup ------------------------------ */

const ShowroomSetupRow: React.FC<{ showroom: Showroom }> = ({ showroom }) => {
  const { saveShowroomLocation, showToast } = useApp();
  const [lat, setLat] = useState(showroom.latitude != null ? String(showroom.latitude) : '');
  const [lng, setLng] = useState(showroom.longitude != null ? String(showroom.longitude) : '');
  const [radius, setRadius] = useState(String(showroom.geofenceRadiusM ?? 150));
  const [codeRequired, setCodeRequired] = useState(showroom.attendanceCodeRequired ?? true);
  const [daily, setDaily] = useState<{ code: string | null; releasedAt: string | null }>({ code: null, releasedAt: null });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    getDailyCodeStatusDb(showroom.id).then(setDaily).catch(() => undefined);
  }, [showroom.id]);

  const sendCode = async () => {
    setSending(true);
    try {
      setDaily(await releaseDailyCodeDb(showroom.id));
      showToast(`Today's code was sent to ${showroom.name} staff.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not send the code.');
    } finally {
      setSending(false);
    }
  };

  const useHere = async () => {
    try {
      const fix = await getCurrentPosition();
      setLat(fix.latitude.toFixed(6));
      setLng(fix.longitude.toFixed(6));
      showToast(`Location captured (accuracy about ${Math.round(fix.accuracy)} m). Press Save.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not read your location.');
    }
  };
  const latN = Number(lat);
  const lngN = Number(lng);
  const radiusN = Number(radius);
  const valid = lat !== '' && lng !== '' && Number.isFinite(latN) && Number.isFinite(lngN) && Math.abs(latN) <= 90 && Math.abs(lngN) <= 180 && radiusN >= 30 && radiusN <= 2000;

  return (
    <div className="px-5 py-4 flex flex-col gap-3 border-b border-outline-variant last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-on-surface">{showroom.name}</span>
        <StatusBadge tone="neutral" dot={false}>{showroom.code}</StatusBadge>
        {showroom.latitude == null ? <StatusBadge tone="warning">Location not set</StatusBadge> : <StatusBadge tone="success">Location set</StatusBadge>}
        {showroom.attendanceCodeRequired && (
          <span className="ml-auto flex items-center gap-2 text-[12.5px] text-on-surface-variant">
            {daily.releasedAt ? (
              <>
                Today's code: <strong className="font-mono text-[16px] tracking-[0.2em] text-on-surface">{daily.code}</strong> · sent {new Date(daily.releasedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}
              </>
            ) : (
              <Button size="sm" variant="primary" disabled={sending} onClick={() => void sendCode()}>
                {sending ? 'Sending…' : "Send today's code to staff"}
              </Button>
            )}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <Field label="Latitude"><input className={inputCls} value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" /></Field>
        <Field label="Longitude"><input className={inputCls} value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" /></Field>
        <Field label="Allowed radius (m)"><input className={inputCls} value={radius} onChange={(e) => setRadius(e.target.value)} inputMode="numeric" /></Field>
        <label className="flex items-center gap-2 text-[13px] pb-2.5"><input type="checkbox" checked={codeRequired} onChange={(e) => setCodeRequired(e.target.checked)} /> Require showroom code</label>
      </div>
      <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={MapPin} onClick={() => void useHere()}>Use my location</Button>
          <Button size="sm" variant="primary" disabled={!valid} onClick={() => void saveShowroomLocation({ showroomId: showroom.id, latitude: latN, longitude: lngN, radiusM: radiusN, codeRequired })}>Save</Button>
      </div>
    </div>
  );
};

/* ------------------------------ Main view ------------------------------ */

export const AttendanceView: React.FC = () => {
  const { role, staff, showrooms, attendance, activeStaff, activeShowroom, settings, authUser, setAttendanceForStaff, reviewAttendance, phase2Ready } = useApp();
  const today = todayIsoDhaka();
  const months = useMemo(() => recentMonths(today), [today]);
  const [month, setMonth] = useState(months[0]);
  const [showroomFilter, setShowroomFilter] = useState('ALL');
  const [selectedStaff, setSelectedStaff] = useState<string>('');
  const [manual, setManual] = useState<{ staffId: string; status: AttendanceStatus; note: string } | null>(null);

  const isAdmin = role === 'admin';
  const people = useMemo(
    () => staff.filter((s) => s.appRole === 'staff' && s.status === 'Active' && (isAdmin ? showroomFilter === 'ALL' || s.showroomCode === showroomFilter : s.id === activeStaff.id)),
    [staff, isAdmin, showroomFilter, activeStaff.id]
  );
  const summaryRows = useMemo(() => people.map((p) => summarizeStaffMonth(p, attendance, month, today)), [people, attendance, month, today]);
  const todayRecords = useMemo(() => new Map(attendance.filter((a) => a.workDate === today).map((a) => [a.staffId, a])), [attendance, today]);
  const flagged = attendance.filter((a) => a.verification === 'flagged').sort((a, b) => b.workDate.localeCompare(a.workDate));
  const ctx = useMemo(() => ({ invoices: [], showrooms, settings }), [showrooms, settings]);
  const author = authUser?.name || activeStaff.name;

  const openSummaryPdf = (rows: AttendanceSummaryRow[]) => {
    const doc = buildAttendanceSummaryDocument(monthName(month), rows, ctx, author);
    openAdhocPreview({ doc, docKey: `attendance:${doc.number}`, kind: 'attendance_report', showroomCode: 'ALL' });
  };
  const openStaffPdf = (id: string) => {
    const member = staff.find((s) => s.id === id);
    if (!member) return;
    const summary = summarizeStaffMonth(member, attendance, month, today);
    const days = dayByDay(member, attendance, month, today);
    const doc = buildAttendanceStaffDocument(monthName(month), member, summary, days, ctx, author);
    openAdhocPreview({ doc, docKey: `attendance:${doc.number}`, kind: 'attendance_report', showroomCode: member.showroomCode });
  };

  const detailStaffId = isAdmin ? selectedStaff : activeStaff.id;
  const detailMember = staff.find((s) => s.id === detailStaffId);
  const detailDays = detailMember ? dayByDay(detailMember, attendance, month, today) : [];

  const totals = summaryRows.reduce((a, r) => ({ present: a.present + r.present, absent: a.absent + r.absent, leave: a.leave + r.leave }), { present: 0, absent: 0, leave: 0 });
  const presentToday = people.filter((p) => todayRecords.has(p.id) && effectiveStatus(todayRecords.get(p.id)) !== 'absent').length;

  return (
    <AppShell headerContent={<HeaderBar title="Attendance" subtitle={isAdmin ? 'Daily check-ins, review and monthly reports' : `${activeShowroom.name} (${activeShowroom.code})`} />}>
      <PageContainer>
        {!isAdmin && <MarkPresentCard today={today} mine={todayRecords.get(activeStaff.id)} showroom={activeShowroom} />}

        {isAdmin && (
          <StatGrid cols={4}>
            <StatCard label="Present today" value={`${presentToday} / ${people.length}`} icon={ShieldCheck} tone="success" hint={today} />
            <StatCard label="Awaiting review" value={flagged.length} icon={ShieldAlert} tone={flagged.length ? 'warning' : 'neutral'} hint="Flagged check-ins" />
            <StatCard label={`Present days · ${monthName(month)}`} value={totals.present} icon={CalendarCheck} tone="info" hint="All listed staff" />
            <StatCard label="Absent days" value={totals.absent} icon={CalendarCheck} tone="neutral" hint={`${totals.leave} leave`} />
          </StatGrid>
        )}

        {isAdmin && flagged.length > 0 && (
          <Card padded={false}>
            <CardHeader title="Check-ins to review" hint="Marked from an unusual place, device or time" icon={ShieldAlert} />
            <ul className="divide-y divide-outline-variant">
              {flagged.map((f) => (
                <li key={f.id} className="px-5 py-3 flex flex-wrap items-center gap-3 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-on-surface">{f.staffName} <span className="text-on-surface-variant font-normal">· {f.showroomCode} · {f.workDate}</span></p>
                    <p className="text-[12.5px] text-warning">{f.flagReason || 'Flagged'}{f.distanceM != null ? ` · ${Math.round(f.distanceM)} m from showroom` : ''}</p>
                  </div>
                  <Button size="sm" variant="soft" onClick={() => void reviewAttendance(f.id, 'approved', '')}>Approve</Button>
                  <Button size="sm" variant="danger" onClick={() => void reviewAttendance(f.id, 'rejected', '')}>Reject</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <SelectField wrapperClassName="w-full sm:w-52" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </SelectField>
          {isAdmin && (
            <SelectField wrapperClassName="w-full sm:w-52" aria-label="Showroom" value={showroomFilter} onChange={(e) => setShowroomFilter(e.target.value)}>
              <option value="ALL">All showrooms</option>
              {showrooms.map((s) => <option key={s.id} value={s.code}>{s.code} · {s.name}</option>)}
            </SelectField>
          )}
          {isAdmin && (
            <Button className="ml-auto" icon={FileDown} disabled={summaryRows.length === 0} onClick={() => openSummaryPdf(summaryRows)}>
              All staff report (PDF)
            </Button>
          )}
        </div>

        <TableCard>
          {summaryRows.length === 0 ? (
            <EmptyState icon={CalendarCheck} title="No staff to show" description="Active staff members appear here." />
          ) : (
            <Table>
              <THead>
                <Th>Staff</Th>
                {isAdmin && <Th>Today</Th>}
                <Th align="right">Working days</Th>
                <Th align="right">Present</Th>
                <Th align="right">Half</Th>
                <Th align="right">Leave</Th>
                <Th align="right">Absent</Th>
                <Th align="right">Actions</Th>
              </THead>
              <TBody>
                {summaryRows.map((r) => {
                  const t = todayRecords.get(r.staffId);
                  return (
                    <tr key={r.staffId} className={detailStaffId === r.staffId ? '!bg-primary-container/40' : ''}>
                      <Td>
                        <p className="font-semibold text-on-surface">{r.name}</p>
                        <p className="text-[12px] text-on-surface-variant">{r.showroomCode}{r.flagged ? ` · ${r.flagged} flagged` : ''}</p>
                      </Td>
                      {isAdmin && (
                        <Td nowrap>
                          <StatusBadge tone={t ? STATUS_TONE[effectiveStatus(t)] : isWeeklyOff(today) ? 'neutral' : 'error'}>
                            {t ? STATUS_TEXT[effectiveStatus(t)] : isWeeklyOff(today) ? 'Off' : 'Not yet'}
                          </StatusBadge>
                        </Td>
                      )}
                      <Td align="right" className="tabular-nums">{r.workingDays}</Td>
                      <Td align="right" className="tabular-nums text-success font-semibold">{r.present}</Td>
                      <Td align="right" className="tabular-nums">{r.halfDay}</Td>
                      <Td align="right" className="tabular-nums">{r.leave}</Td>
                      <Td align="right" className="tabular-nums text-error font-semibold">{r.absent}</Td>
                      <Td align="right" nowrap>
                        <div className="inline-flex gap-1.5">
                          {isAdmin && <Button size="sm" onClick={() => setSelectedStaff(r.staffId)}>Days</Button>}
                          {isAdmin && <Button size="sm" variant="soft" onClick={() => setManual({ staffId: r.staffId, status: 'present', note: '' })}>Set today</Button>}
                          <Button size="sm" icon={FileDown} onClick={() => openStaffPdf(r.staffId)}>PDF</Button>
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          )}
        </TableCard>

        {manual && isAdmin && (
          <Card>
            <CardHeader title={`Set attendance for ${staff.find((s) => s.id === manual.staffId)?.name || ''}`} hint={`Today · ${today}. Recorded as set by Admin.`} icon={CalendarCheck} />
            <div className="p-5 grid sm:grid-cols-3 gap-3 items-end">
              <Field label="Status">
                <SelectField value={manual.status} onChange={(e) => setManual({ ...manual, status: e.target.value as AttendanceStatus })}>
                  <option value="present">Present</option>
                  <option value="half_day">Half day</option>
                  <option value="leave">On leave</option>
                  <option value="absent">Absent</option>
                </SelectField>
              </Field>
              <Field label="Note (optional)"><input className={inputCls} value={manual.note} onChange={(e) => setManual({ ...manual, note: e.target.value })} /></Field>
              <div className="flex gap-2">
                <Button variant="primary" disabled={!phase2Ready} onClick={async () => { if (await setAttendanceForStaff(manual.staffId, today, manual.status, manual.note)) setManual(null); }}>Save</Button>
                <Button onClick={() => setManual(null)}>Cancel</Button>
              </div>
            </div>
          </Card>
        )}

        {detailMember && (
          <Card padded={false}>
            <CardHeader title={`${detailMember.name} · ${monthName(month)}`} hint="Day by day" icon={CalendarCheck} />
            <ul className="divide-y divide-outline-variant max-h-[420px] overflow-y-auto">
              {detailDays.map((d) => (
                <li key={d.date} className="px-5 py-2.5 flex items-center gap-3 text-[13px]">
                  <span className="w-24 tabular-nums text-on-surface-variant">{d.date.slice(5)} · {d.weekday.slice(0, 3)}</span>
                  <StatusBadge tone={d.tone as Tone}>{d.label}</StatusBadge>
                  <span className="text-[12.5px] text-on-surface-variant truncate">{d.detail}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {isAdmin && (
          <Card padded={false}>
            <CardHeader title="Showroom check-in setup" hint="Staff can only mark present inside the allowed radius, with the live showroom code" icon={MapPin} />
            <Notice tone="info" title="How this stops marking from home">
              Open this page at the showroom and press “Use my location” once per showroom, then Save. Each morning press “Send today's code to staff”. Staff then need to be within the radius, enter today's code that you send from here, and a second person using the same phone is flagged for your review.
            </Notice>
            {showrooms.filter((s) => s.status === 'Active').map((s) => <ShowroomSetupRow key={s.id} showroom={s} />)}
          </Card>
        )}
      </PageContainer>
    </AppShell>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Crosshair, ExternalLink, FileDown, MapPin, ShieldAlert, ShieldCheck, Store } from 'lucide-react';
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
import { getCurrentPosition, proposeShowroomLocationDb } from '../services/phase2Data';
import { AttendanceRecord, AttendanceStatus, Showroom } from '../types';
import { WEEKDAY_NAMES, dayByDay, effectiveStatus, isWeeklyOff, offDaysOn, parseCoordinatesInput, recentMonths, summarizeStaffMonth, todayIsoDhaka, validateShowroomLocationInput, weekdayOf } from '../utils/attendance';
import { AttendanceSummaryRow, buildAttendanceStaffDocument, buildAttendanceSummaryDocument } from '../utils/documents/builders';

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const STATUS_TONE: Record<string, Tone> = { present: 'success', half_day: 'warning', leave: 'info', absent: 'error' };
const STATUS_TEXT: Record<string, string> = { present: 'Present', half_day: 'Half day', leave: 'On leave', absent: 'Absent' };

/* ------------------------------ Staff: mark present ------------------------------ */

const MarkPresentCard: React.FC<{ today: string; mine?: AttendanceRecord; showroom: Showroom }> = ({ today, mine, showroom }) => {
  const { markMyAttendance, phase2Ready, refreshWorkspaceData, showToast } = useApp();
  const [busy, setBusy] = useState(false);
  const voteKey = `cfs-location-vote:${showroom.id}`;
  const [voted, setVoted] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(voteKey);
    } catch {
      return null;
    }
  });
  const { staff, activeStaff } = useApp();
  const myRules = staff.find((s) => s.id === activeStaff.id)?.weeklyOff;
  const off = isWeeklyOff(today, myRules);
  const myOffDays = offDaysOn(today, myRules).map((d) => WEEKDAY_NAMES[d]).join(', ') || 'None';
  const needsLocation = showroom.latitude == null;

  const submit = async () => {
    setBusy(true);
    await markMyAttendance('');
    setBusy(false);
  };

  const confirmLocation = async () => {
    setBusy(true);
    try {
      const fix = await getCurrentPosition();
      const r = await proposeShowroomLocationDb(fix.latitude, fix.longitude, fix.accuracy);
      if (r.status === 'waiting') {
        const msg = `${r.agreeing} of ${r.needed} staff have confirmed from inside the showroom.`;
        try {
          window.localStorage.setItem(voteKey, msg);
        } catch {
          /* ignore */
        }
        setVoted(msg);
        showToast('Your confirmation is saved.');
      } else {
        showToast('Showroom location confirmed. Attendance is ready.');
        await refreshWorkspaceData({ silent: true });
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not read your location.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Today" hint={`${WEEKDAY_NAMES[weekdayOf(today)]}, ${today}`} icon={CalendarCheck} />
      <div className="p-5 flex flex-col gap-4">
        <p className="text-[13px] text-on-surface">
          Your weekly off: <strong>{myOffDays}</strong>
        </p>
        {!phase2Ready && (
          <Notice tone="warning" title="Attendance is not set up yet">
            The latest database update has not been applied yet.
          </Notice>
        )}
        {mine ? (
          <Notice tone={mine.verification === 'flagged' ? 'warning' : 'success'} icon={mine.verification === 'flagged' ? ShieldAlert : ShieldCheck} title={`Marked ${STATUS_TEXT[effectiveStatus(mine)].toLowerCase()} today`}>
            {mine.checkInAt && `Checked in at ${new Date(mine.checkInAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}. `}
            {mine.verification === 'flagged' ? 'This check-in is marked for review.' : 'Recorded and visible to the Admin.'}
          </Notice>
        ) : needsLocation ? (
          <div className="flex flex-col gap-3">
            {voted && (
              <Notice tone="success" icon={ShieldCheck} title="Your confirmation is saved">
                {voted} Attendance switches on once another staff member, on their own phone, confirms from inside the showroom. Nothing more to do on your side.
              </Notice>
            )}
            <Notice tone="info" title="Showroom location setup required">
              The GPS location for {showroom.name} has not been set yet. Ask the Central Admin to set its Latitude &amp; Longitude in Attendance, or two staff members inside the showroom can confirm it below.
            </Notice>
            <div>
              <Button icon={MapPin} variant="primary" disabled={busy || !phase2Ready} onClick={() => void confirmLocation()}>
                {busy ? 'Checking location…' : voted ? 'Confirm again' : 'I am at the showroom — save its location'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {off && <Notice tone="info" title="Weekly off">Today is a weekly day off. You can still check in if you are working.</Notice>}
            <p className="text-[13px] text-on-surface-variant">
              Press the button while you are at <strong className="text-on-surface">{showroom.name}</strong>. Your phone's location is checked against the showroom (within {showroom.geofenceRadiusM ?? 150} m).
            </p>
            <div>
              <Button icon={MapPin} variant="primary" disabled={busy || !phase2Ready} onClick={() => void submit()}>
                {busy ? 'Checking location…' : 'Mark present'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

/* ------------------------------ Admin: branch GPS locations ------------------------------ */

const ShowroomLocationsCard: React.FC = () => {
  const { showrooms, saveShowroomLocation, resetShowroomLocation, phase2Ready, showToast } = useApp();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [radiusInput, setRadiusInput] = useState('150');
  const [savingLoc, setSavingLoc] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  const openEditor = (sr: Showroom) => {
    if (editingId === sr.id) {
      setEditingId(null);
      return;
    }
    setEditingId(sr.id);
    setLatInput(sr.latitude != null ? String(sr.latitude) : '');
    setLngInput(sr.longitude != null ? String(sr.longitude) : '');
    setRadiusInput(String(sr.geofenceRadiusM ?? 150));
  };

  const handleLatChange = (val: string) => {
    const parsed = parseCoordinatesInput(val);
    if (parsed && /[,/@]/.test(val)) {
      setLatInput(String(parsed.latitude));
      setLngInput(String(parsed.longitude));
      return;
    }
    setLatInput(val);
  };

  const fillFromCurrentGps = async () => {
    setLocatingGps(true);
    try {
      const fix = await getCurrentPosition();
      setLatInput(fix.latitude.toFixed(6));
      setLngInput(fix.longitude.toFixed(6));
      showToast(`Captured current GPS (±${Math.round(fix.accuracy)} m). Click Save location to apply.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not read GPS location.');
    } finally {
      setLocatingGps(false);
    }
  };

  const handleSave = async (sr: Showroom) => {
    const check = validateShowroomLocationInput(latInput, lngInput, radiusInput);
    if (!check.ok) {
      showToast(check.error);
      return;
    }
    setSavingLoc(true);
    const ok = await saveShowroomLocation({
      showroomId: sr.id,
      latitude: check.latitude,
      longitude: check.longitude,
      radiusM: check.radiusM,
      codeRequired: false,
    });
    setSavingLoc(false);
    if (ok) {
      setEditingId(null);
    }
  };

  return (
    <Card padded={false}>
      <CardHeader
        title="Showroom branch locations (Attendance geofence)"
        hint="Set Latitude & Longitude for each showroom so staff attendance checks within range (default 150 m)."
        icon={Store}
      />
      <ul className="divide-y divide-outline-variant">
        {showrooms.map((sr) => {
          const isSet = sr.latitude != null && sr.longitude != null;
          const isEditing = editingId === sr.id;
          return (
            <li key={sr.id} className="px-5 py-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[13.5px] text-on-surface">
                      {sr.code} · {sr.name}
                    </span>
                    <StatusBadge tone={isSet ? 'success' : 'warning'} dot={false}>
                      {isSet ? `GPS set · ${sr.geofenceRadiusM ?? 150} m` : 'Location not set'}
                    </StatusBadge>
                    {sr.status !== 'Active' && (
                      <StatusBadge tone="neutral" dot={false}>Inactive</StatusBadge>
                    )}
                  </div>
                  <p className="text-[12px] text-on-surface-variant mt-0.5 truncate">
                    {isSet
                      ? `Lat: ${sr.latitude!.toFixed(6)}, Lng: ${sr.longitude!.toFixed(6)} · ${sr.address}`
                      : `${sr.address} — Set Latitude & Longitude so staff can mark attendance here.`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isSet && (
                    <a
                      href={`https://www.google.com/maps?q=${sr.latitude},${sr.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-outline text-[12px] font-semibold text-primary hover:bg-primary-container"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Map
                    </a>
                  )}
                  <Button
                    size="sm"
                    variant={isSet ? 'ghost' : 'primary'}
                    icon={MapPin}
                    disabled={!phase2Ready}
                    onClick={() => openEditor(sr)}
                  >
                    {isEditing ? 'Close' : isSet ? 'Edit location' : 'Set location'}
                  </Button>
                </div>
              </div>

              {isEditing && (
                <div className="rounded-xl border border-outline bg-surface-container-low p-4 flex flex-col gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Latitude (or paste lat, lng / Maps URL)">
                      <input
                        type="text"
                        value={latInput}
                        onChange={(e) => handleLatChange(e.target.value)}
                        placeholder="e.g. 23.792500"
                        className={`${inputCls} font-mono text-[13px]`}
                      />
                    </Field>
                    <Field label="Longitude">
                      <input
                        type="text"
                        value={lngInput}
                        onChange={(e) => setLngInput(e.target.value)}
                        placeholder="e.g. 90.407800"
                        className={`${inputCls} font-mono text-[13px]`}
                      />
                    </Field>
                    <Field label="Allowed range (meters)">
                      <input
                        type="number"
                        min={30}
                        max={2000}
                        value={radiusInput}
                        onChange={(e) => setRadiusInput(e.target.value)}
                        placeholder="150"
                        className={`${inputCls} font-mono text-[13px]`}
                      />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      icon={Crosshair}
                      disabled={locatingGps || savingLoc}
                      onClick={() => void fillFromCurrentGps()}
                    >
                      {locatingGps ? 'Reading GPS…' : 'Use my current GPS'}
                    </Button>
                    <div className="flex flex-wrap items-center gap-2">
                      {isSet && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={savingLoc}
                          onClick={async () => {
                            setSavingLoc(true);
                            const ok = await resetShowroomLocation(sr.id);
                            setSavingLoc(false);
                            if (ok) setEditingId(null);
                          }}
                        >
                          Clear location
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={savingLoc}
                        onClick={() => void handleSave(sr)}
                      >
                        {savingLoc ? 'Saving…' : 'Save location'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
};

/* ------------------------------ Main view ------------------------------ */

export const AttendanceView: React.FC = () => {
  const { role, staff, showrooms, attendance, activeStaff, activeShowroom, settings, authUser, setAttendanceForStaff, setWeeklyOff, reviewAttendance, phase2Ready } = useApp();
  const today = todayIsoDhaka();
  const months = useMemo(() => recentMonths(today), [today]);
  const [month, setMonth] = useState(months[0]);
  const [showroomFilter, setShowroomFilter] = useState('ALL');
  const [selectedStaff, setSelectedStaff] = useState<string>('');
  const [manual, setManual] = useState<{ staffId: string; date: string; status: AttendanceStatus; note: string } | null>(null);
  const [listDate, setListDate] = useState(today);
  const [offEdit, setOffEdit] = useState<{ staffId: string; from: string; days: number[] } | null>(null);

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

        {isAdmin && <ShowroomLocationsCard />}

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

        {isAdmin && showroomFilter === 'ALL' && (
          <StatGrid cols={Math.min(5, Math.max(2, showrooms.filter((x) => x.status === 'Active').length)) as 2 | 3 | 4 | 5}>
            {showrooms.filter((x) => x.status === 'Active').map((x) => {
              const rows = summaryRows.filter((r) => r.showroomCode === x.code);
              const present = rows.reduce((a, r) => a + r.present + r.halfDay * 0.5, 0);
              const days = rows.reduce((a, r) => a + r.workingDays, 0);
              return (
                <StatCard key={x.id} label={x.name} value={days ? `${Math.round((present / days) * 100)}%` : '—'} icon={CalendarCheck} tone="info" hint={`${rows.length} staff · ${monthName(month)}`} />
              );
            })}
          </StatGrid>
        )}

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
                        <p className="text-[12px] text-on-surface-variant">Off: {offDaysOn(today, staff.find((s) => s.id === r.staffId)?.weeklyOff).map((d) => WEEKDAY_NAMES[d].slice(0, 3)).join(', ') || 'none'}</p>
                      </Td>
                      {isAdmin && (
                        <Td nowrap>
                          <StatusBadge tone={t ? STATUS_TONE[effectiveStatus(t)] : 'neutral'}>
                            {t ? STATUS_TEXT[effectiveStatus(t)] : isWeeklyOff(today, staff.find((s) => s.id === r.staffId)?.weeklyOff) ? 'Off' : 'Not yet'}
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
                          {isAdmin && <Button size="sm" variant="soft" onClick={() => setManual({ staffId: r.staffId, date: today, status: 'present', note: '' })}>Set today</Button>}
                          {isAdmin && <Button size="sm" onClick={() => setOffEdit({ staffId: r.staffId, from: today, days: [...offDaysOn(today, staff.find((s) => s.id === r.staffId)?.weeklyOff)] })}>Off days</Button>}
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
          <div ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          <Card>
            <CardHeader title={`Set attendance for ${staff.find((s) => s.id === manual.staffId)?.name || ''}`} hint="Recorded as set by Admin." icon={CalendarCheck} />
            <div className="p-5 grid sm:grid-cols-4 gap-3 items-end">
              <Field label="Date"><input type="date" className={inputCls} max={today} value={manual.date} onChange={(e) => setManual({ ...manual, date: e.target.value })} /></Field>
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
                <Button variant="primary" disabled={!phase2Ready || !manual.date} onClick={async () => { if (await setAttendanceForStaff(manual.staffId, manual.date, manual.status, manual.note)) setManual(null); }}>Save</Button>
                <Button onClick={() => setManual(null)}>Cancel</Button>
              </div>
            </div>
          </Card>
          </div>
        )}

        {offEdit && isAdmin && (
          <div ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
            <Card>
              <CardHeader title={`Weekly off days for ${staff.find((s) => s.id === offEdit.staffId)?.name || ''}`} hint="Dates before the start date keep their old off days." icon={CalendarCheck} />
              <div className="p-5 flex flex-col gap-3">
                <div className="flex flex-wrap gap-3">
                  {WEEKDAY_NAMES.map((name, d) => (
                    <label key={name} className="flex items-center gap-1.5 text-[13px]">
                      <input type="checkbox" checked={offEdit.days.includes(d)} onChange={(e) => setOffEdit({ ...offEdit, days: e.target.checked ? [...offEdit.days, d] : offEdit.days.filter((x) => x !== d) })} />
                      {name}
                    </label>
                  ))}
                </div>
                <Field label="Starts from"><input type="date" className={inputCls} value={offEdit.from} onChange={(e) => setOffEdit({ ...offEdit, from: e.target.value })} /></Field>
                <div className="flex gap-2">
                  <Button variant="primary" disabled={!offEdit.from || offEdit.days.length > 6} onClick={async () => { if (await setWeeklyOff(offEdit.staffId, offEdit.from, offEdit.days)) setOffEdit(null); }}>Save</Button>
                  <Button onClick={() => setOffEdit(null)}>Cancel</Button>
                </div>
              </div>
            </Card>
          </div>
        )}

        {isAdmin && (
          <Card padded={false}>
            <CardHeader title="Daily list by showroom" hint="Pick any date" icon={CalendarCheck} />
            <div className="px-5 py-3">
              <input type="date" aria-label="List date" className={inputCls} max={today} value={listDate} onChange={(e) => setListDate(e.target.value || today)} />
            </div>
            {showrooms.filter((x) => people.some((p) => p.showroomCode === x.code)).map((x) => (
              <div key={x.id}>
                <p className="px-5 py-2 bg-surface-container-low text-[12.5px] font-semibold text-on-surface">{x.code} · {x.name}</p>
                <ul className="divide-y divide-outline-variant">
                  {people.filter((p) => p.showroomCode === x.code).map((p) => {
                    const rec = attendance.find((a) => a.staffId === p.id && a.workDate === listDate);
                    const none = isWeeklyOff(listDate, p.weeklyOff) ? 'Weekly off' : p.createdAtIso && listDate < p.createdAtIso ? '—' : listDate === today ? 'Not yet' : 'Absent';
                    return (
                      <li key={p.id} className="px-5 py-2.5 flex items-center gap-3 text-[13px]">
                        <span className="flex-1 min-w-0 truncate">{p.name}</span>
                        <StatusBadge tone={rec ? STATUS_TONE[effectiveStatus(rec)] : none === 'Absent' ? 'error' : 'neutral'}>{rec ? STATUS_TEXT[effectiveStatus(rec)] : none}</StatusBadge>
                        <Button size="sm" variant="soft" onClick={() => setManual({ staffId: p.id, date: listDate, status: rec?.status ?? 'present', note: rec?.note ?? '' })}>Set</Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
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

      </PageContainer>
    </AppShell>
  );
};

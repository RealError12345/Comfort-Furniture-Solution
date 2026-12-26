import React, { useEffect, useState } from 'react';
import { CheckCircle2, FilePlus2, Mail, MapPin, Pencil, Phone, Plus, Store, Trash2, Users } from 'lucide-react';
import { TypedConfirmDialog } from '../components/TypedConfirmDialog';
import { AppShell } from '../components/AppShell';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT } from '../data/seedData';
import { isSale } from '../utils/analytics/engine';
import { parseCoordinatesInput, validateShowroomLocationInput } from '../utils/attendance';
import { Showroom } from '../types';
import {
  Avatar,
  Button,
  CodeChip,
  Drawer,
  EmptyState,
  Field,
  HeaderBar,
  inputCls,
  Modal,
  PageContainer,
  SearchInput,
  SegmentedTabs,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
} from '../components/ui';

export const ShowroomManagementView: React.FC = () => {
  const { showrooms, staff, invoices, startNewInvoice, saveShowroom, formatInvoiceNo, deleteShowroom, saveShowroomLocation, resetShowroomLocation, showToast } = useApp();
  const [confirmReset, setConfirmReset] = useState(false);
  const [editingLoc, setEditingLoc] = useState(false);
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locRadius, setLocRadius] = useState('150');
  const [savingLoc, setSavingLoc] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Showroom | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [nextSequence, setNextSequence] = useState<number>(1);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const activeCount = showrooms.filter((s) => s.status === 'Active').length;
  const inactiveCount = showrooms.length - activeCount;
  const totalAssignedStaff = staff.filter(
    (m) => m.status === 'Active' && m.appRole === 'staff'
  ).length;

  const filtered = showrooms.filter((sr) => {
    const q = search.toLowerCase().trim();
    const matchesSearch =
      !q || sr.name.toLowerCase().includes(q) || sr.code.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || sr.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const openModal = (sr?: Showroom) => {
    if (sr) {
      setEditingId(sr.id);
      setName(sr.name);
      setSubtitle(sr.subtitle);
      setCode(sr.code);
      setAddress(sr.address);
      setPhone(sr.phone);
      setEmail(sr.email);
      setStatus(sr.status);
      setNextSequence(sr.nextSequence);
    } else {
      setEditingId(undefined);
      setName('');
      setSubtitle('Regional Showroom');
      setCode('');
      setAddress('');
      setPhone('');
      setEmail('');
      setStatus('Active');
      setNextSequence(1);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await saveShowroom({
      id: editingId,
      name: name.trim(),
      subtitle: subtitle.trim() || 'Showroom Branch',
      code: code.trim().toUpperCase(),
      address: address.trim(),
      phone: phone.trim(),
      email: email.trim(),
      status,
      nextSequence,
      monthlyTarget: 2000000,
    });
    if (ok) {
      setModalOpen(false);
    }
  };

  const showroomStats = (sr: Showroom) => {
    const own = invoices.filter((inv) => inv.showroomCode === sr.code && isSale(inv));
    const sales = own.reduce((sum, inv) => sum + computeInvoiceTotals(inv).grandTotal, 0);
    const team = staff.filter((m) => m.showroomCode === sr.code && m.appRole === 'staff');
    return { count: own.length, sales, team };
  };
  const detailShowroom = detailId ? showrooms.find((s) => s.id === detailId) || null : null;

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Showrooms"
          subtitle="Branches, invoice series and status"
          actions={
            <Button variant="primary" icon={Plus} onClick={() => openModal()}>
              Add showroom
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={3}>
          <StatCard label="Total showrooms" value={showrooms.length} hint="Each has its own invoice series" icon={Store} />
          <StatCard
            label="Active"
            value={activeCount}
            hint={`${inactiveCount} inactive`}
            icon={CheckCircle2}
            tone="success"
          />
          <StatCard label="Showroom staff" value={totalAssignedStaff} hint="Active staff accounts" icon={Users} tone="gold" />
        </StatGrid>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            wrapperClassName="flex-1 min-w-[220px] max-w-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search showroom name or code"
            aria-label="Search showrooms"
          />
          <SegmentedTabs
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: 'All', count: showrooms.length },
              { value: 'Active', label: 'Active', count: activeCount },
              { value: 'Inactive', label: 'Inactive', count: inactiveCount },
            ]}
          />
          <Button className="ml-auto" icon={FilePlus2} onClick={() => startNewInvoice()}>
            Create invoice
          </Button>
        </div>

        {filtered.length === 0 ? (
          <div className="saas-card">
            <EmptyState icon={Store} title="No showrooms found" description="Adjust your search or status filter." />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((sr) => {
              const st = showroomStats(sr);
              const active = sr.status === 'Active';
              return (
                <article key={sr.id} className={`saas-card saas-card-float p-5 flex flex-col gap-4 ${active ? '' : 'opacity-80'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
                        <Store className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-on-surface leading-snug">{sr.name}</h3>
                        <p className="text-[12.5px] text-on-surface-variant">{sr.subtitle}</p>
                      </div>
                    </div>
                    <StatusBadge tone={active ? 'success' : 'neutral'}>{sr.status}</StatusBadge>
                  </div>

                  <div className="flex flex-col gap-1.5 text-[12.5px] text-on-surface-variant">
                    <p className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-subtle" />
                      <span>{sr.address}</span>
                    </p>
                    <p className="flex items-center gap-2 tabular-nums">
                      <Phone className="w-3.5 h-3.5 shrink-0 text-subtle" />
                      {sr.phone}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface-container-low border border-outline-variant p-3">
                    <div>
                      <p className="text-[11.5px] text-on-surface-variant">Code</p>
                      <p className="mt-0.5"><CodeChip>{sr.code}</CodeChip></p>
                    </div>
                    <div>
                      <p className="text-[11.5px] text-on-surface-variant">Staff</p>
                      <p className="text-[14px] font-semibold text-on-surface tabular-nums">{st.team.length}</p>
                    </div>
                    <div>
                      <p className="text-[11.5px] text-on-surface-variant">Invoices</p>
                      <p className="text-[14px] font-semibold text-on-surface tabular-nums">{st.count}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-auto pt-1">
                    <p className="font-mono text-[11.5px] text-on-surface-variant tabular-nums truncate">
                      Next {formatInvoiceNo(sr.code, sr.nextSequence)}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button size="sm" variant="ghost" onClick={() => { setConfirmReset(false); setEditingLoc(false); setDetailId(sr.id); }}>
                        Details
                      </Button>
                      <Button size="sm" icon={Pencil} onClick={() => openModal(sr)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete showroom ${sr.name}`} onClick={() => setDeleteTarget(sr)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </PageContainer>

      {detailShowroom && (
        <Drawer
          title={detailShowroom.name}
          description={detailShowroom.subtitle}
          onClose={() => { setConfirmReset(false); setDetailId(null); }}
          footer={
            <>
              <Button
                icon={Pencil}
                onClick={() => {
                  const sr = detailShowroom;
                  setDetailId(null);
                  openModal(sr);
                }}
              >
                Edit showroom
              </Button>
              <Button variant="primary" onClick={() => setDetailId(null)}>
                Close
              </Button>
            </>
          }
        >
          {(() => {
            const st = showroomStats(detailShowroom);
            return (
              <div className="flex flex-col gap-6">
                <div className="flex flex-wrap items-center gap-2">
                  <CodeChip>{detailShowroom.code}</CodeChip>
                  <StatusBadge tone={detailShowroom.status === 'Active' ? 'success' : 'neutral'}>{detailShowroom.status}</StatusBadge>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
                    <p className="text-[12px] text-on-surface-variant">Invoices</p>
                    <p className="text-[20px] font-semibold tabular-nums mt-1">{st.count}</p>
                  </div>
                  <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
                    <p className="text-[12px] text-on-surface-variant">Total invoiced</p>
                    <p className="text-[20px] font-semibold tabular-nums mt-1">{formatBDT(st.sales, 0)}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-3 text-[13px]">
                  <p className="flex items-start gap-2.5"><MapPin className="w-4 h-4 mt-0.5 text-subtle shrink-0" />{detailShowroom.address}</p>
                  <p className="flex items-center gap-2.5 tabular-nums"><Phone className="w-4 h-4 text-subtle shrink-0" />{detailShowroom.phone}</p>
                  <p className="flex items-center gap-2.5 break-all"><Mail className="w-4 h-4 text-subtle shrink-0" />{detailShowroom.email}</p>
                </div>
                <div className="rounded-xl border border-outline-variant p-4 flex flex-col gap-2.5">
                  <p className="text-[13px] font-semibold text-on-surface">Attendance location</p>
                  {detailShowroom.latitude != null && detailShowroom.longitude != null ? (
                    <>
                      <p className="text-[12.5px] text-on-surface-variant">
                        Lat: <span className="font-mono">{detailShowroom.latitude.toFixed(6)}</span>, Lng:{' '}
                        <span className="font-mono">{detailShowroom.longitude.toFixed(6)}</span> · Allowed distance{' '}
                        {detailShowroom.geofenceRadiusM ?? 150} m.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <a
                          className="inline-flex items-center h-8 px-3 rounded-lg border border-outline text-[12.5px] font-semibold text-primary hover:bg-primary-container"
                          href={`https://www.google.com/maps?q=${detailShowroom.latitude},${detailShowroom.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View on map
                        </a>
                        <Button
                          size="sm"
                          onClick={() => {
                            setLocLat(String(detailShowroom.latitude ?? ''));
                            setLocLng(String(detailShowroom.longitude ?? ''));
                            setLocRadius(String(detailShowroom.geofenceRadiusM ?? 150));
                            setEditingLoc((v) => !v);
                          }}
                        >
                          {editingLoc ? 'Close editor' : 'Edit GPS'}
                        </Button>
                        {confirmReset ? (
                          <>
                            <Button size="sm" variant="danger" onClick={async () => { await resetShowroomLocation(detailShowroom.id); setConfirmReset(false); }}>
                              Yes, reset it
                            </Button>
                            <Button size="sm" onClick={() => setConfirmReset(false)}>Cancel</Button>
                          </>
                        ) : (
                          <Button size="sm" onClick={() => setConfirmReset(true)}>Reset location</Button>
                        )}
                      </div>
                      {confirmReset && <p className="text-[12px] text-warning">Staff cannot mark attendance until location is set again.</p>}
                    </>
                  ) : (
                    <>
                      <p className="text-[12.5px] text-on-surface-variant">
                        Not saved yet. Set Latitude &amp; Longitude below (or in Attendance) so staff can check in within {detailShowroom.geofenceRadiusM ?? 150} m.
                      </p>
                      <div>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            setLocLat('');
                            setLocLng('');
                            setLocRadius(String(detailShowroom.geofenceRadiusM ?? 150));
                            setEditingLoc((v) => !v);
                          }}
                        >
                          {editingLoc ? 'Close editor' : 'Set GPS coordinates'}
                        </Button>
                      </div>
                    </>
                  )}
                  {editingLoc && (
                    <div className="mt-2 pt-3 border-t border-outline-variant flex flex-col gap-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <Field label="Latitude">
                          <input
                            type="text"
                            value={locLat}
                            onChange={(e) => {
                              const parsed = parseCoordinatesInput(e.target.value);
                              if (parsed && /[,/@]/.test(e.target.value)) {
                                setLocLat(String(parsed.latitude));
                                setLocLng(String(parsed.longitude));
                              } else {
                                setLocLat(e.target.value);
                              }
                            }}
                            placeholder="23.7925"
                            className={`${inputCls} font-mono text-[12.5px]`}
                          />
                        </Field>
                        <Field label="Longitude">
                          <input
                            type="text"
                            value={locLng}
                            onChange={(e) => setLocLng(e.target.value)}
                            placeholder="90.4078"
                            className={`${inputCls} font-mono text-[12.5px]`}
                          />
                        </Field>
                        <Field label="Range (m)">
                          <input
                            type="number"
                            min={30}
                            max={2000}
                            value={locRadius}
                            onChange={(e) => setLocRadius(e.target.value)}
                            placeholder="150"
                            className={`${inputCls} font-mono text-[12.5px]`}
                          />
                        </Field>
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => setEditingLoc(false)}>Cancel</Button>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={savingLoc}
                          onClick={async () => {
                            const check = validateShowroomLocationInput(locLat, locLng, locRadius);
                            if (!check.ok) {
                              showToast(check.error);
                              return;
                            }
                            setSavingLoc(true);
                            const ok = await saveShowroomLocation({
                              showroomId: detailShowroom.id,
                              latitude: check.latitude,
                              longitude: check.longitude,
                              radiusM: check.radiusM,
                              codeRequired: false,
                            });
                            setSavingLoc(false);
                            if (ok) setEditingLoc(false);
                          }}
                        >
                          {savingLoc ? 'Saving…' : 'Save GPS'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-[12.5px] font-semibold text-on-surface mb-1">Next invoice number</p>
                  <p className="font-mono text-[13px] text-on-surface-variant tabular-nums">
                    {formatInvoiceNo(detailShowroom.code, detailShowroom.nextSequence)}
                  </p>
                </div>
                <div>
                  <p className="text-[12.5px] font-semibold text-on-surface mb-2">Team ({st.team.length})</p>
                  {st.team.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant">No staff assigned to this showroom.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-outline-variant rounded-xl border border-outline-variant">
                      {st.team.map((m) => (
                        <li key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                          <Avatar initials={m.initials} size="sm" muted={m.status !== 'Active'} />
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium text-on-surface">{m.name}</p>
                            <p className="text-[12px] text-on-surface-variant">{m.roleTitle}</p>
                          </div>
                          <StatusBadge tone={m.status === 'Active' ? 'success' : 'neutral'}>{m.status}</StatusBadge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })()}
        </Drawer>
      )}

      {modalOpen && (
        <Modal
          size="md"
          icon={Store}
          title={editingId ? 'Edit showroom' : 'Add showroom'}
          description={editingId ? 'Update details for this branch.' : 'Create a branch with its own invoice series.'}
          ariaLabel={editingId ? 'Edit Showroom' : 'Add Showroom'}
          onClose={() => setModalOpen(false)}
          footer={
            <>
              <Button onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button variant="primary" type="submit" form="showroom-form">
                Save showroom
              </Button>
            </>
          }
        >
          <form id="showroom-form" onSubmit={handleSave} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Showroom name" required className="sm:col-span-2">
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dhaka Uttara Sector 11" className={inputCls} />
              </Field>
              <Field label="Unique code" required>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="UTR"
                  className={`${inputCls} font-mono uppercase text-primary`}
                />
              </Field>
            </div>
            <div className="rounded-xl bg-primary-container border border-primary-border px-3.5 py-2.5 text-[12.5px] text-on-primary-container">
              Invoice numbers will look like <span className="font-mono font-semibold">CFS-{code.trim() || 'XXX'}-000001</span>
            </div>
            <Field label="Address" required>
              <input type="text" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, area, city and postal code" className={inputCls} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Phone" required>
                <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+880 2-..." className={`${inputCls} font-mono`} />
              </Field>
              <Field label="Contact email" required>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="showroom@comfortfurniture.com.bd" className={inputCls} />
              </Field>
            </div>
            <Field label="Status">
              <SelectField value={status} onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}>
                <option value="Active">Active — available for invoicing and staff assignment</option>
                <option value="Inactive">Inactive — closed or archived</option>
              </SelectField>
            </Field>
          </form>
        </Modal>
      )}
      {deleteTarget && (() => {
        const staffCount = staff.filter((m) => m.showroomCode === deleteTarget.code).length;
        const invoiceCount = invoices.filter((i) => i.showroomCode === deleteTarget.code).length;
        if (staffCount > 0 || invoiceCount > 0) {
          return (
            <Modal
              size="sm"
              title={`${deleteTarget.name} can't be deleted yet`}
              onClose={() => setDeleteTarget(null)}
              footer={
                <>
                  <Button onClick={() => setDeleteTarget(null)}>Close</Button>
                  {deleteTarget.status === 'Active' && (
                    <Button
                      variant="primary"
                      onClick={async () => {
                        const sr = deleteTarget;
                        setDeleteTarget(null);
                        await saveShowroom({ ...sr, status: 'Inactive' });
                      }}
                    >
                      Set to Inactive instead
                    </Button>
                  )}
                </>
              }
            >
              <div className="flex flex-col gap-2 text-[13.5px] leading-relaxed text-on-surface-variant">
                {staffCount > 0 && (
                  <p>
                    <strong className="text-on-surface">{staffCount} staff account{staffCount === 1 ? '' : 's'}</strong> still belong to this showroom. Delete or move them first.
                  </p>
                )}
                {invoiceCount > 0 && (
                  <p>
                    It has <strong className="text-on-surface">{invoiceCount} invoice{invoiceCount === 1 ? '' : 's'}</strong>, with their payments and warranties. Those records must be kept for your accounts, so the showroom can only be set to Inactive.
                  </p>
                )}
              </div>
            </Modal>
          );
        }
        return (
          <TypedConfirmDialog
            title={`Delete ${deleteTarget.name}?`}
            expected={deleteTarget.code}
            confirmLabel="Delete showroom"
            busy={deleting}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={async () => {
              setDeleting(true);
              const ok = await deleteShowroom(deleteTarget.id);
              setDeleting(false);
              if (ok) setDeleteTarget(null);
            }}
          >
            <p>
              This permanently deletes the empty showroom <strong className="text-on-surface">{deleteTarget.name}</strong> ({deleteTarget.code}). It has no staff and no invoices. The deletion is recorded in Activity History.
            </p>
          </TypedConfirmDialog>
        );
      })()}
    </AppShell>
  );
};

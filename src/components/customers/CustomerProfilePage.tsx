import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Download,
  Eye,
  FilePlus2,
  FileText,
  History,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Printer,
  Share2,
  ShieldCheck,
  StickyNote,
  Truck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../AppShell';
import { openDocumentPreview } from '../documents/documentStore';
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  CodeChip,
  EmptyState,
  Field,
  HeaderBar,
  IconButton,
  Modal,
  Notice,
  PageContainer,
  Pagination,
  SearchInput,
  SegmentedTabs,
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
  inputCls,
  textareaCls,
} from '../ui';
import { useApp } from '../../context/AppContext';
import { formatBDT, formatNumber, formatShortDate } from '../../data/seedData';
import { Customer } from '../../types';
import { toIsoDay } from '../../utils/analytics/engine';
import { listDocumentRecords } from '../../utils/documents/builders';
import { downloadDocumentPdf } from '../../utils/documents/actions';
import { DOCUMENT_KIND_LABEL } from '../../utils/documents/model';
import { findDuplicateCustomersByPhone, normalizeBangladeshiPhone } from '../../utils/phone';
import { computeWarrantyCoverage } from '../../utils/warranty';
import {
  TimelineKind,
  applyScope,
  buildPaymentRows,
  buildPurchaseRows,
  buildTimeline,
  computeFinancials,
  computeInsights,
  linkedInvoices,
} from '../../utils/customers/profile';

type Tab = 'overview' | 'orders' | 'payments' | 'documents' | 'activity';
const PAGE = 8;
const day = (d: string) => toIsoDay(d);

const TIMELINE_ICON: Record<TimelineKind, React.ComponentType<{ className?: string }>> = {
  registered: UserPlus,
  profile: Pencil,
  invoice: FileText,
  revision: History,
  payment: Wallet,
  delivery: Truck,
  warranty: ShieldCheck,
  document: Share2,
  void: Ban,
};

/* ---------- Edit modal ---------- */
const EditCustomerModal: React.FC<{ customer: Customer; onClose: () => void }> = ({ customer, onClose }) => {
  const { role, updateCustomer } = useApp();
  const identityLocked = role !== 'admin';
  const [form, setForm] = useState({
    name: customer.name,
    phone: customer.phone,
    address: customer.address,
    email: customer.email || '',
    notes: customer.notes || '',
  });
  const [error, setError] = useState('');
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (confirmSharedPhone = false) => {
    if (saving) return;
    setSaving(true);
    const result = await updateCustomer(customer.id, form, { confirmSharedPhone });
    setSaving(false);
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.error || 'The profile could not be saved.');
    setNeedsConfirm(!!result.error?.startsWith('Another customer already uses'));
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setError('');
    setNeedsConfirm(false);
  };

  return (
    <Modal
      size="md"
      icon={Pencil}
      title="Edit customer"
      description="Changes apply to the shared directory. Past invoices keep the details they were issued with."
      onClose={onClose}
      escape
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>Cancel</Button>
          {needsConfirm ? (
            <Button variant="primary" disabled={saving} onClick={() => void submit(true)}>
              {saving ? 'Saving...' : 'Keep both profiles'}
            </Button>
          ) : (
            <Button variant="primary" disabled={saving} onClick={() => void submit(false)}>
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {identityLocked && <Notice tone="info">Only Central Admin can change a customer&apos;s name or mobile number. You can update the address, email and notes.</Notice>}
        {error && <Notice tone={needsConfirm ? 'warning' : 'error'}>{error}</Notice>}
        <Field label="Full name" required>
          <input className={inputCls} value={form.name} onChange={set('name')} disabled={identityLocked} />
        </Field>
        <Field label="Mobile number" required hint="Bangladeshi mobile, e.g. 01712 345678">
          <input className={inputCls} value={form.phone} onChange={set('phone')} disabled={identityLocked} inputMode="tel" />
        </Field>
        <Field label="Address">
          <textarea className={textareaCls} rows={2} value={form.address} onChange={set('address')} />
        </Field>
        <Field label="Email">
          <input className={inputCls} type="email" value={form.email} onChange={set('email')} placeholder="Optional" />
        </Field>
        <Field label="Notes" hint="Internal notes about this customer (visible to staff).">
          <textarea className={textareaCls} rows={3} value={form.notes} onChange={set('notes')} />
        </Field>
      </div>
    </Modal>
  );
};

/* ---------- Page ---------- */
export const CustomerProfilePage: React.FC<{ customer: Customer; onBack: () => void }> = ({ customer, onBack }) => {
  const {
    invoices,
    customers,
    warranties,
    activities,
    showrooms,
    settings,
    role,
    activeShowroom,
    openInvoiceDetail,
    openCustomerProfile,
    openWarrantyClaim,
    startNewInvoice,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // orders filters
  const [oQuery, setOQuery] = useState('');
  const [oStatus, setOStatus] = useState('ALL');
  const [oDelivery, setODelivery] = useState('ALL');
  const [oFrom, setOFrom] = useState('');
  const [oTo, setOTo] = useState('');
  const [oPage, setOPage] = useState(1);
  const [pPage, setPPage] = useState(1);
  const [dPage, setDPage] = useState(1);
  const [aPage, setAPage] = useState(1);

  useEffect(() => setOPage(1), [oQuery, oStatus, oDelivery, oFrom, oTo]);

  const { visible, hidden } = useMemo(
    () => applyScope(linkedInvoices(customer, invoices, customers), { role, showroomCode: activeShowroom.code }),
    [customer, invoices, customers, role, activeShowroom.code]
  );
  const financials = useMemo(() => computeFinancials(visible), [visible]);
  const insights = useMemo(() => computeInsights(visible), [visible]);
  const purchaseRows = useMemo(() => buildPurchaseRows(visible), [visible]);
  const paymentRows = useMemo(() => buildPaymentRows(visible), [visible]);
  const docRecords = useMemo(() => listDocumentRecords(visible).sort((a, b) => day(b.date).localeCompare(day(a.date))), [visible]);
  const timeline = useMemo(() => {
    const myWarranties = warranties.filter((w) => visible.some((i) => i.invoiceNo === w.invoiceNo));
    return buildTimeline(customer, visible, myWarranties, activities);
  }, [customer, visible, warranties, activities]);
  const customerWarranties = useMemo(
    () => warranties.filter((w) => visible.some((i) => i.invoiceNo === w.invoiceNo)),
    [warranties, visible]
  );
  const sharedProfiles = useMemo(() => findDuplicateCustomersByPhone(customers, customer.phone, customer.id), [customers, customer]);
  const firstPurchase = useMemo(() => visible.map((i) => day(i.invoiceDate)).filter(Boolean).sort()[0] || '', [visible]);

  const filteredOrders = useMemo(() => {
    const q = oQuery.trim().toLowerCase();
    return purchaseRows.filter((r) => {
      if (oStatus === 'Draft' || oStatus === 'Voided' ? r.orderStatus !== oStatus : oStatus !== 'ALL' && r.paymentStatus !== oStatus) return false;
      if (oDelivery !== 'ALL' && r.deliveryStatus !== oDelivery) return false;
      const d = day(r.date);
      if (oFrom && d < oFrom) return false;
      if (oTo && d > oTo) return false;
      if (!q) return true;
      return r.invoiceNo.toLowerCase().includes(q) || r.products.some((p) => p.title.toLowerCase().includes(q));
    });
  }, [purchaseRows, oQuery, oStatus, oDelivery, oFrom, oTo]);

  const phone = normalizeBangladeshiPhone(customer.phone);
  const intl = phone ? `+88${phone}` : '';
  const ctx = { invoices: visible, showrooms, settings };

  const payTone = (s: string | null) => (s === 'Paid' ? 'success' : s === 'Partially Paid' ? 'warning' : s === 'Due' ? 'error' : 'neutral');
  const slice = <T,>(rows: T[], page: number) => rows.slice((Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE))) - 1) * PAGE, Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE))) * PAGE);

  const quickDownload = async (key: string, ref: Parameters<typeof downloadDocumentPdf>[0]) => {
    setBusyKey(key);
    const r = await downloadDocumentPdf(ref, ctx);
    setBusyKey(null);
    if (r === 'unavailable') showToast('This document can no longer be produced from the current records.');
    if (r === 'error') showToast('The PDF could not be generated. Please try again.');
  };

  const initials = customer.name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || '?';

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title={customer.name}
          subtitle={`Customer ${customer.id} · ${insights.relationship}`}
          actions={
            <>
              <Button icon={ArrowLeft} onClick={onBack}>
                All customers
              </Button>
              <Button variant="primary" icon={FilePlus2} onClick={() => startNewInvoice(undefined, customer)}>
                New invoice
              </Button>
            </>
          }
        />
      }
    >
      <PageContainer>
        {/* Identity + contact */}
        <Card floating className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <Avatar initials={initials} size="lg" />
              <div className="min-w-0 flex flex-col gap-1.5 text-[13px] text-on-surface-variant">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[17px] font-semibold text-on-surface">{customer.name}</h2>
                  <StatusBadge tone={insights.relationship === 'Returning customer' ? 'success' : insights.relationship === 'New customer' ? 'info' : 'neutral'}>{insights.relationship}</StatusBadge>
                  {financials.outstanding > 0 && <StatusBadge tone="warning">Owes {formatBDT(financials.outstanding, 0)}</StatusBadge>}
                </div>
                <p className="flex items-center gap-2 text-on-surface font-mono font-semibold tabular-nums">
                  <Phone className="w-4 h-4 text-primary" aria-hidden="true" />
                  {customer.phone}
                </p>
                {customer.email && (
                  <p className="flex items-center gap-2 break-all">
                    <Mail className="w-4 h-4 text-subtle" aria-hidden="true" />
                    {customer.email}
                  </p>
                )}
                <p className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-subtle shrink-0 mt-0.5" aria-hidden="true" />
                  {customer.address || 'No address recorded'}
                </p>
                <p className="text-[12px]">
                  <span className="font-mono">{customer.id}</span>
                  {' · '}
                  {customer.createdAt ? <>Profile created {formatShortDate(customer.createdAt)}{customer.createdBy ? ` by ${customer.createdBy}` : ''}</> : <>Registration date not recorded{firstPurchase ? ` · first purchase ${formatShortDate(firstPurchase)}` : ''}</>}
                </p>
              </div>
            </div>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
          </div>

          {customer.notes && (
            <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5 flex gap-2.5 text-[13px]">
              <StickyNote className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <p className="whitespace-pre-wrap text-on-surface">{customer.notes}</p>
            </div>
          )}

          {intl && (
            <div className="flex flex-wrap items-center gap-2">
              <a className="inline-flex" href={`tel:${intl}`}>
                <Button size="sm" icon={Phone} tabIndex={-1}>
                  Call
                </Button>
              </a>
              <a className="inline-flex" href={`https://wa.me/88${phone}`} target="_blank" rel="noopener noreferrer">
                <Button size="sm" icon={MessageCircle} tabIndex={-1}>
                  WhatsApp
                </Button>
              </a>
              <a className="inline-flex" href={`sms:${intl}`}>
                <Button size="sm" icon={MessageSquare} tabIndex={-1}>
                  SMS
                </Button>
              </a>
              {customer.email && (
                <a className="inline-flex" href={`mailto:${customer.email}`}>
                  <Button size="sm" icon={Mail} tabIndex={-1}>
                    Email
                  </Button>
                </a>
              )}
              <span className="text-[12px] text-on-surface-variant">Opens your device&apos;s apps. Conversations held outside this app are not visible here.</span>
            </div>
          )}
        </Card>

        {sharedProfiles.length > 0 && (
          <Notice tone="warning" title="Shared or family mobile number">
            Also used by:{' '}
            {sharedProfiles.map((p, i) => (
              <React.Fragment key={p.id}>
                {i > 0 && ', '}
                <button type="button" className="font-semibold underline" onClick={() => openCustomerProfile(p.id)}>
                  {p.name}
                </button>
              </React.Fragment>
            ))}
            .
          </Notice>
        )}
        {hidden > 0 && (
          <Notice tone="info">
            {hidden} invoice{hidden === 1 ? '' : 's'} from other showrooms {hidden === 1 ? 'is' : 'are'} not shown. Staff see activity for their own showroom ({activeShowroom.code}) only.
          </Notice>
        )}

        {/* Financial overview */}
        <StatGrid cols={4}>
          <StatCard label="Total purchase value" value={formatBDT(financials.purchaseValue, 0)} icon={FileText} tone="gold" hint={`${financials.salesCount} finalized invoice${financials.salesCount === 1 ? '' : 's'}`} />
          <StatCard label="Total paid" value={formatBDT(financials.paid, 0)} icon={Wallet} tone="success" hint="Money actually received" />
          <StatCard
            label="Outstanding balance"
            value={formatBDT(financials.outstanding, 0)}
            icon={Wallet}
            tone={financials.outstanding > 0 ? 'warning' : 'success'}
            hint={financials.outstanding > 0 ? 'Still owed on finalized invoices' : 'Nothing owed'}
          />
          <StatCard label="Invoices to collect" value={financials.unpaidInvoices + financials.partialInvoices} icon={FileText} tone="info" hint={`${financials.unpaidInvoices} unpaid · ${financials.partialInvoices} partly paid`} />
        </StatGrid>
        {(financials.draftCount > 0 || financials.voidedCount > 0) && (
          <p className="text-[12.5px] text-on-surface-variant -mt-3">
            Not counted above: {financials.draftCount} draft/quotation{financials.draftCount === 1 ? '' : 's'} and {financials.voidedCount} voided invoice{financials.voidedCount === 1 ? '' : 's'}. Refunds are not recorded as separate transactions in this system.
          </p>
        )}

        <SegmentedTabs
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'orders', label: `Orders (${purchaseRows.length})` },
            { value: 'payments', label: `Payments (${paymentRows.length})` },
            { value: 'documents', label: `Documents (${docRecords.length})` },
            { value: 'activity', label: 'Activity' },
          ]}
        />

        {tab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card padded={false}>
              <CardHeader title="Customer insights" hint="Calculated from finalized, non-voided invoices" />
              <dl className="p-5 grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
                <div>
                  <dt className="text-on-surface-variant text-[12px]">Customer type</dt>
                  <dd className="font-semibold text-on-surface mt-0.5">{insights.relationship}</dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant text-[12px]">Total purchases</dt>
                  <dd className="font-semibold text-on-surface mt-0.5 tabular-nums">{insights.salesCount}</dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant text-[12px]">Average purchase value</dt>
                  <dd className="font-semibold text-on-surface mt-0.5 tabular-nums">{insights.salesCount ? formatBDT(insights.averagePurchase, 0) : '—'}</dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant text-[12px]">Last purchase</dt>
                  <dd className="font-semibold text-on-surface mt-0.5">{insights.lastPurchaseDate ? formatShortDate(insights.lastPurchaseDate) : '—'}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-on-surface-variant text-[12px] mb-1.5">Most purchased products</dt>
                  <dd>
                    {insights.topProducts.length === 0 ? (
                      <span className="text-on-surface-variant">No purchases yet.</span>
                    ) : (
                      <ul className="flex flex-col gap-1.5">
                        {insights.topProducts.map((p) => (
                          <li key={p.title} className="flex items-center justify-between gap-3">
                            <span className="truncate">{p.title}</span>
                            <span className="tabular-nums text-on-surface-variant shrink-0">{p.qty} unit{p.qty === 1 ? '' : 's'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card padded={false}>
              <CardHeader title="Recent payments" hint="Latest receipts" actions={<Button size="sm" variant="ghost" onClick={() => setTab('payments')}>View all</Button>} />
              <div className="p-5">
                {paymentRows.length === 0 ? (
                  <p className="text-[13px] text-on-surface-variant">No payments recorded yet.</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {paymentRows.slice(0, 5).map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 text-[13px]">
                        <div className="min-w-0">
                          <p className="font-mono font-semibold text-primary">{p.receiptNo}</p>
                          <p className="text-[12px] text-on-surface-variant truncate">
                            {formatShortDate(day(p.date))} · {p.method} · {p.invoiceNo}
                            {p.invoiceVoided ? ' (voided)' : ''}
                          </p>
                        </div>
                        <span className="font-mono font-semibold tabular-nums shrink-0">{formatBDT(p.amount, 0)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            <Card padded={false} className="lg:col-span-2">
              <CardHeader title={`Warranty records (${customerWarranties.length})`} icon={ShieldCheck} />
              <div className="p-5">
                {customerWarranties.length === 0 ? (
                  <p className="text-[13px] text-on-surface-variant">No warranty records linked yet.</p>
                ) : (
                  <ul className="flex flex-col gap-2.5">
                    {customerWarranties.map((w) => {
                      const cov = computeWarrantyCoverage(w.deliveryDate, w.durationMonths);
                      return (
                        <li key={w.id} className="rounded-xl border border-outline-variant p-4 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[12px] font-semibold text-on-surface-variant">{w.id}</span>
                              <StatusBadge tone={cov.status === 'Active' ? 'success' : cov.status === 'Expired' ? 'error' : 'neutral'}>{cov.statusLabel}</StatusBadge>
                              {w.hasComplaint && <StatusBadge tone="warning">{w.status}</StatusBadge>}
                            </div>
                            <p className="text-[13px] font-semibold text-on-surface mt-1">{w.productName}</p>
                            <p className="text-[12px] text-on-surface-variant">
                              {w.durationLabel} · {w.deliveryDate && cov.expiryIso ? `Delivered ${formatShortDate(w.deliveryDate)} · Expires ${formatShortDate(cov.expiryIso)}` : 'Not started'}
                            </p>
                          </div>
                          <Button size="sm" onClick={() => openWarrantyClaim(w.id)}>
                            {w.hasComplaint ? 'Manage' : 'View'}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Card>
          </div>
        )}

        {tab === 'orders' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput wrapperClassName="w-full sm:w-64" placeholder="Search invoice or product…" aria-label="Search orders" value={oQuery} onChange={(e) => setOQuery(e.target.value)} />
              <SelectField wrapperClassName="w-full sm:w-44" aria-label="Payment or order status" value={oStatus} onChange={(e) => setOStatus(e.target.value)}>
                <option value="ALL">All payment status</option>
                <option value="Paid">Paid</option>
                <option value="Partially Paid">Partially paid</option>
                <option value="Due">Unpaid</option>
                <option value="Draft">Draft / quotation</option>
                <option value="Voided">Voided</option>
              </SelectField>
              <SelectField wrapperClassName="w-full sm:w-44" aria-label="Delivery status" value={oDelivery} onChange={(e) => setODelivery(e.target.value)}>
                <option value="ALL">All delivery status</option>
                {['Delivered', 'Scheduled', 'Pending', 'Overdue'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectField>
              <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                From
                <input type="date" aria-label="Orders from date" className={`${inputCls} w-[10.5rem]`} value={oFrom} max={oTo || undefined} onChange={(e) => setOFrom(e.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                To
                <input type="date" aria-label="Orders to date" className={`${inputCls} w-[10.5rem]`} value={oTo} min={oFrom || undefined} onChange={(e) => setOTo(e.target.value)} />
              </label>
            </div>
            <TableCard footer={<Pagination page={Math.min(oPage, Math.max(1, Math.ceil(filteredOrders.length / PAGE)))} pageSize={PAGE} total={filteredOrders.length} onPage={setOPage} noun="orders" />}>
              {filteredOrders.length === 0 ? (
                <EmptyState icon={FileText} title={purchaseRows.length === 0 ? 'No orders yet' : 'No orders match your filters'} description={purchaseRows.length === 0 ? 'Invoices created for this customer will appear here.' : 'Try a different search, status or date range.'} />
              ) : (
                <Table>
                  <THead>
                    <Th>Invoice</Th>
                    <Th>Date</Th>
                    <Th>Products</Th>
                    <Th align="right">Total</Th>
                    <Th>Payment</Th>
                    <Th>Order</Th>
                    <Th>Delivery</Th>
                    <Th align="right">Open</Th>
                  </THead>
                  <TBody>
                    {slice(filteredOrders, oPage).map((r) => (
                      <tr key={r.invoice.id}>
                        <Td nowrap>
                          <button type="button" className="font-mono text-[12.5px] font-semibold text-primary hover:underline" onClick={() => openInvoiceDetail(r.invoice.id)}>
                            {r.invoiceNo}
                          </button>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <CodeChip>{r.invoice.showroomCode}</CodeChip>
                          </div>
                          {r.issuedTo.trim() !== customer.name.trim() && (
                            <p className="mt-1 text-[11.5px] font-medium text-warning" title="The name stored on the invoice differs from this customer profile">
                              Issued as: {r.issuedTo}
                            </p>
                          )}
                        </Td>
                        <Td nowrap className="tabular-nums">
                          {formatShortDate(day(r.date))}
                        </Td>
                        <Td className="max-w-[260px]">
                          {r.products.length === 0 ? '—' : r.products.map((p) => `${p.title} × ${p.qty}`).join(', ')}
                        </Td>
                        <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                          {formatBDT(r.total, 0)}
                          {r.paymentStatus && r.due > 0 && <div className="text-[11.5px] text-warning font-medium">Due {formatBDT(r.due, 0)}</div>}
                        </Td>
                        <Td nowrap>{r.paymentStatus ? <StatusBadge tone={payTone(r.paymentStatus)}>{r.paymentStatus}</StatusBadge> : <span className="text-on-surface-variant">—</span>}</Td>
                        <Td nowrap>
                          <StatusBadge tone={r.orderStatus === 'Finalized' ? 'info' : r.orderStatus === 'Voided' ? 'error' : 'neutral'}>{r.orderStatus}</StatusBadge>
                        </Td>
                        <Td nowrap>{r.orderStatus === 'Draft' ? <span className="text-on-surface-variant">—</span> : r.deliveryStatus}</Td>
                        <Td align="right" nowrap>
                          <Button size="sm" onClick={() => openInvoiceDetail(r.invoice.id)}>
                            Open
                          </Button>
                        </Td>
                      </tr>
                    ))}
                  </TBody>
                </Table>
              )}
            </TableCard>
            <p className="text-[12px] text-on-surface-variant">Each invoice contains the order forms for its products; the system does not issue a separate order number.</p>
          </div>
        )}

        {tab === 'payments' && (
          <TableCard footer={<Pagination page={Math.min(pPage, Math.max(1, Math.ceil(paymentRows.length / PAGE)))} pageSize={PAGE} total={paymentRows.length} onPage={setPPage} noun="payments" />}>
            {paymentRows.length === 0 ? (
              <EmptyState icon={Wallet} title="No payments recorded" description="Payments recorded against this customer's invoices appear here." />
            ) : (
              <Table>
                <THead>
                  <Th>Date</Th>
                  <Th>Receipt / ID</Th>
                  <Th>Invoice</Th>
                  <Th align="right">Amount</Th>
                  <Th>Method</Th>
                  <Th>Type</Th>
                  <Th>Recorded by</Th>
                  <Th align="right">Receipt</Th>
                </THead>
                <TBody>
                  {slice(paymentRows, pPage).map((p) => (
                    <tr key={p.id}>
                      <Td nowrap className="tabular-nums">
                        {formatShortDate(day(p.date))}
                      </Td>
                      <Td nowrap className="font-mono text-[12.5px] font-semibold text-primary">
                        {p.receiptNo}
                      </Td>
                      <Td nowrap>
                        <button type="button" className="font-mono text-[12.5px] font-semibold hover:underline" onClick={() => openInvoiceDetail(p.invoiceId)}>
                          {p.invoiceNo}
                        </button>
                        {p.invoiceVoided && <StatusBadge tone="error">Voided</StatusBadge>}
                      </Td>
                      <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                        {formatNumber(p.amount, 2)}
                      </Td>
                      <Td nowrap>{p.method}</Td>
                      <Td nowrap>{p.stage || '—'}</Td>
                      <Td nowrap>{p.recordedBy}</Td>
                      <Td align="right" nowrap>
                        <div className="inline-flex gap-0.5">
                          <IconButton icon={Eye} label={`Preview receipt ${p.receiptNo}`} onClick={() => openDocumentPreview({ kind: 'receipt', invoiceId: p.invoiceId, paymentId: p.id })} />
                          <IconButton icon={Download} label={`Download receipt ${p.receiptNo}`} disabled={busyKey === `pay-${p.id}`} onClick={() => quickDownload(`pay-${p.id}`, { kind: 'receipt', invoiceId: p.invoiceId, paymentId: p.id })} />
                          <IconButton icon={Share2} label={`Share receipt ${p.receiptNo}`} onClick={() => openDocumentPreview({ kind: 'receipt', invoiceId: p.invoiceId, paymentId: p.id })} />
                        </div>
                      </Td>
                    </tr>
                  ))}
                </TBody>
              </Table>
            )}
          </TableCard>
        )}

        {tab === 'documents' && (
          <TableCard footer={<Pagination page={Math.min(dPage, Math.max(1, Math.ceil(docRecords.length / PAGE)))} pageSize={PAGE} total={docRecords.length} onPage={setDPage} noun="documents" />}>
            {docRecords.length === 0 ? (
              <EmptyState icon={FileText} title="No documents yet" description="Invoices, receipts, challans and certificates for this customer appear here automatically." />
            ) : (
              <Table>
                <THead>
                  <Th>Document</Th>
                  <Th>Type</Th>
                  <Th>Invoice</Th>
                  <Th>Date</Th>
                  <Th align="right">Actions</Th>
                </THead>
                <TBody>
                  {slice(docRecords, dPage).map((r) => (
                    <tr key={r.key}>
                      <Td nowrap className="font-mono text-[12.5px] font-semibold text-primary">
                        {r.number}
                      </Td>
                      <Td nowrap>
                        <StatusBadge tone="neutral">{DOCUMENT_KIND_LABEL[r.kind]}</StatusBadge>
                        {r.voided && <StatusBadge tone="error">Void</StatusBadge>}
                      </Td>
                      <Td nowrap className="font-mono text-[12.5px]">
                        {r.invoiceNo}
                      </Td>
                      <Td nowrap className="tabular-nums">
                        {formatShortDate(day(r.date))}
                      </Td>
                      <Td align="right" nowrap>
                        <div className="inline-flex gap-0.5">
                          <IconButton icon={Eye} label={`Preview ${r.number}`} onClick={() => openDocumentPreview(r.ref)} />
                          <IconButton icon={Download} label={`Download ${r.number} as PDF`} disabled={busyKey === r.key} onClick={() => quickDownload(r.key, r.ref)} />
                          <IconButton icon={Printer} label={`Print ${r.number}`} onClick={() => openDocumentPreview(r.ref, { autoPrint: true })} />
                          <IconButton icon={Share2} label={`Share ${r.number}`} onClick={() => openDocumentPreview(r.ref)} />
                        </div>
                      </Td>
                    </tr>
                  ))}
                </TBody>
              </Table>
            )}
          </TableCard>
        )}

        {tab === 'activity' && (
          <Card padded={false}>
            <CardHeader title="Activity timeline" hint="Built from invoices, payments, deliveries, warranty claims, profile edits and documents shared from this app" icon={History} />
            <div className="p-5">
              {timeline.length === 0 ? (
                <p className="text-[13px] text-on-surface-variant">No activity recorded yet.</p>
              ) : (
                <>
                  <ol className="flex flex-col">
                    {slice(timeline, aPage).map((e, idx, arr) => {
                      const Icon = TIMELINE_ICON[e.kind];
                      return (
                        <li key={e.id} className="flex gap-3">
                          <div className="flex flex-col items-center">
                            <span className="w-8 h-8 rounded-full bg-surface-container border border-outline-variant flex items-center justify-center text-on-surface-variant shrink-0">
                              <Icon className="w-4 h-4" aria-hidden="true" />
                            </span>
                            {idx < arr.length - 1 && <span className="w-px flex-1 bg-outline-variant my-1" />}
                          </div>
                          <div className="pb-5 min-w-0">
                            <p className="text-[13px] font-semibold text-on-surface">
                              {e.invoiceId ? (
                                <button type="button" className="text-left hover:underline" onClick={() => openInvoiceDetail(e.invoiceId!)}>
                                  {e.title}
                                </button>
                              ) : (
                                e.title
                              )}
                            </p>
                            {e.detail && <p className="text-[12.5px] text-on-surface-variant">{e.detail}</p>}
                            <p className="text-[12px] text-on-surface-variant mt-0.5">
                              {e.day ? formatShortDate(e.day) : e.at}
                              {e.actor ? ` · ${e.actor}` : ''}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  <Pagination page={Math.min(aPage, Math.max(1, Math.ceil(timeline.length / PAGE)))} pageSize={PAGE} total={timeline.length} onPage={setAPage} noun="events" />
                </>
              )}
            </div>
          </Card>
        )}
      </PageContainer>
      {editing && <EditCustomerModal customer={customer} onClose={() => setEditing(false)} />}
    </AppShell>
  );
};

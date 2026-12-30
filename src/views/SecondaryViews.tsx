import { useClosedThrough } from '../utils/useClosedThrough';
import { YearClosing } from '../components/YearClosing';
import { AssignInvoices } from '../components/AssignInvoices';
import { useMyInvoicesOnly } from '../utils/useMyInvoicesOnly';
import { WHOLE_TAKA_MESSAGE } from '../utils/paymentEdit';
import { foldAway } from '../components/Motion';
import { SwipeRow } from '../components/SwipeRow';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NumberInput } from '../components/NumberInput';
import {
  Trash2,
  Activity,
  Armchair,
  BedDouble,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  FileText,
  History,
  MapPin,
  Package,
  Phone,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sofa,
  Truck,
  Home,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { CustomerProfilePage } from '../components/customers/CustomerProfilePage';
import { InvoiceDocumentButtons } from '../components/documents/InvoiceDocumentButtons';
import { openDocumentPreview } from '../components/documents/documentStore';
import { NewCustomerModal } from '../components/NewCustomerModal';
import { DeliveryStatusPill, ProductionStatusPill } from '../components/ProductionTracker';
import { useApp } from '../context/AppContext';
import {
  computeInvoiceTotals,
  createDefaultBedForm,
  createDefaultSofaForm,
  formatBDT,
  formatNumber,
  formatShortDate,
  getLocalTodayIso,
} from '../data/seedData';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { Customer, Invoice, ProductTemplate } from '../types';
import {
  createOtherProductItemFromTemplate,
  formatOtherItemStaffReference,
  formatWarrantyLabel,
} from '../utils/otherProducts';
import {
  findDuplicateCustomersByPhone,
  matchesCustomerSearch,
  normalizeBangladeshiPhone,
} from '../utils/phone';
import { isSale } from '../utils/analytics/engine';
import { customerMatchesQuery } from '../utils/customers/profile';
import { canDeliverInvoiceProducts } from '../utils/productionStatus';
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  CodeChip,
  DetailList,
  EmptyState,
  Field,
  HeaderBar,
  IconButton,
  inputCls,
  Modal,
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
  textareaCls,
  THead,
  Th,
  Tone,
} from '../components/ui';

/* ────────────────────────────────────────────────────────────────────────── */
/* 1. INVOICES LIST VIEW                                                      */
/* ────────────────────────────────────────────────────────────────────────── */
export const InvoicesListView: React.FC = () => {
  const {
    role,
    activeShowroom,
    invoices,
    showrooms,
    startNewInvoice,
    openInvoiceDetail,
    openInvoiceDraft,
    deleteDraftInvoice,
    setPrintModal,
  } = useApp();
  const mine = useMyInvoicesOnly();

  const [draftToDelete, setDraftToDelete] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInvoiceDropdown, setShowInvoiceDropdown] = useState(false);
  const [invoiceHighlightedIndex, setInvoiceHighlightedIndex] = useState(-1);
  const invoiceSearchContainerRef = useRef<HTMLDivElement>(null);

  const [showroomFilter, setShowroomFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'Paid' | 'Partially Paid' | 'Due'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Draft' | 'Finalized'>('ALL');

  const closeInvoiceDropdown = useCallback(() => {
    setShowInvoiceDropdown(false);
    setInvoiceHighlightedIndex(-1);
  }, []);

  useOutsideClick(invoiceSearchContainerRef, showInvoiceDropdown, closeInvoiceDropdown);

  const closedThrough = useClosedThrough();
  const [showPast, setShowPast] = useState(false);
  const scopedInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (role === 'staff' && inv.showroomCode !== activeShowroom.code) return false;
      if (role === 'admin' && showroomFilter !== 'ALL' && inv.showroomCode !== showroomFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      const totals = computeInvoiceTotals(inv);
      if (paymentFilter !== 'ALL' && totals.paymentStatus !== paymentFilter) return false;
      if (searchQuery.trim()) {
        return matchesCustomerSearch(searchQuery, {
          name: inv.customerName,
          phone: inv.customerPhone,
          extra: `${inv.invoiceNo} ${inv.staffName}`,
        });
      }
      // Finished invoices of a closed year are hidden unless asked for (search still finds them).
      const finished = inv.status === 'Finalized' && totals.dueAmount <= 0 && inv.deliveryStatus === 'Delivered';
      if (!showPast && finished && inv.invoiceDate <= closedThrough) return false;
      return true;
    });
  }, [invoices, role, activeShowroom.code, showroomFilter, statusFilter, paymentFilter, searchQuery, showPast, closedThrough]);

  const summary = useMemo(() => {
    let totalBilled = 0;
    let totalDue = 0;
    let draftCount = 0;
    scopedInvoices.forEach((inv) => {
      if (inv.status === 'Draft') {
        draftCount += 1; // drafts are not billed and carry no balance
        return;
      }
      const t = computeInvoiceTotals(inv);
      totalBilled += t.grandTotal;
      totalDue += t.dueAmount;
    });
    return { totalBilled, totalDue, draftCount };
  }, [scopedInvoices]);

  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;
  useEffect(() => {
    setPage(1);
  }, [searchQuery, showroomFilter, paymentFilter, statusFilter, showPast]);
  const pageCount = Math.max(1, Math.ceil(scopedInvoices.length / PAGE_SIZE));
  const pageRows = scopedInvoices.slice((Math.min(page, pageCount) - 1) * PAGE_SIZE, Math.min(page, pageCount) * PAGE_SIZE);

  const payTone = (s: string): Tone => (s === 'Paid' ? 'success' : s === 'Partially Paid' ? 'warning' : 'error');

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title={role === 'admin' ? 'Invoices' : mine ? 'My invoices' : `${activeShowroom.name} invoices`}
          subtitle={
            role === 'admin'
              ? 'Every showroom invoice with its attached order forms'
              : `${activeShowroom.code} · showroom-scoped invoices`
          }
          actions={
            <Button variant="primary" icon={FilePlus2} onClick={() => startNewInvoice()}>
              Create invoice
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <AssignInvoices />
        <StatGrid cols={4}>
          <StatCard label="Invoices" value={scopedInvoices.length} hint="Matching current filters" icon={FileText} />
          <StatCard label="Billed" value={formatBDT(summary.totalBilled, 0)} hint="Grand total" icon={CreditCard} tone="gold" />
          <StatCard
            label="Outstanding"
            value={formatBDT(summary.totalDue, 0)}
            hint="Still to collect"
            icon={History}
            tone={summary.totalDue > 0 ? 'warning' : 'success'}
          />
          <StatCard label="Drafts" value={summary.draftCount} hint="Not yet finalized" icon={FileText} tone="neutral" />
        </StatGrid>

        <div className="flex flex-wrap items-center gap-2.5">
          <div ref={invoiceSearchContainerRef} className="flex-1 min-w-[240px] max-w-xl relative">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              role="combobox"
              aria-expanded={showInvoiceDropdown && searchQuery.trim().length > 0}
              aria-controls="invoice-search-suggestions"
              aria-autocomplete="list"
              value={searchQuery}
              onFocus={() => {
                if (searchQuery.trim().length > 0) {
                  setShowInvoiceDropdown(true);
                }
              }}
              onClick={() => {
                if (searchQuery.trim().length > 0) {
                  setShowInvoiceDropdown(true);
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                setInvoiceHighlightedIndex(-1);
                setShowInvoiceDropdown(val.trim().length > 0);
              }}
              onKeyDown={(e) => {
                const suggestions = scopedInvoices.slice(0, 8);
                if (e.key === 'Escape') {
                  e.preventDefault();
                  closeInvoiceDropdown();
                  return;
                }
                if (e.key === 'ArrowDown') {
                  if (searchQuery.trim().length === 0) return;
                  e.preventDefault();
                  if (!showInvoiceDropdown) setShowInvoiceDropdown(true);
                  if (suggestions.length > 0) {
                    setInvoiceHighlightedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
                  }
                } else if (e.key === 'ArrowUp') {
                  if (!showInvoiceDropdown || suggestions.length === 0) return;
                  e.preventDefault();
                  setInvoiceHighlightedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
                } else if (e.key === 'Enter') {
                  if (showInvoiceDropdown && invoiceHighlightedIndex >= 0 && suggestions[invoiceHighlightedIndex]) {
                    e.preventDefault();
                    const picked = suggestions[invoiceHighlightedIndex];
                    closeInvoiceDropdown();
                    openInvoiceDetail(picked.id);
                  }
                }
              }}
              placeholder="Search invoice no., customer, mobile or staff"
              className={`${inputCls} pl-9`}
            />
            {showInvoiceDropdown && searchQuery.trim().length > 0 && (
              <div
                id="invoice-search-suggestions"
                role="listbox"
                className="absolute top-full left-0 right-0 mt-1.5 bg-surface border border-outline-variant rounded-xl shadow-[var(--shadow-lg)] z-20 max-h-64 overflow-y-auto py-1"
              >
                {scopedInvoices.length === 0 ? (
                  <div className="px-4 py-3 text-[13px] text-on-surface-variant">No customers or invoices found</div>
                ) : (
                  scopedInvoices.slice(0, 8).map((inv, idx) => (
                    <button
                      key={inv.id}
                      role="option"
                      aria-selected={idx === invoiceHighlightedIndex}
                      type="button"
                      onMouseEnter={() => setInvoiceHighlightedIndex(idx)}
                      onClick={() => {
                        closeInvoiceDropdown();
                        openInvoiceDetail(inv.id);
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                        idx === invoiceHighlightedIndex ? 'bg-primary-container' : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-on-surface truncate">{inv.customerName}</p>
                        <p className="text-[12px] font-mono text-on-surface-variant truncate">
                          {inv.invoiceNo} · {inv.showroomCode}
                        </p>
                      </div>
                      <span className="font-mono text-[12.5px] font-semibold text-primary shrink-0">{inv.customerPhone}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          {role === 'admin' && (
            <SelectField wrapperClassName="w-full sm:w-52" aria-label="Filter by showroom" value={showroomFilter} onChange={(e) => setShowroomFilter(e.target.value)}>
              <option value="ALL">All showrooms</option>
              {showrooms.map((sr) => (
                <option key={sr.id} value={sr.code}>
                  {sr.code} · {sr.name}
                </option>
              ))}
            </SelectField>
          )}
          {closedThrough && (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />
              Show past years
            </label>
          )}
          <SelectField
            wrapperClassName="w-full sm:w-40"
            aria-label="Filter by invoice status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Draft' | 'Finalized')}
          >
            <option value="ALL">All statuses</option>
            <option value="Finalized">Finalized</option>
            <option value="Draft">Drafts</option>
          </SelectField>
          <SelectField
            wrapperClassName="w-full sm:w-44"
            aria-label="Filter by payment status"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'ALL' | 'Paid' | 'Partially Paid' | 'Due')}
          >
            <option value="ALL">All payments</option>
            <option value="Paid">Paid</option>
            <option value="Partially Paid">Partially paid</option>
            <option value="Due">Due</option>
          </SelectField>
        </div>

        {scopedInvoices.length === 0 ? (
          <div className="saas-card">
            <EmptyState
              icon={FileText}
              title="No invoices match these filters"
              description="Clear a filter or search term, or start a new invoice."
              action={
                <Button variant="primary" icon={FilePlus2} onClick={() => startNewInvoice()}>
                  Create invoice
                </Button>
              }
            />
          </div>
        ) : (
          <>
          <div className="md:hidden flex flex-col gap-3">
            {pageRows.map((inv) => {
              const totals = computeInvoiceTotals(inv);
              return (
                <div key={inv.id} data-invoice-row={inv.id} className="flex flex-col gap-2">
                <MaybeSwipe onDelete={inv.status === 'Draft' ? () => setDraftToDelete(inv.id) : undefined}>
                <button
                  type="button"
                  onClick={() => (inv.status === 'Draft' ? openInvoiceDraft(inv.id) : openInvoiceDetail(inv.id))}
                  className="saas-card p-4 text-left flex flex-col gap-3 active:bg-surface-container-low"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[12.5px] font-semibold text-primary tabular-nums">{inv.invoiceNo}</p>
                      <p className="font-semibold text-on-surface mt-0.5">{inv.customerName}</p>
                      <p className="text-[12px] text-on-surface-variant">{formatShortDate(inv.invoiceDate)} · {inv.showroomCode}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {inv.status !== 'Draft' && <StatusBadge tone={payTone(totals.paymentStatus)}>{totals.paymentStatus}</StatusBadge>}
                      {inv.status === 'Draft' && <StatusBadge tone="neutral" dot={false}>Draft</StatusBadge>}
                      {inv.status === 'Finalized' && !inv.voided && <ProductionStatusPill status={inv.productionStatus} />}
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-outline-variant pt-3 text-[13px]">
                    <span className="text-on-surface-variant">
                      Total <span className="font-mono font-semibold text-on-surface tabular-nums">{formatNumber(totals.grandTotal, 0)}</span>
                    </span>
                    {inv.status === 'Draft' ? (
                      <span className="text-[12.5px] font-semibold text-on-surface-variant">Draft — not billed yet</span>
                    ) : (
                      <span className={`font-mono font-semibold tabular-nums ${totals.dueAmount > 0 ? 'text-warning' : 'text-success'}`}>
                        {totals.overpaidAmount > 0 ? <span className="text-error">Overpaid {formatNumber(totals.overpaidAmount, 0)}</span> : totals.dueAmount > 0 ? `Due ${formatNumber(totals.dueAmount, 0)}` : 'Settled'}
                      </span>
                    )}
                  </div>
                </button>
                </MaybeSwipe>
                {inv.status === 'Draft' && (
                  <Button size="sm" variant="danger" icon={Trash2} onClick={() => setDraftToDelete(inv.id)}>
                    Delete draft
                  </Button>
                )}
                </div>
              );
            })}
            <div className="px-1">
              <Pagination page={Math.min(page, pageCount)} pageSize={PAGE_SIZE} total={scopedInvoices.length} onPage={setPage} noun="invoices" />
            </div>
          </div>
          <TableCard
            className="hidden md:block"
            footer={<Pagination page={Math.min(page, pageCount)} pageSize={PAGE_SIZE} total={scopedInvoices.length} onPage={setPage} noun="invoices" />}
          >
            <Table>
              <THead>
                <Th>Invoice</Th>
                <Th>Customer</Th>
                <Th>Showroom</Th>
                <Th>Items</Th>
                <Th align="right">Total</Th>
                <Th align="right">Balance due</Th>
                <Th>Status</Th>
                <Th align="right">Actions</Th>
              </THead>
              <TBody>
                {pageRows.map((inv) => {
                  const totals = computeInvoiceTotals(inv);
                  const bedCount = inv.forms.filter((f) => f.formType === 'bed').length;
                  const sofaCount = inv.forms.filter((f) => f.formType === 'sofa').length;
                  const otherCount = (inv.otherItems || []).length;
                  return (
                    <tr key={inv.id} data-invoice-row={inv.id}>
                      <Td nowrap>
                        <button
                          type="button"
                          onClick={() => openInvoiceDetail(inv.id)}
                          className="font-mono text-[12.5px] font-semibold text-primary hover:underline tabular-nums"
                        >
                          {inv.invoiceNo}
                        </button>
                        <p className="text-[12px] text-on-surface-variant tabular-nums">{formatShortDate(inv.invoiceDate)}</p>
                      </Td>
                      <Td>
                        <p className="font-semibold text-on-surface">{inv.customerName}</p>
                        <p className="font-mono text-[12px] text-on-surface-variant tabular-nums">{inv.customerPhone}</p>
                      </Td>
                      <Td nowrap>
                        <CodeChip>{inv.showroomCode}</CodeChip>
                        <p className="text-[12px] text-on-surface-variant mt-1">{inv.staffName}</p>
                      </Td>
                      <Td nowrap>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {bedCount > 0 && (
                            <StatusBadge tone="info" dot={false}>
                              {bedCount} bed
                            </StatusBadge>
                          )}
                          {sofaCount > 0 && (
                            <StatusBadge tone="gold" dot={false}>
                              {sofaCount} sofa
                            </StatusBadge>
                          )}
                          {otherCount > 0 && (
                            <StatusBadge tone="neutral" dot={false}>
                              {otherCount} other
                            </StatusBadge>
                          )}
                          {inv.forms.length === 0 && otherCount === 0 && <span className="text-[12.5px] text-subtle">No items</span>}
                        </div>
                      </Td>
                      <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                        {formatNumber(totals.grandTotal, 0)}
                      </Td>
                      <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                        {inv.status === 'Draft' ? (
                          <span className="text-on-surface-variant">—</span>
                        ) : (
                          <span className={totals.overpaidAmount > 0 ? 'text-error' : totals.dueAmount > 0 ? 'text-warning' : 'text-success'}>{totals.overpaidAmount > 0 ? `Overpaid ${formatNumber(totals.overpaidAmount, 0)}` : formatNumber(totals.dueAmount, 0)}</span>
                        )}
                      </Td>
                      <Td nowrap>
                        <div className="flex flex-col items-start gap-1">
                          {inv.status !== 'Draft' && <StatusBadge tone={payTone(totals.paymentStatus)}>{totals.paymentStatus}</StatusBadge>}
                          {inv.status === 'Draft' && (
                            <StatusBadge tone="neutral" dot={false}>
                              Draft
                            </StatusBadge>
                          )}
                          {inv.status === 'Finalized' && !inv.voided && (
                            <div className="flex items-center gap-1 flex-wrap">
                              <ProductionStatusPill status={inv.productionStatus} />
                              <DeliveryStatusPill status={inv.deliveryStatus} />
                            </div>
                          )}
                          {inv.voided && (
                            <StatusBadge tone="error" dot={false}>
                              Voided
                            </StatusBadge>
                          )}
                        </div>
                      </Td>
                      <Td align="right" nowrap>
                        <div className="inline-flex items-center gap-1.5">
                          {inv.status === 'Draft' ? (
                            <>
                              <Button size="sm" variant="soft" onClick={() => openInvoiceDraft(inv.id)}>
                                Resume draft
                              </Button>
                              <IconButton icon={Trash2} label={`Delete draft ${inv.invoiceNo}`} onClick={() => setDraftToDelete(inv.id)} />
                            </>
                          ) : (
                            <>
                              <Button size="sm" onClick={() => openInvoiceDetail(inv.id)}>
                                Open
                              </Button>
                              {!inv.voided && (
                                <Button size="sm" variant="soft" onClick={() => openInvoiceDraft(inv.id)}>
                                  Edit
                                </Button>
                              )}
                            </>
                          )}
                          <IconButton
                            icon={Printer}
                            label={`Preview Complete A4 PDF for ${inv.invoiceNo}`}
                            onClick={() =>
                              setPrintModal({
                                type: 'a4-complete',
                                invoiceId: inv.id,
                                returnSection: 'invoices',
                              })
                            }
                          />
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          </TableCard>
          </>
        )}
        {draftToDelete && (
          <Modal
            size="sm"
            title="Delete this draft?"
            onClose={() => setDraftToDelete(null)}
            footer={
              <>
                <Button onClick={() => setDraftToDelete(null)}>Keep draft</Button>
                <Button
                  variant="danger"
                  onClick={async () => {
                    const id = draftToDelete;
                    setDraftToDelete(null);
                    const restore = await foldAway(id);
                    await deleteDraftInvoice(id);
                    restore();
                  }}
                >
                  Delete draft
                </Button>
              </>
            }
          >
            <p className="text-[13.5px] text-on-surface-variant">
              The draft and everything entered in it will be removed. Drafts are not counted in sales or balances, so no totals change. This cannot be undone.
            </p>
          </Modal>
        )}
      </PageContainer>
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 2. CUSTOMERS DATABASE VIEW + DETAILS & PREVIOUS ORDER HISTORY              */
/* ────────────────────────────────────────────────────────────────────────── */
/** Only rows that can be deleted respond to a swipe. */
function MaybeSwipe({ onDelete, children }: { onDelete?: () => void; children: React.ReactNode }) {
  return onDelete ? <SwipeRow onDelete={onDelete}>{children}</SwipeRow> : <>{children}</>;
}

export const CustomersView: React.FC = () => {
  const {
    customers,
    invoices,
    selectedCustomerId,
    setSelectedCustomerId,
    startNewInvoice,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [customerHighlightedIndex, setCustomerHighlightedIndex] = useState(-1);
  const customerSearchContainerRef = useRef<HTMLDivElement>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [activeCustomer, setActiveCustomer] = useState<Customer | null>(null);

  const closeCustomerDropdown = useCallback(() => {
    setShowCustomerDropdown(false);
    setCustomerHighlightedIndex(-1);
  }, []);

  useOutsideClick(customerSearchContainerRef, showCustomerDropdown, closeCustomerDropdown);

  useEffect(() => {
    if (selectedCustomerId) {
      const found = customers.find((c) => c.id === selectedCustomerId);
      if (found) setActiveCustomer(found);
      setSelectedCustomerId(null);
    }
  }, [selectedCustomerId, customers, setSelectedCustomerId]);

  const customerRows = useMemo(() => {
    return customers
      .filter(
        (c) =>
          matchesCustomerSearch(searchQuery, {
            name: c.name,
            phone: c.phone,
            extra: c.address,
          }) || customerMatchesQuery(c, invoices, searchQuery)
      )
      .map((c) => {
        const custNorm = c.normalizedPhone || normalizeBangladeshiPhone(c.phone);
        const directInvoices = invoices.filter((i) => i.customerId === c.id);
        const phoneMatchedInvoices =
          directInvoices.length > 0
            ? directInvoices
            : invoices.filter(
                (i) => custNorm && normalizeBangladeshiPhone(i.customerPhone) === custNorm
              );
        const totalSpend = phoneMatchedInvoices
          .filter(isSale)
          .reduce((sum, inv) => sum + computeInvoiceTotals(inv).grandTotal, 0);
        const sharedCount = findDuplicateCustomersByPhone(customers, c.phone, c.id).length;
        return {
          customer: c,
          invoices: phoneMatchedInvoices,
          totalSpend,
          sharedCount,
        };
      });
  }, [customers, invoices, searchQuery]);

  const initialsOf = (name: string) =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';
  const totalLifetime = customerRows.reduce((sum, r) => sum + r.totalSpend, 0);
  const withOrders = customerRows.filter((r) => r.invoices.length > 0).length;
  const sharedPhones = customerRows.filter((r) => r.sharedCount > 0).length;

  const liveCustomer = activeCustomer ? customers.find((c) => c.id === activeCustomer.id) ?? null : null;
  if (liveCustomer) {
    return <CustomerProfilePage customer={liveCustomer} onBack={() => setActiveCustomer(null)} />;
  }

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Customers"
          subtitle="One shared directory across every showroom"
          actions={
            <Button variant="primary" icon={UserPlus} onClick={() => setShowAddModal(true)}>
              Add customer
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Customers" value={customerRows.length} hint="Matching search" icon={Users} />
          <StatCard label="With orders" value={withOrders} hint={`${customerRows.length - withOrders} without an invoice yet`} icon={ShoppingCart} tone="gold" />
          <StatCard label="Lifetime value" value={formatBDT(totalLifetime, 0)} hint="Across listed customers" icon={CreditCard} tone="success" />
          <StatCard label="Shared mobile numbers" value={sharedPhones} hint="Family or duplicate profiles" icon={Phone} tone={sharedPhones > 0 ? 'warning' : 'neutral'} />
        </StatGrid>

        <div ref={customerSearchContainerRef} className="relative max-w-2xl w-full">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            role="combobox"
            aria-expanded={showCustomerDropdown && searchQuery.trim().length > 0}
            aria-controls="customer-directory-suggestions"
            aria-autocomplete="list"
            value={searchQuery}
            onFocus={() => {
              if (searchQuery.trim().length > 0) {
                setShowCustomerDropdown(true);
              }
            }}
            onClick={() => {
              if (searchQuery.trim().length > 0) {
                setShowCustomerDropdown(true);
              }
            }}
            onChange={(e) => {
              const val = e.target.value;
              setSearchQuery(val);
              setCustomerHighlightedIndex(-1);
              setShowCustomerDropdown(val.trim().length > 0);
            }}
            onKeyDown={(e) => {
              const suggestions = customerRows.slice(0, 8);
              if (e.key === 'Escape') {
                e.preventDefault();
                closeCustomerDropdown();
                return;
              }
              if (e.key === 'ArrowDown') {
                if (searchQuery.trim().length === 0) return;
                e.preventDefault();
                if (!showCustomerDropdown) setShowCustomerDropdown(true);
                if (suggestions.length > 0) {
                  setCustomerHighlightedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
                }
              } else if (e.key === 'ArrowUp') {
                if (!showCustomerDropdown || suggestions.length === 0) return;
                e.preventDefault();
                setCustomerHighlightedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
              } else if (e.key === 'Enter') {
                if (showCustomerDropdown && customerHighlightedIndex >= 0 && suggestions[customerHighlightedIndex]) {
                  e.preventDefault();
                  const picked = suggestions[customerHighlightedIndex].customer;
                  setActiveCustomer(picked);
                  closeCustomerDropdown();
                }
              }
            }}
            placeholder="Search by name, mobile (017…, +88017…, 17…) or address"
            className={`${inputCls} pl-9`}
          />
          {showCustomerDropdown && searchQuery.trim().length > 0 && (
            <div
              id="customer-directory-suggestions"
              role="listbox"
              className="absolute top-full left-0 right-0 mt-1.5 bg-surface border border-outline-variant rounded-xl shadow-[var(--shadow-lg)] z-20 max-h-64 overflow-y-auto py-1"
            >
              {customerRows.length === 0 ? (
                <div className="px-4 py-3 text-[13px] text-on-surface-variant">No customers found</div>
              ) : (
                customerRows.slice(0, 8).map(({ customer }, idx) => (
                  <button
                    key={customer.id}
                    role="option"
                    aria-selected={idx === customerHighlightedIndex}
                    type="button"
                    onMouseEnter={() => setCustomerHighlightedIndex(idx)}
                    onClick={() => {
                      setActiveCustomer(customer);
                      closeCustomerDropdown();
                    }}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                      idx === customerHighlightedIndex ? 'bg-primary-container' : 'hover:bg-surface-container-low'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-on-surface truncate">{customer.name}</p>
                      <p className="text-[12px] text-on-surface-variant truncate">{customer.address}</p>
                    </div>
                    <span className="font-mono text-[12.5px] font-semibold text-primary shrink-0">{customer.phone}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {customerRows.length === 0 ? (
          <div className="saas-card">
            <EmptyState
              icon={Users}
              title="No customers found"
              description="Try another name, number or address."
              action={
                <Button variant="primary" icon={UserPlus} onClick={() => setShowAddModal(true)}>
                  Add customer
                </Button>
              }
            />
          </div>
        ) : (
          <>
          <div className="md:hidden flex flex-col gap-3">
            {customerRows.map(({ customer, invoices: custInvs, totalSpend }) => (
              <button key={customer.id} type="button" onClick={() => setActiveCustomer(customer)} className="saas-card p-4 text-left flex items-center gap-3 active:bg-surface-container-low">
                <Avatar initials={initialsOf(customer.name)} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-on-surface truncate">{customer.name}</p>
                  <p className="font-mono text-[12px] text-on-surface-variant tabular-nums">{customer.phone}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-[13px] font-semibold tabular-nums">{formatBDT(totalSpend, 0)}</p>
                  <p className="text-[11.5px] text-on-surface-variant">{custInvs.length} order{custInvs.length === 1 ? '' : 's'}</p>
                </div>
              </button>
            ))}
          </div>
          <TableCard className="hidden md:block">
            <Table>
              <THead>
                <Th>Customer</Th>
                <Th>Mobile</Th>
                <Th>Delivery address</Th>
                <Th align="center">Orders</Th>
                <Th align="right">Lifetime value</Th>
                <Th align="right">Actions</Th>
              </THead>
              <TBody>
                {customerRows.map(({ customer, invoices: custInvs, totalSpend, sharedCount }) => (
                  <tr key={customer.id} onClick={() => setActiveCustomer(customer)} className="cursor-pointer">
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar initials={initialsOf(customer.name)} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-on-surface">{customer.name}</p>
                            {sharedCount > 0 && (
                              <StatusBadge tone="warning" dot={false}>
                                Shared phone
                              </StatusBadge>
                            )}
                          </div>
                          {customer.email && <p className="text-[12px] text-on-surface-variant">{customer.email}</p>}
                        </div>
                      </div>
                    </Td>
                    <Td nowrap className="font-mono text-[12.5px] text-on-surface tabular-nums">
                      {customer.phone}
                    </Td>
                    <Td className="text-[12.5px] text-on-surface-variant max-w-[280px]">
                      <span className="line-clamp-2">{customer.address}</span>
                    </Td>
                    <Td align="center" className="font-mono font-semibold tabular-nums">
                      {custInvs.length}
                    </Td>
                    <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                      {formatBDT(totalSpend, 0)}
                    </Td>
                    <Td align="right" nowrap onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" onClick={() => setActiveCustomer(customer)}>
                          Details
                        </Button>
                        <Button size="sm" variant="soft" icon={FilePlus2} onClick={() => startNewInvoice(undefined, customer)}>
                          New order
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </TBody>
            </Table>
          </TableCard>
          </>
        )}
      </PageContainer>

      <NewCustomerModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        onCustomerCreated={(cust) => setActiveCustomer(cust)}
        onSelectExisting={(existing) => setActiveCustomer(existing)}
      />
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 3. PRODUCT CATALOGUE VIEW                                                  */
/* ────────────────────────────────────────────────────────────────────────── */
export const ProductCatalogueView: React.FC = () => {
  const { products, startNewInvoice } = useApp();
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'bed' | 'sofa' | 'other'>('all');

  const filtered = products.filter(
    (p) => categoryFilter === 'all' || p.category === categoryFilter
  );

  const handleStartFromTemplate = (product: ProductTemplate) => {
    if (product.category === 'bed') {
      const form = createDefaultBedForm({
        status: 'Unfinished',
        productType: product.productType,
        productName: product.name,
        fabricBody: product.defaultFabric,
        fabricSeat: product.defaultFabric,
        unitPrice: product.basePrice,
        warrantyMonths: product.warrantyMonths,
      });
      startNewInvoice(form);
    } else if (product.category === 'sofa') {
      const form = createDefaultSofaForm({
        status: 'Unfinished',
        productType: product.productType,
        productName: product.name,
        fabricBody: product.defaultFabric,
        fabricSeat: product.defaultFabric,
        unitPrice: product.basePrice,
        warrantyMonths: product.warrantyMonths,
      });
      startNewInvoice(form);
    } else {
      const item = createOtherProductItemFromTemplate(product);
      startNewInvoice(undefined, undefined, item);
    }
  };

  const [catSearch, setCatSearch] = useState('');
  const visible = filtered.filter((p) => {
    const q = catSearch.trim().toLowerCase();
    return !q || `${p.name} ${p.productType} ${p.material} ${p.defaultFabric}`.toLowerCase().includes(q);
  });
  const countFor = (c: 'all' | 'bed' | 'sofa' | 'other') => products.filter((p) => c === 'all' || p.category === c).length;
  const catMeta = (c: string): { icon: React.ComponentType<{ className?: string }>; label: string } =>
    c === 'bed' ? { icon: BedDouble, label: 'Bed' } : c === 'sofa' ? { icon: Sofa, label: 'Sofa' } : { icon: Package, label: 'Other' };

  return (
    <AppShell
      headerContent={
        <HeaderBar title="Product catalogue" subtitle="Templates you can launch straight into an invoice" />
      }
    >
      <PageContainer>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedTabs
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'all', label: 'All', count: countFor('all') },
              { value: 'bed', label: 'Beds', count: countFor('bed') },
              { value: 'sofa', label: 'Sofas', count: countFor('sofa') },
              { value: 'other', label: 'Other furniture', count: countFor('other') },
            ]}
          />
          <SearchInput
            wrapperClassName="flex-1 min-w-[200px] max-w-xs ml-auto"
            value={catSearch}
            onChange={(e) => setCatSearch(e.target.value)}
            placeholder="Search products"
            aria-label="Search products"
          />
        </div>

        {visible.length === 0 ? (
          <div className="saas-card">
            <EmptyState icon={Package} title="No products found" description="Try another category or search term." />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {visible.map((item) => {
              const meta = catMeta(item.category);
              const Icon = meta.icon;
              return (
                <article key={item.id} className="saas-card saas-card-float p-5 flex flex-col gap-4">
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-on-surface leading-snug">{item.name}</h2>
                      <p className="text-[12.5px] text-on-surface-variant mt-0.5">{item.productType}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone={item.category === 'bed' ? 'info' : item.category === 'sofa' ? 'gold' : 'neutral'} dot={false}>
                      {item.category === 'bed' ? 'Bed order form' : item.category === 'sofa' ? 'Sofa order form' : item.otherCategory || 'Other furniture'}
                    </StatusBadge>
                    <StatusBadge tone="success" dot={false}>
                      <ShieldCheck className="w-3 h-3" />
                      {formatWarrantyLabel(item.warrantyMonths)}
                    </StatusBadge>
                  </div>

                  <dl className="flex flex-col gap-2 text-[12.5px] rounded-xl bg-surface-container-low border border-outline-variant p-3.5">
                    <div className="flex justify-between gap-3">
                      <dt className="text-on-surface-variant shrink-0">Dimensions</dt>
                      <dd className="font-mono text-on-surface text-right">{item.dimensions}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-on-surface-variant shrink-0">Frame / material</dt>
                      <dd className="text-on-surface text-right">{item.material}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-on-surface-variant shrink-0">Default finish</dt>
                      <dd className="text-on-surface text-right">{item.defaultFabric}</dd>
                    </div>
                  </dl>

                  <div className="mt-auto flex items-end justify-between gap-3 pt-1">
                    <div>
                      <p className="text-[12px] text-on-surface-variant">Base price</p>
                      <p className="text-[19px] font-semibold tracking-[-0.02em] text-on-surface tabular-nums">{formatBDT(item.basePrice, 0)}</p>
                    </div>
                    <Button variant="primary" size="sm" icon={ShoppingCart} onClick={() => handleStartFromTemplate(item)}>
                      Start order
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 4. PAYMENTS LEDGER VIEW                                                    */
/* ────────────────────────────────────────────────────────────────────────── */
export const PaymentsView: React.FC = () => {
  const {
    role,
    activeStaff,
    activeShowroom,
    invoices,
    addPaymentToInvoice,
    openInvoiceDetail,
    openCustomerProfile,
    setPrintModal,
    showToast,
  } = useApp();

  const [paymentModalInv, setPaymentModalInv] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash at Showroom');
  const [payNote, setPayNote] = useState('');

  useEffect(() => {
    if (!paymentModalInv) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPaymentModalInv(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paymentModalInv]);

  const scopedInvoices = useMemo(
    () => invoices.filter((i) => role === 'admin' || i.showroomCode === activeShowroom.code),
    [invoices, role, activeShowroom.code]
  );

  const ledgerRows = useMemo(() => {
    const rows: Array<{
      invoice: Invoice;
      payment: Invoice['payments'][number];
    }> = [];
    scopedInvoices.forEach((inv) => {
      inv.payments.forEach((p) => {
        rows.push({ invoice: inv, payment: p });
      });
    });
    return rows;
  }, [scopedInvoices]);

  const totals = useMemo(() => {
    let collected = 0;
    let pending = 0;
    scopedInvoices.forEach((inv) => {
      if (inv.status === 'Draft') return;
      const t = computeInvoiceTotals(inv);
      collected += t.paidAmount;
      pending += t.dueAmount;
    });
    return { collected, pending };
  }, [scopedInvoices]);

  const invoicesWithDue = scopedInvoices.filter((inv) => inv.status !== 'Draft' && computeInvoiceTotals(inv).dueAmount > 0);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalInv) return;
    const amt = Number(payAmount);
    if (!Number.isInteger(amt)) {
      showToast(WHOLE_TAKA_MESSAGE);
      return;
    }
    if (!amt || amt <= 0) return;
    const ok = await addPaymentToInvoice(paymentModalInv.id, {
      date: new Date().toISOString().slice(0, 10),
      amount: amt,
      method: payMethod,
      stage: amt >= computeInvoiceTotals(paymentModalInv).dueAmount ? 'Final Settlement' : 'Partial',
      note: payNote.trim() || 'Showroom payment collected',
      recordedBy: activeStaff.name,
    });
    if (ok) {
      setPaymentModalInv(null);
      setPayAmount('');
      setPayNote('');
    }
  };

  const [ledgerSearch, setLedgerSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [detailRow, setDetailRow] = useState<{ invoice: Invoice; payment: Invoice['payments'][number] } | null>(null);
  const methods = Array.from(new Set(ledgerRows.map((r) => r.payment.method)));
  const visibleRows = ledgerRows.filter(({ invoice, payment }) => {
    if (methodFilter !== 'ALL' && payment.method !== methodFilter) return false;
    const q = ledgerSearch.trim().toLowerCase();
    return !q || `${payment.receiptNo} ${invoice.invoiceNo} ${invoice.customerName} ${payment.recordedBy}`.toLowerCase().includes(q);
  });
  const collectionRate = totals.collected + totals.pending > 0 ? Math.round((totals.collected / (totals.collected + totals.pending)) * 100) : 0;

  const openPrint = (invoiceId: string, receiptId: string) =>
    setPrintModal({ type: 'thermal-80mm', invoiceId, receiptId, returnSection: 'payments' });

  return (
    <AppShell headerContent={<HeaderBar title="Payments" subtitle="Collections, outstanding balances and 80mm receipts" />}>
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Collected" value={formatBDT(totals.collected, 0)} hint={`${ledgerRows.length} payment${ledgerRows.length === 1 ? '' : 's'}`} icon={CreditCard} tone="success" />
          <StatCard label="Pending receivables" value={formatBDT(totals.pending, 0)} hint="Open invoice balances" icon={History} tone={totals.pending > 0 ? 'warning' : 'success'} />
          <StatCard label="Invoices with due" value={invoicesWithDue.length} hint={`of ${scopedInvoices.length} invoices`} icon={FileText} tone="gold" />
          <StatCard label="Collection rate" value={`${collectionRate}%`} hint="Collected vs. billed" icon={Activity} />
        </StatGrid>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          {/* Ledger */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                wrapperClassName="flex-1 min-w-[200px] max-w-sm"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search receipt, invoice or customer"
                aria-label="Search payments"
              />
              <SelectField wrapperClassName="w-full sm:w-52" value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)} aria-label="Filter by method">
                <option value="ALL">All methods</option>
                {methods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </SelectField>
            </div>
            {visibleRows.length === 0 ? (
              <div className="saas-card">
                <EmptyState icon={CreditCard} title="No payments found" description="No receipts match the current filters." />
              </div>
            ) : (
              <TableCard footer={<span className="text-[12.5px] text-on-surface-variant tabular-nums">{visibleRows.length} of {ledgerRows.length} receipts</span>}>
                <Table>
                  <THead>
                    <Th>Receipt</Th>
                    <Th>Invoice</Th>
                    <Th>Customer</Th>
                    <Th>Method</Th>
                    <Th align="right">Amount</Th>
                    <Th align="right">Actions</Th>
                  </THead>
                  <TBody>
                    {visibleRows.map(({ invoice, payment }) => (
                      <tr key={payment.id} className="cursor-pointer" onClick={() => setDetailRow({ invoice, payment })}>
                        <Td nowrap>
                          <p className="font-mono text-[12.5px] font-semibold tabular-nums">{payment.receiptNo}</p>
                          <p className="text-[12px] text-on-surface-variant">{payment.date}</p>
                        </Td>
                        <Td nowrap onClick={(e) => e.stopPropagation()}>
                          <button type="button" onClick={() => openInvoiceDetail(invoice.id)} className="font-mono text-[12.5px] font-semibold text-primary hover:underline tabular-nums">
                            {invoice.invoiceNo}
                          </button>
                        </Td>
                        <Td>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCustomerProfile(invoice.customerId);
                            }}
                            className="font-medium text-on-surface hover:text-primary hover:underline text-left"
                          >
                            {invoice.customerName}
                          </button>
                          <p className="text-[12px] text-on-surface-variant">by {payment.recordedBy}</p>
                        </Td>
                        <Td nowrap>
                          <StatusBadge tone="neutral" dot={false}>
                            {payment.method}
                          </StatusBadge>
                        </Td>
                        <Td align="right" nowrap className="font-mono font-semibold text-success tabular-nums">
                          {formatNumber(payment.amount, 0)}
                        </Td>
                        <Td align="right" nowrap onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-2">
                            <Button size="sm" icon={FileText} onClick={() => openDocumentPreview({ kind: 'receipt', invoiceId: invoice.id, paymentId: payment.id })}>
                              Receipt PDF
                            </Button>
                            <Button size="sm" icon={Printer} onClick={() => openPrint(invoice.id, payment.id)}>
                              80mm receipt
                            </Button>
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </TBody>
                </Table>
              </TableCard>
            )}
          </div>

          {/* Outstanding */}
          <Card padded={false} className="xl:sticky xl:top-24">
            <CardHeader title="Outstanding balances" hint={`${invoicesWithDue.length} invoice${invoicesWithDue.length === 1 ? '' : 's'} awaiting payment`} icon={History} />
            {invoicesWithDue.length === 0 ? (
              <EmptyState icon={CreditCard} title="All settled" description="No invoices have a balance due." />
            ) : (
              <ul className="divide-y divide-outline-variant max-h-[560px] overflow-y-auto">
                {invoicesWithDue.map((inv) => {
                  const t = computeInvoiceTotals(inv);
                  return (
                    <li key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-on-surface truncate">{inv.customerName}</p>
                        <p className="font-mono text-[11.5px] text-on-surface-variant tabular-nums">{inv.invoiceNo}</p>
                        <p className="font-mono text-[12.5px] font-semibold text-warning tabular-nums mt-0.5">{formatBDT(t.dueAmount, 0)} due</p>
                      </div>
                      <Button
                        size="sm"
                        variant="soft"
                        onClick={() => {
                          setPaymentModalInv(inv);
                          setPayAmount(String(t.dueAmount));
                        }}
                      >
                        Collect
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </PageContainer>

      {detailRow && (
        <Modal
          size="sm"
          icon={CreditCard}
          title="Payment details"
          description={detailRow.payment.receiptNo}
          onClose={() => setDetailRow(null)}
          footer={
            <>
              <Button onClick={() => setDetailRow(null)}>Close</Button>
              <Button icon={Printer} onClick={() => openPrint(detailRow.invoice.id, detailRow.payment.id)}>
                80mm receipt
              </Button>
              <Button
                variant="primary"
                icon={FileText}
                onClick={() => openDocumentPreview({ kind: 'receipt', invoiceId: detailRow.invoice.id, paymentId: detailRow.payment.id })}
              >
                Receipt PDF &amp; share
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5">
            <div className="rounded-xl bg-success-container border border-success-border p-4 text-center">
              <p className="text-[12px] text-on-success-container">Amount received</p>
              <p className="text-[26px] font-semibold tracking-[-0.02em] text-on-success-container tabular-nums">{formatBDT(detailRow.payment.amount, 0)}</p>
            </div>
            <DetailList
              cols={2}
              items={[
                { label: 'Invoice', value: <span className="font-mono">{detailRow.invoice.invoiceNo}</span> },
                { label: 'Customer', value: detailRow.invoice.customerName },
                { label: 'Method', value: detailRow.payment.method },
                { label: 'Date', value: detailRow.payment.date },
                { label: 'Recorded by', value: detailRow.payment.recordedBy },
                { label: 'Note', value: detailRow.payment.note },
              ]}
            />
          </div>
        </Modal>
      )}

      {paymentModalInv && (
        <Modal
          size="sm"
          icon={CreditCard}
          title="Record payment"
          ariaLabel="Record Payment"
          description={`${paymentModalInv.customerName} · ${paymentModalInv.invoiceNo}`}
          onClose={() => setPaymentModalInv(null)}
          footer={
            <>
              <Button onClick={() => setPaymentModalInv(null)}>Cancel</Button>
              <Button variant="primary" type="submit" form="record-payment-form">
                Save &amp; generate receipt
              </Button>
            </>
          }
        >
          <form id="record-payment-form" onSubmit={handleRecordPayment} className="flex flex-col gap-4">
            <div className="rounded-xl bg-warning-container border border-warning-border px-4 py-3 flex items-center justify-between">
              <span className="text-[12.5px] text-on-warning-container">Balance due</span>
              <span className="font-mono text-[15px] font-semibold text-on-warning-container tabular-nums">
                {formatBDT(computeInvoiceTotals(paymentModalInv).dueAmount, 0)}
              </span>
            </div>
            <Field label="Amount (BDT)" required>
              <NumberInput required min="1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="Payment method">
              <SelectField value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                <option value="Cash at Showroom">Cash at Showroom</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Card / POS Terminal">Card / POS Terminal</option>
                <option value="bKash / MFS">bKash / MFS</option>
              </SelectField>
            </Field>
            <Field label="Reference note">
              <input type="text" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Optional transaction or receipt note" className={inputCls} />
            </Field>
          </form>
        </Modal>
      )}
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 5. DELIVERY STATUS VIEW                                                    */
/* ────────────────────────────────────────────────────────────────────────── */
export const DeliveryStatusView: React.FC = () => {
  const {
    role,
    activeShowroom,
    invoices,
    updateInvoiceDelivery,
    updateFormDelivery,
    updateOtherItemDelivery,
    openInvoiceDetail,
  } = useApp();
  const [statusFilter, setStatusFilter] = useState<'ALL' | Invoice['deliveryStatus']>('ALL');
  const [dateDrafts, setDateDrafts] = useState<Record<string, string>>({});
  const [formDateDrafts, setFormDateDrafts] = useState<Record<string, string>>({});
  const [otherDateDrafts, setOtherDateDrafts] = useState<Record<string, string>>({});

  const scoped = useMemo(
    () =>
      invoices.filter((inv) => {
        if (!isSale(inv)) return false; // drafts and voided invoices are not delivered
        if (role === 'staff' && inv.showroomCode !== activeShowroom.code) return false;
        if (statusFilter !== 'ALL' && inv.deliveryStatus !== statusFilter) return false;
        return true;
      }),
    [invoices, role, activeShowroom.code, statusFilter]
  );

  const allStatuses = ['Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue'] as const;
  const scopeAll = invoices.filter((inv) => isSale(inv) && (role === 'admin' || inv.showroomCode === activeShowroom.code));
  const countStatus = (st: string) => scopeAll.filter((inv) => inv.deliveryStatus === st).length;
  const delTone = (st: string): Tone =>
    st === 'Delivered' ? 'success' : st === 'Overdue' ? 'error' : st === 'Out for Delivery' || st === 'Scheduled' ? 'info' : 'warning';

  const renderItemRow = (p: {
    key: string;
    tag: string;
    name: string;
    sub: React.ReactNode;
    status: string;
    date: string;
    dateLabel: string;
    onDate: (v: string) => void;
    onDeliver: () => void;
    onReopen: () => void;
    canDeliver: boolean;
    blockedReason?: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = p.icon;
    const delivered = p.status === 'Delivered';
    return (
      <div key={p.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${delivered ? 'bg-success-container text-success' : 'bg-surface-container text-on-surface-variant'}`}>
            {delivered ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-on-surface truncate">
              <span className="text-[11.5px] font-semibold text-primary mr-1.5 capitalize">{p.tag}</span>
              {p.name}
            </p>
            <p className="text-[12px] text-on-surface-variant">{p.sub}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="date"
            aria-label={p.dateLabel}
            disabled={delivered && role !== 'admin'}
            value={p.date}
            onChange={(e) => p.onDate(e.target.value)}
            className={`${inputCls} !h-8 !w-[148px] !px-2 font-mono !text-[12px]`}
          />
          {!delivered ? (
            <Button
              size="sm"
              variant="primary"
              disabled={!p.canDeliver}
              title={p.canDeliver ? undefined : p.blockedReason}
              onClick={p.onDeliver}
            >
              Deliver
            </Button>
          ) : role === 'admin' ? (
            <>
              <Button size="sm" variant="soft" onClick={p.onDeliver}>
                Correct date
              </Button>
              <Button size="sm" onClick={p.onReopen}>
                Reopen
              </Button>
            </>
          ) : (
            <StatusBadge tone="success">Confirmed · admin only</StatusBadge>
          )}
        </div>
      </div>
    );
  };

  return (
    <AppShell headerContent={<HeaderBar title="Deliveries" subtitle="Confirm handover dates to start each product's warranty" />}>
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard label="Scheduled" value={countStatus('Scheduled')} hint="Date confirmed" icon={Truck} tone="info" onClick={() => setStatusFilter('Scheduled')} />
          <StatCard label="Overdue" value={countStatus('Overdue')} hint="Past expected date" icon={History} tone={countStatus('Overdue') > 0 ? 'error' : 'neutral'} onClick={() => setStatusFilter('Overdue')} />
          <StatCard label="Pending" value={countStatus('Pending')} hint="Awaiting scheduling" icon={Package} tone="warning" onClick={() => setStatusFilter('Pending')} />
          <StatCard label="Delivered" value={countStatus('Delivered')} hint="Warranty countdown active" icon={CheckCircle2} tone="success" onClick={() => setStatusFilter('Delivered')} />
        </StatGrid>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ALL', label: 'All', count: scopeAll.length },
              ...allStatuses.map((st) => ({ value: st, label: st, count: countStatus(st) })),
            ]}
          />
          <span className="text-[12.5px] text-on-surface-variant tabular-nums">{scoped.length} invoice{scoped.length === 1 ? '' : 's'}</span>
        </div>

        {scoped.length === 0 ? (
          <div className="saas-card">
            <EmptyState icon={Truck} title="No deliveries in this view" description="Try a different status filter." />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {scoped.map((inv) => {
              const chosenDate = dateDrafts[inv.id] || inv.actualDeliveryDate || inv.expectedDeliveryDate || getLocalTodayIso();
              const itemStates = [
                ...inv.forms.map((f) => f.deliveryStatus || inv.deliveryStatus),
                ...(inv.otherItems || []).map((o) => o.deliveryStatus || inv.deliveryStatus),
              ];
              const done = itemStates.filter((s) => s === 'Delivered').length;
              const pct = itemStates.length ? Math.round((done / itemStates.length) * 100) : inv.deliveryStatus === 'Delivered' ? 100 : 0;
              const deliverGate = canDeliverInvoiceProducts(inv, role, 'Delivered', inv.deliveryStatus);
              const outGate = canDeliverInvoiceProducts(inv, role, 'Out for Delivery', inv.deliveryStatus);
              return (
                <article key={inv.id} className="saas-card saas-card-float overflow-hidden">
                  <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button type="button" onClick={() => openInvoiceDetail(inv.id)} className="font-mono text-[13px] font-semibold text-primary hover:underline tabular-nums">
                          {inv.invoiceNo}
                        </button>
                        <CodeChip>{inv.showroomCode}</CodeChip>
                        <ProductionStatusPill status={inv.productionStatus} />
                        <DeliveryStatusPill status={inv.deliveryStatus} />
                      </div>
                      <p className="text-[14px] font-semibold text-on-surface mt-1.5">{inv.customerName}</p>
                      <p className="text-[12.5px] text-on-surface-variant flex items-start gap-1.5 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-subtle" />
                        {inv.customerAddress}
                      </p>
                    </div>
                    <div className="text-right text-[12.5px]">
                      <p className="text-on-surface-variant">Expected</p>
                      <p className="font-mono font-semibold text-on-surface tabular-nums">{formatShortDate(inv.expectedDeliveryDate)}</p>
                      {inv.actualDeliveryDate && <p className="font-mono text-success tabular-nums mt-0.5">Delivered {formatShortDate(inv.actualDeliveryDate)}</p>}
                    </div>
                  </div>

                  {itemStates.length > 0 && (
                    <div className="px-5 pt-3 flex items-center gap-3">
                      <div className="relative flex-1 h-1.5 rounded-full bg-surface-container-high">
                        <div className="h-full rounded-full bg-success transition-all duration-700" style={{ width: `${pct}%` }} />
                        <Truck aria-hidden="true" className="absolute -top-[18px] w-4 h-4 text-primary transition-all duration-700" style={{ left: `calc(${pct}% - ${(pct / 100) * 16}px)` }} />
                      </div>
                      <Home aria-hidden="true" className={`w-4 h-4 shrink-0 ${pct === 100 ? 'cf-lit text-success' : 'text-subtle'}`} />
                      <span className="text-[12px] text-on-surface-variant tabular-nums whitespace-nowrap">
                        {done} of {itemStates.length} delivered
                      </span>
                    </div>
                  )}

                  {inv.forms.length === 0 && (inv.otherItems || []).length === 0 ? (
                    <p className="px-5 py-4 text-[13px] text-on-surface-variant">No items on this invoice.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-outline-variant">
                      {inv.forms.map((form) => {
                        const itemStatus = form.deliveryStatus || inv.deliveryStatus;
                        const itemDate = formDateDrafts[form.id] || form.actualDeliveryDate || inv.expectedDeliveryDate || getLocalTodayIso();
                        return renderItemRow({
                          key: form.id,
                          tag: form.formType,
                          name: form.productName,
                          icon: form.formType === 'bed' ? BedDouble : Sofa,
                          sub: itemStatus === 'Delivered' && form.actualDeliveryDate ? `Delivered ${formatShortDate(form.actualDeliveryDate)}` : itemStatus,
                          status: itemStatus,
                          date: itemDate,
                          dateLabel: `Delivery date for ${form.productName}`,
                          onDate: (v) => setFormDateDrafts((prev) => ({ ...prev, [form.id]: v })),
                          onDeliver: () => updateFormDelivery(inv.id, form.id, itemDate, 'Delivered'),
                          onReopen: () => updateFormDelivery(inv.id, form.id, itemDate, 'Scheduled'),
                          canDeliver: canDeliverInvoiceProducts(inv, role, 'Delivered', itemStatus).allowed,
                          blockedReason: deliverGate.reason,
                        });
                      })}
                      {(inv.otherItems || []).map((item) => {
                        const itemStatus = item.deliveryStatus || inv.deliveryStatus;
                        const referredByName = formatOtherItemStaffReference(item);
                        const itemDate = otherDateDrafts[item.id] || item.actualDeliveryDate || inv.expectedDeliveryDate || getLocalTodayIso();
                        return renderItemRow({
                          key: item.id,
                          tag: item.category,
                          name: item.productName,
                          icon: Package,
                          sub: (
                            <>
                              {itemStatus === 'Delivered' && item.actualDeliveryDate ? `Delivered ${formatShortDate(item.actualDeliveryDate)}` : itemStatus}
                              {referredByName ? <span className="text-primary font-medium ml-2">· Referred by {referredByName}</span> : null}
                            </>
                          ),
                          status: itemStatus,
                          date: itemDate,
                          dateLabel: `Delivery date for ${item.productName}`,
                          onDate: (v) => setOtherDateDrafts((prev) => ({ ...prev, [item.id]: v })),
                          onDeliver: () => updateOtherItemDelivery(inv.id, item.id, itemDate, 'Delivered'),
                          onReopen: () => updateOtherItemDelivery(inv.id, item.id, itemDate, 'Scheduled'),
                          canDeliver: canDeliverInvoiceProducts(inv, role, 'Delivered', itemStatus).allowed,
                          blockedReason: deliverGate.reason,
                        });
                      })}
                    </div>
                  )}

                  <div className="px-5 py-3.5 bg-surface-container-low border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-medium text-on-surface-variant">Whole invoice</p>
                      {!deliverGate.allowed && (
                        <StatusBadge tone="warning">
                          Production {inv.productionStatus || 'Not Started'} · Factory Manager must complete production before delivery
                        </StatusBadge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <InvoiceDocumentButtons invoice={inv} kinds={['challan', 'warranty']} />
                      <input
                        type="date"
                        aria-label={`Delivery date for ${inv.invoiceNo}`}
                        disabled={inv.deliveryStatus === 'Delivered' && role !== 'admin'}
                        value={chosenDate}
                        onChange={(e) => setDateDrafts((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                        className={`${inputCls} !h-8 !w-[148px] !px-2 font-mono !text-[12px]`}
                      />
                      {inv.deliveryStatus !== 'Delivered' ? (
                        <>
                          {inv.deliveryStatus !== 'Out for Delivery' && (
                            <Button
                              size="sm"
                              variant="soft"
                              disabled={!outGate.allowed}
                              title={outGate.allowed ? undefined : outGate.reason}
                              onClick={() => updateInvoiceDelivery(inv.id, chosenDate, 'Out for Delivery')}
                            >
                              Out for Delivery
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="primary"
                            icon={Truck}
                            disabled={!deliverGate.allowed}
                            title={deliverGate.allowed ? undefined : deliverGate.reason}
                            onClick={() => updateInvoiceDelivery(inv.id, chosenDate, 'Delivered')}
                          >
                            Deliver all
                          </Button>
                        </>
                      ) : role === 'admin' ? (
                        <>
                          <Button size="sm" variant="soft" onClick={() => updateInvoiceDelivery(inv.id, chosenDate, 'Delivered')}>
                            Correct date
                          </Button>
                          <Button size="sm" onClick={() => updateInvoiceDelivery(inv.id, chosenDate, 'Scheduled')}>
                            Reopen
                          </Button>
                        </>
                      ) : (
                        <StatusBadge tone="success">Locked · admin correction only</StatusBadge>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 6. REPORTS VIEW (Admin)                                                    */
/* ────────────────────────────────────────────────────────────────────────── */
/* ────────────────────────────────────────────────────────────────────────── */
/* 7. ACTIVITY HISTORY VIEW (Admin)                                           */
/* ────────────────────────────────────────────────────────────────────────── */
export const ActivityHistoryView: React.FC = () => {
  const { activities, showrooms, notifications, markAlertsRead, unreadAlertCount } = useApp();
  const [showroomFilter, setShowroomFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');

  const filtered = activities.filter((act) => {
    if (showroomFilter !== 'ALL' && act.showroomCode !== showroomFilter) return false;
    if (typeFilter !== 'ALL' && act.type !== typeFilter) return false;
    return true;
  });

  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;
  useEffect(() => {
    setPage(1);
  }, [showroomFilter, typeFilter]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const typeMeta: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string; tone: Tone }> = {
    invoice: { icon: FileText, label: 'Invoice', tone: 'info' },
    form: { icon: Armchair, label: 'Form', tone: 'gold' },
    payment: { icon: CreditCard, label: 'Payment', tone: 'success' },
    warranty: { icon: ShieldCheck, label: 'Warranty', tone: 'warning' },
    admin: { icon: Settings, label: 'Admin', tone: 'neutral' },
  };
  const iconTile: Record<Tone, string> = {
    info: 'bg-primary-container text-primary',
    gold: 'bg-secondary-container text-secondary',
    success: 'bg-success-container text-success',
    warning: 'bg-warning-container text-warning',
    neutral: 'bg-surface-container text-on-surface-variant',
    error: 'bg-error-container text-error',
  };

  return (
    <AppShell headerContent={<HeaderBar title="Activity" subtitle="Audit trail of invoices, forms, payments and warranty reviews" />}>
      <PageContainer>
        {notifications.length > 0 && (
          <Card padded={false}>
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-outline-variant">
              <div>
                <h3 className="text-[14px] font-semibold text-on-surface">Admin alerts</h3>
                <p className="text-[12px] text-on-surface-variant">Deleted documents, staff and showrooms, and attendance flags · {unreadAlertCount} unread</p>
              </div>
              {unreadAlertCount > 0 && (
                <Button size="sm" onClick={() => void markAlertsRead()}>
                  Mark all read
                </Button>
              )}
            </div>
            <ul className="divide-y divide-outline-variant max-h-[320px] overflow-y-auto">
              {notifications.slice(0, 40).map((n) => (
                <li key={n.id} className="px-5 py-3 flex items-start gap-3 text-[13px]">
                  <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.isRead ? 'bg-outline-variant' : 'bg-error'}`} />
                  <div className="min-w-0 flex-1">
                    <p className={`${n.isRead ? 'font-medium' : 'font-semibold'} text-on-surface`}>{n.title}</p>
                    <p className="text-[12.5px] text-on-surface-variant">{n.message}</p>
                    <p className="text-[11.5px] text-subtle mt-0.5">{n.createdAt.slice(0, 16).replace('T', ' ')}{n.showroomCode ? ` · ${n.showroomCode}` : ''}</p>
                  </div>
                  {!n.isRead && (
                    <Button size="sm" variant="soft" onClick={() => void markAlertsRead([n.id])}>
                      Read
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <SelectField wrapperClassName="w-full sm:w-56" aria-label="Filter activity by showroom" value={showroomFilter} onChange={(e) => setShowroomFilter(e.target.value)}>
            <option value="ALL">All showrooms</option>
            {showrooms.map((s) => (
              <option key={s.id} value={s.code}>
                {s.code} · {s.name}
              </option>
            ))}
          </SelectField>
          <SelectField wrapperClassName="w-full sm:w-52" aria-label="Filter activity by event type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="ALL">All event types</option>
            <option value="invoice">Invoices</option>
            <option value="form">Furniture forms</option>
            <option value="payment">Payments</option>
            <option value="warranty">Warranty</option>
            <option value="admin">Administration</option>
          </SelectField>
          <span className="ml-auto text-[12.5px] text-on-surface-variant tabular-nums">{filtered.length} events</span>
        </div>

        {filtered.length === 0 ? (
          <div className="saas-card">
            <EmptyState icon={Activity} title="No activity found" description="No events match the selected filters." />
          </div>
        ) : (
          <Card padded={false}>
            <ol className="relative">
              {rows.map((act, idx) => {
                const meta = typeMeta[act.type] || { icon: Activity, label: act.type, tone: 'neutral' as Tone };
                const Icon = meta.icon;
                return (
                  <li key={act.id} className="relative flex gap-4 px-5 py-4">
                    {idx < rows.length - 1 && <span aria-hidden="true" className="absolute left-[39px] top-[52px] bottom-[-16px] w-px bg-outline-variant" />}
                    <span className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${iconTile[meta.tone]}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] text-on-surface leading-snug">
                        <span className="font-semibold">{act.actor}</span> {act.message}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <StatusBadge tone={meta.tone} dot={false}>
                          {meta.label}
                        </StatusBadge>
                        <CodeChip>{act.showroomCode}</CodeChip>
                        <span className="text-[12px] text-on-surface-variant tabular-nums">{act.timestamp}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="border-t border-outline-variant px-5 py-3 bg-surface-container-low">
              <Pagination page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="events" />
            </div>
          </Card>
        )}
      </PageContainer>
    </AppShell>
  );
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 8. COMPANY SETTINGS VIEW (Admin)                                           */
/* ────────────────────────────────────────────────────────────────────────── */
export const CompanySettingsView: React.FC = () => {
  const { settings, updateSettings } = useApp();
  const [form, setForm] = useState(settings);
  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings(form);
  };

  const dirty = JSON.stringify(form) !== JSON.stringify(settings);
  const sections = [
    { id: 'identity', label: 'Company identity', icon: Settings },
    { id: 'tax', label: 'Tax and terms', icon: FileText },
    { id: 'contact', label: 'Head office', icon: Phone },
    { id: 'warranty', label: 'Warranty note', icon: ShieldCheck },
  ];
  const jump = (id: string) => document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Settings"
          subtitle="Branding, tax defaults and printed terms"
          actions={
            <Button variant="primary" type="submit" form="settings-form" disabled={!dirty}>
              Save changes
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-8 items-start">
          <nav aria-label="Settings sections" className="lg:sticky lg:top-24 flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => jump(sec.id)}
                className="inline-flex items-center gap-2.5 px-3 h-9 rounded-xl text-[13px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container whitespace-nowrap transition-colors"
              >
                <sec.icon className="w-4 h-4 text-subtle" />
                {sec.label}
              </button>
            ))}
          </nav>

          <div className="flex flex-col gap-6 min-w-0 max-w-3xl">
            <form id="settings-form" onSubmit={handleSave} className="flex flex-col gap-6">
              <Card padded={false}>
                <div id="settings-identity" className="scroll-mt-24" />
                <CardHeader title="Company identity" hint="Shown in the sidebar and on printed documents" icon={Settings} />
                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Company legal name">
                    <input type="text" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="System tagline">
                    <input type="text" value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className={inputCls} />
                  </Field>
                </div>
              </Card>

              <Card padded={false}>
                <div id="settings-tax" className="scroll-mt-24" />
                <CardHeader title="Tax and terms" hint="Defaults applied to new invoices" icon={FileText} />
                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Default VAT rate (%)">
                    <NumberInput step="0.5" value={form.defaultVatRate} onChange={(e) => setForm({ ...form, defaultVatRate: Number(e.target.value) || 0 })} className={`${inputCls} font-mono`} />
                  </Field>
                  <Field label="Terms version tag">
                    <input type="text" value={form.termsVersion} onChange={(e) => setForm({ ...form, termsVersion: e.target.value })} className={`${inputCls} font-mono`} />
                  </Field>
                </div>
              </Card>

              <Card padded={false}>
                <div id="settings-contact" className="scroll-mt-24" />
                <CardHeader title="Head office" hint="Printed in invoice headers" icon={Phone} />
                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Phone">
                    <input type="text" value={form.headOfficePhone} onChange={(e) => setForm({ ...form, headOfficePhone: e.target.value })} className={`${inputCls} font-mono`} />
                  </Field>
                  <Field label="Email">
                    <input type="email" value={form.headOfficeEmail} onChange={(e) => setForm({ ...form, headOfficeEmail: e.target.value })} className={inputCls} />
                  </Field>
                </div>
              </Card>

              <Card padded={false}>
                <div id="settings-warranty" className="scroll-mt-24" />
                <CardHeader title="Warranty disclaimer" hint="Summary shown on invoices and warranty documents" icon={ShieldCheck} />
                <div className="p-5">
                  <Field label="Coverage disclaimer summary">
                    <textarea rows={4} value={form.warrantyNote} onChange={(e) => setForm({ ...form, warrantyNote: e.target.value })} className={textareaCls} />
                  </Field>
                </div>
              </Card>

              <div className="flex items-center justify-end gap-3">
                {dirty && <span className="text-[12.5px] text-on-surface-variant">You have unsaved changes</span>}
                <Button variant="primary" type="submit" disabled={!dirty}>
                  Save changes
                </Button>
              </div>
            </form>

            <YearClosing />
          </div>
        </div>
      </PageContainer>

    </AppShell>
  );
};


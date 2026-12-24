import React, { useEffect, useMemo, useState } from 'react';
import { NumberInput } from '../components/NumberInput';
import {
  CheckCircle2,
  ClipboardEdit,
  CreditCard,
  Info,
  ReceiptText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  Button,
  Card,
  CardHeader,
  CodeChip,
  EmptyState,
  Field,
  HeaderBar,
  inputCls,
  Notice,
  PageContainer,
  SearchInput,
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
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { openDocumentPreview } from '../components/documents/documentStore';
import { formatBDT, formatShortDate } from '../data/seedData';
import { ServiceChargeRecord, ServiceChargeStatus } from '../types';
import { matchesCustomerSearch } from '../utils/phone';
import { aggregateServiceCharges } from '../utils/serviceCharges';
import { APP_REFERENCE_TODAY_ISO } from '../utils/warranty';

function getServiceStatusBadgeClass(status: ServiceChargeStatus): string {
  switch (status) {
    case 'Paid':
      return 'bg-success-container text-on-success-container border border-success-border';
    case 'Partially Paid':
      return 'bg-warning-container text-on-warning-container border border-warning-border';
    case 'Unpaid':
      return 'bg-error-container text-on-error-container border border-error-border';
  }
}

export const ServiceChargesView: React.FC = () => {
  const {
    role,
    activeShowroom,
    showrooms,
    invoices,
    serviceCharges,
    editServiceChargeDetails,
    addServiceChargePayment,
    openWarrantyClaim,
    openInvoiceDetail,
    setActiveSection,
    showToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ServiceChargeStatus>('ALL');
  const [showroomFilter, setShowroomFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string>(serviceCharges[0]?.id || '');

  // Edit details state
  const [editDesc, setEditDesc] = useState('');
  const [editAmount, setEditAmount] = useState('');

  // Collect payment state
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(APP_REFERENCE_TODAY_ISO);
  const [payMethod, setPayMethod] = useState('Cash at Showroom');
  const [payNote, setPayNote] = useState('');

  const roleScopedRecords = useMemo(() => {
    return serviceCharges.filter((r) => {
      if (role === 'staff' && r.showroomCode !== activeShowroom.code) return false;
      if (role === 'admin' && showroomFilter !== 'ALL' && r.showroomCode !== showroomFilter) {
        return false;
      }
      return true;
    });
  }, [serviceCharges, role, activeShowroom.code, showroomFilter]);

  const kpis = useMemo(() => aggregateServiceCharges(roleScopedRecords), [roleScopedRecords]);

  const visibleRecords = useMemo(() => {
    return roleScopedRecords.filter((r) => {
      if (statusFilter !== 'ALL' && r.paymentStatus !== statusFilter) return false;
      if (search.trim()) {
        return matchesCustomerSearch(search, {
          name: r.customerName,
          phone: r.customerPhone,
          extra: `${r.id} ${r.complaintId} ${r.invoiceNo} ${r.productName} ${r.description}`,
        });
      }
      return true;
    });
  }, [roleScopedRecords, statusFilter, search]);

  const activeRecord: ServiceChargeRecord | null = useMemo(
    () => visibleRecords.find((r) => r.id === selectedId) || visibleRecords[0] || null,
    [visibleRecords, selectedId]
  );

  useEffect(() => {
    if (!activeRecord) return;
    setEditDesc(activeRecord.description);
    setEditAmount(String(activeRecord.chargeAmount));
    setPayAmount(activeRecord.remainingAmount > 0 ? String(activeRecord.remainingAmount) : '');
    setPayDate(APP_REFERENCE_TODAY_ISO);
    setPayNote('');
  }, [
    activeRecord?.id,
    activeRecord?.description,
    activeRecord?.chargeAmount,
    activeRecord?.remainingAmount,
  ]);

  const handleEditDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    const parsed = Number(editAmount);
    const res = await editServiceChargeDetails(activeRecord.id, editDesc, parsed);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    showToast(
      `Updated ${res.record.id} (${formatBDT(res.record.chargeAmount, 0)}) without altering past payments.`
    );
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    const parsed = Number(payAmount);
    const res = await addServiceChargePayment(activeRecord.id, {
      amount: parsed,
      method: payMethod,
      date: payDate,
      note: payNote,
    });
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    setPayNote('');
    setPayAmount(res.record.remainingAmount > 0 ? String(res.record.remainingAmount) : '');
    showToast(
      `Collected ${formatBDT(parsed, 0)} on ${res.record.id} · Status: ${res.record.paymentStatus}.`
    );
  };

  const svcTone = (st: string): Tone => (st === 'Paid' ? 'success' : st === 'Partially Paid' ? 'warning' : 'error');
  const linkedInvoice = activeRecord ? invoices.find((i) => i.invoiceNo === activeRecord.invoiceNo) : undefined;

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Service charges"
          subtitle={
            role === 'admin'
              ? 'Repair and service fees, kept separate from furniture invoices'
              : `${activeShowroom.name} (${activeShowroom.code}) service fees`
          }
          actions={
            <Button icon={ShieldAlert} onClick={() => setActiveSection('warranty')}>
              Warranty claims desk
            </Button>
          }
        />
      }
    >
      <PageContainer>
        <Notice tone="info" icon={Info}>
          Service charges sync with warranty complaints but stay separate from original invoices, invoice payments, A4 PDFs and 80mm receipts. Fixed product warranty dates never change.
        </Notice>

        <StatGrid cols={4}>
          <StatCard label="Total billed" value={formatBDT(kpis.totalBilled, 0)} hint={`${kpis.totalCount} record${kpis.totalCount === 1 ? '' : 's'}`} icon={Wallet} tone="gold" />
          <StatCard label="Collected" value={formatBDT(kpis.totalCollected, 0)} hint={`${kpis.paidCount} fully paid`} icon={CheckCircle2} tone="success" />
          <StatCard label="Remaining" value={formatBDT(kpis.totalOutstanding, 0)} hint={`${kpis.unpaidCount} unpaid · ${kpis.partiallyPaidCount} partial`} icon={CreditCard} tone={kpis.totalOutstanding > 0 ? 'warning' : 'neutral'} />
          <StatCard
            label="Scope"
            value={role === 'admin' ? (showroomFilter === 'ALL' ? 'All showrooms' : showroomFilter) : activeShowroom.code}
            hint={role === 'admin' ? 'Admin full visibility' : 'Assigned showroom only'}
            icon={ShieldCheck}
            tone="neutral"
          />
        </StatGrid>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            wrapperClassName="flex-1 min-w-[220px] max-w-md"
            type="search"
            aria-label="Search service charges"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search service ID, complaint, invoice, customer or mobile"
          />
          <SelectField wrapperClassName="w-full sm:w-48" aria-label="Filter by payment status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ServiceChargeStatus)}>
            <option value="ALL">All payment statuses</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Partially Paid">Partially paid</option>
            <option value="Paid">Paid</option>
          </SelectField>
          {role === 'admin' && (
            <SelectField wrapperClassName="w-full sm:w-52" aria-label="Filter service charges by showroom" value={showroomFilter} onChange={(e) => setShowroomFilter(e.target.value)}>
              <option value="ALL">All showrooms</option>
              {showrooms.map((sr) => (
                <option key={sr.id} value={sr.code}>
                  {sr.code} · {sr.name}
                </option>
              ))}
            </SelectField>
          )}
          <span className="ml-auto text-[12.5px] text-on-surface-variant tabular-nums">{visibleRecords.length} showing</span>
        </div>

        {visibleRecords.length === 0 ? (
          <div className="saas-card">
            <EmptyState
              icon={Wallet}
              title="No service charges match your filters"
              description="Add a repair or service fee from a warranty claim to track it here."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_460px] gap-6 items-start">
            <TableCard>
              <Table>
                <THead>
                  <Th>Service</Th>
                  <Th>Customer &amp; product</Th>
                  <Th align="right">Charge</Th>
                  <Th align="right">Remaining</Th>
                  <Th>Status</Th>
                </THead>
                <TBody>
                  {visibleRecords.map((rec) => {
                    const isSelected = activeRecord?.id === rec.id;
                    return (
                      <tr
                        key={rec.id}
                        onClick={() => setSelectedId(rec.id)}
                        className={`cursor-pointer ${isSelected ? '!bg-primary-container/60' : ''}`}
                        aria-selected={isSelected}
                      >
                        <Td nowrap>
                          <p className="font-mono text-[12.5px] font-semibold text-primary">{rec.id}</p>
                          <p className="text-[12px] text-on-surface-variant tabular-nums">{formatShortDate(rec.createdDate)}</p>
                        </Td>
                        <Td className="max-w-[260px]">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-on-surface truncate">{rec.customerName}</p>
                            <CodeChip>{rec.showroomCode}</CodeChip>
                          </div>
                          <p className="text-[12px] text-on-surface-variant truncate">{rec.productName}</p>
                        </Td>
                        <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                          {formatBDT(rec.chargeAmount, 0)}
                        </Td>
                        <Td align="right" nowrap className="font-mono font-semibold tabular-nums">
                          <span className={rec.remainingAmount > 0 ? 'text-warning' : 'text-success'}>{formatBDT(rec.remainingAmount, 0)}</span>
                        </Td>
                        <Td nowrap>
                          <StatusBadge tone={svcTone(rec.paymentStatus)}>{rec.paymentStatus}</StatusBadge>
                        </Td>
                      </tr>
                    );
                  })}
                </TBody>
              </Table>
            </TableCard>

            {activeRecord && (
              <aside aria-label="Selected Service Charge Management" className="flex flex-col gap-4 xl:sticky xl:top-24">
                <Card padded={false}>
                  <div className="px-5 pt-5 pb-4 border-b border-outline-variant">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[13px] font-semibold text-primary">{activeRecord.id}</span>
                      <StatusBadge tone={svcTone(activeRecord.paymentStatus)}>{activeRecord.paymentStatus}</StatusBadge>
                      <CodeChip>{activeRecord.showroomCode}</CodeChip>
                    </div>
                    <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-on-surface mt-1.5">{activeRecord.customerName}</h3>
                    <p className="text-[12.5px] text-on-surface-variant">
                      {activeRecord.productName} · {activeRecord.customerPhone}
                    </p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <Button size="sm" icon={ShieldAlert} onClick={() => openWarrantyClaim(activeRecord.complaintId)}>
                        Complaint {activeRecord.complaintId}
                      </Button>
                      {linkedInvoice && (
                        <Button size="sm" icon={ReceiptText} onClick={() => openInvoiceDetail(linkedInvoice.id)}>
                          Invoice
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-outline-variant border-b border-outline-variant">
                    <div className="px-5 py-3.5">
                      <p className="text-[12px] text-on-surface-variant">Charge</p>
                      <p className="font-mono text-[15px] font-semibold tabular-nums">{formatBDT(activeRecord.chargeAmount, 0)}</p>
                    </div>
                    <div className="px-5 py-3.5">
                      <p className="text-[12px] text-on-surface-variant">Paid</p>
                      <p className="font-mono text-[15px] font-semibold tabular-nums text-success">{formatBDT(activeRecord.amountPaid, 0)}</p>
                    </div>
                    <div className="px-5 py-3.5">
                      <p className="text-[12px] text-on-surface-variant">Remaining</p>
                      <p className={`font-mono text-[15px] font-semibold tabular-nums ${activeRecord.remainingAmount > 0 ? 'text-warning' : 'text-success'}`}>
                        {formatBDT(activeRecord.remainingAmount, 0)}
                      </p>
                    </div>
                  </div>

                  <div className="p-5">
                    {activeRecord.remainingAmount <= 0 ? (
                      <Notice tone="success" icon={CheckCircle2} title="Paid in full">
                        All {formatBDT(activeRecord.chargeAmount, 0)} has been collected and synced with complaint {activeRecord.complaintId}.
                      </Notice>
                    ) : (
                      <form onSubmit={handleRecordPayment} className="flex flex-col gap-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[13.5px] font-semibold text-on-surface">Collect payment</h4>
                          <div className="flex items-center gap-1.5">
                            <Button size="sm" onClick={() => setPayAmount(String(Math.round(activeRecord.remainingAmount * 0.5)))}>
                              50%
                            </Button>
                            <Button size="sm" variant="soft" onClick={() => setPayAmount(String(activeRecord.remainingAmount))}>
                              Full {formatBDT(activeRecord.remainingAmount, 0)}
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Amount (BDT)" required>
                            <NumberInput required min={1} max={activeRecord.remainingAmount} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono`} />
                          </Field>
                          <Field label="Payment date" required>
                            <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className={`${inputCls} font-mono`} />
                          </Field>
                        </div>
                        <Field label="Payment method">
                          <SelectField value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                            <option>Cash at Showroom</option>
                            <option>Mobile Banking (bKash / Nagad)</option>
                            <option>Card / POS Terminal</option>
                            <option>Bank Transfer (BEFTN / NPSB)</option>
                          </SelectField>
                        </Field>
                        <Field label="Note" hint="Optional">
                          <input type="text" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Receipt or transaction reference" className={inputCls} />
                        </Field>
                        <Button variant="primary" type="submit" className="w-full">
                          Record service payment
                        </Button>
                      </form>
                    )}
                  </div>
                </Card>

                <Card padded={false}>
                  <CardHeader title="Service details" hint="Editing recalculates the balance without duplicating payments" icon={ClipboardEdit} />
                  <form onSubmit={handleEditDetails} className="p-5 flex flex-col gap-4">
                    <Field label="Service / repair description" required>
                      <input type="text" required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Total charge (BDT)" required>
                      <NumberInput required min={Math.max(1, activeRecord.amountPaid)} step="100" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className={`${inputCls} font-mono`} />
                    </Field>
                    <Button type="submit" className="self-end">
                      Save details
                    </Button>
                  </form>
                </Card>

                <Card padded={false}>
                  <CardHeader title="Payment history" hint={`${activeRecord.payments.length} payment${activeRecord.payments.length === 1 ? '' : 's'}`} icon={CreditCard} />
                  {activeRecord.payments.length === 0 ? (
                    <p className="px-5 py-6 text-[13px] text-on-surface-variant">No payments collected for {activeRecord.id} yet.</p>
                  ) : (
                    <ul className="divide-y divide-outline-variant">
                      {activeRecord.payments.map((sp) => (
                        <li key={sp.id} className="px-5 py-3 flex items-start justify-between gap-3 text-[13px]">
                          <div className="min-w-0">
                            <p className="font-medium text-on-surface">{sp.method}</p>
                            <p className="text-[12px] text-on-surface-variant">
                              {formatShortDate(sp.date)} · {sp.recordedBy}
                            </p>
                            {sp.note && <p className="text-[12px] text-on-surface-variant">{sp.note}</p>}
                          </div>
                          <div className="flex flex-col items-end gap-1.5">
                            <span className="font-mono font-semibold text-success tabular-nums">{formatBDT(sp.amount, 0)}</span>
                            <Button
                              size="sm"
                              icon={ReceiptText}
                              onClick={() => openDocumentPreview({ kind: 'service_receipt', invoiceId: '', paymentId: sp.id, serviceChargeId: activeRecord.id })}
                            >
                              Receipt PDF
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </aside>
            )}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
};

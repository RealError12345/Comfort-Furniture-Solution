import { WHOLE_TAKA_MESSAGE } from '../utils/paymentEdit';
import { DeliveryTime } from '../components/DeliveryTime';
import { CountUp } from '../components/Motion';
import React, { useEffect, useMemo, useState } from 'react';
import { NumberInput } from '../components/NumberInput';
import { AlertTriangle, ArrowLeft, Ban, BedDouble, CheckCircle2, CreditCard, Edit3, FileText, History, Lock, Package, Printer, Receipt, ShieldCheck, Sofa, Trash2, Truck, UserCheck, X } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EditablePaymentRow } from '../components/EditablePaymentRow';
import {
  DeliveryStatusPill,
  ProductionProgressTrack,
  ProductionStatusPill,
} from '../components/ProductionTracker';
import { InvoiceDocumentButtons } from '../components/documents/InvoiceDocumentButtons';
import { openDocumentPreview, setPlannedAdvance } from '../components/documents/documentStore';
import { Avatar, Button, Card, CardHeader, DetailList, HeaderBar, PageContainer, SelectField, StatusBadge } from '../components/ui';
import { canAccessShowroomInvoice, useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT, formatShortDate, getLocalTodayIso } from '../data/seedData';
import { canPerformPermission } from '../services/authContract';
import { Invoice, PaymentStage } from '../types';
import { hasOtherItemSoAttachments } from '../utils/formSpecSummary';
import { canDeliverInvoiceProducts } from '../utils/productionStatus';
import {
  computeOtherProductItemTotal,
  formatInvoiceItemsSummary,
  formatOtherItemStaffReference,
  formatWarrantyLabel,
  getEffectiveWarrantyMonths,
} from '../utils/otherProducts';
import { validateBangladeshiPhone } from '../utils/phone';

type Step2Tab = 'payments' | 'delivery' | 'revisions';

export const InvoiceDetailView: React.FC = () => {
  const {
    role,
    activeShowroom,
    activeStaff,
    showrooms,
    invoices,
    selectedInvoiceId,
    setActiveSection,
    openInvoiceDraft,
    openCustomerProfile,
    setPrintModal,
    saveInvoice,
    addPaymentToInvoice,
    updateInvoiceDelivery,
    updateFormDelivery,
    updateOtherItemDelivery,
    updateInvoiceRevision,
    voidInvoice,
    deleteDraftInvoice,
    showToast,
    updateProductionStatus,
  } = useApp();

  // Step 2 (Payments, Delivery & Revisions) is ALWAYS the primary active workspace on entry
  const [activeTab, setActiveTab] = useState<Step2Tab>('payments');
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | undefined>(undefined);

  // Payment entry state
  const [payStage, setPayStage] = useState<PaymentStage>('Partial');
  const [payDate, setPayDate] = useState<string>(() => getLocalTodayIso());
  const [payAmount, setPayAmount] = useState<string>('');
  const [payMethod, setPayMethod] = useState<string>('Cash at Showroom');
  const [payNote, setPayNote] = useState<string>('');

  // Delivery entry state
  const invoice = invoices.find((i) => i.id === selectedInvoiceId) || invoices[0];
  const [expectedDeliveryInput, setExpectedDeliveryInput] = useState(
    invoice?.expectedDeliveryDate || getLocalTodayIso(7)
  );
  const [deliveryDateInput, setDeliveryDateInput] = useState(
    invoice?.actualDeliveryDate || invoice?.expectedDeliveryDate || getLocalTodayIso()
  );
  const [deliveryStatusInput, setDeliveryStatusInput] = useState<Invoice['deliveryStatus']>(
    invoice?.deliveryStatus || 'Scheduled'
  );
  const [deliveryNotesInput, setDeliveryNotesInput] = useState<string>(
    invoice?.deliveryNotes || ''
  );
  const [formDeliveryState, setFormDeliveryState] = useState<
    Record<string, { status: Invoice['deliveryStatus']; date: string; note: string }>
  >({});

  // Revision inline edit state
  const [revCustomerName, setRevCustomerName] = useState<string>('');
  const [revExpectedDate, setRevExpectedDate] = useState<string>('');
  const [revCustomerPhone, setRevCustomerPhone] = useState<string>('');
  const [revCustomerEmail, setRevCustomerEmail] = useState<string>('');
  const [revCustomerAddress, setRevCustomerAddress] = useState<string>('');
  const [revDeliveryFee, setRevDeliveryFee] = useState<string>('0');
  const [revDiscount, setRevDiscount] = useState<string>('0');
  const [revPaymentNotes, setRevPaymentNotes] = useState<string>('');
  const [revReason, setRevReason] = useState<string>('');

  // Draft advance payment edit state
  const [draftAdvAmount, setDraftAdvAmount] = useState<string>('');
  const [draftAdvMethod, setDraftAdvMethod] = useState<string>('Bank Transfer (BEFTN / NPSB)');
  const [savingDraftAdv, setSavingDraftAdv] = useState<boolean>(false);

  // Admin void/delete confirmation
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState(false);
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [nextProdStatus, setNextProdStatus] = useState<'Not Started' | 'In Progress' | 'Completed'>('In Progress');
  const [prodNoteInput, setProdNoteInput] = useState('');
  const [savingProd, setSavingProd] = useState(false);

  useEffect(() => {
    if (!invoice) return;
    setExpectedDeliveryInput(invoice.expectedDeliveryDate || getLocalTodayIso(7));
    setDeliveryDateInput(invoice.actualDeliveryDate || invoice.expectedDeliveryDate || getLocalTodayIso());
    setDeliveryStatusInput(invoice.deliveryStatus || 'Scheduled');
    setDeliveryNotesInput(invoice.deliveryNotes || '');

    const nextFormStates: Record<
      string,
      { status: Invoice['deliveryStatus']; date: string; note: string }
    > = {};
    invoice.forms.forEach((f) => {
      nextFormStates[f.id] = {
        status: f.deliveryStatus || invoice.deliveryStatus || 'Scheduled',
        date: f.actualDeliveryDate || invoice.expectedDeliveryDate || getLocalTodayIso(),
        note: f.deliveryNote || '',
      };
    });
    (invoice.otherItems || []).forEach((item) => {
      nextFormStates[item.id] = {
        status: item.deliveryStatus || invoice.deliveryStatus || 'Scheduled',
        date: item.actualDeliveryDate || invoice.expectedDeliveryDate || getLocalTodayIso(),
        note: item.deliveryNote || '',
      };
    });
    setFormDeliveryState(nextFormStates);

    setRevCustomerName(invoice.customerName || '');
    setRevExpectedDate(invoice.expectedDeliveryDate || '');
    setRevCustomerPhone(invoice.customerPhone || '');
    setRevCustomerEmail(invoice.customerEmail || '');
    setRevCustomerAddress(invoice.customerAddress || '');
    setRevDeliveryFee(String(invoice.deliveryFee ?? 0));
    setRevDiscount(String(invoice.discount ?? 0));
    setRevPaymentNotes(invoice.paymentNotes || '');
    setRevReason('');

    setDraftAdvAmount(
      invoice.plannedAdvance && invoice.plannedAdvance.amount > 0
        ? String(invoice.plannedAdvance.amount)
        : ''
    );
    setDraftAdvMethod(invoice.plannedAdvance?.method || 'Bank Transfer (BEFTN / NPSB)');

    setSelectedReceiptId(undefined);
    setActiveTab('payments');
  }, [invoice?.id]);

  useEffect(() => {
    if (!invoice) return;
    setDeliveryStatusInput(invoice.deliveryStatus || 'Scheduled');
  }, [invoice?.deliveryStatus, invoice?.actualDeliveryDate]);

  useEffect(() => {
    if (!voidModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVoidModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voidModalOpen]);

  const incompleteWarnings = useMemo(() => {
    if (!invoice) return [];
    const warnings: string[] = [];
    if (invoice.voided) {
      warnings.push('This invoice has been voided by Central Admin.');
    }
    if (invoice.status === 'Draft') {
      warnings.push('Invoice is still a Draft. Finalize before official customer handover.');
    }
    if (invoice.forms.length === 0 && (invoice.otherItems || []).length === 0) {
      warnings.push('No Bed/Sofa order forms or Other Products have been added yet.');
    }
    const unfinishedForms = invoice.forms.filter((f) => f.status === 'Unfinished');
    if (unfinishedForms.length > 0) {
      warnings.push(
        `${unfinishedForms.length} attached product form${
          unfinishedForms.length === 1 ? ' is' : 's are'
        } still marked Unfinished.`
      );
    }
    if (!invoice.customerPhone?.trim() || !invoice.customerAddress?.trim()) {
      warnings.push('Customer mobile number or delivery address is incomplete.');
    }
    return warnings;
  }, [invoice]);

  if (!invoice) {
    return (
      <AppShell
        headerContent={
          <div className="min-w-0">
            <h1 className="font-display text-[19px] font-semibold text-on-surface truncate">
              Invoice Detail
            </h1>
            <p className="text-[12.5px] text-on-surface-variant truncate">Invoice record not found.</p>
          </div>
        }
      >
        <div className="p-8 text-center">
          <p className="text-[13.5px] text-on-surface-variant mb-4">Invoice not found.</p>
          <button
            type="button"
            onClick={() => setActiveSection('invoices')}
            className="px-4 py-2 rounded-xl bg-primary text-on-solid text-[13px] font-semibold"
          >
            Back to Invoices
          </button>
        </div>
      </AppShell>
    );
  }

  const showroom = showrooms.find((s) => s.code === invoice.showroomCode) || showrooms[0];
  const totals = computeInvoiceTotals(invoice);
  const selectedPayment =
    invoice.payments.find((p) => p.id === selectedReceiptId) || invoice.payments[0];
  const canVoidOrDelete = canPerformPermission(role, 'void_or_delete_invoice');
  const hasShowroomAccess = canAccessShowroomInvoice(role, activeShowroom.code, invoice.showroomCode);
  const canEditThisInvoice = !invoice.voided && hasShowroomAccess;

  const handleStageChange = (stage: PaymentStage) => {
    setPayStage(stage);
    if (stage === 'Final Settlement' && totals.dueAmount > 0) {
      setPayAmount(String(totals.dueAmount));
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invoice.voided) {
      showToast('Cannot record payments on a voided invoice.');
      return;
    }
    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0) {
      showToast('Enter a valid payment amount greater than zero.');
      return;
    }
    if (!Number.isInteger(amt)) {
      showToast(WHOLE_TAKA_MESSAGE);
      return;
    }
    if (amt > totals.dueAmount && totals.dueAmount > 0) {
      showToast(
        `Payment exceeds outstanding balance (${formatBDT(totals.dueAmount)}). Adjust amount.`
      );
      return;
    }
    const actor = activeStaff.name;
    const ok = await addPaymentToInvoice(invoice.id, {
      date: payDate || new Date().toISOString().slice(0, 10),
      amount: amt,
      method: payMethod,
      stage: payStage,
      note: payNote.trim() || `${payStage} recorded via ${payMethod}`,
      recordedBy: actor,
    });
    if (ok) {
      setPayAmount('');
      setPayNote('');
    }
  };

  const handleDeliveryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateInvoiceDelivery(
      invoice.id,
      deliveryDateInput,
      deliveryStatusInput,
      deliveryNotesInput.trim(),
      expectedDeliveryInput
    );
  };

  const handleRevisionSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditThisInvoice) {
      showToast('Permission denied for editing this showroom invoice.');
      return;
    }
    const phoneCheck = validateBangladeshiPhone(revCustomerPhone);
    if (!phoneCheck.valid) {
      showToast(phoneCheck.error || 'Enter a valid Bangladeshi mobile number.');
      return;
    }
    if (!revReason.trim()) {
      showToast('Please enter a revision reason so financial/order history remains traceable.');
      return;
    }
    const ok = await updateInvoiceRevision(
      invoice.id,
      {
        customerName: revCustomerName.trim() || invoice.customerName,
        customerEmail: revCustomerEmail.trim() || undefined,
        expectedDeliveryDate: revExpectedDate,
        customerPhone: revCustomerPhone.trim(),
        customerAddress: revCustomerAddress.trim(),
        deliveryFee: Math.max(0, Math.round(parseFloat(revDeliveryFee) || 0)),
        discount: Math.max(0, Math.round(parseFloat(revDiscount) || 0)),
        paymentNotes: revPaymentNotes.trim(),
      },
      revReason
    );
    if (ok) {
      setRevReason('');
    }
  };

  const handleOpenPrintOverlay = (
    type: 'a4-complete' | 'a4-financial' | 'thermal-80mm',
    receiptId?: string
  ) => {
    if (receiptId) setSelectedReceiptId(receiptId);
    setPrintModal({ type, invoiceId: invoice.id, receiptId, returnSection: 'invoice-detail' });
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidReasonInput.trim()) {
      showToast('Please provide a reason for voiding this invoice.');
      return;
    }
    const ok = await voidInvoice(invoice.id, voidReasonInput);
    if (ok) {
      setVoidModalOpen(false);
      setVoidReasonInput('');
    }
  };

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title={
            <span className="inline-flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveSection('invoices')}
                aria-label="Back to invoices"
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-outline bg-surface text-on-surface hover:bg-surface-container-low shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums">{invoice.invoiceNo}</span>
            </span>
          }
          badge={
            <>
              {invoice.voided ? (
                <StatusBadge tone="error">Voided</StatusBadge>
              ) : (
                <StatusBadge tone={totals.paymentStatus === 'Paid' ? 'success' : totals.paymentStatus === 'Partially Paid' ? 'warning' : 'error'}>
                  {totals.paymentStatus}
                </StatusBadge>
              )}
              <StatusBadge tone="neutral" dot={false}>{invoice.status}</StatusBadge>
              {invoice.status === 'Finalized' && !invoice.voided && (
                <>
                  <ProductionStatusPill status={invoice.productionStatus} />
                  <DeliveryStatusPill status={invoice.deliveryStatus} />
                </>
              )}
            </>
          }
          subtitle={
            <>
              {formatInvoiceItemsSummary(invoice)} · Delivery {invoice.deliveryStatus} (expected {formatShortDate(invoice.expectedDeliveryDate)})
            </>
          }
          actions={
            <>
              {canEditThisInvoice ? (
                <Button icon={Edit3} onClick={() => openInvoiceDraft(invoice.id)}>
                  Edit invoice
                </Button>
              ) : (
                !invoice.voided && (
                  <StatusBadge tone="neutral" dot={false}>
                    <Lock className="w-3 h-3" />
                    Read-only ({invoice.showroomCode})
                  </StatusBadge>
                )
              )}
              <a
                href="#print-documents-section"
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-[13px] font-semibold bg-primary text-on-primary hover:bg-primary-hover shadow-[var(--shadow-sm)] transition-colors"
              >
                <Printer className="w-4 h-4" />
                Print &amp; previews
              </a>
            </>
          }
        />
      }
    >
      <PageContainer wide>
        {invoice.voided && (
          <div className="rounded-xl border border-error-border bg-error-container px-4 py-3 flex items-start gap-3">
            <Ban className="w-5 h-5 text-error shrink-0 mt-0.5" />
            <div className="text-[13px] text-on-error-container">
              <p className="font-bold">
                Invoice Voided by {invoice.voidedBy || 'Central Admin'} ({invoice.voidedAt})
              </p>
              <p className="mt-0.5">Reason: {invoice.voidReason}</p>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        <div className="flex flex-col gap-6 min-w-0">
          <Card padded={false}>
            <CardHeader title={`Order items (${invoice.forms.length + (invoice.otherItems || []).length})`} icon={Package} />
            <div className="p-5">
            {invoice.status === 'Finalized' && !invoice.voided && (
              <div className="mb-4 flex flex-col gap-2">
                <ProductionProgressTrack
                  invoiceNo={invoice.invoiceNo}
                  status={invoice.productionStatus}
                  updatedAt={invoice.productionUpdatedAt}
                  updatedBy={invoice.productionUpdatedBy}
                  note={invoice.productionNote}
                  logs={invoice.productionLogs}
                />
                {role === 'admin' && (
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="soft"
                      onClick={() => {
                        setNextProdStatus(invoice.productionStatus || 'Not Started');
                        setProdNoteInput('');
                        setProdModalOpen(true);
                      }}
                    >
                      Admin Correction: Update Production Status
                    </Button>
                  </div>
                )}
              </div>
            )}
            {/* Order Items List (Bed/Sofa Forms + Direct Other Products) */}
            <div className="lg:col-span-7 flex flex-col gap-2">
              {invoice.forms.length === 0 && (invoice.otherItems || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-outline bg-surface-container-low p-4 text-[13px] text-on-surface-variant">
                  No products attached yet. Click &ldquo;Edit Invoice&rdquo; above to add Beds,
                  Sofas, or Other Products.
                </div>
              ) : (
                <div className="divide-y divide-surface-container border border-outline-variant rounded-xl overflow-hidden bg-surface">
                  {invoice.forms.map((form, idx) => {
                    const qty = Math.max(1, Number(form.quantity) || 1);
                    const unitPrice = Number(form.unitPrice) || 0;
                    const lineTotal = unitPrice * qty;
                    const title = form.productTitle?.trim() || form.productName;
                    return (
                      <div
                        key={form.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              form.formType === 'bed'
                                ? 'bg-primary-container text-primary'
                                : 'bg-success-container text-success-strong'
                            }`}
                          >
                            {form.formType === 'bed' ? (
                              <BedDouble className="w-4 h-4" />
                            ) : (
                              <Sofa className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-on-surface truncate">
                              {form.formType === 'bed' ? 'Bed' : 'Sofa'} #{idx + 1}: {title}{' '}
                              <span className="font-mono text-[11.5px] text-primary">
                                × {qty}
                              </span>
                            </p>
                            {form.description?.trim() && (
                              <p className="text-[11.5px] text-tertiary truncate">
                                {form.description.trim()}
                              </p>
                            )}
                            <p className="text-[11.5px] text-on-surface-variant">
                              Spec: {form.status} · Warranty:{' '}
                              <span className="font-medium text-on-surface">
                                {formatWarrantyLabel(getEffectiveWarrantyMonths(form))}
                              </span>{' '}
                              · Delivery:{' '}
                              <span
                                className={
                                  form.deliveryStatus === 'Delivered'
                                    ? 'text-success font-semibold'
                                    : 'text-on-surface font-medium'
                                }
                              >
                                {form.deliveryStatus || invoice.deliveryStatus}
                              </span>
                              {form.actualDeliveryDate
                                ? ` (${formatShortDate(form.actualDeliveryDate)})`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-semibold text-on-surface tabular-nums">
                            {formatBDT(lineTotal)}
                          </span>
                          {qty > 1 && (
                            <p className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                              {formatBDT(unitPrice)} × {qty}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {(invoice.otherItems || []).map((item, idx) => {
                    const qty = Math.max(1, Number(item.quantity) || 1);
                    const unitPrice = Number(item.unitPrice) || 0;
                    const lineTotal = computeOtherProductItemTotal(item);
                    const referredByName = formatOtherItemStaffReference(item);
                    return (
                      <div
                        key={item.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-surface-container text-on-primary-container flex items-center justify-center shrink-0">
                            <Package className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-on-surface truncate">
                              {item.category} #{idx + 1}: {item.productName}{' '}
                              <span className="font-mono text-[11.5px] text-primary">
                                × {qty}
                              </span>
                            </p>
                            {item.description?.trim() && (
                              <p className="text-[11.5px] text-tertiary truncate">
                                {item.description.trim()}
                              </p>
                            )}
                            {referredByName && (
                              <p className="text-[11.5px] font-medium text-primary truncate">
                                Referred By: {referredByName}
                              </p>
                            )}
                            <p className="text-[11.5px] text-on-surface-variant">
                              Direct Invoice Item · Warranty:{' '}
                              <span className="font-medium text-on-surface">
                                {formatWarrantyLabel(getEffectiveWarrantyMonths(item))}
                              </span>{' '}
                              · Delivery:{' '}
                              <span
                                className={
                                  item.deliveryStatus === 'Delivered'
                                    ? 'text-success font-semibold'
                                    : 'text-on-surface font-medium'
                                }
                              >
                                {item.deliveryStatus || invoice.deliveryStatus}
                              </span>
                              {item.actualDeliveryDate
                                ? ` (${formatShortDate(item.actualDeliveryDate)})`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-semibold text-on-surface tabular-nums">
                            {formatBDT(lineTotal)}
                          </span>
                          {qty > 1 && (
                            <p className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                              {formatBDT(unitPrice)} × {qty}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {invoice.additionalDetails &&
                (invoice.additionalDetails.customerRequests?.trim() ||
                  invoice.additionalDetails.specialSpecs?.trim() ||
                  invoice.additionalDetails.additionalDescriptions?.trim() ||
                  invoice.additionalDetails.agreedModifications?.trim() ||
                  invoice.additionalDetails.deliveryInstructions?.trim()) && (
                  <div className="mt-2 rounded-xl border border-outline bg-surface-container-low p-3 text-[12px] space-y-1">
                    <p className="text-[11px] font-semibold text-primary">
                      Additional Details &amp; Special Instructions
                    </p>
                    {invoice.additionalDetails.customerRequests?.trim() && (
                      <p className="text-tertiary">
                        <strong className="text-on-surface">Requests:</strong>{' '}
                        {invoice.additionalDetails.customerRequests.trim()}
                      </p>
                    )}
                    {invoice.additionalDetails.specialSpecs?.trim() && (
                      <p className="text-tertiary">
                        <strong className="text-on-surface">Special Specs:</strong>{' '}
                        {invoice.additionalDetails.specialSpecs.trim()}
                      </p>
                    )}
                    {invoice.additionalDetails.additionalDescriptions?.trim() && (
                      <p className="text-tertiary">
                        <strong className="text-on-surface">Descriptions:</strong>{' '}
                        {invoice.additionalDetails.additionalDescriptions.trim()}
                      </p>
                    )}
                    {invoice.additionalDetails.agreedModifications?.trim() && (
                      <p className="text-tertiary">
                        <strong className="text-on-surface">Modifications:</strong>{' '}
                        {invoice.additionalDetails.agreedModifications.trim()}
                      </p>
                    )}
                    {invoice.additionalDetails.deliveryInstructions?.trim() && (
                      <p className="text-tertiary">
                        <strong className="text-on-surface">Delivery Notes:</strong>{' '}
                        {invoice.additionalDetails.deliveryInstructions.trim()}
                      </p>
                    )}
                  </div>
                )}
            </div>

            </div>
          </Card>
        {/* STEP 2 (PRIMARY ACTION AREA) — PAYMENTS, DELIVERY & REVISIONS */}
        <section
          aria-label="Step 2 Payments, Delivery and Revisions"
          className="saas-card overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <div>
              
              <h2 className="font-display text-[17px] font-semibold text-on-surface mt-0.5">
                Payments, Delivery &amp; Revisions
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Payments Delivery and Revisions Tabs"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-surface border border-outline-variant"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'payments'}
                onClick={() => setActiveTab('payments')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold transition-colors ${
                  activeTab === 'payments'
                    ? 'bg-surface text-on-surface shadow-[var(--shadow-sm)]'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Payments ({invoice.payments.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'delivery'}
                onClick={() => setActiveTab('delivery')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold transition-colors ${
                  activeTab === 'delivery'
                    ? 'bg-surface text-on-surface shadow-[var(--shadow-sm)]'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Delivery</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'revisions'}
                onClick={() => setActiveTab('revisions')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold transition-colors ${
                  activeTab === 'revisions'
                    ? 'bg-surface text-on-surface shadow-[var(--shadow-sm)]'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Revisions ({invoice.revisionLog.length})</span>
              </button>
            </div>
          </div>

          <div className="p-5">
            {/* TAB A: PAYMENTS */}
            {activeTab === 'payments' && (
              <div className="grid grid-cols-1 2xl:grid-cols-12 gap-6">
                {/* Payment Transaction History */}
                <div className="2xl:col-span-7 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-outline-variant">
                    <h3 className="font-display text-[15px] font-semibold text-on-surface">
                      Payment Transaction Ledger
                    </h3>
                    <div className="flex items-center gap-3 text-[12.5px]">
                      <span className="font-mono font-semibold text-success tabular-nums">
                        Paid: {formatBDT(totals.paidAmount)}
                      </span>
                      <span className="font-mono font-semibold text-warning tabular-nums">
                        Due: <CountUp value={formatBDT(totals.dueAmount)} />
                      </span>
                    </div>
                  </div>

                  {invoice.status === 'Draft' ? (
                    <div className="rounded-xl border border-primary-border bg-primary-container/35 p-5 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[14px] font-semibold text-on-surface">
                            Planned Draft Advance
                          </p>
                          <p className="text-[12.5px] text-on-surface-variant mt-0.5">
                            {invoice.plannedAdvance && invoice.plannedAdvance.amount > 0
                              ? `${formatBDT(invoice.plannedAdvance.amount)} (${invoice.plannedAdvance.method}) — saved on draft. Official receipts are issued when finalized.`
                              : 'No advance planned on this draft yet (defaults to 0).'}
                          </p>
                        </div>
                        {canEditThisInvoice && (
                          <Button size="sm" variant="soft" onClick={() => openInvoiceDraft(invoice.id)}>
                            Resume Draft Editor
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : invoice.payments.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-outline bg-surface-container-low p-6 text-center">
                      <p className="text-[13.5px] font-semibold text-on-surface">
                        No payments recorded yet
                      </p>
                      <p className="text-[12.5px] text-on-surface-variant mt-1">
                        Record an advance, partial, or full settlement payment on the right before
                        printing a thermal payment receipt.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-surface-container border border-outline-variant rounded-xl overflow-hidden">
                      {invoice.payments.map((p) => (
                        <EditablePaymentRow
                          key={p.id}
                          invoiceId={invoice.id}
                          payment={p}
                          allPayments={invoice.payments}
                          grandTotal={computeInvoiceTotals(invoice).grandTotal}
                          canEdit={Boolean(canEditThisInvoice && !invoice.voided && invoice.status === 'Finalized')}
                          extraActions={
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenPrintOverlay('thermal-80mm', p.id)}
                                className="text-[12px] font-semibold text-primary hover:underline"
                              >
                                Preview 80mm Receipt
                              </button>
                              <button
                                type="button"
                                onClick={() => openDocumentPreview({ kind: 'receipt', invoiceId: invoice.id, paymentId: p.id })}
                                className="text-[12px] font-semibold text-primary hover:underline"
                              >
                                Receipt PDF &amp; share
                              </button>
                            </>
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Record New Payment / Edit Draft Advance */}
                <div className="2xl:col-span-5">
                  {invoice.status === 'Draft' ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!canEditThisInvoice || savingDraftAdv) return;
                        const parsed = parseFloat(draftAdvAmount);
                        const nextAmount = Number.isNaN(parsed) || parsed <= 0 ? 0 : Math.round(parsed);
                        if (totals.grandTotal > 0 && nextAmount > totals.grandTotal) {
                          showToast(`Advance payment cannot exceed Grand Total (${formatBDT(totals.grandTotal)}).`);
                          return;
                        }
                        setSavingDraftAdv(true);
                        const nextPlanned = nextAmount > 0 ? { amount: nextAmount, method: draftAdvMethod } : undefined;
                        const initialAdv =
                          nextAmount > 0
                            ? {
                                date: `${invoice.invoiceDate}T12:00:00.000Z`,
                                amount: nextAmount,
                                method: draftAdvMethod,
                                stage: (nextAmount >= totals.grandTotal && totals.grandTotal > 0
                                  ? 'Final Settlement'
                                  : 'Advance') as PaymentStage,
                                note: invoice.paymentNotes || 'Advance planned on draft.',
                                recordedBy: invoice.staffName,
                              }
                            : undefined;
                        const updated = await saveInvoice(
                          { ...invoice, plannedAdvance: nextPlanned },
                          false,
                          'Updated draft advance payment',
                          initialAdv
                        );
                        setSavingDraftAdv(false);
                        if (updated) {
                          setPlannedAdvance(updated.id, nextPlanned || null);
                        }
                      }}
                      className="rounded-xl bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-3.5"
                    >
                      <h3 className="font-display text-[14.5px] font-semibold text-on-surface">
                        Edit Draft Advance Amount
                      </h3>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Planned Advance (BDT)
                        </span>
                        <NumberInput
                          min={0}
                          max={totals.grandTotal > 0 ? totals.grandTotal : undefined}
                          step="any"
                          value={draftAdvAmount}
                          placeholder="0 (no advance)"
                          onChange={(e) => setDraftAdvAmount(e.target.value)}
                          disabled={!canEditThisInvoice}
                          className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-[13px] focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Payment Method
                        </span>
                        <SelectField
                          value={draftAdvMethod}
                          onChange={(e) => setDraftAdvMethod(e.target.value)}
                          disabled={!canEditThisInvoice}
                        >
                          <option>Bank Transfer (BEFTN / NPSB)</option>
                          <option>Card / POS Terminal</option>
                          <option>Cash at Showroom</option>
                          <option>Mobile Banking (bKash / Nagad)</option>
                          <option>Cheque</option>
                        </SelectField>
                      </label>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={!canEditThisInvoice || savingDraftAdv}
                      >
                        {savingDraftAdv ? 'Saving advance...' : 'Save Draft Advance'}
                      </Button>
                    </form>
                  ) : totals.overpaidAmount > 0 ? (
                    <div role="alert" className="rounded-xl border border-error p-5">
                      <p className="font-display text-[14.5px] font-semibold text-error">
                        Overpaid by {formatBDT(totals.overpaidAmount)}
                      </p>
                      <p className="text-[12.5px] text-on-surface mt-1">
                        Payments recorded ({formatBDT(totals.paidAmount)}) are more than the Grand Total ({formatBDT(totals.grandTotal)}). Ask the Admin to check and reverse the extra amount.
                      </p>
                    </div>
                  ) : totals.dueAmount <= 0 ? (
                    <div className="rounded-xl bg-success-container border border-success-border p-5 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
                      <div>
                        <p className="font-display text-[14.5px] font-semibold text-on-success-container">
                          Invoice Paid in Full
                        </p>
                        <p className="text-[12.5px] text-success-strong mt-1">
                          Total payments ({formatBDT(totals.paidAmount)}) match the Grand Total. You
                          can preview or print the 80mm receipt or Complete A4 Invoice below.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleAddPayment}
                      className="rounded-xl bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-[14.5px] font-semibold text-on-surface">
                          Record Payment
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setPayStage('Final Settlement');
                            setPayAmount(String(totals.dueAmount));
                          }}
                          className="text-[11.5px] font-semibold text-primary hover:underline"
                        >
                          Fill Full Balance ({formatBDT(totals.dueAmount)})
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Payment Type
                          </span>
                          <SelectField
                            value={payStage}
                            onChange={(e) => handleStageChange(e.target.value as PaymentStage)}
                          >
                            <option value="Advance">Advance Payment</option>
                            <option value="Partial">Partial Payment</option>
                            <option value="Additional">Additional Payment</option>
                            <option value="Final Settlement">Final Settlement</option>
                          </SelectField>
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Payment Date
                          </span>
                          <input
                            type="date"
                            value={payDate}
                            onChange={(e) => setPayDate(e.target.value)}
                            required
                            className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-[13px] focus:border-primary focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Amount (BDT)
                          </span>
                          <NumberInput
                            min="1"
                            step="1"
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            placeholder={String(totals.dueAmount)}
                            required
                            className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-[13px] focus:border-primary focus:outline-none"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Payment Method
                          </span>
                          <SelectField
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value)}
                          >
                            <option>Cash at Showroom</option>
                            <option>Bank Transfer (BEFTN / NPSB)</option>
                            <option>Card / POS Terminal</option>
                            <option>Mobile Banking (bKash / Nagad)</option>
                            <option>Cheque</option>
                          </SelectField>
                        </label>
                      </div>

                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Payment Notes / Reference
                        </span>
                        <input
                          type="text"
                          value={payNote}
                          onChange={(e) => setPayNote(e.target.value)}
                          placeholder="e.g. TXN ID, POS slip number, or installment note"
                          className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] focus:border-primary focus:outline-none"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={!canEditThisInvoice}
                        className="w-full py-2.5 px-4 rounded-xl saas-gradient-accent text-on-solid text-[13px] font-semibold hover:opacity-95 disabled:opacity-50"
                      >
                        Record Payment &amp; Update Balance
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* TAB B: DELIVERY */}
            {activeTab === 'delivery' && (
              <div className="flex flex-col gap-5">
                <DeliveryTime key={invoice.id} invoice={invoice} />
                <div className="rounded-xl bg-primary-container border border-primary-border px-4 py-3 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <p className="text-[12.5px] text-on-primary-container">
                    <strong>Per-Product Warranty Rule:</strong> Each Bed and Sofa can be delivered
                    independently. Warranty countdown starts strictly from each product&apos;s{' '}
                    <strong>actual delivery date</strong>, never from the invoice creation date.
                  </p>
                </div>

                {!canDeliverInvoiceProducts(invoice, role, 'Delivered', invoice.deliveryStatus).allowed && (
                  <div className="rounded-xl bg-warning-container border border-warning-border px-4 py-3 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                    <p className="text-[12.5px] text-on-warning-container">
                      <strong>Awaiting Factory Completion:</strong> Factory production is currently{' '}
                      <strong>{invoice.productionStatus || 'Not Started'}</strong>. Products cannot
                      be marked <em>Out for Delivery</em> or <em>Delivered</em> until the Factory
                      Manager marks production as <strong>Completed</strong>.
                    </p>
                  </div>
                )}

                {/* Per-Product Delivery Cards */}
                <div className="flex flex-col gap-3">
                  <h3 className="font-display text-[14.5px] font-semibold text-on-surface">
                    Per-Product Delivery Tracking ({invoice.forms.length + (invoice.otherItems || []).length} Items)
                  </h3>
                  {invoice.forms.length === 0 && (invoice.otherItems || []).length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant">
                      No products attached to track delivery for.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {invoice.forms.map((form, idx) => {
                        const stateEntry = formDeliveryState[form.id] || {
                          status: form.deliveryStatus || invoice.deliveryStatus || 'Scheduled',
                          date:
                            form.actualDeliveryDate ||
                            invoice.expectedDeliveryDate ||
                            getLocalTodayIso(),
                          note: form.deliveryNote || '',
                        };
                        const wMonths = getEffectiveWarrantyMonths(form);
                        const isItemDeliveredLocked =
                          form.deliveryStatus === 'Delivered' && role !== 'admin';
                        return (
                          <div
                            key={form.id}
                            className="border border-outline-variant rounded-xl p-4 bg-surface-container-low flex flex-col gap-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded bg-primary-container text-primary text-[11px] font-semibold">
                                  {form.formType === 'bed' ? 'Bed' : 'Sofa'} #{idx + 1}
                                </span>
                                <span className="text-[13.5px] font-semibold text-on-surface">
                                  {form.productName}
                                </span>
                                <span className="font-mono text-[11.5px] text-on-surface-variant">
                                  ({formatWarrantyLabel(wMonths)})
                                </span>
                              </div>
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-[11.5px] font-semibold ${
                                  form.deliveryStatus === 'Delivered'
                                    ? 'bg-success-container text-on-success-container'
                                    : form.deliveryStatus === 'Overdue'
                                    ? 'bg-error-container text-on-error-container'
                                    : 'bg-primary-container text-on-primary-container'
                                }`}
                              >
                                {form.actualDeliveryDate
                                  ? `Delivered ${formatShortDate(form.actualDeliveryDate)} · Warranty Started`
                                  : `${form.deliveryStatus || 'Scheduled'} · Warranty Not Started`}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                              <label className="md:col-span-3 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Product Delivery Status
                                </span>
                                <SelectField
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.status}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [form.id]: {
                                        ...stateEntry,
                                        status: e.target.value as Invoice['deliveryStatus'],
                                      },
                                    }))
                                  }
                                >
                                  <option value="Pending">Pending</option>
                                  <option value="Scheduled">Scheduled</option>
                                  <option
                                    value="Out for Delivery"
                                    disabled={
                                      !canDeliverInvoiceProducts(invoice, role, 'Out for Delivery', form.deliveryStatus).allowed
                                    }
                                  >
                                    Out for Delivery
                                  </option>
                                  <option
                                    value="Delivered"
                                    disabled={
                                      !canDeliverInvoiceProducts(invoice, role, 'Delivered', form.deliveryStatus).allowed
                                    }
                                  >
                                    Delivered
                                  </option>
                                  <option value="Overdue">Overdue</option>
                                </SelectField>
                              </label>

                              <label className="md:col-span-3 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Actual / Scheduled Date
                                </span>
                                <input
                                  type="date"
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.date}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [form.id]: { ...stateEntry, date: e.target.value },
                                    }))
                                  }
                                  className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 font-mono text-[12.5px] disabled:bg-surface-container disabled:text-on-surface-variant"
                                />
                              </label>

                              <label className="md:col-span-4 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Item Delivery Note
                                </span>
                                <input
                                  type="text"
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.note}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [form.id]: { ...stateEntry, note: e.target.value },
                                    }))
                                  }
                                  placeholder="Floor lift check, assembly team, gate pass..."
                                  className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 text-[12.5px] disabled:bg-surface-container disabled:text-on-surface-variant"
                                />
                              </label>

                              <div className="md:col-span-2">
                                {isItemDeliveredLocked ? (
                                  <div className="px-2.5 py-2 rounded-xl bg-success-container border border-success-border text-on-success-container text-[11px] font-semibold text-center">
                                    Confirmed (Admin Only)
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canEditThisInvoice}
                                    onClick={() =>
                                      updateFormDelivery(
                                        invoice.id,
                                        form.id,
                                        stateEntry.date,
                                        stateEntry.status,
                                        stateEntry.note
                                      )
                                    }
                                    className="w-full px-3 py-2 rounded-xl bg-primary text-on-solid text-[12px] font-semibold hover:bg-primary-hover disabled:opacity-50"
                                  >
                                    {form.deliveryStatus === 'Delivered' ? 'Correct Date' : 'Save Item'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {(invoice.otherItems || []).map((item, idx) => {
                        const stateEntry = formDeliveryState[item.id] || {
                          status: item.deliveryStatus || invoice.deliveryStatus || 'Scheduled',
                          date:
                            item.actualDeliveryDate ||
                            invoice.expectedDeliveryDate ||
                            getLocalTodayIso(),
                          note: item.deliveryNote || '',
                        };
                        const wMonths = getEffectiveWarrantyMonths(item);
                        const referredByName = formatOtherItemStaffReference(item);
                        const isItemDeliveredLocked =
                          item.deliveryStatus === 'Delivered' && role !== 'admin';
                        return (
                          <div
                            key={item.id}
                            className="border border-outline-variant rounded-xl p-4 bg-surface-container-low flex flex-col gap-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-[11px] font-semibold">
                                  {item.category} #{idx + 1}
                                </span>
                                <span className="text-[13.5px] font-semibold text-on-surface">
                                  {item.productName}
                                </span>
                                <span className="font-mono text-[11.5px] text-on-surface-variant">
                                  ({formatWarrantyLabel(wMonths)})
                                </span>
                                {referredByName && (
                                  <span className="text-[12px] font-medium text-primary">
                                    · Referred By: {referredByName}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-[11.5px] font-semibold ${
                                  item.deliveryStatus === 'Delivered'
                                    ? 'bg-success-container text-on-success-container'
                                    : item.deliveryStatus === 'Overdue'
                                    ? 'bg-error-container text-on-error-container'
                                    : 'bg-primary-container text-on-primary-container'
                                }`}
                              >
                                {item.actualDeliveryDate
                                  ? `Delivered ${formatShortDate(item.actualDeliveryDate)}`
                                  : item.deliveryStatus || 'Scheduled'}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                              <label className="md:col-span-3 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Product Delivery Status
                                </span>
                                <SelectField
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.status}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [item.id]: {
                                        ...stateEntry,
                                        status: e.target.value as Invoice['deliveryStatus'],
                                      },
                                    }))
                                  }
                                >
                                  <option value="Pending">Pending</option>
                                  <option value="Scheduled">Scheduled</option>
                                  <option
                                    value="Out for Delivery"
                                    disabled={
                                      !canDeliverInvoiceProducts(invoice, role, 'Out for Delivery', item.deliveryStatus).allowed
                                    }
                                  >
                                    Out for Delivery
                                  </option>
                                  <option
                                    value="Delivered"
                                    disabled={
                                      !canDeliverInvoiceProducts(invoice, role, 'Delivered', item.deliveryStatus).allowed
                                    }
                                  >
                                    Delivered
                                  </option>
                                  <option value="Overdue">Overdue</option>
                                </SelectField>
                              </label>

                              <label className="md:col-span-3 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Actual / Scheduled Date
                                </span>
                                <input
                                  type="date"
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.date}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [item.id]: { ...stateEntry, date: e.target.value },
                                    }))
                                  }
                                  className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 font-mono text-[12.5px] disabled:bg-surface-container disabled:text-on-surface-variant"
                                />
                              </label>

                              <label className="md:col-span-4 flex flex-col gap-1">
                                <span className="text-[11px] font-semibold text-on-surface-variant">
                                  Item Delivery Note
                                </span>
                                <input
                                  type="text"
                                  disabled={isItemDeliveredLocked}
                                  value={stateEntry.note}
                                  onChange={(e) =>
                                    setFormDeliveryState((prev) => ({
                                      ...prev,
                                      [item.id]: { ...stateEntry, note: e.target.value },
                                    }))
                                  }
                                  placeholder="Delivery team, floor lift check, gate pass..."
                                  className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 text-[12.5px] disabled:bg-surface-container disabled:text-on-surface-variant"
                                />
                              </label>

                              <div className="md:col-span-2">
                                {isItemDeliveredLocked ? (
                                  <div className="px-2.5 py-2 rounded-xl bg-success-container border border-success-border text-on-success-container text-[11px] font-semibold text-center">
                                    Confirmed (Admin Only)
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canEditThisInvoice}
                                    onClick={() =>
                                      updateOtherItemDelivery(
                                        invoice.id,
                                        item.id,
                                        stateEntry.date,
                                        stateEntry.status,
                                        stateEntry.note
                                      )
                                    }
                                    className="w-full px-3 py-2 rounded-xl bg-primary text-on-solid text-[12px] font-semibold hover:bg-primary-hover disabled:opacity-50"
                                  >
                                    {item.deliveryStatus === 'Delivered' ? 'Correct Date' : 'Save Item'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Invoice-Level Delivery Schedule & Notes */}
                <form
                  onSubmit={handleDeliveryUpdate}
                  className="border border-outline-variant rounded-xl p-4 bg-surface flex flex-col gap-3"
                >
                  <h3 className="font-display text-[14.5px] font-semibold text-on-surface">
                    Invoice-Wide Delivery Schedule &amp; Notes
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-on-surface-variant">
                        Expected Delivery Date
                      </span>
                      <input
                        type="date"
                        value={expectedDeliveryInput}
                        onChange={(e) => setExpectedDeliveryInput(e.target.value)}
                        className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 font-mono text-[12.5px]"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-on-surface-variant">
                        Actual Delivery Date
                      </span>
                      <input
                        type="date"
                        disabled={invoice.deliveryStatus === 'Delivered' && role !== 'admin'}
                        value={deliveryDateInput}
                        onChange={(e) => setDeliveryDateInput(e.target.value)}
                        className="rounded-xl border border-outline bg-surface px-2.5 py-1.5 font-mono text-[12.5px] disabled:bg-surface-container disabled:text-on-surface-variant"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-on-surface-variant">
                        Overall Status
                      </span>
                      <SelectField
                        disabled={invoice.deliveryStatus === 'Delivered' && role !== 'admin'}
                        value={deliveryStatusInput}
                        onChange={(e) =>
                          setDeliveryStatusInput(e.target.value as Invoice['deliveryStatus'])
                        }
                      >
                        <option value="Pending">Pending</option>
                        <option value="Scheduled">Scheduled</option>
                        <option
                          value="Out for Delivery"
                          disabled={
                            !canDeliverInvoiceProducts(invoice, role, 'Out for Delivery', invoice.deliveryStatus).allowed
                          }
                        >
                          Out for Delivery
                        </option>
                        <option
                          value="Delivered"
                          disabled={
                            !canDeliverInvoiceProducts(invoice, role, 'Delivered', invoice.deliveryStatus).allowed
                          }
                        >
                          All Items Delivered
                        </option>
                        <option value="Overdue">Overdue</option>
                      </SelectField>
                    </label>
                    {invoice.deliveryStatus === 'Delivered' && role !== 'admin' ? (
                      <div className="px-3 py-2 rounded-xl bg-success-container border border-success-border text-on-success-container text-[11.5px] font-semibold text-center">
                        Delivery Confirmed · Admin Correction Only
                      </div>
                    ) : (
                      <button
                        type="submit"
                        disabled={!canEditThisInvoice}
                        className="px-4 py-2 rounded-xl bg-success-strong text-on-solid text-[12.5px] font-semibold hover:bg-on-success-container disabled:opacity-50"
                      >
                        {invoice.deliveryStatus === 'Delivered'
                          ? 'Save Admin Correction'
                          : 'Apply to All Products'}
                      </button>
                    )}
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-semibold text-on-surface-variant">
                      Delivery Notes &amp; Site Instructions
                    </span>
                    <input
                      type="text"
                      value={deliveryNotesInput}
                      onChange={(e) => setDeliveryNotesInput(e.target.value)}
                      placeholder="Receiver contact, time slot, staircase/elevator instructions..."
                      className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px]"
                    />
                  </label>
                </form>
              </div>
            )}

            {/* TAB C: REVISIONS */}
            {activeTab === 'revisions' && (
              <div className="grid grid-cols-1 2xl:grid-cols-12 gap-6">
                {/* Permitted Revisions & Admin Void/Delete */}
                <div className="2xl:col-span-6 flex flex-col gap-4">
                  <div className="rounded-xl bg-surface-container-low border border-outline-variant p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold text-on-surface-variant">
                        Preserved Original Creator
                      </p>
                      <p className="text-[14px] font-semibold text-on-surface mt-0.5">
                        {invoice.createdBy || invoice.staffName} · {invoice.showroomCode}
                      </p>
                      {(invoice.lastEditedBy || invoice.lastEditedAt) && (
                        <p className="text-[12px] text-on-surface-variant mt-1">
                          Last Edited:{' '}
                          <span className="font-semibold text-on-surface">
                            {invoice.lastEditedBy || 'Staff'}
                          </span>
                          {invoice.lastEditedAt ? ` · ${invoice.lastEditedAt}` : ''}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-[12px] text-on-surface-variant">
                      Created {formatShortDate(invoice.invoiceDate)}
                    </span>
                  </div>

                  <form
                    onSubmit={handleRevisionSave}
                    className="border border-outline-variant rounded-xl p-4 flex flex-col gap-3"
                  >
                    <div>
                      <h3 className="font-display text-[14.5px] font-semibold text-on-surface">
                        Log Permitted Invoice Revision
                      </h3>
                      <p className="text-[12px] text-on-surface-variant">
                        All updates preserve the original creator and append an immutable audit
                        entry with editor name and timestamp.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Customer Name
                        </span>
                        <input
                          type="text"
                          value={revCustomerName}
                          onChange={(e) => setRevCustomerName(e.target.value)}
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 text-[13px]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Customer Mobile
                        </span>
                        <input
                          type="text"
                          value={revCustomerPhone}
                          onChange={(e) => setRevCustomerPhone(e.target.value)}
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 font-mono text-[13px]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Email / Alt Contact
                        </span>
                        <input
                          type="text"
                          value={revCustomerEmail}
                          onChange={(e) => setRevCustomerEmail(e.target.value)}
                          placeholder="Optional"
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 text-[13px]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Expected Delivery Date
                        </span>
                        <input
                          type="date"
                          value={revExpectedDate}
                          onChange={(e) => setRevExpectedDate(e.target.value)}
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 font-mono text-[13px]"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-tertiary">
                        Customer Delivery Address
                      </span>
                      <input
                        type="text"
                        value={revCustomerAddress}
                        onChange={(e) => setRevCustomerAddress(e.target.value)}
                        className="rounded-xl border border-outline bg-surface px-3 py-1.5 text-[13px]"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Delivery Fee (BDT)
                        </span>
                        <NumberInput
                          min="0"
                          value={revDeliveryFee}
                          onChange={(e) => setRevDeliveryFee(e.target.value)}
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 font-mono text-[13px]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-semibold text-tertiary">
                          Discount (BDT)
                        </span>
                        <NumberInput
                          min="0"
                          value={revDiscount}
                          onChange={(e) => setRevDiscount(e.target.value)}
                          className="rounded-xl border border-outline bg-surface px-3 py-1.5 font-mono text-[13px]"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-tertiary">
                        Payment Notes
                      </span>
                      <input
                        type="text"
                        value={revPaymentNotes}
                        onChange={(e) => setRevPaymentNotes(e.target.value)}
                        className="rounded-xl border border-outline bg-surface px-3 py-1.5 text-[13px]"
                      />
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-on-surface">
                        Revision Reason (Required) *
                      </span>
                      <input
                        type="text"
                        required
                        value={revReason}
                        onChange={(e) => setRevReason(e.target.value)}
                        placeholder="Describe what changed and why..."
                        className="rounded-xl border border-outline bg-surface px-3 py-1.5 text-[13px]"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={!canEditThisInvoice}
                      className="self-start px-4 py-2 rounded-xl bg-primary text-on-solid text-[13px] font-semibold hover:bg-primary-hover disabled:opacity-50"
                    >
                      Save Revision to Audit Log
                    </button>
                  </form>

                  {/* Admin-Only Void / Delete Controls */}
                  <div className="rounded-xl border border-outline-variant p-4 bg-surface-container-low">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-[13px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-success-strong" />
                        Invoice Voiding &amp; Deletion (Central Admin Only)
                      </h3>
                    </div>

                    {canVoidOrDelete ? (
                      <div className="flex flex-wrap items-center gap-2.5 mt-2">
                        {!invoice.voided && (
                          <button
                            type="button"
                            onClick={() => setVoidModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-error-border bg-surface text-error text-[12.5px] font-semibold hover:bg-error-container"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            Void Invoice
                          </button>
                        )}
                        {invoice.status === 'Draft' && !confirmDeleteDraft && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDraft(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-error-border bg-error-container text-on-error-container text-[12.5px] font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Draft Invoice
                          </button>
                        )}
                        {invoice.status === 'Draft' && confirmDeleteDraft && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => deleteDraftInvoice(invoice.id)}
                              className="px-3 py-1.5 rounded-lg bg-error text-on-solid text-[12px] font-semibold"
                            >
                              Confirm Delete Draft
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDraft(false)}
                              className="px-3 py-1.5 rounded-xl border border-outline bg-surface text-[12px] font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[12px] text-on-surface-variant">
                        Staff accounts cannot void or delete invoices. Request Central Admin approval
                        if an invoice must be voided.
                      </p>
                    )}
                  </div>
                </div>

                {/* Immutable Revision Log */}
                <div className="2xl:col-span-6 flex flex-col gap-3">
                  <h3 className="font-display text-[15px] font-semibold text-on-surface border-b border-outline-variant pb-2">
                    Revision &amp; Audit History
                  </h3>
                  <div className="divide-y divide-surface-container border border-outline-variant rounded-xl overflow-hidden bg-surface">
                    {invoice.revisionLog.map((rev, idx) => (
                      <div key={idx} className="p-3.5">
                        <p className="text-[13px] font-medium text-on-surface">{rev.note}</p>
                        <p className="text-[11.5px] text-on-surface-variant mt-0.5">
                          {rev.date} · Edited by <span className="font-semibold">{rev.actor}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        </div>
        <aside className="flex flex-col gap-6 min-w-0">
          <Card padded={false}>
            <CardHeader title="Customer & order" icon={UserCheck} />
            <div className="p-5 flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <Avatar initials={invoice.customerName.split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase() || '?'} />
                <div className="min-w-0">
                  <button type="button" onClick={() => openCustomerProfile(invoice.customerId)} className="font-semibold text-on-surface hover:text-primary hover:underline text-left">
                    {invoice.customerName}
                  </button>
                  <p className="font-mono text-[12.5px] text-on-surface-variant tabular-nums">{invoice.customerPhone}</p>
                </div>
              </div>
              <DetailList
                items={[
                  { label: 'Delivery address', value: invoice.customerAddress },
                  { label: 'Showroom', value: `${showroom.code} · ${showroom.name}` },
                  { label: 'Original creator', value: `${invoice.createdBy || invoice.staffName} · ${formatShortDate(invoice.invoiceDate)}` },
                  ...(invoice.lastEditedBy || invoice.lastEditedAt
                    ? [{ label: 'Last edited', value: `${invoice.lastEditedBy || 'Staff'}${invoice.lastEditedAt ? ` · ${invoice.lastEditedAt}` : ''}` }]
                    : []),
                ]}
              />
            </div>
          </Card>
          <Card padded={false}>
            <CardHeader title="Financial summary" icon={CreditCard} />
            <div className="p-5 flex flex-col gap-3 text-[13px]">
              <div className="flex justify-between text-on-surface-variant">
                <span>Product subtotal</span>
                <span className="font-mono font-semibold text-on-surface tabular-nums">{formatBDT(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-on-surface-variant">
                <span>Delivery fee</span>
                <span className="font-mono text-on-surface tabular-nums">{formatBDT(invoice.deliveryFee)}</span>
              </div>
              <div className="flex justify-between text-on-surface-variant">
                <span>VAT ({invoice.vatRate}%)</span>
                <span className="font-mono text-on-surface tabular-nums">{formatBDT(totals.vatAmount)}</span>
              </div>
              <div className="flex justify-between text-on-surface-variant">
                <span>Discount</span>
                <span className="font-mono text-success tabular-nums">- {formatBDT(invoice.discount)}</span>
              </div>
              <div className="pt-3 border-t border-outline-variant flex justify-between items-baseline">
                <span className="font-semibold text-on-surface">Grand total</span>
                <span className="text-[19px] font-semibold tracking-[-0.02em] text-on-surface tabular-nums">{formatBDT(totals.grandTotal)}</span>
              </div>
              <div>
                <div className="h-2 rounded-full bg-surface-container-high overflow-hidden">
                  <div
                    className="h-full rounded-full bg-success transition-all"
                    style={{ width: `${totals.grandTotal > 0 ? Math.min(100, Math.round((totals.paidAmount / totals.grandTotal) * 100)) : 0}%` }}
                  />
                </div>
                <div className="flex justify-between mt-2 text-[12.5px]">
                  <span className="text-on-surface-variant">
                    Paid <span className="font-mono font-semibold text-success tabular-nums">{formatBDT(totals.paidAmount)}</span>
                  </span>
                  <span className={`font-semibold tabular-nums ${totals.overpaidAmount > 0 ? 'text-error' : totals.dueAmount <= 0 ? 'text-success' : 'text-warning'}`}>
                    {totals.overpaidAmount > 0 ? `Overpaid ${formatBDT(totals.overpaidAmount)}` : totals.dueAmount <= 0 ? 'Settled' : `Due ${formatBDT(totals.dueAmount)}`}
                  </span>
                </div>
              </div>
              <p className="text-[12px] text-on-surface-variant">Balances come only from recorded payment transactions and can't be overridden manually.</p>
            </div>
          </Card>
        {/* STEP 3 — PRINT & DOCUMENTS (SEPARATE SECTION AFTER PAYMENTS, DELIVERY & REVISIONS) */}
        <section
          id="print-documents-section"
          aria-label="Step 3 Print and Documents"
          className="saas-card overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <div>
              
              <h2 className="font-display text-[17px] font-semibold text-on-surface mt-0.5">
                Print &amp; documents
              </h2>
            </div>
            
          </div>

          <div className="p-5 flex flex-col gap-5">
            {/* Incomplete Invoice Information Warning (does NOT block unpaid/partially paid printing) */}
            {incompleteWarnings.length > 0 && (
              <div className="rounded-xl border border-warning-border bg-warning-container px-4 py-3 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                <div className="text-[12.5px] text-on-warning-container">
                  <p className="font-bold">Review Before Printing</p>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {incompleteWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {totals.dueAmount > 0 && !invoice.voided && (
              <div className="rounded-xl border border-outline-variant bg-surface-container-low px-4 py-2.5 text-[12.5px] text-tertiary flex items-center justify-between gap-3 flex-wrap">
                <span>
                  Outstanding Balance:{' '}
                  <strong className="font-mono text-warning">{formatBDT(totals.dueAmount)}</strong>{' '}
                  ({totals.paymentStatus}). Unpaid and partially paid invoices remain printable for
                  customer records.
                </span>
              </div>
            )}

            {/* 3 Clear Document Action Cards */}
            <div className="grid grid-cols-1 gap-4">
              {/* 1. Complete A4 PDF Preview */}
              <article className="rounded-xl border border-outline-variant bg-surface p-4 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="w-9 h-9 rounded-lg bg-primary-container text-primary flex items-center justify-center">
                      <Printer className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-primary">
                      {2 + invoice.forms.length + (invoice.otherItems || []).filter(hasOtherItemSoAttachments).length} Pages
                    </span>
                  </div>
                  <h3 className="font-display text-[15px] font-semibold text-on-surface">
                    Complete A4 PDF Preview
                  </h3>
                  <p className="text-[12.5px] text-on-surface-variant mt-1 leading-relaxed">
                    Full customer order package: financial invoice, every attached Bed &amp; Sofa
                    order form with drawings &amp; signatures, and one copy of fixed Terms &amp;
                    Conditions at the end.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPrintOverlay('a4-complete')}
                    className="flex-1 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold saas-gradient-accent text-on-solid hover:opacity-95 transition-opacity"
                  >
                    Preview Complete A4 PDF
                  </button>
                </div>
              </article>

              {/* 2. Financial Invoice A4 Preview */}
              <article className="rounded-xl border border-outline-variant bg-surface p-4 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="w-9 h-9 rounded-lg bg-success-container text-success-strong flex items-center justify-center">
                      <FileText className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-success-strong">
                      1 Page · No T&amp;C
                    </span>
                  </div>
                  <h3 className="font-display text-[15px] font-semibold text-on-surface">
                    Financial Invoice A4 Preview
                  </h3>
                  <p className="text-[12.5px] text-on-surface-variant mt-1 leading-relaxed">
                    Financial invoice sheet only (line totals, VAT, discount, paid &amp; due
                    summary). Excludes specification sheets and Terms &amp; Conditions.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPrintOverlay('a4-financial')}
                    className="flex-1 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold border border-outline bg-surface text-success-strong hover:bg-success-container transition-colors"
                  >
                    Preview Financial A4
                  </button>
                </div>
              </article>

              {/* 3. 80mm Thermal Payment Receipt */}
              <article className="rounded-xl border border-outline-variant bg-surface p-4 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="w-9 h-9 rounded-lg bg-success-container text-success flex items-center justify-center">
                      <Receipt className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-success">
                      80mm POS Strip
                    </span>
                  </div>
                  <h3 className="font-display text-[15px] font-semibold text-on-surface">
                    80mm Thermal Payment Receipt
                  </h3>
                  <p className="text-[12.5px] text-on-surface-variant mt-1 leading-relaxed">
                    Compact payment transaction receipt showing invoice no, customer, payment date,
                    amount, method, and remaining balance (does not replace full A4 invoice).
                  </p>
                  {invoice.payments.length > 0 && (
                    <SelectField
                      aria-label="Select payment receipt transaction"
                      value={selectedPayment?.id || ''}
                      onChange={(e) => setSelectedReceiptId(e.target.value)}
                    >
                      {invoice.payments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.receiptNo} · {formatBDT(p.amount, 0)} ({p.date})
                        </option>
                      ))}
                    </SelectField>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPrintOverlay('thermal-80mm', selectedPayment?.id)}
                    className="flex-1 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold border border-outline bg-surface text-success hover:bg-success-container transition-colors"
                  >
                    Preview 80mm Receipt
                  </button>
                </div>
              </article>
            </div>

            <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4 flex flex-col gap-3">
              <div>
                <h3 className="font-display text-[15px] font-semibold text-on-surface">PDF documents &amp; sharing</h3>
                <p className="text-[12.5px] text-on-surface-variant mt-0.5">
                  Preview, download, print or share PDFs generated from this invoice&apos;s records. Every document is also listed in the Document center.
                </p>
              </div>
              <InvoiceDocumentButtons
                invoice={invoice}
                size="md"
                emptyText="No documents are available for this invoice yet."
              />
            </div>
          </div>
        </section>
        </aside>
        </div>
      </PageContainer>

      {/* Admin Void Confirmation Modal */}
      {voidModalOpen && canVoidOrDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Void Invoice ${invoice.invoiceNo}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/45 backdrop-blur-[2px] p-4"
        >
          <div className="bg-surface border border-outline-variant rounded-2xl cf-pop max-w-md w-full max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-4 shadow-[var(--shadow-lg)]">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h2 className="font-display text-[16px] font-semibold text-error">
                Void Invoice {invoice.invoiceNo}
              </h2>
              <button
                type="button"
                onClick={() => setVoidModalOpen(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-tertiary">
              Voiding marks this invoice permanently as Voided while preserving sequential numbering
              and audit history.
            </p>
            <form onSubmit={handleConfirmVoid} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">
                  Mandatory Void Reason *
                </span>
                <input
                  type="text"
                  required
                  value={voidReasonInput}
                  onChange={(e) => setVoidReasonInput(e.target.value)}
                  placeholder="e.g. Customer cancelled within 24-hour cooling-off period"
                  className="rounded-xl border border-outline px-3 py-2 text-[13px]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => setVoidModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-outline text-[13px] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-error text-on-solid text-[13px] font-semibold"
                >
                  Confirm Void
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {prodModalOpen && role === 'admin' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Update Production Status ${invoice.invoiceNo}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/45 backdrop-blur-[2px] p-4"
        >
          <div className="bg-surface border border-outline-variant rounded-2xl cf-pop max-w-md w-full p-6 flex flex-col gap-4 shadow-[var(--shadow-lg)]">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h2 className="font-display text-[16px] font-semibold text-on-surface">
                Manual Production Correction · {invoice.invoiceNo}
              </h2>
              <button
                type="button"
                onClick={() => setProdModalOpen(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingProd) return;
                setSavingProd(true);
                try {
                  const ok = await updateProductionStatus(invoice.id, nextProdStatus, prodNoteInput);
                  if (ok) setProdModalOpen(false);
                } finally {
                  setSavingProd(false);
                }
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">Production Status</span>
                <SelectField
                  value={nextProdStatus}
                  onChange={(e) =>
                    setNextProdStatus(e.target.value as 'Not Started' | 'In Progress' | 'Completed')
                  }
                >
                  <option value="Not Started">Not Started</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                </SelectField>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">
                  Reason / Correction Note *
                </span>
                <input
                  type="text"
                  required
                  value={prodNoteInput}
                  onChange={(e) => setProdNoteInput(e.target.value)}
                  placeholder="Preserved in history without erasing factory logs"
                  className="rounded-xl border border-outline px-3 py-2 text-[13px]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant">
                <Button onClick={() => setProdModalOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" disabled={savingProd}>
                  {savingProd ? 'Saving...' : 'Save Correction'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
};

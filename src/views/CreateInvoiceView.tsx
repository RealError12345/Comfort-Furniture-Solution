import { CountUp } from '../components/Motion';
import { getPlannedAdvance, setPlannedAdvance } from '../components/documents/documentStore';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NumberInput } from '../components/NumberInput';
import { AlertCircle, ArrowLeft, BedDouble, Check, CheckCircle2, ChevronDown, ChevronUp, CreditCard, Eye, FileCheck2, FileEdit, Lock, PackagePlus, Paperclip, Phone, Plus, Receipt, ReceiptText, Search, ShieldCheck, SlidersHorizontal, Sofa, Trash2, UserPlus } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EditablePaymentRow } from '../components/EditablePaymentRow';
import { FreehandDrawingCanvas, SignaturePad } from '../components/DrawingCanvas';
import { SelectField } from '../components/ui';
import { NewCustomerModal } from '../components/NewCustomerModal';
import { WarrantyDurationInput } from '../components/WarrantyDurationInput';
import { useApp } from '../context/AppContext';
import { Button, Card, CardHeader, CodeChip, Field, HeaderBar, inputCls, Notice, PageContainer, StatusBadge } from '../components/ui';
import {
  computeInvoiceTotals,
  createDefaultBedForm,
  createDefaultSofaForm,
  formatBDT,
  formatShortDate,
} from '../data/seedData';
import { useOutsideClick } from '../hooks/useOutsideClick';
import {
  BedOrderForm,
  Customer,
  Invoice,
  OrderForm,
  OtherProductCategory,
  OtherProductItem,
  SofaOrderForm,
} from '../types';
import {
  OTHER_PRODUCT_CATEGORIES,
  computeOtherProductItemTotal,
  countInvoiceProductLines,
  createOtherProductItem,
  createOtherProductItemFromTemplate,
  formatInvoiceItemsSummary,
  formatWarrantyLabel,
  getAuthorizedReferringStaff,
  getEffectiveWarrantyMonths,
  getOtherProductDescriptionPlaceholder,
  resolveStaffReferenceSelection,
  validateOtherItemsStaffReferences,
} from '../utils/otherProducts';
import {
  findDuplicateCustomersByPhone,
  matchesCustomerSearch,
  normalizeBangladeshiPhone,
  validateBangladeshiPhone,
} from '../utils/phone';

export const CreateInvoiceView: React.FC = () => {
  const {
    role,
    showrooms,
    staff,
    customers,
    invoices,
    products,
    activeShowroom,
    activeStaff,
    editingInvoice,
    setEditingInvoice,
    setEditingFormId,
    setActiveSection,
    hasUnsavedInvoiceChanges,
    requestSafeNavigation,
    setPrintModal,
    startNewInvoice,
    saveInvoice,
    authorizedRemoveFormFromInvoice,
    authorizedRemoveOtherItemFromInvoice,
    openInvoiceDetail,
    openCustomerProfile,
    showToast,
  } = useApp();

  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const customerSearchContainerRef = useRef<HTMLDivElement>(null);

  const [initialPaymentAmount, setInitialPaymentAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer (BEFTN / NPSB)');
  const [expandedFormIds, setExpandedFormIds] = useState<Record<string, boolean>>({});
  const [confirmRemoveFormId, setConfirmRemoveFormId] = useState<string | null>(null);
  const [confirmRemoveOtherId, setConfirmRemoveOtherId] = useState<string | null>(null);
  const [authorizedRemoveReason, setAuthorizedRemoveReason] = useState<string>('');
  const [revisionNote, setRevisionNote] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const closeCustomerDropdown = useCallback(() => {
    setShowCustomerDropdown(false);
    setHighlightedIndex(-1);
  }, []);

  useOutsideClick(customerSearchContainerRef, showCustomerDropdown, closeCustomerDropdown);

  useEffect(() => {
    if (!editingInvoice) {
      startNewInvoice();
    }
  }, [editingInvoice, startNewInvoice]);

  useEffect(() => {
    if (editingInvoice) {
      const existingPaid = editingInvoice.payments.reduce((s, p) => s + p.amount, 0);
      if (existingPaid > 0) {
        setInitialPaymentAmount(existingPaid);
        setPaymentMethod(editingInvoice.payments[0]?.method || 'Bank Transfer (BEFTN / NPSB)');
      } else {
        const planned = editingInvoice.plannedAdvance ?? getPlannedAdvance(editingInvoice.id);
        setInitialPaymentAmount(planned?.amount ?? 0);
        setPaymentMethod(planned?.method || 'Bank Transfer (BEFTN / NPSB)');
      }
      setShowCustomerDropdown(false);
      setHighlightedIndex(-1);
      setConfirmRemoveFormId(null);
      setConfirmRemoveOtherId(null);
      setAuthorizedRemoveReason('');
      setRevisionNote('');
    }
  }, [
    editingInvoice?.id,
    editingInvoice?.payments.length,
    editingInvoice?.plannedAdvance?.amount,
    editingInvoice?.plannedAdvance?.method,
  ]);

  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return [];
    return customers.filter((c) =>
      matchesCustomerSearch(customerSearch, {
        name: c.name,
        phone: c.phone,
        extra: c.address,
      })
    );
  }, [customers, customerSearch]);

  const phoneValidation = useMemo(
    () => validateBangladeshiPhone(editingInvoice?.customerPhone || ''),
    [editingInvoice?.customerPhone]
  );

  const otherCustomerWithSamePhone = useMemo(() => {
    if (!editingInvoice) return [];
    return findDuplicateCustomersByPhone(
      customers,
      editingInvoice.customerPhone,
      editingInvoice.customerId
    );
  }, [customers, editingInvoice?.customerPhone, editingInvoice?.customerId]);

  const customerPreviousOrdersCount = useMemo(() => {
    if (!editingInvoice) return 0;
    const norm = normalizeBangladeshiPhone(editingInvoice.customerPhone);
    return invoices.filter(
      (i) =>
        i.id !== editingInvoice.id &&
        (i.customerId === editingInvoice.customerId ||
          (norm && normalizeBangladeshiPhone(i.customerPhone) === norm))
    ).length;
  }, [invoices, editingInvoice]);

  if (!editingInvoice) {
    return null;
  }

  const isExistingSavedInvoice = invoices.some((i) => i.id === editingInvoice.id);
  const isFinalized = editingInvoice.status === 'Finalized';
  const canEditWarrantyDuration =
    !editingInvoice.voided &&
    (role === 'admin' || editingInvoice.showroomCode === activeShowroom.code);
  const assignedShowroom =
    showrooms.find((s) => s.code === editingInvoice.showroomCode) || activeShowroom;

  const updateDraft = (patch: Partial<Invoice>) => {
    setEditingInvoice((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const updateAdditionalDetails = (
    field: keyof NonNullable<Invoice['additionalDetails']>,
    value: string
  ) => {
    setEditingInvoice((prev) =>
      prev
        ? {
            ...prev,
            additionalDetails: {
              ...(prev.additionalDetails || {}),
              [field]: value,
            },
          }
        : prev
    );
  };

  const updateFormFields = (formId: string, patch: Partial<OrderForm>) => {
    setEditingInvoice((prev) =>
      prev
        ? {
            ...prev,
            forms: prev.forms.map((f) =>
              f.id === formId ? ({ ...f, ...patch } as OrderForm) : f
            ),
          }
        : prev
    );
  };

  const handleSelectCustomer = (cust: Customer) => {
    updateDraft({
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      customerAddress: cust.address,
      customerEmail: cust.email || '',
    });
    setCustomerSearch(`${cust.name} (${cust.phone})`);
    closeCustomerDropdown();
  };

  const handleAddBedForm = () => {
    const newBed = createDefaultBedForm({
      unitPrice: 0,
      status: 'Unfinished',
    });
    const updated: Invoice = {
      ...editingInvoice,
      forms: [...editingInvoice.forms, newBed],
    };
    setEditingInvoice(updated);
    setEditingFormId(newBed.id);
    setActiveSection('bed-form');
  };

  const handleAddSofaForm = () => {
    const newSofa = createDefaultSofaForm({
      unitPrice: 0,
      status: 'Unfinished',
    });
    const updated: Invoice = {
      ...editingInvoice,
      forms: [...editingInvoice.forms, newSofa],
    };
    setEditingInvoice(updated);
    setEditingFormId(newSofa.id);
    setActiveSection('sofa-form');
  };

  const handleEditForm = (form: OrderForm) => {
    setEditingFormId(form.id);
    setActiveSection(form.formType === 'bed' ? 'bed-form' : 'sofa-form');
  };

  const handleRequestRemoveForm = (formId: string) => {
    if (isFinalized && role !== 'admin') {
      showToast('Finalized invoice items are locked. Contact Central Admin for authorized removal.');
      return;
    }
    setConfirmRemoveFormId(formId);
    setAuthorizedRemoveReason('');
  };

  const handleConfirmRemoveForm = async (formId: string) => {
    if (isFinalized) {
      if (role !== 'admin') {
        showToast('Only Central Admin can remove items from a finalized invoice.');
        return;
      }
      const ok = await authorizedRemoveFormFromInvoice(
        editingInvoice.id,
        formId,
        authorizedRemoveReason
      );
      if (ok) {
        setConfirmRemoveFormId(null);
        setAuthorizedRemoveReason('');
      }
      return;
    }

    updateDraft({
      forms: editingInvoice.forms.filter((f) => f.id !== formId),
    });
    setConfirmRemoveFormId(null);
    showToast('Order form removed from draft invoice.');
  };

  const showElement = (id: string) => {
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-primary');
      window.setTimeout(() => el.classList.remove('ring-2', 'ring-primary'), 2500);
    }, 80);
  };

  /** The main button adds nothing: it takes staff to the product type buttons. */
  const handleChooseOtherProduct = () => {
    showToast('Choose a product type: Dining Table, Almirah, Dressing Table or Other Furniture.');
    showElement('other-product-picker');
  };

  const handleAddOtherProduct = (category: OtherProductCategory) => {
    // A second tap must not create another empty card of the same type.
    const empty = (editingInvoice?.otherItems || []).find(
      (i) => i.category === category && !i.productName?.trim() && !i.description?.trim() && !i.unitPrice && !i.drawingDataUrl && !i.referenceImageDataUrl && !i.mediaPaths
    );
    if (empty) {
      showToast(`${category} is already added. Fill in its details.`);
      showElement(`other-item-${empty.id}`);
      return;
    }
    const newItem = createOtherProductItem(category, {
      productName: '',
      description: '',
      quantity: 1,
      unitPrice: 0,
      warrantyMonths: 0,
    });
    setEditingInvoice((prev) =>
      prev
        ? {
            ...prev,
            otherItems: [...(prev.otherItems || []), newItem],
          }
        : prev
    );
    showToast(`${category} added. Fill in its details.`);
    showElement(`other-item-${newItem.id}`);
  };

  const handleAddOtherPreset = (templateId: string) => {
    const tpl = products.find((p) => p.id === templateId && p.category === 'other');
    if (!tpl) return;
    const item = createOtherProductItemFromTemplate(tpl);
    setEditingInvoice((prev) =>
      prev
        ? {
            ...prev,
            otherItems: [...(prev.otherItems || []), item],
          }
        : prev
    );
    showToast(`Added ${tpl.name} directly to invoice.`);
  };

  const updateOtherItemFields = (itemId: string, patch: Partial<OtherProductItem>) => {
    setEditingInvoice((prev) =>
      prev
        ? {
            ...prev,
            otherItems: (prev.otherItems || []).map((item) =>
              item.id === itemId ? { ...item, ...patch } : item
            ),
          }
        : prev
    );
  };

  const handleRequestRemoveOtherItem = (itemId: string) => {
    if (isFinalized && role !== 'admin') {
      showToast('Finalized invoice items are locked. Contact Central Admin for authorized removal.');
      return;
    }
    setConfirmRemoveOtherId(itemId);
    setAuthorizedRemoveReason('');
  };

  const handleConfirmRemoveOtherItem = async (itemId: string) => {
    if (isFinalized) {
      if (role !== 'admin') {
        showToast('Only Central Admin can remove items from a finalized invoice.');
        return;
      }
      const ok = await authorizedRemoveOtherItemFromInvoice(
        editingInvoice.id,
        itemId,
        authorizedRemoveReason
      );
      if (ok) {
        setConfirmRemoveOtherId(null);
        setAuthorizedRemoveReason('');
      }
      return;
    }

    updateDraft({
      otherItems: (editingInvoice.otherItems || []).filter((item) => item.id !== itemId),
    });
    setConfirmRemoveOtherId(null);
    showToast('Other product item removed from draft invoice.');
  };

  const toggleExpandForm = (formId: string) => {
    setExpandedFormIds((prev) => ({ ...prev, [formId]: !prev[formId] }));
  };

  const existingPaid = editingInvoice.payments.reduce((s, p) => s + p.amount, 0);
  const effectivePayments =
    editingInvoice.payments.length > 0
      ? editingInvoice.payments
      : initialPaymentAmount > 0
      ? [
          {
            id: 'preview-pay',
            receiptNo: 'PENDING',
            date: editingInvoice.invoiceDate,
            amount: initialPaymentAmount,
            method: paymentMethod,
            note: editingInvoice.paymentNotes,
            recordedBy: editingInvoice.staffName,
          },
        ]
      : [];

  const totals = computeInvoiceTotals({
    ...editingInvoice,
    payments: effectivePayments,
  });

  const lineCounts = countInvoiceProductLines(editingInvoice);
  const totalQuantity = lineCounts.totalUnits;
  const otherItemsList = editingInvoice.otherItems || [];
  const otherProductTemplates = products.filter((p) => p.category === 'other');

  const isAdvancePaymentExceeded =
    editingInvoice.payments.length === 0 &&
    initialPaymentAmount > totals.grandTotal &&
    totals.grandTotal > 0;

  const validateAndPrepareInvoiceToSave = (finalize: boolean): Invoice | null => {
    if (!editingInvoice.customerName.trim()) {
      showToast('Please select or enter a customer name.');
      return null;
    }
    const phoneCheck = validateBangladeshiPhone(editingInvoice.customerPhone);
    if (!phoneCheck.valid) {
      showToast(phoneCheck.error || 'Please enter a valid Bangladeshi mobile number.');
      return null;
    }
    if ((finalize || isFinalized) && lineCounts.totalLines === 0) {
      showToast('Add at least one Bed/Sofa Order Form or Other Product item before finalizing.');
      return null;
    }
    const unnamedOther = otherItemsList.find((item) => !item.productName.trim());
    if ((finalize || isFinalized) && unnamedOther) {
      showToast('Enter a Product Name / Title for every Other Product item before finalizing.');
      return null;
    }

    const existingSavedInvoice = invoices.find((inv) => inv.id === editingInvoice.id);
    const authorizedRefStaff = getAuthorizedReferringStaff({
      staff,
      role,
      activeShowroomCode: activeShowroom.code,
      invoiceShowroomCode: editingInvoice.showroomCode,
    });
    const refValidation = validateOtherItemsStaffReferences(
      otherItemsList,
      existingSavedInvoice?.otherItems,
      authorizedRefStaff
    );
    if (!refValidation.ok) {
      showToast(refValidation.error);
      return null;
    }

    let invoiceToSave = { ...editingInvoice };
    if (invoiceToSave.payments.length === 0 && initialPaymentAmount > 0) {
      if (initialPaymentAmount > totals.grandTotal && totals.grandTotal > 0) {
        showToast(
          `Advance payment cannot exceed the Grand Total (${formatBDT(totals.grandTotal)}).`
        );
        return null;
      }
      if (initialPaymentAmount < 0) {
        showToast('Advance payment cannot be negative.');
        return null;
      }
      const actor = role === 'admin' ? 'Mahmudul Hasan' : activeStaff.name;
      const isFull = initialPaymentAmount >= totals.grandTotal;
      invoiceToSave = {
        ...invoiceToSave,
        payments: [
          {
            id: `pay-${Date.now()}`,
            receiptNo: `RCP-${invoiceToSave.showroomCode}-${String(Math.floor(415 + Math.random() * 500)).padStart(6, '0')}`,
            date: `${invoiceToSave.invoiceDate} 14:30`,
            amount: initialPaymentAmount,
            method: paymentMethod,
            stage: isFull ? 'Final Settlement' : 'Advance',
            note:
              invoiceToSave.paymentNotes ||
              (isFull
                ? 'Full payment received at invoice creation.'
                : 'Advance payment received at invoice creation.'),
            recordedBy: actor,
          },
        ],
      };
    }

    return invoiceToSave;
  };

  const buildInitialAdvancePayment = (
    invoiceToSave: Invoice
  ): Omit<Invoice['payments'][number], 'id' | 'receiptNo'> | undefined => {
    if (invoiceToSave.payments.length > 0 || initialPaymentAmount <= 0) return undefined;
    const isFull = initialPaymentAmount >= totals.grandTotal && totals.grandTotal > 0;
    return {
      date: `${invoiceToSave.invoiceDate}T12:00:00.000Z`,
      amount: initialPaymentAmount,
      method: paymentMethod,
      stage: isFull ? 'Final Settlement' : 'Advance',
      note:
        invoiceToSave.paymentNotes ||
        (isFull
          ? 'Full payment received at invoice creation.'
          : 'Advance payment received at invoice creation.'),
      recordedBy: editingInvoice.staffName,
    };
  };

  const setDraftAdvance = (amount: number, method: string = paymentMethod) => {
    const normalized = Number.isFinite(amount) && amount > 0 ? amount : 0;
    setInitialPaymentAmount(normalized);
    setPaymentMethod(method);
    const nextPlanned = normalized > 0 ? { amount: normalized, method } : undefined;
    setPlannedAdvance(editingInvoice.id, nextPlanned || null);
    if (editingInvoice.payments.length === 0) {
      updateDraft({ plannedAdvance: nextPlanned });
    }
  };

  // Drafts cannot hold real payments, so keep the typed advance for previews until the invoice is finalized.
  const rememberPlannedAdvance = (savedId: string, finalized: boolean) => {
    const advance = !finalized && initialPaymentAmount > 0 ? { amount: initialPaymentAmount, method: paymentMethod } : null;
    setPlannedAdvance(savedId, advance);
    if (editingInvoice.id !== savedId) setPlannedAdvance(editingInvoice.id, advance);
  };

  const handleSave = async (finalize: boolean, navigateToDetail = finalize) => {
    if (saving) return;
    const invoiceToSave = validateAndPrepareInvoiceToSave(finalize);
    if (!invoiceToSave) return;

    if (editingInvoice.payments.length === 0 && initialPaymentAmount > 0) {
      if (initialPaymentAmount > totals.grandTotal && totals.grandTotal > 0) {
        showToast(
          `Advance payment cannot exceed the Grand Total (${formatBDT(totals.grandTotal)}).`
        );
        return;
      }
      if (initialPaymentAmount < 0) {
        showToast('Advance payment cannot be negative.');
        return;
      }
    }

    setSaving(true);
    const saved = await saveInvoice(
      editingInvoice,
      finalize,
      revisionNote,
      buildInitialAdvancePayment(editingInvoice)
    );
    setSaving(false);
    if (!saved) return;

    rememberPlannedAdvance(saved.id, saved.status === 'Finalized');
    setRevisionNote('');
    if (navigateToDetail) {
      openInvoiceDetail(saved.id);
    }
  };

  const handleSaveAndPreview = async (type: 'a4-complete' | 'a4-financial') => {
    if (saving) return;
    const invoiceToSave = validateAndPrepareInvoiceToSave(isFinalized);
    if (!invoiceToSave) return;

    setSaving(true);
    const saved = await saveInvoice(
      editingInvoice,
      isFinalized,
      revisionNote,
      buildInitialAdvancePayment(editingInvoice)
    );
    setSaving(false);
    if (!saved) return;

    rememberPlannedAdvance(saved.id, saved.status === 'Finalized');
    setRevisionNote('');
    setPrintModal({
      type,
      invoiceId: saved.id,
      returnSection: 'create-invoice',
    });
  };

  const allFormsCompleted =
    lineCounts.totalLines > 0 && editingInvoice.forms.every((f) => f.status === 'Completed');

  const addInfo = editingInvoice.additionalDetails || {};

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title={
            <span className="inline-flex items-center gap-2.5">
              {isExistingSavedInvoice && (
                <button
                  type="button"
                  onClick={() => requestSafeNavigation('Invoice Detail', () => openInvoiceDetail(editingInvoice.id))}
                  aria-label="Back to invoice details"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-outline bg-surface text-on-surface hover:bg-surface-container-low"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              {isExistingSavedInvoice ? 'Edit invoice' : 'New invoice'}
            </span>
          }
          badge={
            <>
              <CodeChip>{editingInvoice.invoiceNo}</CodeChip>
              <StatusBadge tone={isFinalized ? 'success' : 'neutral'}>{editingInvoice.status}</StatusBadge>
              {hasUnsavedInvoiceChanges && <StatusBadge tone="warning">Unsaved changes</StatusBadge>}
            </>
          }
          subtitle={
            <>
              {assignedShowroom.name} ({assignedShowroom.code}) · Creator{' '}
              <span className="font-medium text-on-surface">{editingInvoice.createdBy || editingInvoice.staffName}</span>
              {editingInvoice.lastEditedBy && (
                <>
                  {' '}· Last edited by <span className="font-medium text-on-surface">{editingInvoice.lastEditedBy}</span>
                  {editingInvoice.lastEditedAt ? ` (${editingInvoice.lastEditedAt})` : ''}
                </>
              )}
            </>
          }
          actions={
            isFinalized ? (
              <>
                <Button className={saving ? 'cf-busy' : ''} disabled={saving} onClick={() => void handleSave(true, false)}>
                  {saving ? 'Saving...' : 'Save changes'}
                </Button>
                <Button variant="primary" className={saving ? 'cf-busy' : ''} disabled={saving} onClick={() => void handleSave(true, true)}>
                  {saving ? 'Saving...' : 'Save & go to payments'}
                </Button>
              </>
            ) : (
              <>
                <Button className={saving ? 'cf-busy' : ''} disabled={saving} onClick={() => void handleSave(false, false)}>
                  {saving ? 'Saving...' : 'Save draft'}
                </Button>
                <Button variant="primary" className={saving ? 'cf-busy' : ''} disabled={saving} onClick={() => void handleSave(true, true)}>
                  {saving ? 'Finalizing...' : 'Finalize invoice'}
                </Button>
              </>
            )
          }
        />
      }
    >
      <PageContainer wide>
        {/* 3-step workflow indicator */}
        <nav aria-label="Invoice Editing Steps" className="saas-card px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6">
          {[
            { n: 1, title: 'Customer & dates', sub: editingInvoice.customerName || 'Search or edit customer', done: !!editingInvoice.customerName },
            { n: 2, title: 'Products', sub: formatInvoiceItemsSummary(editingInvoice), done: allFormsCompleted && (editingInvoice.forms.length > 0 || (editingInvoice.otherItems || []).length > 0) },
            { n: 3, title: 'Pricing & payment', sub: `Total ${formatBDT(totals.grandTotal, 0)} · Due ${formatBDT(totals.dueAmount, 0)}`, done: totals.grandTotal > 0 && totals.dueAmount <= 0 },
          ].map((st) => (
            <div key={st.n} className="flex items-center gap-3 min-w-0">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-semibold shrink-0 ${
                  st.done ? 'bg-success text-on-solid' : 'bg-primary-container text-on-primary-container border border-primary-border'
                }`}
              >
                {st.done ? <Check className="w-3.5 h-3.5" /> : st.n}
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-on-surface">{st.title}</p>
                <p className="text-[12px] text-on-surface-variant truncate">{st.sub}</p>
              </div>
            </div>
          ))}
        </nav>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-6 items-start">
        <div className="flex flex-col gap-6 min-w-0">
        {/* STEP 1: Showroom, Invoice Dates & Customer */}
        <section className="saas-card p-5 lg:p-6 flex flex-col gap-5">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-4">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-primary text-on-solid flex items-center justify-center text-[12px] font-semibold">
                1
              </span>
              <h2 className="font-display text-[16px] font-semibold text-on-surface">
                Showroom, Invoice Dates &amp; Customer Information
              </h2>
            </div>
            <span className="text-[12px] text-on-surface-variant">
              Sequential ID locked to {assignedShowroom.code}
            </span>
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-4">
            <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
              <p className="text-[11px] font-semibold text-on-surface-variant">
                Assigned Showroom
              </p>
              <p className="text-[13.5px] font-semibold text-on-surface mt-0.5 truncate">
                {assignedShowroom.name} ({assignedShowroom.code})
              </p>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant">
              <p className="text-[11px] font-semibold text-on-surface-variant">
                Invoice Number
              </p>
              <p className="font-mono text-[13.5px] font-semibold text-primary mt-0.5 tabular-nums">
                {editingInvoice.invoiceNo}
              </p>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-on-surface">Invoice Date</span>
              <input
                type="date"
                value={editingInvoice.invoiceDate}
                onChange={(e) => updateDraft({ invoiceDate: e.target.value })}
                className="w-full rounded-xl border border-outline bg-surface px-3 py-2 text-[13.5px] text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-on-surface">Expected Delivery Date</span>
              <input
                type="date"
                value={editingInvoice.expectedDeliveryDate}
                onChange={(e) => updateDraft({ expectedDeliveryDate: e.target.value })}
                className="w-full rounded-xl border border-outline bg-surface px-3 py-2 text-[13.5px] text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
          </div>

          {/* Customer Search & Add New Customer */}
          <div className="flex flex-col gap-3 pt-3 border-t border-outline-variant">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div
                ref={customerSearchContainerRef}
                className="flex-1 min-w-[260px] relative flex flex-col gap-1.5"
              >
                <span className="text-[12px] font-semibold text-on-surface">
                  Switch or Select Customer (Supports 017..., +88017..., 88017..., 17...)
                </span>
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-on-surface-variant absolute left-3 pointer-events-none" />
                  <input
                    type="search"
                    role="combobox"
                    aria-expanded={showCustomerDropdown && customerSearch.trim().length > 0}
                    aria-controls="invoice-customer-suggestions"
                    aria-autocomplete="list"
                    aria-activedescendant={
                      highlightedIndex >= 0 && filteredCustomers[highlightedIndex]
                        ? `invoice-customer-option-${filteredCustomers[highlightedIndex].id}`
                        : undefined
                    }
                    value={customerSearch}
                    onFocus={() => {
                      if (customerSearch.trim().length > 0) {
                        setShowCustomerDropdown(true);
                      }
                    }}
                    onClick={() => {
                      if (customerSearch.trim().length > 0) {
                        setShowCustomerDropdown(true);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerSearch(val);
                      setHighlightedIndex(-1);
                      setShowCustomerDropdown(val.trim().length > 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        closeCustomerDropdown();
                        return;
                      }
                      if (e.key === 'ArrowDown') {
                        if (customerSearch.trim().length === 0) return;
                        e.preventDefault();
                        if (!showCustomerDropdown) {
                          setShowCustomerDropdown(true);
                        }
                        if (filteredCustomers.length > 0) {
                          setHighlightedIndex((prev) =>
                            prev < filteredCustomers.length - 1 ? prev + 1 : 0
                          );
                        }
                      } else if (e.key === 'ArrowUp') {
                        if (!showCustomerDropdown || filteredCustomers.length === 0) return;
                        e.preventDefault();
                        setHighlightedIndex((prev) =>
                          prev > 0 ? prev - 1 : filteredCustomers.length - 1
                        );
                      } else if (e.key === 'Enter') {
                        if (
                          showCustomerDropdown &&
                          highlightedIndex >= 0 &&
                          filteredCustomers[highlightedIndex]
                        ) {
                          e.preventDefault();
                          handleSelectCustomer(filteredCustomers[highlightedIndex]);
                        }
                      }
                    }}
                    placeholder="Search customer by name or any BD phone format..."
                    className="w-full rounded-lg border border-outline bg-surface pl-9 pr-3.5 py-2.5 text-[13.5px] text-on-surface placeholder:text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>
                {showCustomerDropdown && customerSearch.trim().length > 0 && (
                  <div
                    id="invoice-customer-suggestions"
                    role="listbox"
                    className="absolute top-full left-0 right-0 mt-1.5 bg-surface border border-outline-variant rounded-xl shadow-[var(--shadow-lg)] z-20 max-h-64 overflow-y-auto divide-y divide-surface-container"
                  >
                    {filteredCustomers.length === 0 ? (
                      <div className="px-4 py-3 text-[13px] text-on-surface-variant flex items-center justify-between gap-3">
                        <span>No customers found</span>
                        <button
                          type="button"
                          onClick={() => {
                            closeCustomerDropdown();
                            setShowNewCustomerModal(true);
                          }}
                          className="px-2.5 py-1 rounded-md bg-primary text-on-solid text-[12px] font-semibold"
                        >
                          + Add Customer
                        </button>
                      </div>
                    ) : (
                      filteredCustomers.map((c, idx) => (
                        <button
                          key={c.id}
                          id={`invoice-customer-option-${c.id}`}
                          role="option"
                          aria-selected={idx === highlightedIndex}
                          type="button"
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => handleSelectCustomer(c)}
                          className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                            idx === highlightedIndex ? 'bg-primary-container' : 'hover:bg-surface-container-low'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-on-surface truncate">
                              {c.name}
                            </p>
                            <p className="text-[12px] text-on-surface-variant truncate">{c.address}</p>
                          </div>
                          <span className="font-mono text-[12.5px] font-semibold text-primary shrink-0">
                            {c.phone}
                          </span>
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={closeCustomerDropdown}
                      className="w-full text-center py-2 text-[12px] font-medium text-on-surface-variant hover:bg-surface-container-low"
                    >
                      Close customer list
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowNewCustomerModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-inverse-surface hover:opacity-90 text-on-solid text-[13px] font-semibold shrink-0 transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add New Customer</span>
              </button>
            </div>

            {/* Editable Customer Details (Updates Invoice Without Creating Duplicate Customer Records) */}
            <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11.5px] font-semibold text-on-surface-variant">
                    Invoice Customer Details (Editable Before Printing)
                  </span>
                  <p className="text-[11.5px] text-on-surface-variant">
                    Changes update this invoice cleanly without creating duplicate customer entries.
                  </p>
                </div>
                {editingInvoice.customerId !== 'cust-new' && (
                  <button
                    type="button"
                    onClick={() =>
                      requestSafeNavigation('Customer Profile', () =>
                        openCustomerProfile(editingInvoice.customerId)
                      )
                    }
                    className="text-[12px] font-semibold text-primary hover:underline"
                  >
                    View Customer History ({customerPreviousOrdersCount} prior{' '}
                    {customerPreviousOrdersCount === 1 ? 'order' : 'orders'})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-on-surface">Customer Name *</span>
                  <input
                    type="text"
                    value={editingInvoice.customerName}
                    onChange={(e) => updateDraft({ customerName: e.target.value })}
                    className="w-full rounded-xl border border-outline bg-surface px-3 py-2 text-[13.5px] text-on-surface focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Mobile Number *
                  </span>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={editingInvoice.customerPhone}
                      onChange={(e) => updateDraft({ customerPhone: e.target.value })}
                      placeholder="01761111111"
                      className={`w-full rounded-lg border bg-surface pl-8 pr-3 py-2 font-mono text-[13.5px] text-on-surface tabular-nums focus:outline-none ${
                        editingInvoice.customerPhone.trim() && !phoneValidation.valid
                          ? 'border-error focus:border-error'
                          : 'border-outline focus:border-primary'
                      }`}
                    />
                  </div>
                  {editingInvoice.customerPhone.trim() && !phoneValidation.valid && (
                    <span className="text-[11px] text-error font-medium">
                      {phoneValidation.error}
                    </span>
                  )}
                  {phoneValidation.valid && (
                    <span className="text-[11px] text-success inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Normalized: <span className="font-mono">{phoneValidation.normalized}</span>
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-on-surface">Delivery Address</span>
                  <input
                    type="text"
                    value={editingInvoice.customerAddress}
                    onChange={(e) => updateDraft({ customerAddress: e.target.value })}
                    className="w-full rounded-xl border border-outline bg-surface px-3 py-2 text-[13.5px] text-on-surface focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Email / Alt Contact (Optional)
                  </span>
                  <input
                    type="text"
                    value={editingInvoice.customerEmail || ''}
                    onChange={(e) => updateDraft({ customerEmail: e.target.value })}
                    placeholder="customer@email.com or alt phone"
                    className="w-full rounded-xl border border-outline bg-surface px-3 py-2 text-[13.5px] text-on-surface focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              {otherCustomerWithSamePhone.length > 0 && (
                <div className="rounded-xl bg-warning-container border border-warning-border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-warning-container">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-warning shrink-0" />
                    Same normalized phone is also used by{' '}
                    <strong>{otherCustomerWithSamePhone.map((c) => c.name).join(', ')}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectCustomer(otherCustomerWithSamePhone[0])}
                    className="font-semibold text-primary hover:underline"
                  >
                    Switch to {otherCustomerWithSamePhone[0].name}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* STEP 2: Attached Furniture Order Forms & Product Details */}
        <section className="flex flex-col gap-4">
          <div className="saas-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center text-[12px] font-semibold">
                2
              </span>
              <div>
                <h2 className="font-display text-[16px] font-semibold text-on-surface">
                  Products on Invoice ({lineCounts.totalLines})
                </h2>
                <p className="text-[12.5px] text-on-surface-variant">
                  Attach Bed &amp; Sofa SO forms for drawings/signatures, or add Dining Tables,
                  Almirahs, Dressing Tables &amp; Other Furniture directly below.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleAddBedForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-on-solid text-[13px] font-semibold transition-colors"
              >
                <BedDouble className="w-4 h-4" />
                <span>Add Bed Form</span>
              </button>
              <button
                type="button"
                onClick={handleAddSofaForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-inverse-surface hover:opacity-90 text-on-solid text-[13px] font-semibold transition-opacity"
              >
                <Sofa className="w-4 h-4" />
                <span>Add Sofa/Couch Form</span>
              </button>
              <button
                type="button"
                onClick={handleChooseOtherProduct}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-primary/40 bg-primary-container hover:bg-primary-container-high text-on-primary-container text-[13px] font-semibold transition-colors"
              >
                <PackagePlus className="w-4 h-4" />
                <span>Add Other Product</span>
              </button>
            </div>
          </div>

          {editingInvoice.forms.length === 0 ? (
            <div className="saas-card border-dashed p-6 text-center flex flex-col items-center gap-2">
              <p className="text-[13.5px] font-semibold text-on-surface">
                No Bed or Sofa SO Forms attached
              </p>
              <p className="text-[12px] text-on-surface-variant max-w-md">
                Use &ldquo;Add Bed Form&rdquo; or &ldquo;Add Sofa/Couch Form&rdquo; for beds and
                sofas requiring full specifications, drawings, and signatures.
              </p>
            </div>
          ) : (
            editingInvoice.forms.map((form, idx) => {
              const isBed = form.formType === 'bed';
              const qty = Math.max(1, Number(form.quantity) || 1);
              const lineTotal = (Number(form.unitPrice) || 0) * qty;
              const isExpanded = Boolean(expandedFormIds[form.id]);
              const isConfirmingRemove = confirmRemoveFormId === form.id;
              const displayTitle = form.productTitle?.trim() || form.productName;
              const summaryText = isBed
                ? [
                    form.productName,
                    form.bedSize,
                    form.length || form.width ? `${form.length || '—'} × ${form.width || '—'}` : '',
                    form.fabricBody,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Blank Bed Order Form'
                : [
                    form.productName,
                    form.seatingConfig,
                    form.sofaDetails.size,
                    form.fabricBody,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Blank Sofa Order Form';

              return (
                <article
                  key={form.id}
                  className={`saas-card overflow-hidden ${
                    form.status === 'Unfinished' ? 'ring-1 ring-success-strong/40' : ''
                  }`}
                >
                  <div className="px-5 py-4 bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isBed
                            ? 'bg-primary-container text-primary'
                            : 'bg-success-container text-success-strong'
                        }`}
                      >
                        {isBed ? <BedDouble className="w-4 h-4" /> : <Sofa className="w-4 h-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[14px] font-semibold text-on-surface">
                            Form #{idx + 1} — {displayTitle}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              form.status === 'Completed'
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-warning-container text-on-warning-container'
                            }`}
                          >
                            {form.status}
                          </span>
                        </div>
                        <p className="text-[12px] text-on-surface-variant truncate mt-0.5">
                          {summaryText} · Warranty: {formatWarrantyLabel(getEffectiveWarrantyMonths(form))}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-on-surface-variant">Qty</span>
                        <NumberInput
                          min={1}
                          value={qty}
                          onChange={(e) =>
                            updateFormFields(form.id, {
                              quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                            })
                          }
                          aria-label={`Quantity for form ${idx + 1}`}
                          className="w-16 text-center rounded-xl border border-outline bg-surface px-2 py-1.5 font-mono text-[13px] font-semibold text-on-surface tabular-nums"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-on-surface-variant">Unit BDT</span>
                        <NumberInput
                          min={0}
                          value={form.unitPrice}
                          onChange={(e) =>
                            updateFormFields(form.id, {
                              unitPrice: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          aria-label={`Unit price for form ${idx + 1}`}
                          className="w-28 text-right rounded-xl border border-outline bg-surface px-2.5 py-1.5 font-mono text-[13px] font-semibold text-on-surface tabular-nums"
                        />
                      </label>
                      <span className="font-mono text-[12.5px] font-semibold text-primary px-2 tabular-nums">
                        {formatBDT(lineTotal, 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandForm(form.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-outline bg-surface text-on-surface text-[12.5px] font-semibold hover:bg-surface-container-low"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-success-strong" />
                        <span>{isExpanded ? 'Hide Details' : 'Edit Details'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditForm(form)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline bg-surface text-on-surface text-[12.5px] font-semibold hover:bg-surface-container-low"
                      >
                        <FileEdit className="w-3.5 h-3.5 text-primary" />
                        <span>Open Full Form</span>
                      </button>

                      {!isFinalized ? (
                        <button
                          type="button"
                          onClick={() => handleRequestRemoveForm(form.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-error-border bg-error-container text-error text-[12px] font-semibold hover:bg-error-container"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      ) : role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => handleRequestRemoveForm(form.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-warning-border bg-warning-container text-on-warning-container text-[12px] font-semibold hover:bg-warning-container"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Authorized Remove</span>
                        </button>
                      ) : (
                        <span
                          title="Finalized invoice items cannot be silently removed by Staff"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-outline-variant bg-surface-container text-on-surface-variant text-[11.5px] font-semibold"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Locked (Finalized)</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Explicit Removal Confirmation (Draft or Admin Authorized Finalized Correction) */}
                  {isConfirmingRemove && (
                    <div className="px-5 py-3.5 bg-error-container border-t border-error-border flex flex-wrap items-center justify-between gap-3">
                      <div className="flex-1 min-w-[240px]">
                        <p className="text-[13px] font-semibold text-on-error-container">
                          {isFinalized
                            ? `Authorized Admin Correction: Remove "${displayTitle}" from finalized invoice?`
                            : `Remove "${displayTitle}" from this draft invoice?`}
                        </p>
                        {isFinalized && (
                          <input
                            type="text"
                            value={authorizedRemoveReason}
                            onChange={(e) => setAuthorizedRemoveReason(e.target.value)}
                            placeholder="Enter mandatory audit reason for removing finalized item..."
                            className="mt-2 w-full rounded-xl border border-error-border bg-surface px-3 py-1.5 text-[12.5px] text-on-surface"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmRemoveFormId(null);
                            setAuthorizedRemoveReason('');
                          }}
                          className="px-3 py-1.5 rounded-xl border border-outline bg-surface text-[12px] font-semibold text-on-surface"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmRemoveForm(form.id)}
                          className="px-3 py-1.5 rounded-lg bg-error text-on-solid text-[12px] font-semibold hover:bg-error"
                        >
                          {isFinalized ? 'Confirm Authorized Removal' : 'Confirm Remove'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Pre-Print Product Details Editor */}
                  {isExpanded && (
                    <div className="px-5 py-4 bg-surface border-t border-outline-variant space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Title (Printable Heading)
                          </span>
                          <input
                            type="text"
                            value={form.productTitle || ''}
                            onChange={(e) =>
                              updateFormFields(form.id, { productTitle: e.target.value })
                            }
                            placeholder="e.g. King Size Bed — Premium Upholstered Design"
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Name
                          </span>
                          <input
                            type="text"
                            value={form.productName}
                            onChange={(e) =>
                              updateFormFields(form.id, { productName: e.target.value })
                            }
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Type / Category
                          </span>
                          <input
                            type="text"
                            value={form.productType}
                            onChange={(e) =>
                              updateFormFields(form.id, { productType: e.target.value })
                            }
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Description
                          </span>
                          <textarea
                            rows={2}
                            value={form.description || ''}
                            onChange={(e) =>
                              updateFormFields(form.id, { description: e.target.value })
                            }
                            placeholder="Customer-facing product summary or design description..."
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Additional Specifications
                          </span>
                          <textarea
                            rows={2}
                            value={form.additionalSpecs || ''}
                            onChange={(e) =>
                              updateFormFields(form.id, { additionalSpecs: e.target.value })
                            }
                            placeholder="Custom polish, stitching, hardware, stitch finish..."
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Notes
                          </span>
                          <textarea
                            rows={2}
                            value={form.productNotes || ''}
                            onChange={(e) =>
                              updateFormFields(form.id, { productNotes: e.target.value })
                            }
                            placeholder="Special handling, customer approval notes..."
                            className="rounded-xl border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>
                      </div>

                      <WarrantyDurationInput
                        compact
                        totalMonths={getEffectiveWarrantyMonths(form)}
                        onChange={(nextMonths) =>
                          updateFormFields(form.id, { warrantyMonths: nextMonths })
                        }
                        itemLabel={`${isBed ? 'Bed' : 'Sofa'} Form ${idx + 1}`}
                        disabled={!canEditWarrantyDuration}
                      />

                      {isBed ? (
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-2 border-t border-surface-container">
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Bed Size
                            </span>
                            <SelectField
                              value={(form as BedOrderForm).bedSize}
                              onChange={(e) =>
                                updateFormFields(form.id, {
                                  bedSize: e.target.value as BedOrderForm['bedSize'],
                                })
                              }
                            >
                              <option value="">Not selected</option>
                              <option value="KING (7/6 ft)">KING (7/6 ft)</option>
                              <option value="QUEEN (7/5 ft)">QUEEN (7/5 ft)</option>
                              <option value="DOUBLE">DOUBLE</option>
                              <option value="CUSTOMISED">CUSTOMISED</option>
                            </SelectField>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">Length</span>
                            <input
                              type="text"
                              value={(form as BedOrderForm).length}
                              onChange={(e) =>
                                updateFormFields(form.id, { length: e.target.value })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 font-mono text-[12.5px]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">Width</span>
                            <input
                              type="text"
                              value={(form as BedOrderForm).width}
                              onChange={(e) =>
                                updateFormFields(form.id, { width: e.target.value })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 font-mono text-[12.5px]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Bed Storage
                            </span>
                            <SelectField
                              value={(form as BedOrderForm).bedStorage}
                              onChange={(e) =>
                                updateFormFields(form.id, {
                                  bedStorage: e.target.value as 'YES' | 'NO',
                                })
                              }
                            >
                              <option value="">Not selected</option>
                              <option value="YES">YES</option>
                              <option value="NO">NO</option>
                            </SelectField>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Body Fabric
                            </span>
                            <input
                              type="text"
                              value={form.fabricBody}
                              onChange={(e) =>
                                updateFormFields(form.id, { fabricBody: e.target.value })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 text-[12.5px]"
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-2 border-t border-surface-container">
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Seating Config
                            </span>
                            <input
                              type="text"
                              value={(form as SofaOrderForm).seatingConfig}
                              onChange={(e) =>
                                updateFormFields(form.id, { seatingConfig: e.target.value })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 text-[12.5px]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Sofa Size
                            </span>
                            <input
                              type="text"
                              value={(form as SofaOrderForm).sofaDetails.size}
                              onChange={(e) =>
                                updateFormFields(form.id, {
                                  sofaDetails: {
                                    ...(form as SofaOrderForm).sofaDetails,
                                    size: e.target.value,
                                  },
                                })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 font-mono text-[12.5px]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Position (viewed while seated on sofa)
                            </span>
                            <SelectField
                              value={(form as SofaOrderForm).divanSpec.position}
                              onChange={(e) =>
                                updateFormFields(form.id, {
                                  divanSpec: {
                                    ...(form as SofaOrderForm).divanSpec,
                                    position: e.target.value as 'Left' | 'Right',
                                  },
                                })
                              }
                            >
                              <option value="">Not selected</option>
                              <option value="Left">Left Facing</option>
                              <option value="Right">Right Facing</option>
                            </SelectField>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Foam Spec
                            </span>
                            <input
                              type="text"
                              value={(form as SofaOrderForm).foamSpec.note}
                              onChange={(e) =>
                                updateFormFields(form.id, {
                                  foamSpec: {
                                    ...(form as SofaOrderForm).foamSpec,
                                    note: e.target.value,
                                  },
                                })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 text-[12.5px]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Body Fabric
                            </span>
                            <input
                              type="text"
                              value={form.fabricBody}
                              onChange={(e) =>
                                updateFormFields(form.id, { fabricBody: e.target.value })
                              }
                              className="rounded-xl border border-outline px-2.5 py-1.5 text-[12.5px]"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}

          {/* Direct Invoice Items: Other Products (Dining Table, Almirah, Dressing Table, Other Furniture — No SO Form) */}
          <div className="saas-card p-5 flex flex-col gap-4 border border-primary-border">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <PackagePlus className="w-4 h-4 text-primary" />
                  <h3 className="font-display text-[15.5px] font-semibold text-on-surface">
                    Other Products — Direct Invoice Items ({otherItemsList.length})
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-[11px] font-semibold">
                    No Separate SO Form Required
                  </span>
                </div>
                <p className="text-[12px] text-on-surface-variant mt-0.5">
                  Add Dining Tables, Almirahs, Dressing Tables, or Other Furniture directly to this
                  invoice with custom descriptions, quantities, and unit prices.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full min-w-0">
                {otherProductTemplates.length > 0 && (
                  <SelectField
                    aria-label="Add Other Product from catalogue preset"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleAddOtherPreset(e.target.value);
                    }}
                  >
                    <option value="">+ Quick Preset...</option>
                    {otherProductTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.otherCategory}: {tpl.name} ({formatBDT(tpl.basePrice, 0)})
                      </option>
                    ))}
                  </SelectField>
                )}
              </div>
            </div>

            <div id="other-product-picker" className="flex flex-wrap items-center gap-2 rounded-xl p-1">
              <span className="text-[11.5px] font-semibold text-on-surface-variant">Add Direct Item:</span>
              {OTHER_PRODUCT_CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => handleAddOtherProduct(category)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-outline bg-surface-container-low hover:bg-primary-container hover:border-primary/40 text-on-surface text-[12px] font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-primary" />
                  <span>{category}</span>
                  {otherItemsList.some((i) => i.category === category) && (
                    <span className="px-1.5 rounded-full bg-primary text-on-solid text-[11px]">
                      ✓ {otherItemsList.filter((i) => i.category === category).length}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {otherItemsList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-outline bg-surface-container-low/70 p-4 text-center text-[12.5px] text-on-surface-variant">
                No Other Products added yet. Select a category button above to add a Dining Table,
                Almirah, Dressing Table, or Other Furniture item directly to this invoice.
              </div>
            ) : (
              <div className="space-y-3">
                {otherItemsList.map((item, idx) => {
                  const lineTotal = computeOtherProductItemTotal(item);
                  const isConfirmingRemove = confirmRemoveOtherId === item.id;
                  return (
                    <article
                      key={item.id}
                      id={`other-item-${item.id}`}
                      className="rounded-xl border border-outline-variant bg-surface-container-low/60 p-4 flex flex-col gap-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary-container text-[11px] font-semibold">
                            Other Item #{idx + 1}
                          </span>
                          <span className="text-[12px] font-semibold text-tertiary">
                            {item.category}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-[13.5px] font-semibold text-primary tabular-nums">
                            Total: {formatBDT(lineTotal)}
                          </span>
                          {!isFinalized ? (
                            <button
                              type="button"
                              onClick={() => handleRequestRemoveOtherItem(item.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-error-border bg-error-container text-error text-[12px] font-semibold hover:bg-error-container"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          ) : role === 'admin' ? (
                            <button
                              type="button"
                              onClick={() => handleRequestRemoveOtherItem(item.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-warning-border bg-warning-container text-on-warning-container text-[12px] font-semibold hover:bg-warning-container"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Authorized Remove</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container text-on-surface-variant text-[11.5px] font-semibold">
                              <Lock className="w-3 h-3" />
                              <span>Locked</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {isConfirmingRemove && (
                        <div className="rounded-xl bg-error-container border border-error-border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex-1 min-w-[220px]">
                            <p className="text-[12.5px] font-semibold text-on-error-container">
                              {isFinalized
                                ? `Authorized Admin Correction: Remove "${item.productName || item.category}" from finalized invoice?`
                                : `Remove "${item.productName || item.category}" from this draft invoice?`}
                            </p>
                            {isFinalized && (
                              <input
                                type="text"
                                value={authorizedRemoveReason}
                                onChange={(e) => setAuthorizedRemoveReason(e.target.value)}
                                placeholder="Enter mandatory audit reason for removing finalized item..."
                                className="mt-2 w-full rounded-xl border border-error-border bg-surface px-3 py-1.5 text-[12.5px] text-on-surface"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmRemoveOtherId(null);
                                setAuthorizedRemoveReason('');
                              }}
                              className="px-3 py-1.5 rounded-xl border border-outline bg-surface text-[12px] font-semibold text-on-surface"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmRemoveOtherItem(item.id)}
                              className="px-3 py-1.5 rounded-lg bg-error text-on-solid text-[12px] font-semibold hover:bg-error"
                            >
                              {isFinalized ? 'Confirm Authorized Removal' : 'Confirm Remove'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                        <label className="lg:col-span-3 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Category *
                          </span>
                          <SelectField
                            aria-label={`Product Category for Other Item ${idx + 1}`}
                            value={item.category}
                            onChange={(e) =>
                              updateOtherItemFields(item.id, {
                                category: e.target.value as OtherProductCategory,
                              })
                            }
                          >
                            {OTHER_PRODUCT_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </SelectField>
                        </label>

                        <label className="lg:col-span-5 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Product Name / Title *
                          </span>
                          <input
                            type="text"
                            aria-label={`Product Name for Other Item ${idx + 1}`}
                            value={item.productName}
                            onChange={(e) =>
                              updateOtherItemFields(item.id, { productName: e.target.value })
                            }
                            placeholder={`e.g. Custom ${item.category} Model`}
                            className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>

                        <label className="lg:col-span-2 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Quantity *
                          </span>
                          <NumberInput
                            min={1}
                            aria-label={`Quantity for Other Item ${idx + 1}`}
                            value={item.quantity}
                            onChange={(e) =>
                              updateOtherItemFields(item.id, {
                                quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                              })
                            }
                            className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-[13px] font-semibold text-on-surface tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>

                        <label className="lg:col-span-2 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Unit Price (BDT) *
                          </span>
                          <NumberInput
                            min={0}
                            step="100"
                            aria-label={`Unit Price for Other Item ${idx + 1}`}
                            value={item.unitPrice === 0 ? '' : item.unitPrice}
                            placeholder="0"
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              updateOtherItemFields(item.id, {
                                unitPrice: Number.isNaN(parsed) ? 0 : Math.max(0, parsed),
                              });
                            }}
                            className="rounded-xl border border-outline bg-surface px-3 py-2 text-right font-mono text-[13px] font-semibold text-on-surface tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                        <label className="lg:col-span-10 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Description / Specifications
                          </span>
                          <textarea
                            rows={2}
                            aria-label={`Description for Other Item ${idx + 1}`}
                            value={item.description}
                            onChange={(e) =>
                              updateOtherItemFields(item.id, { description: e.target.value })
                            }
                            placeholder={getOtherProductDescriptionPlaceholder(item.category)}
                            className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                          />
                        </label>

                        <div className="lg:col-span-2 flex flex-col gap-1">
                          <span className="text-[11.5px] font-semibold text-tertiary">
                            Total Price (BDT)
                          </span>
                          <div className="rounded-xl border border-primary-border bg-primary-container/70 px-3 py-2 text-right font-mono text-[13.5px] font-semibold text-primary tabular-nums">
                            {formatBDT(lineTotal, 0)}
                          </div>
                        </div>
                      </div>

                      <WarrantyDurationInput
                        compact
                        totalMonths={getEffectiveWarrantyMonths(item)}
                        onChange={(nextMonths) =>
                          updateOtherItemFields(item.id, { warrantyMonths: nextMonths })
                        }
                        itemLabel={`Other Item ${idx + 1}`}
                        disabled={!canEditWarrantyDuration}
                      />

                      {(() => {
                        const authorizedRefStaff = getAuthorizedReferringStaff({
                          staff,
                          role,
                          activeShowroomCode: activeShowroom.code,
                          invoiceShowroomCode: editingInvoice.showroomCode,
                        });
                        const hasPreservedOutOfScope =
                          Boolean(item.referredByStaffId) &&
                          !authorizedRefStaff.some((m) => m.id === item.referredByStaffId);

                        return (
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-1 border-t border-surface-container">
                            <label className="lg:col-span-6 flex flex-col gap-1 min-w-0">
                              <span className="text-[11.5px] font-semibold text-tertiary">
                                Referred By / Staff Reference (Optional)
                              </span>
                              <SelectField
                                aria-label={`Referred By / Staff Reference for Other Item ${idx + 1}`}
                                value={item.referredByStaffId || ''}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  if (
                                    hasPreservedOutOfScope &&
                                    nextVal === item.referredByStaffId
                                  ) {
                                    return;
                                  }
                                  updateOtherItemFields(
                                    item.id,
                                    resolveStaffReferenceSelection(nextVal, authorizedRefStaff)
                                  );
                                }}
                              >
                                <option value="">No Staff Reference (Optional)</option>
                                {hasPreservedOutOfScope && item.referredByStaffId && (
                                  <option value={item.referredByStaffId}>
                                    {item.referredByStaffName || item.referredByStaffId} (Preserved
                                    Record)
                                  </option>
                                )}
                                {authorizedRefStaff.map((member) => (
                                  <option key={member.id} value={member.id}>
                                    {member.name} · {member.roleTitle} ({member.showroomCode})
                                  </option>
                                ))}
                              </SelectField>
                            </label>

                            <div className="lg:col-span-6 flex flex-col gap-0.5 text-[11.5px] text-on-surface-variant lg:pt-4">
                              <p>
                                {item.referredByStaffName ? (
                                  <>
                                    Referenced Staff:{' '}
                                    <span className="font-semibold text-primary">
                                      {item.referredByStaffName}
                                    </span>
                                  </>
                                ) : (
                                  'Optional per-item showroom staff referral credit.'
                                )}
                              </p>
                              <p className="text-[11px] text-on-surface-variant">
                                {role === 'admin'
                                  ? 'Showing active showroom staff across locations.'
                                  : `Scoped to active ${activeShowroom.code} showroom staff only.`}
                              </p>
                            </div>
                          </div>
                        );
                      })()}

                      {/* SO Form Sections: Drawing, Reference Photo, Customer Signature & Date, SR Signature */}
                      <div className="pt-3 border-t border-outline-variant/60 flex flex-col gap-3">
                        <div className="flex flex-col gap-2">
                          <FreehandDrawingCanvas
                            initialDataUrl={item.drawingDataUrl}
                            drawLabel="Pen"
                            heightClass="h-44"
                            onChange={(dataUrl) =>
                              updateOtherItemFields(item.id, { drawingDataUrl: dataUrl || undefined })
                            }
                          />
                          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-surface-container-low border border-outline-variant rounded-lg">
                            <div className="flex items-center gap-3 min-w-0">
                              {item.referenceImageDataUrl ? (
                                <>
                                  <img
                                    src={item.referenceImageDataUrl}
                                    alt="Reference"
                                    className="w-10 h-10 object-cover rounded border border-outline-variant shrink-0"
                                  />
                                  <span className="text-[12.5px] text-on-surface truncate">
                                    {item.referenceImageName || 'Reference photo'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateOtherItemFields(item.id, {
                                        referenceImageName: undefined,
                                        referenceImageDataUrl: undefined,
                                      })
                                    }
                                    className="text-[12px] font-semibold text-error hover:underline shrink-0"
                                  >
                                    Remove
                                  </button>
                                </>
                              ) : (
                                <span className="text-[12px] text-on-surface-variant">
                                  Attach optional reference photo or customer inspiration image
                                </span>
                              )}
                            </div>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary-container text-on-secondary-container text-[12px] font-semibold cursor-pointer hover:opacity-90 shrink-0">
                              <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Reference</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const reader = new FileReader();
                                  reader.onload = () => {
                                    updateOtherItemFields(item.id, {
                                      referenceImageName: file.name,
                                      referenceImageDataUrl: String(reader.result || ''),
                                    });
                                  };
                                  reader.readAsDataURL(file);
                                }}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <span className="text-[12px] text-on-surface">
                            I hereby confirm that I understand and acknowledge my order. Comfort
                            Furniture Solution will not take any responsibility for anything outside
                            the scope of the sales order.
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(item.acknowledged)}
                            onChange={(e) =>
                              updateOtherItemFields(item.id, { acknowledged: e.target.checked })
                            }
                            className="mt-0.5 rounded-sm border-outline w-4 h-4 shrink-0"
                          />
                        </label>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                          <div className="md:col-span-5">
                            <SignaturePad
                              label="Customer Signature:"
                              strokeColor="#142220"
                              initialDataUrl={item.customerSignatureDataUrl}
                              onChange={(url) =>
                                updateOtherItemFields(item.id, {
                                  customerSignatureDataUrl: url || undefined,
                                })
                              }
                            />
                          </div>
                          <div className="md:col-span-2 flex flex-col gap-1">
                            <input
                              type="date"
                              value={item.signDate || ''}
                              onChange={(e) =>
                                updateOtherItemFields(item.id, {
                                  signDate: e.target.value || undefined,
                                })
                              }
                              className="w-full border-0 border-b border-outline bg-transparent px-1 py-1 text-[12.5px] text-on-surface focus:border-primary focus:outline-none"
                            />
                            <span className="text-[11.5px] font-medium text-on-surface">Date:</span>
                          </div>
                          <div className="md:col-span-5">
                            <SignaturePad
                              label="Sales Representative Signature:"
                              strokeColor="#006A63"
                              initialDataUrl={item.staffSignatureDataUrl}
                              onChange={(url) =>
                                updateOtherItemFields(item.id, {
                                  staffSignatureDataUrl: url || undefined,
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* OPTIONAL: Additional Details & Special Instructions */}
        <section className="saas-card p-5 lg:p-6 flex flex-col gap-4">
          <header className="border-b border-outline-variant pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[15.5px] font-semibold text-on-surface">
                Additional Details &amp; Special Instructions (Optional)
              </h2>
              <p className="text-[12px] text-on-surface-variant">
                Record customer requests, agreed modifications, or delivery instructions to display
                on printed A4 documents.
              </p>
            </div>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-on-surface">Customer Requests</span>
              <textarea
                rows={2}
                value={addInfo.customerRequests || ''}
                onChange={(e) => updateAdditionalDetails('customerRequests', e.target.value)}
                placeholder="Special fabric dye lot, matching cushion piping, weekend delivery request..."
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-on-surface">
                Special Product Specifications
              </span>
              <textarea
                rows={2}
                value={addInfo.specialSpecs || ''}
                onChange={(e) => updateAdditionalDetails('specialSpecs', e.target.value)}
                placeholder="Reinforced hydraulic piston, detachable legs for narrow doorway..."
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-on-surface">
                Additional Descriptions
              </span>
              <textarea
                rows={2}
                value={addInfo.additionalDescriptions || ''}
                onChange={(e) => updateAdditionalDetails('additionalDescriptions', e.target.value)}
                placeholder="Additional set details or showroom sample reference..."
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-on-surface">
                Agreed Modifications
              </span>
              <textarea
                rows={2}
                value={addInfo.agreedModifications || ''}
                onChange={(e) => updateAdditionalDetails('agreedModifications', e.target.value)}
                placeholder="Customer approved headboard height change from 46 in to 50 in..."
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-on-surface">
              Delivery &amp; Site Instructions
            </span>
            <input
              type="text"
              value={addInfo.deliveryInstructions || ''}
              onChange={(e) => updateAdditionalDetails('deliveryInstructions', e.target.value)}
              placeholder="Call 1 hour prior to arrival; service elevator dimensions; guard gate clearance..."
              className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        </section>
        </div>

        {/* Live summary: pricing, grand total, advance payment and balance */}
        <aside aria-label="Invoice summary" className="flex flex-col gap-4 min-w-0 xl:sticky xl:top-24">
          <Card padded={false}>
            <CardHeader
              title="Summary"
              hint={`${formatInvoiceItemsSummary(editingInvoice)} · ${totalQuantity} ${totalQuantity === 1 ? 'unit' : 'units'}`}
              icon={ReceiptText}
              actions={<StatusBadge tone={totals.paymentStatus === 'Paid' ? 'success' : totals.paymentStatus === 'Partially Paid' ? 'warning' : 'error'}>{totals.paymentStatus}</StatusBadge>}
            />
            <div className="p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-on-surface">Product subtotal</p>
                  <p className="text-[12px] text-on-surface-variant">From attached forms and items</p>
                </div>
                <span className="font-mono text-[15px] font-semibold tabular-nums">{formatBDT(totals.subtotal)}</span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-outline-variant">
                <label htmlFor="inv-discount-input" className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-on-surface">Showroom discount</span>
                  <span className="block text-[12px] text-on-surface-variant">Deducted from invoice price</span>
                </label>
                <NumberInput
                  id="inv-discount-input"
                  min={0}
                  step="100"
                  value={editingInvoice.discount === 0 ? '' : editingInvoice.discount}
                  placeholder="0"
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    updateDraft({ discount: Number.isNaN(val) ? 0 : Math.max(0, val) });
                  }}
                  className={`${inputCls} !w-32 text-right font-mono font-semibold text-success-strong tabular-nums`}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-outline-variant">
                <label htmlFor="inv-delivery-fee-input" className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-on-surface">Delivery &amp; installation</span>
                  <span className="block text-[12px] text-on-surface-variant">Transport and on-site assembly</span>
                </label>
                <NumberInput
                  id="inv-delivery-fee-input"
                  min={0}
                  step="100"
                  value={editingInvoice.deliveryFee === 0 ? '' : editingInvoice.deliveryFee}
                  placeholder="0"
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    updateDraft({ deliveryFee: Number.isNaN(val) ? 0 : Math.max(0, val) });
                  }}
                  className={`${inputCls} !w-32 text-right font-mono font-semibold tabular-nums`}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-outline-variant">
                <label htmlFor="inv-vat-rate-input" className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-on-surface">VAT ({editingInvoice.vatRate}%)</span>
                  <span className="block text-[12px] text-on-surface-variant font-mono tabular-nums">+ {formatBDT(totals.vatAmount)}</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <NumberInput
                    id="inv-vat-rate-input"
                    min={0}
                    step="0.5"
                    value={editingInvoice.vatRate === 0 ? '' : editingInvoice.vatRate}
                    placeholder="7.5"
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      updateDraft({ vatRate: Number.isNaN(val) ? 0 : Math.max(0, val) });
                    }}
                    className={`${inputCls} !w-20 text-right font-mono font-semibold tabular-nums`}
                  />
                  <span className="text-[13px] font-semibold text-on-surface-variant">%</span>
                </div>
              </div>
            </div>

            <div className="px-5 py-5 border-t border-outline-variant bg-primary-container/50 rounded-b-2xl">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[13px] font-medium text-on-primary-container">Grand total payable</p>
                <p data-invoice-total className="text-[24px] leading-8 font-semibold tracking-[-0.025em] text-on-surface tabular-nums whitespace-nowrap"><CountUp value={formatBDT(totals.grandTotal)} /></p>
              </div>
              <p className="text-[11.5px] text-on-surface-variant mt-1 font-mono tabular-nums">
                {formatBDT(totals.subtotal, 0)} + {formatBDT(editingInvoice.deliveryFee, 0)} delivery + {formatBDT(totals.vatAmount, 0)} VAT − {formatBDT(editingInvoice.discount, 0)} discount
              </p>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader
              title="Advance payment"
              hint={
                editingInvoice.payments.length > 0
                  ? editingInvoice.voided
                    ? 'Voided invoice payments locked'
                    : 'Click Edit amount on a payment to correct it'
                  : editingInvoice.status === 'Draft'
                  ? 'Saved with draft & editable anytime before finalize.'
                  : 'Defaults to 0. Record any amount received now.'
              }
              icon={CreditCard}
            />
            <div className="p-5 flex flex-col gap-4">
              {editingInvoice.payments.length === 0 && totals.grandTotal > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: 'No advance', value: 0, active: initialPaymentAmount === 0 },
                    { label: '50%', value: Math.round(totals.grandTotal * 0.5), active: initialPaymentAmount === Math.round(totals.grandTotal * 0.5) && initialPaymentAmount > 0 },
                    { label: `Full ${formatBDT(totals.grandTotal, 0)}`, value: totals.grandTotal, active: initialPaymentAmount === totals.grandTotal && initialPaymentAmount > 0 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setDraftAdvance(preset.value)}
                      className={`px-3 h-8 rounded-lg text-[12px] font-semibold border transition-colors ${
                        preset.active
                          ? 'bg-primary text-on-primary border-transparent'
                          : 'bg-surface text-tertiary border-outline hover:bg-surface-container'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}

              {editingInvoice.payments.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-on-surface">Transactions ({editingInvoice.payments.length})</span>
                    <span className="font-mono font-semibold text-success tabular-nums">Paid {formatBDT(existingPaid)}</span>
                  </div>
                  <div className="divide-y divide-outline-variant border border-outline-variant rounded-xl overflow-hidden">
                    {editingInvoice.payments.map((pay) => (
                      <EditablePaymentRow
                        key={pay.id}
                        invoiceId={editingInvoice.id}
                        payment={pay}
                        allPayments={editingInvoice.payments}
                        grandTotal={totals.grandTotal}
                        canEdit={!editingInvoice.voided && editingInvoice.status === 'Finalized'}
                        compact
                      />
                    ))}
                  </div>
                  <p className="text-[12px] text-on-surface-variant">
                    Need to correct an advance or partial amount? Use Edit amount above — paid total, due balance, and audit logs update automatically.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <Field label="Advance amount (BDT)" required>
                    <NumberInput
                      min={0}
                      max={totals.grandTotal > 0 ? totals.grandTotal : undefined}
                      step="any"
                      value={initialPaymentAmount === 0 ? '' : initialPaymentAmount}
                      placeholder="0 (zero advance permitted)"
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setDraftAdvance(Number.isNaN(val) ? 0 : val);
                      }}
                      className={`${inputCls} font-mono font-semibold tabular-nums ${isAdvancePaymentExceeded ? '!border-error' : ''}`}
                    />
                  </Field>
                  <Field label="Payment method">
                    <SelectField value={paymentMethod} onChange={(e) => setDraftAdvance(initialPaymentAmount, e.target.value)}>
                      <option>Bank Transfer (BEFTN / NPSB)</option>
                      <option>Card / POS Terminal</option>
                      <option>Cash at Showroom</option>
                      <option>Mobile Banking (bKash / Nagad)</option>
                      <option>Cheque</option>
                    </SelectField>
                  </Field>
                  <Field label="Reference note" hint="Optional: TXN ID, POS slip or cash voucher">
                    <input
                      type="text"
                      value={editingInvoice.paymentNotes || ''}
                      onChange={(e) => updateDraft({ paymentNotes: e.target.value })}
                      placeholder="e.g. TXN ID or voucher no."
                      className={inputCls}
                    />
                  </Field>
                  {isAdvancePaymentExceeded && (
                    <Notice tone="error" icon={AlertCircle}>
                      <p>
                        Advance ({formatBDT(initialPaymentAmount)}) can't exceed the grand total ({formatBDT(totals.grandTotal)}).
                      </p>
                      <button type="button" onClick={() => setDraftAdvance(totals.grandTotal)} className="mt-1.5 font-semibold underline">
                        Cap to full payment ({formatBDT(totals.grandTotal, 0)})
                      </button>
                    </Notice>
                  )}
                </div>
              )}
            </div>
          </Card>

          <div
            className={`rounded-2xl border p-5 flex items-end justify-between gap-3 transition-colors ${
              totals.dueAmount <= 0
                ? 'bg-success-container border-success-border text-on-success-container'
                : totals.dueAmount < totals.grandTotal
                ? 'bg-warning-container border-warning-border text-on-warning-container'
                : 'bg-error-container border-error-border text-on-error-container'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold">Outstanding balance</p>
              <p className="text-[12px] opacity-85 mt-0.5">
                {totals.dueAmount <= 0
                  ? 'Paid in full. No balance due.'
                  : `${formatBDT(totals.paidAmount)} paid · due on delivery or final settlement`}
              </p>
            </div>
            <p className="text-[24px] leading-8 font-semibold tracking-[-0.025em] tabular-nums whitespace-nowrap">{formatBDT(totals.dueAmount)}</p>
          </div>

          {isExistingSavedInvoice && (
            <Card>
              <Field label="Revision note" hint="Optional audit context">
                <input
                  type="text"
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  placeholder="e.g. Adjusted discount and confirmed 50% advance"
                  className={inputCls}
                />
              </Field>
            </Card>
          )}

          <Card padded={false}>
            <div className="p-5 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <Button icon={Eye} disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSaveAndPreview('a4-complete')}>
                  Complete A4
                </Button>
                <Button icon={Eye} disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSaveAndPreview('a4-financial')}>
                  Financial A4
                </Button>
              </div>
              {isFinalized ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSave(true, false)}>
                    {saving ? 'Saving...' : 'Save changes'}
                  </Button>
                  <Button variant="primary" icon={FileCheck2} disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSave(true, true)}>
                    {saving ? 'Saving...' : 'Save & go to payments'}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSave(false, false)}>
                    {saving ? 'Saving...' : 'Save draft'}
                  </Button>
                  <Button variant="primary" icon={FileCheck2} disabled={saving || isAdvancePaymentExceeded} onClick={() => void handleSave(true, true)}>
                    {saving ? 'Finalizing...' : 'Finalize invoice'}
                  </Button>
                </div>
              )}
              <p className="flex items-start gap-1.5 text-[12px] text-on-surface-variant">
                <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                Company terms &amp; conditions (master v1.0) print once at the end of the Complete A4 PDF.
              </p>
            </div>
          </Card>
        </aside>
        </div>
      </PageContainer>

      <NewCustomerModal
        isOpen={showNewCustomerModal}
        onClose={() => setShowNewCustomerModal(false)}
        initialPhone={/^\+?\d[\d\s-]*$/.test(customerSearch.trim()) ? customerSearch.trim() : ''}
        onCustomerCreated={handleSelectCustomer}
        onSelectExisting={handleSelectCustomer}
      />
    </AppShell>
  );
};

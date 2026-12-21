import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  PlusCircle,
  ReceiptText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { openDocumentPreview } from '../components/documents/documentStore';
import { SelectField } from '../components/ui';
import { useApp } from '../context/AppContext';
import { Button, HeaderBar, inputCls, Modal, PageContainer, StatusBadge, textareaCls, Field } from '../components/ui';
import { computeInvoiceTotals, formatBDT, formatShortDate } from '../data/seedData';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { ComplaintStatus, Invoice, WarrantyRecord } from '../types';
import { listDocumentRecords } from '../utils/documents/builders';
import { formatWarrantyLabel, getEffectiveWarrantyMonths } from '../utils/otherProducts';
import { matchesCustomerSearch } from '../utils/phone';
import { extractStorageFilename } from '../services/storageService';
import {
  APP_REFERENCE_TODAY_ISO,
  COMPLAINT_STATUSES,
  computeServiceChargeSummary,
  computeWarrantyCoverage,
} from '../utils/warranty';

function complaintTone(status: ComplaintStatus): 'info' | 'warning' | 'success' | 'error' {
  switch (status) {
    case 'New Complaint':
      return 'info';
    case 'Accepted / In Progress':
      return 'warning';
    case 'Completed':
      return 'success';
    case 'Rejected':
      return 'error';
  }
}

function getComplaintStatusBadgeClass(status: ComplaintStatus): string {
  switch (status) {
    case 'New Complaint':
      return 'bg-primary-container text-on-primary-container';
    case 'Accepted / In Progress':
      return 'bg-warning-container text-on-warning-container';
    case 'Completed':
      return 'bg-success-container text-on-success-container';
    case 'Rejected':
      return 'bg-error-container text-on-error-container';
  }
}

interface InvoiceProductOption {
  key: string;
  formId?: string;
  productName: string;
  productSpec: string;
  deliveryDate: string;
  durationMonths: number;
}

function getInvoiceProductOptions(
  inv: Invoice | undefined,
  warranties: WarrantyRecord[]
): InvoiceProductOption[] {
  if (!inv) return [];
  const options: InvoiceProductOption[] = [];

  if (inv.forms.length > 0) {
    inv.forms.forEach((form, idx) => {
      const linkedWarranty = warranties.find(
        (w) =>
          w.formId === form.id ||
          (w.invoiceNo === inv.invoiceNo && w.productName.includes(form.productName))
      );
      const deliveredDate =
        linkedWarranty?.deliveryDate ||
        form.actualDeliveryDate ||
        (form.deliveryStatus === 'Delivered' ? inv.actualDeliveryDate || '' : '') ||
        (inv.deliveryStatus === 'Delivered' ? inv.actualDeliveryDate || '' : '');
      const durationMonths =
        typeof linkedWarranty?.durationMonths === 'number'
          ? linkedWarranty.durationMonths
          : getEffectiveWarrantyMonths(form);
      const specText =
        form.formType === 'bed'
          ? `${form.length} × ${form.width} · ${form.legType} · ${form.fabricBody}`
          : `${form.sofaDetails.size} · ${form.divanSpec.position} Divan · ${form.fabricBody}`;
      options.push({
        key: form.id,
        formId: form.id,
        productName: form.productTitle || form.productName || `Item #${idx + 1}`,
        productSpec: specText,
        deliveryDate: deliveredDate,
        durationMonths,
      });
    });
  }

  (inv.otherItems || []).forEach((item, idx) => {
    const linkedWarranty = warranties.find(
      (w) =>
        w.formId === item.id ||
        (w.invoiceNo === inv.invoiceNo && w.productName.includes(item.productName))
    );
    const deliveredDate =
      linkedWarranty?.deliveryDate ||
      item.actualDeliveryDate ||
      (item.deliveryStatus === 'Delivered' ? inv.actualDeliveryDate || '' : '') ||
      (inv.deliveryStatus === 'Delivered' ? inv.actualDeliveryDate || '' : '');
    const durationMonths =
      typeof linkedWarranty?.durationMonths === 'number'
        ? linkedWarranty.durationMonths
        : getEffectiveWarrantyMonths(item);
    options.push({
      key: item.id,
      formId: item.id,
      productName: `${item.productName || `Other Item #${idx + 1}`} (${item.category})`,
      productSpec: item.description || `${item.category} · Qty ${item.quantity}`,
      deliveryDate: deliveredDate,
      durationMonths,
    });
  });

  if (options.length > 0) return options;

  const matchedWarranties = warranties.filter((w) => w.invoiceNo === inv.invoiceNo);
  if (matchedWarranties.length > 0) {
    return matchedWarranties.map((w) => ({
      key: w.id,
      formId: w.formId,
      productName: w.productName,
      productSpec: w.productSpec,
      deliveryDate: w.deliveryDate,
      durationMonths: w.durationMonths,
    }));
  }

  return [
    {
      key: `inv-${inv.id}-item`,
      productName: 'Custom Showroom Furniture',
      productSpec: 'Standard showroom invoice item',
      deliveryDate: inv.deliveryStatus === 'Delivered' ? inv.actualDeliveryDate || '' : '',
      durationMonths: 24,
    },
  ];
}

export const WarrantyManagementView: React.FC = () => {
  const {
    role,
    activeShowroom,
    activeStaff,
    showrooms,
    invoices,
    warranties,
    selectedWarrantyId,
    setSelectedWarrantyId,
    registerWarrantyComplaint,
    performWarrantyAction,
    saveWarrantyServiceCharge,
    addServiceChargePayment,
    setActiveSection,
    openInvoiceDetail,
    showToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [showMainSearchDropdown, setShowMainSearchDropdown] = useState(false);
  const [mainHighlightedIndex, setMainHighlightedIndex] = useState(-1);
  const mainSearchContainerRef = useRef<HTMLDivElement>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | ComplaintStatus>('ALL');
  const [showroomFilter, setShowroomFilter] = useState('ALL');

  const complaintsOnly = useMemo(() => {
    return warranties.filter((w) => w.hasComplaint);
  }, [warranties]);

  const visibleRecords = useMemo(() => {
    return complaintsOnly.filter((r) => {
      if (role === 'staff' && r.showroom !== activeShowroom.code) return false;
      if (role === 'admin' && showroomFilter !== 'ALL' && r.showroom !== showroomFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (search.trim()) {
        return matchesCustomerSearch(search, {
          name: r.customerName,
          phone: r.phone,
          extra: `${r.id} ${r.invoiceNo} ${r.productName}`,
        });
      }
      return true;
    });
  }, [complaintsOnly, role, activeShowroom.code, showroomFilter, statusFilter, search]);

  const [selectedId, setSelectedId] = useState<string>(
    selectedWarrantyId || visibleRecords[0]?.id || ''
  );

  useEffect(() => {
    if (selectedWarrantyId) {
      setSelectedId(selectedWarrantyId);
      setSelectedWarrantyId(null);
    }
  }, [selectedWarrantyId, setSelectedWarrantyId]);

  const activeRecord =
    visibleRecords.find((r) => r.id === selectedId) || visibleRecords[0] || null;

  // Inspection & rejection state
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');

  // Service charge & payment state
  const [chargeDesc, setChargeDesc] = useState('');
  const [chargeAmountInput, setChargeAmountInput] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(APP_REFERENCE_TODAY_ISO);
  const [payMethodInput, setPayMethodInput] = useState('Cash at Showroom');
  const [payNoteInput, setPayNoteInput] = useState('');

  useEffect(() => {
    if (!activeRecord) return;
    setInspectionNotes(activeRecord.inspectionNotes || '');
    setShowRejectBox(false);
    setRejectionReasonInput(activeRecord.rejectionReason || '');
    setChargeDesc(activeRecord.serviceCharge?.description || '');
    setChargeAmountInput(
      activeRecord.serviceCharge && activeRecord.serviceCharge.chargeAmount > 0
        ? String(activeRecord.serviceCharge.chargeAmount)
        : ''
    );
    const svc = computeServiceChargeSummary(activeRecord.serviceCharge);
    setPayAmountInput(svc.remainingAmount > 0 ? String(svc.remainingAmount) : '');
    setPayDateInput(APP_REFERENCE_TODAY_ISO);
    setPayNoteInput('');
  }, [activeRecord?.id, activeRecord?.status, activeRecord?.serviceCharge?.chargeAmount]);

  // Register complaint modal state
  const [complaintModalOpen, setComplaintModalOpen] = useState(false);
  const [invoiceSearchQuery, setInvoiceSearchQuery] = useState('');
  const [showComplaintDropdown, setShowComplaintDropdown] = useState(false);
  const [complaintHighlightedIndex, setComplaintHighlightedIndex] = useState(-1);
  const complaintSearchContainerRef = useRef<HTMLDivElement>(null);

  const scopedInvoicesForModal = useMemo(() => {
    return invoices
      .filter((inv) => !inv.voided && (role === 'admin' || inv.showroomCode === activeShowroom.code))
      .filter((inv) => {
        if (!invoiceSearchQuery.trim()) return true;
        return matchesCustomerSearch(invoiceSearchQuery, {
          name: inv.customerName,
          phone: inv.customerPhone,
          extra: inv.invoiceNo,
        });
      });
  }, [invoices, role, activeShowroom.code, invoiceSearchQuery]);

  const [selectedInvoiceNo, setSelectedInvoiceNo] = useState(
    scopedInvoicesForModal[0]?.invoiceNo || invoices[0]?.invoiceNo || ''
  );
  const selectedModalInvoice = useMemo(
    () => invoices.find((i) => i.invoiceNo === selectedInvoiceNo) || scopedInvoicesForModal[0],
    [invoices, selectedInvoiceNo, scopedInvoicesForModal]
  );
  const productOptions = useMemo(
    () => getInvoiceProductOptions(selectedModalInvoice, warranties),
    [selectedModalInvoice, warranties]
  );
  const [selectedProductKey, setSelectedProductKey] = useState('');
  const selectedProductOption = useMemo(
    () => productOptions.find((p) => p.key === selectedProductKey) || productOptions[0],
    [productOptions, selectedProductKey]
  );

  useEffect(() => {
    if (productOptions.length > 0 && !productOptions.some((p) => p.key === selectedProductKey)) {
      setSelectedProductKey(productOptions[0].key);
    }
  }, [productOptions, selectedProductKey]);

  const [newComplaintDate, setNewComplaintDate] = useState(APP_REFERENCE_TODAY_ISO);
  const [newProblemDesc, setNewProblemDesc] = useState('');
  const [newComplaintPhotos, setNewComplaintPhotos] = useState<File[]>([]);
  const [complaintSaving, setComplaintSaving] = useState(false);

  const closeMainSearchDropdown = useCallback(() => {
    setShowMainSearchDropdown(false);
    setMainHighlightedIndex(-1);
  }, []);

  const closeComplaintDropdown = useCallback(() => {
    setShowComplaintDropdown(false);
    setComplaintHighlightedIndex(-1);
  }, []);

  useOutsideClick(mainSearchContainerRef, showMainSearchDropdown, closeMainSearchDropdown);
  useOutsideClick(complaintSearchContainerRef, showComplaintDropdown, closeComplaintDropdown);

  useEffect(() => {
    if (!complaintModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showComplaintDropdown) {
        setComplaintModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [complaintModalOpen, showComplaintDropdown]);

  const actorLabel =
    role === 'admin'
      ? 'Mahmudul Hasan (Central Admin)'
      : `${activeStaff.name} (Staff · ${activeShowroom.code})`;

  const nowTimestamp = '12 Dec 2026 · Just now';

  const handleOpenRegisterModal = () => {
    const firstScoped = invoices.find(
      (inv) => !inv.voided && (role === 'admin' || inv.showroomCode === activeShowroom.code)
    );
    if (firstScoped) {
      setSelectedInvoiceNo(firstScoped.invoiceNo);
    }
    setInvoiceSearchQuery('');
    setNewComplaintDate(APP_REFERENCE_TODAY_ISO);
    setNewProblemDesc('');
    setNewComplaintPhotos([]);
    setComplaintModalOpen(true);
  };

  const handleModalPhotoAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setNewComplaintPhotos((prev) => [...prev, ...files]);
    e.target.value = '';
  };

  const handleRegisterComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (complaintSaving) return;
    if (!selectedModalInvoice || !selectedProductOption) {
      showToast('Select a customer invoice and product first.');
      return;
    }
    if (!newProblemDesc.trim()) {
      showToast('Enter a complaint description.');
      return;
    }

    setComplaintSaving(true);
    const created = await registerWarrantyComplaint({
      itemId: selectedProductOption.formId,
      invoiceId: selectedModalInvoice.id,
      complaintDate: newComplaintDate || APP_REFERENCE_TODAY_ISO,
      problemDesc: newProblemDesc.trim(),
      photoFiles: newComplaintPhotos,
    });
    setComplaintSaving(false);
    if (!created) return;

    setSelectedId(created.id);
    setStatusFilter('ALL');
    setSearch('');
    closeComplaintDropdown();
    setComplaintModalOpen(false);
  };

  const handleAttachPhotoToRecord = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeRecord) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const updated = await performWarrantyAction(activeRecord.id, {
      action: 'attach_photos',
      photoFiles: files,
    });
    if (updated) {
      showToast(`Uploaded ${files.length} photo(s) to ${activeRecord.id}.`);
    }
  };

  const handleAcceptComplaint = async () => {
    if (!activeRecord) return;
    const updated = await performWarrantyAction(activeRecord.id, {
      action: 'accept',
      inspectionNotes,
    });
    if (updated) {
      setShowRejectBox(false);
      showToast(`Complaint ${activeRecord.id} accepted (In Progress).`);
    }
  };

  const handleSaveInspectionNote = async () => {
    if (!activeRecord) return;
    const updated = await performWarrantyAction(activeRecord.id, {
      action: 'note',
      inspectionNotes,
    });
    if (updated) {
      showToast(`Inspection note saved for ${activeRecord.id}.`);
    }
  };

  const handleCompleteComplaint = async () => {
    if (!activeRecord) return;
    const updated = await performWarrantyAction(activeRecord.id, {
      action: 'complete',
      inspectionNotes,
    });
    if (updated) {
      showToast(`Complaint ${activeRecord.id} marked Completed.`);
    }
  };

  const handleConfirmReject = async () => {
    if (!activeRecord) return;
    if (!rejectionReasonInput.trim()) {
      showToast('A short rejection reason is required.');
      return;
    }
    const updated = await performWarrantyAction(activeRecord.id, {
      action: 'reject',
      rejectionReason: rejectionReasonInput,
      inspectionNotes,
    });
    if (updated) {
      setShowRejectBox(false);
      showToast(`Complaint ${activeRecord.id} marked Rejected.`);
    }
  };

  const handleSaveServiceCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    const parsed = chargeAmountInput.trim() === '' ? 0 : Number(chargeAmountInput);
    const res = await saveWarrantyServiceCharge(activeRecord.id, chargeDesc, parsed);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    if (res.record) {
      setPayAmountInput(res.record.remainingAmount > 0 ? String(res.record.remainingAmount) : '');
    } else {
      setPayAmountInput('');
    }
    showToast(
      parsed > 0
        ? `Service charge BDT ${parsed.toLocaleString()} saved & synced to Service Charges.`
        : 'Service charge cleared.'
    );
  };

  const handleRecordServicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord) return;
    const amount = Number(payAmountInput);
    const res = await addServiceChargePayment(activeRecord.id, {
      amount,
      date: payDateInput,
      method: payMethodInput,
      note: payNoteInput,
    });
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    setPayAmountInput(res.record.remainingAmount > 0 ? String(res.record.remainingAmount) : '');
    setPayNoteInput('');
    showToast(`Service payment recorded. Status: ${res.record.paymentStatus}.`);
  };

  const activeCoverage = activeRecord
    ? computeWarrantyCoverage(activeRecord.deliveryDate, activeRecord.durationMonths)
    : null;
  const activeServiceSummary = activeRecord
    ? computeServiceChargeSummary(activeRecord.serviceCharge)
    : null;

  const modalPreviewCoverage = selectedProductOption
    ? computeWarrantyCoverage(
        selectedProductOption.deliveryDate,
        selectedProductOption.durationMonths
      )
    : null;

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Warranty desk"
          badge={<StatusBadge tone="neutral" dot={false}>Internal only</StatusBadge>}
          subtitle="Register complaints, accept repairs and manage service charges"
          actions={
            <>
              <StatusBadge tone="info" dot={false}>
                {role === 'admin' ? 'Central Admin · all showrooms' : `Showroom staff · ${activeShowroom.code}`}
              </StatusBadge>
              <Button variant="primary" icon={PlusCircle} onClick={handleOpenRegisterModal}>
                Register complaint
              </Button>
            </>
          }
        />
      }
    >
      <PageContainer wide>
        {/* Search & Filter Bar */}
        <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div ref={mainSearchContainerRef} className="flex-1 relative">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              role="combobox"
              aria-expanded={showMainSearchDropdown && search.trim().length > 0}
              aria-controls="warranty-customer-suggestions"
              aria-autocomplete="list"
              value={search}
              onFocus={() => {
                if (search.trim().length > 0) setShowMainSearchDropdown(true);
              }}
              onClick={() => {
                if (search.trim().length > 0) setShowMainSearchDropdown(true);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setSearch(val);
                setMainHighlightedIndex(-1);
                setShowMainSearchDropdown(val.trim().length > 0);
              }}
              onKeyDown={(e) => {
                const suggestions = visibleRecords.slice(0, 8);
                if (e.key === 'Escape') {
                  e.preventDefault();
                  closeMainSearchDropdown();
                  return;
                }
                if (e.key === 'ArrowDown') {
                  if (search.trim().length === 0) return;
                  e.preventDefault();
                  if (!showMainSearchDropdown) setShowMainSearchDropdown(true);
                  if (suggestions.length > 0) {
                    setMainHighlightedIndex((prev) =>
                      prev < suggestions.length - 1 ? prev + 1 : 0
                    );
                  }
                } else if (e.key === 'ArrowUp') {
                  if (!showMainSearchDropdown || suggestions.length === 0) return;
                  e.preventDefault();
                  setMainHighlightedIndex((prev) =>
                    prev > 0 ? prev - 1 : suggestions.length - 1
                  );
                } else if (e.key === 'Enter') {
                  if (
                    showMainSearchDropdown &&
                    mainHighlightedIndex >= 0 &&
                    suggestions[mainHighlightedIndex]
                  ) {
                    e.preventDefault();
                    setSelectedId(suggestions[mainHighlightedIndex].id);
                    closeMainSearchDropdown();
                  }
                }
              }}
              placeholder="Search complaint ID, customer, mobile, invoice or product"
              className={`${inputCls} pl-9`}
            />
            {showMainSearchDropdown && search.trim().length > 0 && (
              <div
                id="warranty-customer-suggestions"
                role="listbox"
                className="absolute top-full left-0 right-0 mt-1.5 bg-surface border border-outline-variant rounded-xl shadow-[var(--shadow-lg)] z-20 max-h-64 overflow-y-auto divide-y divide-surface-container"
              >
                {visibleRecords.length === 0 ? (
                  <div className="px-4 py-3 text-[13px] text-on-surface-variant">
                    No complaints found
                  </div>
                ) : (
                  visibleRecords.slice(0, 8).map((rec, idx) => (
                    <button
                      key={rec.id}
                      role="option"
                      aria-selected={idx === mainHighlightedIndex}
                      type="button"
                      onMouseEnter={() => setMainHighlightedIndex(idx)}
                      onClick={() => {
                        setSelectedId(rec.id);
                        closeMainSearchDropdown();
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                        idx === mainHighlightedIndex ? 'bg-primary-container' : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-on-surface truncate">
                          {rec.customerName}
                        </p>
                        <p className="text-[12px] text-on-surface-variant truncate">
                          {rec.id} · {rec.productName}
                        </p>
                      </div>
                      <span className="font-mono text-[12px] font-semibold text-primary shrink-0">
                        {rec.phone}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ComplaintStatus)}
              aria-label="Filter by complaint status"
            >
              <option value="ALL">All Complaint Statuses</option>
              {COMPLAINT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </SelectField>

            {role === 'admin' && (
              <SelectField
                value={showroomFilter}
                onChange={(e) => setShowroomFilter(e.target.value)}
                aria-label="Filter by showroom"
              >
                <option value="ALL">All Showrooms</option>
                {showrooms.map((sr) => (
                  <option key={sr.id} value={sr.code}>
                    {sr.code} · {sr.name}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        </section>

        {/* Master-Detail Workspace */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT: Complaints List */}
          <section className="xl:col-span-4 saas-card overflow-hidden">
            <header className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-[14px] font-semibold text-on-surface">
                  Customer Complaints
                </h2>
                <p className="text-[11.5px] text-on-surface-variant">
                  {role === 'staff'
                    ? `${activeShowroom.name} (${activeShowroom.code}) only`
                    : 'All showrooms'}
                </p>
              </div>
              <StatusBadge tone="info" dot={false}>
                {visibleRecords.length} complaints
              </StatusBadge>
            </header>

            <div className="divide-y divide-outline-variant">
              {visibleRecords.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-on-surface-variant">
                  No complaints match your filter.
                </div>
              ) : (
                visibleRecords.map((rec) => {
                  const cov = computeWarrantyCoverage(rec.deliveryDate, rec.durationMonths);
                  const svc = computeServiceChargeSummary(rec.serviceCharge);
                  const isSelected = activeRecord?.id === rec.id;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setSelectedId(rec.id)}
                      className={`w-full text-left p-4 flex flex-col gap-1.5 transition-colors ${
                        isSelected
                          ? 'bg-primary-container/75 ring-1 ring-inset ring-primary/30'
                          : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="font-mono text-[12px] text-primary font-semibold">
                          {rec.id} · {rec.invoiceNo}
                        </span>
                        <StatusBadge tone={complaintTone(rec.status)}>{rec.status}</StatusBadge>
                      </div>
                      <p className="text-[13.5px] font-semibold text-on-surface">
                        {rec.customerName}
                      </p>
                      <p className="text-[12px] text-tertiary truncate">{rec.productName}</p>
                      <div className="flex items-center justify-between gap-2 text-[11.5px] pt-1">
                        <span className="font-mono text-on-surface-variant">
                          {rec.showroom} · {rec.invoiceNo} · {rec.phone}
                        </span>
                        <span
                          className={`font-semibold ${
                            cov.status === 'Active'
                              ? 'text-success-strong'
                              : cov.status === 'Expired'
                              ? 'text-error'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {cov.status === 'Active' ? 'Active Warranty' : cov.statusLabel}
                        </span>
                      </div>
                      {svc.hasCharge && (
                        <p className="text-[11px] font-medium text-warning">
                          Service Charge: {formatBDT(svc.totalCharge, 0)} · {svc.paymentStatus}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* RIGHT: Selected Complaint Workspace */}
          {activeRecord && activeCoverage && activeServiceSummary ? (
            <section className="xl:col-span-8 flex flex-col gap-5">
              {/* Card 1: Product & Fixed Warranty Summary (Read-Only Dates) */}
              <div className="saas-card p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[13px] font-semibold text-primary">
                        {activeRecord.id}
                      </span>
                      <StatusBadge tone={complaintTone(activeRecord.status)}>{activeRecord.status}</StatusBadge>
                      <span className="px-2 py-0.5 rounded bg-surface-container text-tertiary font-mono text-[11px] font-semibold">
                        {activeRecord.showroom}
                      </span>
                      <span className="text-[12px] text-on-surface-variant">
                        Complaint Date:{' '}
                        <span className="font-mono font-semibold text-on-surface">
                          {activeRecord.complaintDate
                            ? formatShortDate(activeRecord.complaintDate)
                            : '—'}
                        </span>
                      </span>
                    </div>
                    <h2 className="font-display text-[17px] font-semibold text-on-surface mt-1">
                      {activeRecord.productName}
                    </h2>
                    <p className="text-[12.5px] text-on-surface-variant">{activeRecord.productSpec}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const inv = invoices.find((i) => i.invoiceNo === activeRecord.invoiceNo);
                        if (inv) openInvoiceDetail(inv.id);
                        else showToast(`Invoice ${activeRecord.invoiceNo} is archived.`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline bg-surface text-primary text-[12px] font-semibold hover:bg-surface-container-low whitespace-nowrap"
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                      <span>View Invoice {activeRecord.invoiceNo}</span>
                    </button>
                    {(() => {
                      const certInvoice = invoices.find((i) => i.invoiceNo === activeRecord.invoiceNo);
                      const certItemId = activeRecord.formId;
                      const available =
                        !!certInvoice &&
                        !!certItemId &&
                        listDocumentRecords([certInvoice]).some((r) => r.kind === 'warranty' && r.ref.itemId === certItemId);
                      return available ? (
                        <button
                          type="button"
                          onClick={() => openDocumentPreview({ kind: 'warranty', invoiceId: certInvoice!.id, itemId: certItemId })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-primary-border bg-primary-container text-on-primary-container text-[12px] font-semibold hover:bg-primary-container-high transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Warranty certificate</span>
                        </button>
                      ) : null;
                    })()}
                  </div>
                </div>

                {/* Customer & Invoice Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-surface-container-low border border-outline-variant rounded-xl p-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-semibold text-on-surface-variant">
                      Customer
                    </span>
                    <p className="text-[14px] font-semibold text-on-surface">
                      {activeRecord.customerName}
                    </p>
                    <p className="font-mono text-[12.5px] text-primary tabular-nums">
                      {activeRecord.phone}
                    </p>
                    <p className="text-[12px] text-on-surface-variant">{activeRecord.address}</p>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:border-l sm:border-outline-variant sm:pl-4">
                    <span className="text-[11px] font-semibold text-on-surface-variant">
                      Original Invoice Reference
                    </span>
                    <p className="text-[12.5px] text-on-surface">
                      Invoice:{' '}
                      <span className="font-mono font-semibold text-primary">
                        {activeRecord.invoiceNo}
                      </span>{' '}
                      ({activeRecord.invoiceDate})
                    </p>
                    <p className="text-[12.5px] text-on-surface">
                      Original Warranty Duration:{' '}
                      <span className="font-semibold">{activeRecord.durationLabel}</span>
                    </p>
                    <p className="text-[12.5px] text-on-surface-variant">
                      Invoice Payment:{' '}
                      <span className="text-success font-semibold">
                        {activeRecord.invoicePayment}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Fixed Read-Only Warranty Coverage Panel */}
                <div className="border border-outline-variant rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-primary" />
                      <h3 className="text-[12.5px] font-semibold text-on-surface">
                        Fixed Warranty Coverage
                      </h3>
                    </div>
                    <span className="text-[11.5px] text-on-surface-variant">
                      Starts on actual delivery date · Cannot be extended or altered by complaints
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-surface-container-low rounded-lg p-3 border border-outline-variant">
                      <span className="text-[11px] font-semibold text-on-surface-variant block">
                        Delivery / Start Date
                      </span>
                      <span className="font-mono text-[13.5px] font-semibold text-on-surface tabular-nums">
                        {activeCoverage.startDateLabel}
                      </span>
                    </div>

                    <div className="bg-surface-container-low rounded-lg p-3 border border-outline-variant">
                      <span className="text-[11px] font-semibold text-on-surface-variant block">
                        Original Period
                      </span>
                      <span className="font-mono text-[13px] font-semibold text-on-surface tabular-nums">
                        {formatWarrantyLabel(activeRecord.durationMonths)}
                      </span>
                    </div>

                    <div className="bg-surface-container-low rounded-lg p-3 border border-outline-variant">
                      <span className="text-[11px] font-semibold text-on-surface-variant block">
                        Warranty Expiry Date
                      </span>
                      <span className="font-mono text-[13.5px] font-semibold text-on-surface tabular-nums">
                        {activeCoverage.expiryLabel}
                      </span>
                    </div>

                    <div
                      className={`rounded-lg p-3 border ${
                        activeCoverage.status === 'Active'
                          ? 'bg-success-container border-success-border'
                          : activeCoverage.status === 'Expired'
                          ? 'bg-error-container border-error-border'
                          : 'bg-warning-container border-warning-border'
                      }`}
                    >
                      <span
                        className={`text-[11px] font-semibold block ${
                          activeCoverage.status === 'Active'
                            ? 'text-on-success-container'
                            : activeCoverage.status === 'Expired'
                            ? 'text-on-error-container'
                            : 'text-on-warning-container'
                        }`}
                      >
                        Remaining Warranty
                      </span>
                      <span
                        className={`text-[13px] font-semibold tabular-nums ${
                          activeCoverage.status === 'Active'
                            ? 'text-success-strong'
                            : activeCoverage.status === 'Expired'
                            ? 'text-error'
                            : 'text-warning'
                        }`}
                      >
                        {activeCoverage.remainingLabel}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: Complaint Details & Actions (Accept / Complete / Reject) */}
              <div className="saas-card p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3">
                  <div>
                    <h3 className="font-display text-[15px] font-semibold text-on-surface">
                      Complaint Details &amp; Inspection
                    </h3>
                    <p className="text-[12px] text-on-surface-variant">
                      Accept for repair, record inspection notes, or mark completed / rejected
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11.5px] text-on-surface-variant">
                    {activeRecord.createdBy && (
                      <span>
                        Created: <strong className="text-on-surface">{activeRecord.createdBy}</strong>
                      </span>
                    )}
                    {activeRecord.acceptedBy && (
                      <span>
                        · Accepted:{' '}
                        <strong className="text-on-surface">{activeRecord.acceptedBy}</strong>
                      </span>
                    )}
                    {activeRecord.completedBy && (
                      <span>
                        · Completed:{' '}
                        <strong className="text-success-strong">{activeRecord.completedBy}</strong>
                      </span>
                    )}
                  </div>
                </div>

                {/* Problem Description + Photos */}
                <div className="rounded-xl bg-surface-container-low border border-outline-variant p-4 space-y-3">
                  <div>
                    <span className="text-[11.5px] font-semibold text-on-surface-variant block mb-1">
                      Customer Complaint Description
                    </span>
                    <p className="text-[13.5px] text-on-surface leading-relaxed">
                      {activeRecord.problemDesc || 'No description provided.'}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {activeRecord.photos.length === 0 ? (
                        <span className="text-[12px] text-on-surface-variant">No photos attached</span>
                      ) : (
                        activeRecord.photos.map((photo, idx) => {
                          const isUrl = photo.startsWith('http://') || photo.startsWith('https://') || photo.startsWith('data:');
                          const label = extractStorageFilename(photo);
                          return isUrl ? (
                            <a
                              key={idx}
                              href={photo}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-lg border border-outline-variant bg-surface text-[12px] font-medium text-on-surface hover:border-primary"
                            >
                              <img src={photo} alt={label} className="w-7 h-7 rounded object-cover" />
                              <span className="max-w-[140px] truncate">{label}</span>
                            </a>
                          ) : (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-md border border-outline-variant bg-surface text-[12px] font-medium text-on-surface"
                            >
                              {label}
                            </span>
                          );
                        })
                      )}
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-outline bg-surface text-primary text-[12px] font-semibold cursor-pointer hover:bg-surface-container-low">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Add Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleAttachPhotoToRecord}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Rejection Banner if Rejected */}
                {activeRecord.status === 'Rejected' && (
                  <div className="rounded-xl bg-error-container border border-error-border p-4 flex items-start gap-2.5">
                    <XCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                    <div className="text-[13px] text-on-error-container">
                      <p className="font-bold">
                        Complaint Rejected
                        {activeRecord.rejectedBy ? ` by ${activeRecord.rejectedBy}` : ''}
                      </p>
                      <p className="mt-0.5">{activeRecord.rejectionReason}</p>
                    </div>
                  </div>
                )}

                {/* Completion Banner if Completed */}
                {activeRecord.status === 'Completed' && (
                  <div className="rounded-xl bg-success-container border border-success-border p-4 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                    <div className="text-[13px] text-on-success-container">
                      <p className="font-bold">
                        Service Completed
                        {activeRecord.completedBy ? ` by ${activeRecord.completedBy}` : ''}
                        {activeRecord.completedAt ? ` (${activeRecord.completedAt})` : ''}
                      </p>
                      <p className="mt-0.5">
                        Original warranty dates remain unchanged ({activeCoverage.expiryLabel}).
                      </p>
                    </div>
                  </div>
                )}

                {/* Short Inspection Note */}
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Inspection / Service Note
                  </span>
                  <textarea
                    rows={2}
                    value={inspectionNotes}
                    onChange={(e) => setInspectionNotes(e.target.value)}
                    placeholder="Add a short inspection or technician repair note..."
                    className="w-full rounded-lg border border-outline bg-surface-container-low p-2.5 text-[13px] text-on-surface focus:border-primary focus:bg-surface focus:outline-none"
                  />
                </label>

                {/* Inline Rejection Reason Prompt */}
                {showRejectBox && (
                  <div className="rounded-xl bg-error-container border border-error-border p-4 space-y-2.5">
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] font-semibold text-on-error-container">
                        Rejection Reason (Required) *
                      </span>
                      <input
                        type="text"
                        value={rejectionReasonInput}
                        onChange={(e) => setRejectionReasonInput(e.target.value)}
                        placeholder="e.g. Accidental liquid spill / fabric cut outside warranty..."
                        className="w-full rounded-xl border border-error-border bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-error focus:outline-none"
                      />
                    </label>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRejectBox(false)}
                        className="px-3 py-1.5 rounded-xl border border-outline bg-surface text-[12px] font-semibold text-tertiary"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmReject}
                        className="px-3.5 py-1.5 rounded-lg bg-error hover:bg-on-error-container text-on-solid text-[12px] font-semibold"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}

                {/* Practical Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline-variant">
                  <button
                    type="button"
                    onClick={handleSaveInspectionNote}
                    className="px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-surface-container-low text-on-surface text-[12.5px] font-semibold"
                  >
                    Save Inspection Note
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeRecord.status === 'New Complaint' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowRejectBox(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-error-border bg-error-container hover:bg-error-container text-on-error-container text-[12.5px] font-semibold"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleAcceptComplaint}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-on-solid text-[13px] font-semibold shadow-[var(--shadow-sm)]"
                        >
                          <ClipboardCheck className="w-4 h-4" />
                          <span>Accept Complaint</span>
                        </button>
                      </>
                    )}

                    {activeRecord.status === 'Accepted / In Progress' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowRejectBox(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-error-border bg-error-container hover:bg-error-container text-on-error-container text-[12.5px] font-semibold"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCompleteComplaint}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-success hover:bg-success-strong text-on-solid text-[13px] font-semibold shadow-[var(--shadow-sm)]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Mark Completed</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Card 3: Separate Service Charge & Payment */}
              <div className="saas-card p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-primary" />
                    <div>
                      <h3 className="font-display text-[15px] font-semibold text-on-surface">
                        Service / Repair Charge (Separate from Original Invoice)
                      </h3>
                      <p className="text-[12px] text-on-surface-variant">
                        Optional — Complaints covered by warranty may be accepted with BDT 0 charge.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSection('service-charges')}
                      className="px-2.5 py-1 rounded-md border border-outline bg-surface text-[11.5px] font-semibold text-primary hover:bg-surface-container-low"
                    >
                      Open Service Charges Ledger
                    </button>
                    <span
                      className={`inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-md text-[11.5px] font-semibold ${
                        activeServiceSummary.paymentStatus === 'Paid'
                          ? 'bg-success-container text-on-success-container'
                          : activeServiceSummary.paymentStatus === 'Partially Paid'
                          ? 'bg-warning-container text-on-warning-container'
                          : activeServiceSummary.paymentStatus === 'Pending'
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-surface-container-high text-tertiary'
                      }`}
                    >
                      {activeServiceSummary.paymentStatus === 'No Charge'
                        ? 'No Service Charge'
                        : `Payment: ${activeServiceSummary.paymentStatus}`}
                    </span>
                  </div>
                </div>

                {/* Set / Update Service Charge */}
                <form
                  onSubmit={handleSaveServiceCharge}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-surface-container-low border border-outline-variant rounded-xl p-4"
                >
                  <label className="md:col-span-6 flex flex-col gap-1">
                    <span className="text-[12px] font-semibold text-on-surface">
                      Repair / Service Description
                    </span>
                    <input
                      type="text"
                      value={chargeDesc}
                      onChange={(e) => setChargeDesc(e.target.value)}
                      placeholder="e.g. Out-of-warranty cushion re-padding (explained to customer)"
                      className="rounded-xl border border-outline bg-surface px-3 py-2 text-[13px] text-on-surface focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="md:col-span-3 flex flex-col gap-1">
                    <span className="text-[12px] font-semibold text-on-surface">
                      Service Charge (BDT)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={chargeAmountInput}
                      onChange={(e) => setChargeAmountInput(e.target.value)}
                      placeholder="0"
                      className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-[13px] text-on-surface tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <div className="md:col-span-3 flex justify-end">
                    <button
                      type="submit"
                      className="w-full px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-on-solid text-[12.5px] font-semibold whitespace-nowrap"
                    >
                      Save Service Charge
                    </button>
                  </div>
                </form>

                {/* Automatic Remaining Balance & Payment Form */}
                {activeServiceSummary.hasCharge && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-lg border border-outline-variant bg-surface p-3">
                        <span className="text-[11px] font-semibold text-on-surface-variant block">
                          Total Service Charge
                        </span>
                        <span className="font-mono text-[16px] font-semibold text-on-surface tabular-nums">
                          {formatBDT(activeServiceSummary.totalCharge)}
                        </span>
                      </div>
                      <div className="rounded-lg border border-success-border bg-success-container p-3">
                        <span className="text-[11px] font-semibold text-on-success-container block">
                          Service Paid
                        </span>
                        <span className="font-mono text-[16px] font-semibold text-success tabular-nums">
                          {formatBDT(activeServiceSummary.totalPaid)}
                        </span>
                      </div>
                      <div className="rounded-lg border border-warning-border bg-warning-container p-3">
                        <span className="text-[11px] font-semibold text-on-warning-container block">
                          Remaining Service Charge
                        </span>
                        <span className="font-mono text-[16px] font-semibold text-warning tabular-nums">
                          {formatBDT(activeServiceSummary.remainingAmount)}
                        </span>
                      </div>
                    </div>

                    {activeServiceSummary.remainingAmount > 0 && (
                      <form
                        onSubmit={handleRecordServicePayment}
                        className="rounded-xl border border-outline bg-surface p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-on-surface">
                            Record Service Payment
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPayAmountInput(
                                  String(Math.round(activeServiceSummary.remainingAmount * 0.5))
                                )
                              }
                              className="px-2.5 py-1 rounded-md border border-outline bg-surface-container-low text-[11.5px] font-semibold text-tertiary hover:bg-surface-container"
                            >
                              50% Partial
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPayAmountInput(String(activeServiceSummary.remainingAmount))
                              }
                              className="px-2.5 py-1 rounded-md bg-success-container border border-success-border text-[11.5px] font-semibold text-on-success-container hover:bg-success-container"
                            >
                              Full Remaining ({formatBDT(activeServiceSummary.remainingAmount, 0)})
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="flex flex-col gap-1">
                            <span className="text-[11.5px] font-semibold text-on-surface">
                              Payment Amount (BDT)
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={activeServiceSummary.remainingAmount}
                              required
                              value={payAmountInput}
                              onChange={(e) => setPayAmountInput(e.target.value)}
                              className="rounded-xl border border-outline px-3 py-1.5 font-mono text-[13px] tabular-nums focus:border-primary focus:outline-none"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11.5px] font-semibold text-on-surface">
                              Payment Date
                            </span>
                            <input
                              type="date"
                              required
                              value={payDateInput}
                              onChange={(e) => setPayDateInput(e.target.value)}
                              className="rounded-xl border border-outline px-3 py-1.5 font-mono text-[13px] focus:border-primary focus:outline-none"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11.5px] font-semibold text-on-surface">
                              Payment Method
                            </span>
                            <SelectField
                              value={payMethodInput}
                              onChange={(e) => setPayMethodInput(e.target.value)}
                            >
                              <option>Cash at Showroom</option>
                              <option>Mobile Banking (bKash / Nagad)</option>
                              <option>Card / POS Terminal</option>
                              <option>Bank Transfer (BEFTN / NPSB)</option>
                            </SelectField>
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[11.5px] font-semibold text-on-surface">
                              Note (Optional)
                            </span>
                            <input
                              type="text"
                              value={payNoteInput}
                              onChange={(e) => setPayNoteInput(e.target.value)}
                              placeholder="Voucher / TXN ID"
                              className="rounded-xl border border-outline px-3 py-1.5 text-[13px] focus:border-primary focus:outline-none"
                            />
                          </label>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-xl bg-success hover:bg-success-strong text-on-solid text-[12.5px] font-semibold"
                          >
                            Record Service Payment
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Service Payment History */}
                    {activeRecord.serviceCharge && activeRecord.serviceCharge.payments.length > 0 && (
                      <div className="divide-y divide-surface-container border border-outline-variant rounded-xl overflow-hidden bg-surface">
                        {activeRecord.serviceCharge.payments.map((sp) => (
                          <div
                            key={sp.id}
                            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
                          >
                            <div>
                              <span className="font-semibold text-on-surface">{sp.method}</span>
                              <span className="text-on-surface-variant ml-2">
                                {formatShortDate(sp.date)} · Recorded by {sp.recordedBy}
                              </span>
                              {sp.note && (
                                <p className="text-[11.5px] text-on-surface-variant">{sp.note}</p>
                              )}
                            </div>
                            <span className="font-mono font-semibold text-success tabular-nums">
                              {formatBDT(sp.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Activity Audit Log */}
              <section className="saas-card p-4 flex flex-col gap-3">
                <h3 className="font-display text-[14px] font-semibold text-on-surface">
                  Complaint &amp; Audit History
                </h3>
                <div className="flex flex-col gap-2 text-[12.5px]">
                  {activeRecord.activityLog.map((a, idx) => (
                    <div key={idx} className="border-l-2 border-primary pl-3 py-0.5">
                      <p className="font-medium text-on-surface">{a.action}</p>
                      <p className="text-[11.5px] text-on-surface-variant">
                        {a.who} · {a.time}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            </section>
          ) : (
            <section className="xl:col-span-8 saas-card p-10 text-center space-y-3">
              <ShieldAlert className="w-8 h-8 text-primary mx-auto" />
              <h2 className="font-display text-[16px] font-semibold text-on-surface">
                No Complaint Selected
              </h2>
              <p className="text-[13px] text-on-surface-variant">
                Select a complaint from the list or click Register Complaint to log a new issue.
              </p>
            </section>
          )}
        </div>
      </PageContainer>

      {/* Register Customer Complaint Modal */}
      {complaintModalOpen && (
        <Modal
          size="lg"
          icon={ClipboardCheck}
          title="Register customer complaint"
          ariaLabel="Register Customer Complaint"
          description="Find the customer or invoice, pick the product, check warranty expiry, then save."
          onClose={() => {
            closeComplaintDropdown();
            setComplaintModalOpen(false);
          }}
          footer={
            <>
              <Button
                onClick={() => {
                  closeComplaintDropdown();
                  setComplaintModalOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" type="submit" form="register-complaint-form">
                Save complaint
              </Button>
            </>
          }
        >
          <form id="register-complaint-form" onSubmit={handleRegisterComplaint} className="flex flex-col gap-5">

            {/* 1. Search Customer / Invoice */}
            <div ref={complaintSearchContainerRef} className="relative">
              <label className="block text-[12px] font-semibold text-on-surface mb-1">
                Search Customer or Invoice
              </label>
              <input
                type="search"
                role="combobox"
                aria-expanded={showComplaintDropdown && invoiceSearchQuery.trim().length > 0}
                aria-controls="warranty-complaint-customer-suggestions"
                aria-autocomplete="list"
                value={invoiceSearchQuery}
                onFocus={() => {
                  if (invoiceSearchQuery.trim().length > 0) setShowComplaintDropdown(true);
                }}
                onClick={() => {
                  if (invoiceSearchQuery.trim().length > 0) setShowComplaintDropdown(true);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setInvoiceSearchQuery(val);
                  setComplaintHighlightedIndex(-1);
                  setShowComplaintDropdown(val.trim().length > 0);
                  const firstMatch = invoices
                    .filter(
                      (inv) =>
                        !inv.voided && (role === 'admin' || inv.showroomCode === activeShowroom.code)
                    )
                    .find((inv) =>
                      matchesCustomerSearch(val, {
                        name: inv.customerName,
                        phone: inv.customerPhone,
                        extra: inv.invoiceNo,
                      })
                    );
                  if (firstMatch) setSelectedInvoiceNo(firstMatch.invoiceNo);
                }}
                onKeyDown={(e) => {
                  const suggestions = scopedInvoicesForModal.slice(0, 8);
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    closeComplaintDropdown();
                    return;
                  }
                  if (e.key === 'ArrowDown') {
                    if (invoiceSearchQuery.trim().length === 0) return;
                    e.preventDefault();
                    if (!showComplaintDropdown) setShowComplaintDropdown(true);
                    if (suggestions.length > 0) {
                      setComplaintHighlightedIndex((prev) =>
                        prev < suggestions.length - 1 ? prev + 1 : 0
                      );
                    }
                  } else if (e.key === 'ArrowUp') {
                    if (!showComplaintDropdown || suggestions.length === 0) return;
                    e.preventDefault();
                    setComplaintHighlightedIndex((prev) =>
                      prev > 0 ? prev - 1 : suggestions.length - 1
                    );
                  } else if (e.key === 'Enter') {
                    if (
                      showComplaintDropdown &&
                      complaintHighlightedIndex >= 0 &&
                      suggestions[complaintHighlightedIndex]
                    ) {
                      e.preventDefault();
                      const inv = suggestions[complaintHighlightedIndex];
                      setSelectedInvoiceNo(inv.invoiceNo);
                      setInvoiceSearchQuery(`${inv.customerName} (${inv.customerPhone})`);
                      closeComplaintDropdown();
                    }
                  }
                }}
                placeholder="Type customer name, BD phone (017..., +88017..., 17...), or invoice #..."
                className="w-full rounded-xl border border-outline px-3 py-2 text-[13px] focus:border-primary focus:outline-none"
              />
              {showComplaintDropdown && invoiceSearchQuery.trim().length > 0 && (
                <div
                  id="warranty-complaint-customer-suggestions"
                  role="listbox"
                  className="absolute top-full left-0 right-0 mt-1.5 bg-surface border border-outline-variant rounded-xl shadow-[var(--shadow-lg)] z-20 max-h-52 overflow-y-auto divide-y divide-surface-container"
                >
                  {scopedInvoicesForModal.length === 0 ? (
                    <div className="px-4 py-3 text-[13px] text-on-surface-variant">
                      No customers found
                    </div>
                  ) : (
                    scopedInvoicesForModal.slice(0, 8).map((inv, idx) => (
                      <button
                        key={inv.id}
                        role="option"
                        aria-selected={idx === complaintHighlightedIndex}
                        type="button"
                        onMouseEnter={() => setComplaintHighlightedIndex(idx)}
                        onClick={() => {
                          setSelectedInvoiceNo(inv.invoiceNo);
                          setInvoiceSearchQuery(`${inv.customerName} (${inv.customerPhone})`);
                          closeComplaintDropdown();
                        }}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          idx === complaintHighlightedIndex ? 'bg-primary-container' : 'hover:bg-surface-container-low'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-on-surface truncate">
                            {inv.customerName}
                          </p>
                          <p className="text-[11.5px] font-mono text-on-surface-variant truncate">
                            {inv.invoiceNo} ({inv.showroomCode})
                          </p>
                        </div>
                        <span className="font-mono text-[12px] font-semibold text-primary shrink-0">
                          {inv.customerPhone}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 2. Select Invoice & Product */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">Invoice</span>
                <SelectField
                  value={selectedInvoiceNo}
                  onChange={(e) => setSelectedInvoiceNo(e.target.value)}
                >
                  {scopedInvoicesForModal.map((inv) => (
                    <option key={inv.id} value={inv.invoiceNo}>
                      {inv.invoiceNo} · {inv.customerName}
                    </option>
                  ))}
                </SelectField>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">Select Product</span>
                <SelectField
                  value={selectedProductOption?.key || ''}
                  onChange={(e) => setSelectedProductKey(e.target.value)}
                >
                  {productOptions.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.productName}
                    </option>
                  ))}
                </SelectField>
              </label>
            </div>

            {/* 3. Live Fixed Warranty Preview for Selected Product */}
            {selectedProductOption && modalPreviewCoverage && (
              <div className="rounded-xl bg-surface-container-low border border-outline-variant p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 text-[12px]">
                <div>
                  <span className="text-on-surface-variant block">Original Period</span>
                  <span className="font-semibold text-on-surface">
                    {formatWarrantyLabel(selectedProductOption.durationMonths)}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Warranty Status</span>
                  <span
                    className={`font-semibold ${
                      modalPreviewCoverage.status === 'Active'
                        ? 'text-success-strong'
                        : modalPreviewCoverage.status === 'Expired'
                        ? 'text-error'
                        : 'text-warning'
                    }`}
                  >
                    {modalPreviewCoverage.statusLabel}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Delivery Date</span>
                  <span className="font-mono font-semibold text-on-surface">
                    {modalPreviewCoverage.startDateLabel}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Expiry Date</span>
                  <span className="font-mono font-semibold text-on-surface">
                    {modalPreviewCoverage.expiryLabel}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Remaining</span>
                  <span className="font-semibold text-on-surface">
                    {modalPreviewCoverage.remainingLabel}
                  </span>
                </div>
              </div>
            )}

            {/* 4. Complaint Date & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">Complaint Date *</span>
                <input
                  type="date"
                  required
                  value={newComplaintDate}
                  onChange={(e) => setNewComplaintDate(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </label>

              <div className="sm:col-span-2 flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-on-surface">
                  Complaint Photos (Optional)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-outline bg-surface text-primary text-[12px] font-semibold cursor-pointer hover:bg-surface-container-low">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Attach Photos</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleModalPhotoAttach}
                      className="hidden"
                    />
                  </label>
                  {newComplaintPhotos.map((file, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-container text-[11.5px] text-on-surface"
                    >
                      {file.name}
                      <button
                        type="button"
                        onClick={() =>
                          setNewComplaintPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${file.name}`}
                        className="text-on-surface-variant hover:text-error"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-on-surface">
                Complaint Description *
              </span>
              <textarea
                rows={3}
                required
                value={newProblemDesc}
                onChange={(e) => setNewProblemDesc(e.target.value)}
                placeholder="Describe the customer's issue with this product..."
                className={textareaCls}
              />
            </label>

          </form>
        </Modal>
      )}
    </AppShell>
  );
};

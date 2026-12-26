import { ArrowLeft, ArrowRight, BedDouble, Paperclip, Plus, Sofa } from 'lucide-react';
import React from 'react';
import { NumberInput } from '../components/NumberInput';
import { AppShell } from '../components/AppShell';
import { Button, CodeChip, HeaderBar, StatusBadge } from '../components/ui';
import { FreehandDrawingCanvas, SignaturePad } from '../components/DrawingCanvas';
import { WarrantyDurationInput } from '../components/WarrantyDurationInput';
import { useApp } from '../context/AppContext';
import { createDefaultBedForm, createDefaultSofaForm } from '../data/seedData';
import { BedOrderForm, OrderForm } from '../types';
import { getEffectiveWarrantyMonths } from '../utils/otherProducts';

export const BedOrderFormView: React.FC = () => {
  const {
    role,
    activeShowroom,
    editingInvoice,
    setEditingInvoice,
    editingFormId,
    setEditingFormId,
    setActiveSection,
    showToast,
  } = useApp();

  if (!editingInvoice) {
    return (
      <AppShell
        headerContent={
          <div className="min-w-0">
            <h1 className="font-headline text-headline-md text-primary truncate">Bed Order Form</h1>
            <p className="font-body text-body-sm text-on-surface-variant truncate">
              No active invoice draft selected.
            </p>
          </div>
        }
      >
        <div className="p-8 text-center">
          <p className="font-body text-body-md text-on-surface-variant mb-4">
            No active invoice draft selected.
          </p>
          <button
            type="button"
            onClick={() => setActiveSection('create-invoice')}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md"
          >
            Go to Create Invoice
          </button>
        </div>
      </AppShell>
    );
  }

  const formIndex = editingInvoice.forms.findIndex(
    (f) => f.id === editingFormId && f.formType === 'bed'
  );
  const bedForm: BedOrderForm =
    (formIndex >= 0 && (editingInvoice.forms[formIndex] as BedOrderForm)) ||
    (editingInvoice.forms.find((f) => f.formType === 'bed') as BedOrderForm) ||
    createDefaultBedForm({ unitPrice: 0 });

  const displayNumber = formIndex >= 0 ? formIndex + 1 : 1;
  const canEditWarrantyDuration =
    !editingInvoice.voided &&
    (role === 'admin' || editingInvoice.showroomCode === activeShowroom.code);

  const updateForm = (patch: Partial<BedOrderForm>) => {
    setEditingInvoice((prev) => {
      if (!prev) return prev;
      const exists = prev.forms.some((f) => f.id === bedForm.id);
      const nextForms: OrderForm[] = exists
        ? prev.forms.map((f) =>
            f.id === bedForm.id && f.formType === 'bed' ? ({ ...f, ...patch } as BedOrderForm) : f
          )
        : [...prev.forms, { ...bedForm, ...patch }];
      return { ...prev, forms: nextForms };
    });
  };

  const handleSaveAndContinue = (nextAction: 'return' | 'add-bed' | 'add-sofa') => {
    const completedPatch: Partial<BedOrderForm> = { status: 'Completed' };
    if (nextAction === 'add-bed') {
      const nextBed = createDefaultBedForm({
        unitPrice: 0,
        status: 'Unfinished',
      });
      setEditingInvoice((prev) => {
        if (!prev) return prev;
        const nextForms: OrderForm[] = prev.forms.map((f) =>
          f.id === bedForm.id && f.formType === 'bed' ? ({ ...f, ...completedPatch } as BedOrderForm) : f
        );
        return { ...prev, forms: [...nextForms, nextBed] };
      });
      setEditingFormId(nextBed.id);
      showToast(`Bed Form #${displayNumber} saved. Opened new Bed Form.`);
    } else if (nextAction === 'add-sofa') {
      const nextSofa = createDefaultSofaForm({
        unitPrice: 0,
        status: 'Unfinished',
      });
      setEditingInvoice((prev) => {
        if (!prev) return prev;
        const nextForms: OrderForm[] = prev.forms.map((f) =>
          f.id === bedForm.id && f.formType === 'bed' ? ({ ...f, ...completedPatch } as BedOrderForm) : f
        );
        return { ...prev, forms: [...nextForms, nextSofa] };
      });
      setEditingFormId(nextSofa.id);
      setActiveSection('sofa-form');
      showToast(`Bed Form #${displayNumber} saved. Opened new Sofa Form.`);
    } else {
      updateForm(completedPatch);
      showToast(`Bed Form #${displayNumber} saved to ${editingInvoice.invoiceNo}.`);
      setActiveSection('create-invoice');
    }
  };

  const handleRefFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      updateForm({
        referenceImageName: file.name,
        referenceImageDataUrl: String(ev.target?.result || ''),
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Bed order form"
          badge={
            <>
              <CodeChip>{editingInvoice.invoiceNo}</CodeChip>
              <StatusBadge tone="info" dot={false}>Form #{displayNumber}</StatusBadge>
            </>
          }
          subtitle="Official bed specification sheet"
          actions={
            <>
              <Button icon={ArrowLeft} onClick={() => setActiveSection('create-invoice')}>
                Back to invoice
              </Button>
              <Button variant="primary" onClick={() => handleSaveAndContinue('return')}>
                Save bed form
              </Button>
            </>
          }
        />
      }
    >
      {/* Paper-Faithful Bed Order Form Sheet */}
      <main className="px-4 py-6 lg:px-8 lg:py-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveAndContinue('return');
          }}
          className="saas-card p-5 lg:p-8 flex flex-col gap-6 shadow-[var(--shadow-sm)]"
        >
          {/* Form Banner Header (exact paper top band) */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-[240px]">
              <div className="bg-primary text-on-primary px-4 py-1.5">
                <p className="font-headline text-headline-sm tracking-wide">
                  COMFORT FURNITURE SOLUTION
                </p>
              </div>
              <p className="font-label text-label-md text-secondary mt-1.5 tracking-wide">
                SALES ORDER || BED
              </p>
            </div>
            <div className="w-16 h-14 border border-outline bg-surface flex flex-col items-center justify-center text-primary shrink-0">
              <BedDouble className="w-[24px] h-[24px] shrink-0" aria-hidden="true" />
              <span className="font-label text-label-sm text-on-surface-variant">CFS</span>
            </div>
          </div>

          {/* Customer Name, Invoice Number & Price Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-1">
            <label className="flex items-center gap-2">
              <span className="font-label text-label-md text-on-surface whitespace-nowrap">
                Customer Name:
              </span>
              <input
                type="text"
                value={editingInvoice.customerName}
                onChange={(e) =>
                  setEditingInvoice((prev) =>
                    prev ? { ...prev, customerName: e.target.value } : prev
                  )
                }
                className="w-full border-0 border-b-2 border-[var(--so-border)] bg-transparent px-2 py-1.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-label text-label-md text-on-surface whitespace-nowrap">
                Invoice Number:
              </span>
              <input
                type="text"
                value={editingInvoice.invoiceNo}
                readOnly
                className="w-full border-0 border-b-2 border-[var(--so-border)] bg-transparent px-2 py-1.5 font-mono text-mono-md text-primary tabular-nums focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-label text-label-md text-on-surface whitespace-nowrap">
                Unit Price (BDT):
              </span>
              <NumberInput
                value={bedForm.unitPrice === 0 ? '' : bedForm.unitPrice}
                placeholder="0"
                onChange={(e) => updateForm({ unitPrice: parseFloat(e.target.value) || 0 })}
                className="w-full border-0 border-b-2 border-[var(--so-border)] bg-transparent px-2 py-1.5 font-mono text-mono-md text-secondary tabular-nums focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {/* Product Type | Product Name | Ready Stock [ ] | Customised [ ] */}
          <div className="so-box so-grid">
            <div className="so-grid grid-cols-1 md:grid-cols-12">
              <label className="so-cell md:col-span-4 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Type:
                </span>
                <input
                  type="text"
                  value={bedForm.productType}
                  placeholder="e.g. Storage Bed"
                  onChange={(e) => updateForm({ productType: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell md:col-span-4 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Name:
                </span>
                <input
                  type="text"
                  value={bedForm.productName}
                  placeholder="e.g. Royal King Bed"
                  onChange={(e) => updateForm({ productName: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <div className="so-cell md:col-span-4 px-3 py-2.5 flex items-center justify-around gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <span className="font-label text-label-sm text-on-surface">Ready Stock</span>
                  <input
                    type="checkbox"
                    checked={bedForm.readyStock}
                    onChange={(e) => updateForm({ readyStock: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4"
                  />
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <span className="font-label text-label-sm text-on-surface">Customised</span>
                  <input
                    type="checkbox"
                    checked={bedForm.customised}
                    onChange={(e) => updateForm({ customised: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4"
                  />
                </label>
              </div>
            </div>
            <div className="so-grid grid-cols-1 md:grid-cols-12">
              <label className="so-label-cell md:col-span-5 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Title:
                </span>
                <input
                  type="text"
                  value={bedForm.productTitle || ''}
                  onChange={(e) => updateForm({ productTitle: e.target.value })}
                  placeholder="Optional custom display title..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-label-cell md:col-span-2 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Qty:
                </span>
                <NumberInput
                  min={1}
                  value={Math.max(1, Number(bedForm.quantity) || 1)}
                  onChange={(e) =>
                    updateForm({ quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })
                  }
                  className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-body-sm text-on-surface focus:outline-none"
                />
              </label>
              <label className="so-label-cell md:col-span-5 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Description:
                </span>
                <input
                  type="text"
                  value={bedForm.description || ''}
                  onChange={(e) => updateForm({ description: e.target.value })}
                  placeholder="Design / finish summary..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
            </div>
            <div className="so-grid grid-cols-1 md:grid-cols-2">
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Additional Specs:
                </span>
                <input
                  type="text"
                  value={bedForm.additionalSpecs || ''}
                  onChange={(e) => updateForm({ additionalSpecs: e.target.value })}
                  placeholder="Custom joinery, hydraulic rating, fabric stitching..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Notes:
                </span>
                <input
                  type="text"
                  value={bedForm.productNotes || ''}
                  onChange={(e) => updateForm({ productNotes: e.target.value })}
                  placeholder="Agreed pre-print notes..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
            </div>
          </div>

          <WarrantyDurationInput
            compact
            totalMonths={getEffectiveWarrantyMonths(bedForm)}
            onChange={(nextMonths) => updateForm({ warrantyMonths: nextMonths })}
            itemLabel={`Bed Form ${displayNumber}`}
            disabled={!canEditWarrantyDuration}
          />

          {/* SECTION: BED SIZE */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">BED SIZE</h2>
            </div>
            <div className="so-box so-grid grid-cols-2 sm:grid-cols-4">
              {(['KING (7/6 ft)', 'QUEEN (7/5 ft)', 'DOUBLE', 'CUSTOMISED'] as const).map((sz) => (
                <label
                  key={sz}
                  className="so-cell px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low"
                >
                  <span className="font-body text-body-sm text-on-surface">{sz}</span>
                  <input
                    type="checkbox"
                    checked={bedForm.bedSize === sz}
                    onChange={() => updateForm({ bedSize: bedForm.bedSize === sz ? '' : sz })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* SECTION: BED SIZE CUSTOMISATION DETAILS */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">
                BED SIZE CUSTOMISATION DETAILS
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left Table: Length, Width, Note: */}
              <div className="so-box so-grid">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Length
                  </span>
                  <input
                    type="text"
                    value={bedForm.length}
                    placeholder="e.g. 84 in"
                    onChange={(e) => updateForm({ length: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Width
                  </span>
                  <input
                    type="text"
                    value={bedForm.width}
                    placeholder="e.g. 72 in"
                    onChange={(e) => updateForm({ width: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Note:
                  </span>
                  <input
                    type="text"
                    value={bedForm.sizeNote}
                    placeholder="Optional note"
                    onChange={(e) => updateForm({ sizeNote: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
              {/* Right Table: Height (from the floor), Leg Height, Leg Type */}
              <div className="so-box so-grid">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Height (from the floor)
                  </span>
                  <input
                    type="text"
                    value={bedForm.heightFromFloor}
                    placeholder="e.g. 14 in"
                    onChange={(e) => updateForm({ heightFromFloor: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Leg Height
                  </span>
                  <input
                    type="text"
                    value={bedForm.legHeight}
                    placeholder="e.g. 4 in"
                    onChange={(e) => updateForm({ legHeight: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Leg Type
                  </span>
                  <input
                    type="text"
                    value={bedForm.legType}
                    placeholder="e.g. SS / Wood"
                    onChange={(e) => updateForm({ legType: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* SECTION: BEDHEAD SIZE & Slat | (হাইসা) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left: BEDHEAD SIZE + BEDHEAD CUSTOMISATION DETAILS */}
            <div className="flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-md text-primary tracking-wider">
                  BEDHEAD SIZE
                </h2>
              </div>
              <div className="so-box so-grid grid-cols-2">
                {(['STANDARD', 'CUSTOMISED'] as const).map((mode) => (
                  <label
                    key={mode}
                    className="so-cell px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low"
                  >
                    <span className="font-body text-body-sm text-on-surface">{mode}</span>
                    <input
                      type="checkbox"
                      checked={bedForm.bedheadMode === mode}
                      onChange={() => updateForm({ bedheadMode: bedForm.bedheadMode === mode ? '' : mode })}
                      className="rounded-sm border-outline w-4 h-4 shrink-0"
                    />
                  </label>
                ))}
              </div>
              <div className="text-center mt-3 mb-2">
                <h3 className="font-label text-label-sm text-primary tracking-wider">
                  BEDHEAD CUSTOMISATION DETAILS
                </h3>
              </div>
              <div className="so-box so-grid">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Height
                  </span>
                  <input
                    type="text"
                    value={bedForm.bedheadHeight}
                    placeholder="e.g. 42 in"
                    onChange={(e) => updateForm({ bedheadHeight: e.target.value })}
                    className="so-cell col-span-8 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <div className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Thickness / Width
                  </span>
                  <div className="so-grid col-span-8 grid-cols-2">
                    <input
                      type="text"
                      value={bedForm.bedheadThickness}
                      placeholder="Thickness"
                      onChange={(e) => updateForm({ bedheadThickness: e.target.value })}
                      className="so-cell w-full px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                    />
                    <input
                      type="text"
                      value={bedForm.bedheadWidth}
                      placeholder="Width"
                      onChange={(e) => updateForm({ bedheadWidth: e.target.value })}
                      className="so-cell w-full px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                    />
                  </div>
                </div>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Other:
                  </span>
                  <input
                    type="text"
                    value={bedForm.bedheadOther}
                    placeholder="Optional note"
                    onChange={(e) => updateForm({ bedheadOther: e.target.value })}
                    className="so-cell col-span-8 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Right: Slat | (হাইসা) + Slat | (হাইসা) CUSTOMISATION DETAILS */}
            <div className="flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-md text-primary tracking-wider">
                  Slat | (হাইসা)
                </h2>
              </div>
              <div className="so-box so-grid grid-cols-2">
                {(['STANDARD', 'CUSTOMISED'] as const).map((mode) => (
                  <label
                    key={mode}
                    className="so-cell px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low"
                  >
                    <span className="font-body text-body-sm text-on-surface">{mode}</span>
                    <input
                      type="checkbox"
                      checked={bedForm.slatMode === mode}
                      onChange={() => updateForm({ slatMode: bedForm.slatMode === mode ? '' : mode })}
                      className="rounded-sm border-outline w-4 h-4 shrink-0"
                    />
                  </label>
                ))}
              </div>
              <div className="text-center mt-3 mb-2">
                <h3 className="font-label text-label-sm text-primary tracking-wider">
                  Slat | (হাইসা) CUSTOMISATION DETAILS
                </h3>
              </div>
              <div className="so-box so-grid">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Height (from the floor)
                  </span>
                  <input
                    type="text"
                    value={bedForm.slatHeight}
                    placeholder="e.g. 14 in"
                    onChange={(e) => updateForm({ slatHeight: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Mattress Space
                  </span>
                  <input
                    type="text"
                    value={bedForm.slatMattressSpace}
                    placeholder="e.g. 4 in"
                    onChange={(e) => updateForm({ slatMattressSpace: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Other:
                  </span>
                  <input
                    type="text"
                    value={bedForm.slatOther}
                    placeholder="Optional note"
                    onChange={(e) => updateForm({ slatOther: e.target.value })}
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* SECTION: FABRIC DETAILS */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">
                FABRIC DETAILS
              </h2>
            </div>
            <div className="so-box so-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  BODY:
                </span>
                <input
                  type="text"
                  value={bedForm.fabricBody}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricBody: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  SEAT:
                </span>
                <input
                  type="text"
                  value={bedForm.fabricSeat}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricSeat: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  BACK CUSHION:
                </span>
                <input
                  type="text"
                  value={bedForm.fabricBackCushion}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricBackCushion: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  SMALL CUSHION:
                </span>
                <input
                  type="text"
                  value={bedForm.fabricSmallCushion}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricSmallCushion: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* SECTION: STORAGE SPECIFICATION */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">
                STORAGE SPECIFICATION
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="so-box so-grid grid-cols-3 items-stretch">
                <span className="so-label-cell px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                  BED STORAGE
                </span>
                <label className="so-cell px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low">
                  <span className="font-body text-body-sm text-on-surface">YES</span>
                  <input
                    type="checkbox"
                    checked={bedForm.bedStorage === 'YES'}
                    onChange={() => updateForm({ bedStorage: bedForm.bedStorage === 'YES' ? '' : 'YES' })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
                <label className="so-cell px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low">
                  <span className="font-body text-body-sm text-on-surface">NO</span>
                  <input
                    type="checkbox"
                    checked={bedForm.bedStorage === 'NO'}
                    onChange={() => updateForm({ bedStorage: bedForm.bedStorage === 'NO' ? '' : 'NO' })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
              </div>
              <div className="so-box so-grid grid-cols-12 items-stretch">
                <span className="so-label-cell col-span-6 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                  Storage Location (after LYING ON THE BED)
                </span>
                <label className="so-cell col-span-3 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low">
                  <span className="font-body text-body-sm text-on-surface">LEFT</span>
                  <input
                    type="checkbox"
                    checked={bedForm.storageLeft}
                    onChange={(e) => updateForm({ storageLeft: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
                <label className="so-cell col-span-3 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low">
                  <span className="font-body text-body-sm text-on-surface">RIGHT</span>
                  <input
                    type="checkbox"
                    checked={bedForm.storageRight}
                    onChange={(e) => updateForm({ storageRight: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* SECTION: LARGE WHITE FREEHAND DRAWING CANVAS + Reference Attachment */}
          <div className="flex flex-col gap-2">
            <FreehandDrawingCanvas
              initialDataUrl={bedForm.drawingDataUrl}
              defaultSample="bed"
              drawLabel="Pen"
              onChange={(dataUrl) => updateForm({ drawingDataUrl: dataUrl })}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-surface-container-low border border-outline-variant rounded">
              <div className="flex items-center gap-3">
                {bedForm.referenceImageDataUrl ? (
                  <>
                    <img
                      src={bedForm.referenceImageDataUrl}
                      alt="Reference"
                      className="w-10 h-10 object-cover rounded border border-outline-variant"
                    />
                    <span className="font-body text-body-sm text-on-surface">
                      {bedForm.referenceImageName}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateForm({ referenceImageName: undefined, referenceImageDataUrl: undefined })
                      }
                      className="font-label text-label-sm text-error hover:underline"
                    >
                      Remove
                    </button>
                  </>
                ) : (
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Attach optional reference photo or customer inspiration image
                  </span>
                )}
              </div>
              <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-secondary-container text-on-secondary-container font-label text-label-sm cursor-pointer hover:opacity-90">
                <Paperclip className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                <span>Reference</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleRefFileChange}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* SECTION: ACKNOWLEDGEMENT & INLINE SIGNATURES */}
          <div className="pt-2 flex flex-col gap-4">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <span className="font-body text-body-sm text-on-surface">
                I hereby confirm that I understand and acknowledge my order. Comfort Furniture
                Solution will not take any responsibility for anything outside the scope of the
                sales order.
              </span>
              <input
                type="checkbox"
                checked={bedForm.acknowledged}
                onChange={(e) => updateForm({ acknowledged: e.target.checked })}
                className="mt-0.5 rounded-sm border-outline w-4 h-4 shrink-0"
              />
            </label>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-5">
                <SignaturePad
                  label="Customer Signature:"
                  strokeColor="#142220"
                  initialDataUrl={bedForm.customerSignatureDataUrl}
                  onChange={(url) => updateForm({ customerSignatureDataUrl: url })}
                />
              </div>

              <div className="md:col-span-2 flex flex-col gap-1">
                <input
                  type="date"
                  value={bedForm.signDate}
                  onChange={(e) => updateForm({ signDate: e.target.value })}
                  className="w-full border-0 border-b border-outline bg-transparent px-1 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none"
                />
                <span className="font-label text-label-sm text-on-surface">Date:</span>
              </div>

              <div className="md:col-span-5">
                <SignaturePad
                  label="Sales Representative Signature &Date:"
                  strokeColor="#006A63"
                  initialDataUrl={bedForm.staffSignatureDataUrl}
                  onChange={(url) => updateForm({ staffSignatureDataUrl: url })}
                />
              </div>
            </div>
          </div>

          {/* Form Footer Actions */}
          <div className="pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" icon={Plus} onClick={() => handleSaveAndContinue('add-bed')}>Add Another Bed</Button>
              <Button icon={Sofa} onClick={() => handleSaveAndContinue('add-sofa')}>Add Sofa Form</Button>
            </div>

            <Button variant="primary" type="submit" iconRight={ArrowRight}>Save and Continue to Invoice Summary</Button>
          </div>
        </form>
      </main>
    </AppShell>
  );
};

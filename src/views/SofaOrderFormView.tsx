import { ArrowLeft, ArrowRight, BedDouble, Paperclip, Plus, Sofa } from 'lucide-react';
import React from 'react';
import { NumberInput } from '../components/NumberInput';
import { AppShell } from '../components/AppShell';
import { Button, CodeChip, HeaderBar, StatusBadge } from '../components/ui';
import { FreehandDrawingCanvas, SignaturePad } from '../components/DrawingCanvas';
import { WarrantyDurationInput } from '../components/WarrantyDurationInput';
import { useApp } from '../context/AppContext';
import { createDefaultBedForm, createDefaultSofaForm } from '../data/seedData';
import { OrderForm, SofaOrderForm } from '../types';
import { getEffectiveWarrantyMonths } from '../utils/otherProducts';

export const SofaOrderFormView: React.FC = () => {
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
            <h1 className="font-headline text-headline-md text-primary truncate">
              Sofa / Couch Order Form
            </h1>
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
    (f) => f.id === editingFormId && f.formType === 'sofa'
  );
  const sofaForm: SofaOrderForm =
    (formIndex >= 0 && (editingInvoice.forms[formIndex] as SofaOrderForm)) ||
    (editingInvoice.forms.find((f) => f.formType === 'sofa') as SofaOrderForm) ||
    createDefaultSofaForm({ unitPrice: 0 });

  const displayNumber = formIndex >= 0 ? formIndex + 1 : 2;
  const canEditWarrantyDuration =
    !editingInvoice.voided &&
    (role === 'admin' || editingInvoice.showroomCode === activeShowroom.code);

  const updateForm = (patch: Partial<SofaOrderForm>) => {
    setEditingInvoice((prev) => {
      if (!prev) return prev;
      const exists = prev.forms.some((f) => f.id === sofaForm.id);
      const nextForms: OrderForm[] = exists
        ? prev.forms.map((f) =>
            f.id === sofaForm.id && f.formType === 'sofa' ? ({ ...f, ...patch } as SofaOrderForm) : f
          )
        : [...prev.forms, { ...sofaForm, ...patch }];
      return { ...prev, forms: nextForms };
    });
  };

  const handleSaveAndContinue = (nextAction: 'return' | 'add-sofa' | 'add-bed') => {
    const completedPatch: Partial<SofaOrderForm> = { status: 'Completed' };
    if (nextAction === 'add-sofa') {
      const nextSofa = createDefaultSofaForm({
        unitPrice: 0,
        status: 'Unfinished',
      });
      setEditingInvoice((prev) => {
        if (!prev) return prev;
        const nextForms: OrderForm[] = prev.forms.map((f) =>
          f.id === sofaForm.id && f.formType === 'sofa' ? ({ ...f, ...completedPatch } as SofaOrderForm) : f
        );
        return { ...prev, forms: [...nextForms, nextSofa] };
      });
      setEditingFormId(nextSofa.id);
      showToast(`Sofa Form #${displayNumber} saved. Opened new Sofa Form.`);
    } else if (nextAction === 'add-bed') {
      const nextBed = createDefaultBedForm({
        unitPrice: 0,
        status: 'Unfinished',
      });
      setEditingInvoice((prev) => {
        if (!prev) return prev;
        const nextForms: OrderForm[] = prev.forms.map((f) =>
          f.id === sofaForm.id && f.formType === 'sofa' ? ({ ...f, ...completedPatch } as SofaOrderForm) : f
        );
        return { ...prev, forms: [...nextForms, nextBed] };
      });
      setEditingFormId(nextBed.id);
      setActiveSection('bed-form');
      showToast(`Sofa Form #${displayNumber} saved. Opened new Bed Form.`);
    } else {
      updateForm(completedPatch);
      showToast(`Sofa Form #${displayNumber} saved to ${editingInvoice.invoiceNo}.`);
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
          title="Sofa / couch order form"
          badge={
            <>
              <CodeChip>{editingInvoice.invoiceNo}</CodeChip>
              <StatusBadge tone="info" dot={false}>Form #{displayNumber}</StatusBadge>
            </>
          }
          subtitle="Official sofa and lounge specification sheet"
          actions={
            <>
              <Button icon={ArrowLeft} onClick={() => setActiveSection('create-invoice')}>
                Back to invoice
              </Button>
              <Button variant="primary" onClick={() => handleSaveAndContinue('return')}>
                Save sofa form
              </Button>
            </>
          }
        />
      }
    >
      {/* Paper-Faithful Sofa/Couch Order Form Sheet */}
      <main className="px-4 py-6 lg:px-8 lg:py-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveAndContinue('return');
          }}
          className="saas-card p-5 sm:p-6 lg:p-8 flex flex-col gap-6 shadow-[var(--shadow-sm)]"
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
                SALES ORDER | SOFA | DESIGNER COUCH | LOUNGE
              </p>
            </div>
            <div className="w-16 h-14 border border-outline bg-surface flex flex-col items-center justify-center text-primary shrink-0">
              <Sofa className="w-[24px] h-[24px] shrink-0" aria-hidden="true" />
              <span className="font-label text-label-sm text-on-surface-variant">CFS</span>
            </div>
          </div>

          {/* Customer Name, Invoice Number & Unit Price Row */}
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
                value={sofaForm.unitPrice === 0 ? '' : sofaForm.unitPrice}
                placeholder="0"
                onChange={(e) => updateForm({ unitPrice: parseFloat(e.target.value) || 0 })}
                className="w-full border-0 border-b-2 border-[var(--so-border)] bg-transparent px-2 py-1.5 font-mono text-mono-md text-secondary tabular-nums focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {/* Product Type | Product Name | Ready Stock [ ] | Customized [ ] */}
          <div className="so-box so-grid">
            <div className="so-grid grid-cols-1 md:grid-cols-12">
              <label className="so-cell md:col-span-4 px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Type:
                </span>
                <input
                  type="text"
                  value={sofaForm.productType}
                  placeholder="e.g. L-Shape Sofa"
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
                  value={sofaForm.productName}
                  placeholder="e.g. Venetian Lounge"
                  onChange={(e) => updateForm({ productName: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <div className="so-cell md:col-span-4 px-3 py-2.5 flex items-center justify-around gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <span className="font-label text-label-sm text-on-surface">Ready Stock</span>
                  <input
                    type="checkbox"
                    checked={sofaForm.readyStock}
                    onChange={(e) => updateForm({ readyStock: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
                  />
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <span className="font-label text-label-sm text-on-surface">Customized</span>
                  <input
                    type="checkbox"
                    checked={sofaForm.customised}
                    onChange={(e) => updateForm({ customised: e.target.checked })}
                    className="rounded-sm border-outline w-4 h-4 shrink-0"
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
                  value={sofaForm.productTitle || ''}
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
                  value={Math.max(1, Number(sofaForm.quantity) || 1)}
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
                  value={sofaForm.description || ''}
                  onChange={(e) => updateForm({ description: e.target.value })}
                  placeholder="Seating / upholstery summary..."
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
                  value={sofaForm.additionalSpecs || ''}
                  onChange={(e) => updateForm({ additionalSpecs: e.target.value })}
                  placeholder="Custom piping, modular clamps, wood polish..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  Product Notes:
                </span>
                <input
                  type="text"
                  value={sofaForm.productNotes || ''}
                  onChange={(e) => updateForm({ productNotes: e.target.value })}
                  placeholder="Agreed pre-print notes..."
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
            </div>
          </div>

          <WarrantyDurationInput
            compact
            totalMonths={getEffectiveWarrantyMonths(sofaForm)}
            onChange={(nextMonths) => updateForm({ warrantyMonths: nextMonths })}
            itemLabel={`Sofa Form ${displayNumber}`}
            disabled={!canEditWarrantyDuration}
          />

          {/* SECTION: SOFA/COUCH/LOUNGE TYPE (6 types with Qnt:) */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">
                SOFA/COUCH/LOUNGE TYPE
              </h2>
            </div>
            <div className="so-box so-grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
              {sofaForm.sofaTypes.map((st, idx) => (
                <div key={st.key} className="so-grid">
                  <label className="so-label-cell px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-low">
                    <span className="font-label text-label-sm text-on-surface">{st.label}</span>
                    <input
                      type="checkbox"
                      checked={st.checked}
                      onChange={(e) => {
                        const next = sofaForm.sofaTypes.map((item, i) =>
                          i === idx ? { ...item, checked: e.target.checked } : item
                        );
                        updateForm({ sofaTypes: next });
                      }}
                      className="rounded-sm border-outline w-4 h-4 shrink-0"
                    />
                  </label>
                  <label className="so-cell px-3 py-2 flex items-center gap-1.5">
                    <span className="font-body text-body-sm text-on-surface shrink-0">Qnt:</span>
                    <input
                      type="text"
                      value={st.qty}
                      placeholder="0"
                      onChange={(e) => {
                        const next = sofaForm.sofaTypes.map((item, i) =>
                          i === idx ? { ...item, qty: e.target.value } : item
                        );
                        updateForm({ sofaTypes: next });
                      }}
                      className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>

          {/* ROW: SOFA/COUCH DETAILS | DIVAN/CHAISE SPECIFICATION | 1/2/3-SEATER SIZE */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* SOFA/COUCH DETAILS */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-sm text-primary tracking-wider">
                  SOFA/COUCH DETAILS
                </h2>
              </div>
              <div className="so-box so-grid flex-1">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Size
                  </span>
                  <input
                    type="text"
                    value={sofaForm.sofaDetails.size}
                    placeholder="e.g. 9 ft"
                    onChange={(e) =>
                      updateForm({
                        sofaDetails: { ...sofaForm.sofaDetails, size: e.target.value },
                      })
                    }
                    className="so-cell col-span-8 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Width
                  </span>
                  <input
                    type="text"
                    value={sofaForm.sofaDetails.width}
                    placeholder="e.g. 34 in"
                    onChange={(e) =>
                      updateForm({
                        sofaDetails: { ...sofaForm.sofaDetails, width: e.target.value },
                      })
                    }
                    className="so-cell col-span-8 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Note
                  </span>
                  <input
                    type="text"
                    value={sofaForm.sofaDetails.note}
                    placeholder="Optional note"
                    onChange={(e) =>
                      updateForm({
                        sofaDetails: { ...sofaForm.sofaDetails, note: e.target.value },
                      })
                    }
                    className="so-cell col-span-8 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* DIVAN/CHAISE SPECIFICATION */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-sm text-primary tracking-wider">
                  DIVAN/CHAISE SPECIFICATION
                </h2>
              </div>
              <div className="so-box so-grid flex-1">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Divan Length
                  </span>
                  <input
                    type="text"
                    value={sofaForm.divanSpec.length}
                    placeholder="e.g. 6 ft"
                    onChange={(e) =>
                      updateForm({ divanSpec: { ...sofaForm.divanSpec, length: e.target.value } })
                    }
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <div className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2 font-body text-[12px] leading-snug text-on-surface flex items-center">
                    Position (viewed while seated)
                  </span>
                  <div className="so-cell col-span-7 px-3 py-2 flex flex-wrap items-center gap-3">
                    {(['Left', 'Right'] as const).map((pos) => (
                      <label key={pos} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <span className="font-body text-body-sm text-on-surface">{pos}</span>
                        <input
                          type="checkbox"
                          checked={sofaForm.divanSpec.position === pos}
                          onChange={() =>
                            updateForm({ divanSpec: { ...sofaForm.divanSpec, position: sofaForm.divanSpec.position === pos ? '' : pos } })
                          }
                          className="rounded-sm border-outline w-4 h-4 shrink-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Divan Seat
                  </span>
                  <div className="so-cell col-span-7 px-3 py-2 flex flex-wrap items-center gap-3">
                    {(['Single', 'Double'] as const).map((seatOpt) => (
                      <label
                        key={seatOpt}
                        className="inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span className="font-body text-body-sm text-on-surface">{seatOpt}</span>
                        <input
                          type="checkbox"
                          checked={sofaForm.divanSpec.seat === seatOpt}
                          onChange={() =>
                            updateForm({ divanSpec: { ...sofaForm.divanSpec, seat: sofaForm.divanSpec.seat === seatOpt ? '' : seatOpt } })
                          }
                          className="rounded-sm border-outline w-4 h-4 shrink-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 1/2/3-SEATER | SIZE */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="mb-2 grid grid-cols-2 text-center">
                <span className="font-label text-label-sm text-primary tracking-wider">
                  1/2/3-SEATER
                </span>
                <span className="font-label text-label-sm text-primary tracking-wider">SIZE</span>
              </div>
              <div className="so-box so-grid flex-1">
                {sofaForm.seaterRows.map((row, idx) => (
                  <div key={idx} className="so-grid grid-cols-2">
                    <input
                      type="text"
                      value={row.label}
                      placeholder={`Seater ${idx + 1} (e.g. 3-Seater)`}
                      onChange={(e) => {
                        const next = sofaForm.seaterRows.map((r, i) =>
                          i === idx ? { ...r, label: e.target.value } : r
                        );
                        updateForm({ seaterRows: next });
                      }}
                      className="so-cell w-full px-3 py-2.5 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                    />
                    <input
                      type="text"
                      value={row.size}
                      placeholder="Size (e.g. 72 in)"
                      onChange={(e) => {
                        const next = sofaForm.seaterRows.map((r, i) =>
                          i === idx ? { ...r, size: e.target.value } : r
                        );
                        updateForm({ seaterRows: next });
                      }}
                      className="so-cell w-full px-3 py-2.5 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ROW: FRAME SPECIFICATION | LEG SPECIFICATION | FOAM SPECIFICATION */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* FRAME SPECIFICATION */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-sm text-primary tracking-wider">
                  FRAME SPECIFICATION
                </h2>
              </div>
              <div className="so-box so-grid flex-1">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Frame Box
                  </span>
                  <input
                    type="text"
                    value={sofaForm.frameSpec.frameBox}
                    placeholder="e.g. Gorjon wood"
                    onChange={(e) =>
                      updateForm({
                        frameSpec: { ...sofaForm.frameSpec, frameBox: e.target.value },
                      })
                    }
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Note
                  </span>
                  <input
                    type="text"
                    value={sofaForm.frameSpec.note}
                    placeholder="Optional note"
                    onChange={(e) =>
                      updateForm({ frameSpec: { ...sofaForm.frameSpec, note: e.target.value } })
                    }
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* LEG SPECIFICATION */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-sm text-primary tracking-wider">
                  LEG SPECIFICATION
                </h2>
              </div>
              <div className="so-box so-grid flex-1">
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Leg type
                  </span>
                  <input
                    type="text"
                    value={sofaForm.legSpec.legType}
                    placeholder="e.g. SS / Wood"
                    onChange={(e) =>
                      updateForm({ legSpec: { ...sofaForm.legSpec, legType: e.target.value } })
                    }
                    className="so-cell col-span-7 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-5 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Leg height
                  </span>
                  <input
                    type="text"
                    value={sofaForm.legSpec.legHeight}
                    placeholder="e.g. 5 in"
                    onChange={(e) =>
                      updateForm({ legSpec: { ...sofaForm.legSpec, legHeight: e.target.value } })
                    }
                    className="so-cell col-span-7 px-3 py-2 border-0 font-mono text-mono-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* FOAM SPECIFICATION */}
            <div className="lg:col-span-4 flex flex-col">
              <div className="text-center mb-2">
                <h2 className="font-label text-label-sm text-primary tracking-wider">
                  FOAM SPECIFICATION
                </h2>
              </div>
              <div className="so-box so-grid flex-1">
                <div className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Foam type
                  </span>
                  <div className="so-cell col-span-8 px-3 py-2 flex flex-wrap items-center gap-3">
                    {(['Foam', 'Mixed/padding'] as const).map((ft) => (
                      <label key={ft} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <span className="font-body text-body-sm text-on-surface">{ft}</span>
                        <input
                          type="checkbox"
                          checked={sofaForm.foamSpec.foamType === ft}
                          onChange={() =>
                            updateForm({ foamSpec: { ...sofaForm.foamSpec, foamType: sofaForm.foamSpec.foamType === ft ? '' : ft } })
                          }
                          className="rounded-sm border-outline w-4 h-4 shrink-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <label className="so-grid grid-cols-12 items-stretch">
                  <span className="so-label-cell col-span-4 px-3 py-2.5 font-body text-body-sm text-on-surface flex items-center">
                    Note
                  </span>
                  <input
                    type="text"
                    value={sofaForm.foamSpec.note}
                    placeholder="e.g. 32 Density"
                    onChange={(e) =>
                      updateForm({ foamSpec: { ...sofaForm.foamSpec, note: e.target.value } })
                    }
                    className="so-cell col-span-8 px-3 py-2 border-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:ring-1 focus:ring-inset focus:ring-primary focus:outline-none"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* SECTION: CUSHION SPECIFICATION */}
          <div>
            <div className="text-center mb-2">
              <h2 className="font-label text-label-md text-primary tracking-wider">
                CUSHION SPECIFICATION
              </h2>
            </div>
            <div className="so-box overflow-x-auto">
              <table className="so-table min-w-[780px] text-left text-body-sm">
                <tbody>
                  <tr>
                    <td
                      rowSpan={2}
                      className="so-label-cell px-3 py-2.5 font-medium text-on-surface align-middle w-24"
                    >
                      Back
                      <br />
                      Pillow
                    </td>
                    <td className="px-3 py-2 w-40">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Number:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.backPillow.number}
                          placeholder="0"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                backPillow: {
                                  ...sofaForm.cushionSpec.backPillow,
                                  number: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                    <td
                      rowSpan={2}
                      className="so-label-cell px-3 py-2.5 font-medium text-on-surface align-middle w-24"
                    >
                      Small
                      <br />
                      Cushion
                    </td>
                    <td className="px-3 py-2 w-40">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Number:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.smallCushion.number}
                          placeholder="0"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                smallCushion: {
                                  ...sofaForm.cushionSpec.smallCushion,
                                  number: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                    <td
                      rowSpan={2}
                      className="so-label-cell px-3 py-2.5 font-medium text-on-surface align-middle w-24"
                    >
                      Extra
                      <br />
                      Cushion
                    </td>
                    <td className="px-3 py-2 w-40">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Number:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.extraCushion.number}
                          placeholder="0"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                extraCushion: {
                                  ...sofaForm.cushionSpec.extraCushion,
                                  number: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                    <td rowSpan={3} className="px-3 py-2.5 align-top min-w-[150px]">
                      <span className="font-medium text-on-surface block mb-1.5 text-[12px]">NOTE:</span>
                      <textarea
                        rows={3}
                        value={sofaForm.cushionSpec.note}
                        placeholder="Optional cushion note"
                        onChange={(e) =>
                          updateForm({
                            cushionSpec: { ...sofaForm.cushionSpec, note: e.target.value },
                          })
                        }
                        className="w-full border-0 bg-transparent p-0 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Size:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.backPillow.size}
                          placeholder="e.g. 18x18"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                backPillow: {
                                  ...sofaForm.cushionSpec.backPillow,
                                  size: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Size:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.smallCushion.size}
                          placeholder="e.g. 16x16"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                smallCushion: {
                                  ...sofaForm.cushionSpec.smallCushion,
                                  size: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant text-[12px] shrink-0">Size:</span>
                        <input
                          type="text"
                          value={sofaForm.cushionSpec.extraCushion.size}
                          placeholder="e.g. 16x16"
                          onChange={(e) =>
                            updateForm({
                              cushionSpec: {
                                ...sofaForm.cushionSpec,
                                extraCushion: {
                                  ...sofaForm.cushionSpec.extraCushion,
                                  size: e.target.value,
                                },
                              },
                            })
                          }
                          className="w-full border-0 bg-transparent px-1 py-0.5 font-mono text-mono-sm placeholder:text-subtle/70 focus:outline-none"
                        />
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td className="so-label-cell px-3 py-2 font-medium text-on-surface">Sewing</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={sofaForm.cushionSpec.backPillow.swing}
                        placeholder="Stitch style"
                        onChange={(e) =>
                          updateForm({
                            cushionSpec: {
                              ...sofaForm.cushionSpec,
                              backPillow: {
                                ...sofaForm.cushionSpec.backPillow,
                                swing: e.target.value,
                              },
                            },
                          })
                        }
                        className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm placeholder:text-subtle/70 focus:outline-none"
                      />
                    </td>
                    <td className="so-label-cell px-3 py-2 font-medium text-on-surface">Sewing</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={sofaForm.cushionSpec.smallCushion.swing}
                        placeholder="Stitch style"
                        onChange={(e) =>
                          updateForm({
                            cushionSpec: {
                              ...sofaForm.cushionSpec,
                              smallCushion: {
                                ...sofaForm.cushionSpec.smallCushion,
                                swing: e.target.value,
                              },
                            },
                          })
                        }
                        className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm placeholder:text-subtle/70 focus:outline-none"
                      />
                    </td>
                    <td className="so-label-cell px-3 py-2 font-medium text-on-surface">Sewing</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={sofaForm.cushionSpec.extraCushion.swing}
                        placeholder="Stitch style"
                        onChange={(e) =>
                          updateForm({
                            cushionSpec: {
                              ...sofaForm.cushionSpec,
                              extraCushion: {
                                ...sofaForm.cushionSpec.extraCushion,
                                swing: e.target.value,
                              },
                            },
                          })
                        }
                        className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm placeholder:text-subtle/70 focus:outline-none"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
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
                  value={sofaForm.fabricBody}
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
                  value={sofaForm.fabricSeat}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricSeat: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  BACK PILLOW:
                </span>
                <input
                  type="text"
                  value={sofaForm.fabricBackPillow}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricBackPillow: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
              <label className="so-cell px-3 py-2.5 flex items-center gap-2">
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  CUSHION:
                </span>
                <input
                  type="text"
                  value={sofaForm.fabricCushion}
                  placeholder="Code"
                  onChange={(e) => updateForm({ fabricCushion: e.target.value })}
                  className="w-full border-0 bg-transparent px-1 py-0.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Extra Note: */}
          <label className="flex items-center gap-2 pt-1">
            <span className="font-label text-label-md text-on-surface whitespace-nowrap">
              Extra Note:
            </span>
            <input
              type="text"
              value={sofaForm.extraNote}
              placeholder="Any additional notes..."
              onChange={(e) => updateForm({ extraNote: e.target.value })}
              className="w-full border-0 border-b-2 border-[var(--so-border)] bg-transparent px-2 py-1.5 text-body-sm text-on-surface placeholder:text-subtle/70 focus:border-primary focus:outline-none"
            />
          </label>

          {/* SECTION: LARGE WHITE FREEHAND DRAWING CANVAS + Reference Attachment */}
          <div className="flex flex-col gap-2">
            <FreehandDrawingCanvas
              initialDataUrl={sofaForm.drawingDataUrl}
              defaultSample="sofa"
              drawLabel="Draw"
              onChange={(dataUrl) => updateForm({ drawingDataUrl: dataUrl })}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-surface-container-low border border-outline-variant rounded">
              <div className="flex items-center gap-3">
                {sofaForm.referenceImageDataUrl ? (
                  <>
                    <img
                      src={sofaForm.referenceImageDataUrl}
                      alt="Reference"
                      className="w-10 h-10 object-cover rounded border border-outline-variant"
                    />
                    <span className="font-body text-body-sm text-on-surface">
                      {sofaForm.referenceImageName}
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
                checked={sofaForm.acknowledged}
                onChange={(e) => updateForm({ acknowledged: e.target.checked })}
                className="mt-0.5 rounded-sm border-outline w-4 h-4 shrink-0"
              />
            </label>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-5">
                <SignaturePad
                  label="Customer Signature:"
                  strokeColor="#142220"
                  initialDataUrl={sofaForm.customerSignatureDataUrl}
                  onChange={(url) => updateForm({ customerSignatureDataUrl: url })}
                />
              </div>

              <div className="md:col-span-2 flex flex-col gap-1">
                <input
                  type="date"
                  value={sofaForm.signDate}
                  onChange={(e) => updateForm({ signDate: e.target.value })}
                  className="w-full border-0 border-b border-outline bg-transparent px-1 py-1 text-body-sm text-on-surface focus:border-primary focus:outline-none"
                />
                <span className="font-label text-label-sm text-on-surface">Date:</span>
              </div>

              <div className="md:col-span-5">
                <SignaturePad
                  label="Sales Representative Signature &Date:"
                  strokeColor="#006A63"
                  initialDataUrl={sofaForm.staffSignatureDataUrl}
                  onChange={(url) => updateForm({ staffSignatureDataUrl: url })}
                />
              </div>
            </div>
          </div>

          {/* Form Footer Actions */}
          <div className="pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" icon={Plus} onClick={() => handleSaveAndContinue('add-sofa')}>Add Another Sofa</Button>
              <Button icon={BedDouble} onClick={() => handleSaveAndContinue('add-bed')}>Add Bed Form</Button>
            </div>

            <Button variant="primary" type="submit" iconRight={ArrowRight}>Save and Continue to Invoice Summary</Button>
          </div>
        </form>
      </main>
    </AppShell>
  );
};

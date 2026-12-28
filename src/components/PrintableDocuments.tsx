import { Armchair, SquareCheckBig } from 'lucide-react';
import React from 'react';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatNumber, formatShortDate } from '../data/seedData';
import { BedOrderForm, Invoice, OtherProductItem, PaymentRecord, ReferencePhoto, Showroom, SofaOrderForm } from '../types';
import {
  formatOtherItemStaffReference,
  formatWarrantyLabel,
  getEffectiveWarrantyMonths,
} from '../utils/otherProducts';
import {
  getBedSpecLines,
  getSofaSpecLines,
  hasOtherItemSoAttachments,
} from '../utils/formSpecSummary';
import { getEffectiveReferencePhotos } from '../utils/referencePhotos';

interface PrintableA4Props {
  invoice: Invoice;
  showroom?: Showroom;
  financialOnly?: boolean;
}

const isDemoInvoiceRecord = (invoice: Invoice): boolean =>
  Boolean(invoice.isDemo || invoice.showroomCode === 'DEMO' || /^DEMO-/i.test(invoice.invoiceNo || ''));

const DemoPageWatermarkOverlay: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <>
    <div className="mb-2.5 px-2.5 py-1.5 rounded border border-red-600/70 bg-red-500/10 text-red-700 text-center font-bold tracking-wider uppercase text-[10px] leading-tight">
      PRACTICE / TRAINING COPY — NOT VALID FOR COMMERCIAL OR OFFICIAL USE
    </div>
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden z-10"
    >
      <div
        className={`-rotate-[28deg] border-4 border-red-600/25 rounded-xl text-center font-extrabold text-red-600/20 ${
          compact ? 'px-3 py-2' : 'px-7 py-4'
        }`}
      >
        <p className={`${compact ? 'text-[18px]' : 'text-[34px]'} tracking-[0.14em] leading-none`}>
          PRACTICE COPY
        </p>
        <p className={`${compact ? 'text-[8px]' : 'text-[11px]'} tracking-[0.18em] mt-1`}>
          TRAINING SANDBOX · NOT OFFICIAL
        </p>
      </div>
    </div>
  </>
);

interface PhotoSheetEntry {
  key: string;
  title: string;
  sheetNo: number;
  sheetCount: number;
  photos: Array<ReferencePhoto & { globalIndex: number }>;
}

function buildPhotoSheets(label: string, photos: ReferencePhoto[]): PhotoSheetEntry[] {
  const valid = photos
    .filter((p) => Boolean(p.dataUrl))
    .map((p, i) => ({ ...p, globalIndex: i + 1 }));
  if (valid.length === 0) return [];
  const sheetCount = Math.ceil(valid.length / 2);
  const out: PhotoSheetEntry[] = [];
  for (let i = 0; i < valid.length; i += 2) {
    const sheetNo = Math.floor(i / 2) + 1;
    out.push({
      key: `${label}-sheet-${sheetNo}`,
      title: label,
      sheetNo,
      sheetCount,
      photos: valid.slice(i, i + 2),
    });
  }
  return out;
}

interface SoPlanItem {
  key: string;
  render: (pageNumber: number) => React.ReactNode;
}

export const PrintableA4Document: React.FC<PrintableA4Props> = ({
  invoice,
  showroom,
  financialOnly = false,
}) => {
  const { showrooms, settings } = useApp();
  const sr = showroom || showrooms.find((s) => s.code === invoice.showroomCode) || showrooms[0];
  const totals = computeInvoiceTotals(invoice);
  const isDemo = isDemoInvoiceRecord(invoice);

  const bedCount = invoice.forms.filter((f) => f.formType === 'bed').length;
  const sofaCount = invoice.forms.filter((f) => f.formType === 'sofa').length;
  const otherCount = (invoice.otherItems || []).length;
  const otherItemsWithSo = (invoice.otherItems || []).filter(hasOtherItemSoAttachments);
  const formsSummaryParts: string[] = [];
  if (bedCount > 0) formsSummaryParts.push(`${bedCount} Bed ${bedCount === 1 ? 'Form' : 'Forms'}`);
  if (sofaCount > 0) formsSummaryParts.push(`${sofaCount} Sofa ${sofaCount === 1 ? 'Form' : 'Forms'}`);
  if (otherCount > 0) formsSummaryParts.push(`${otherCount} Other ${otherCount === 1 ? 'Item' : 'Items'}`);

  const formPageById = new Map<string, number>();
  const otherSoPageById = new Map<string, number>();
  const orderedAttachedPages: SoPlanItem[] = [];

  if (!financialOnly) {
    // Interleave each form's reference photo sheets immediately after that product's SO form
    invoice.forms.forEach((form, idx) => {
      const formPageNumber = 2 + orderedAttachedPages.length;
      formPageById.set(form.id, formPageNumber);
      orderedAttachedPages.push({
        key: `form-${form.id}`,
        render: (pageNumber) =>
          form.formType === 'bed' ? (
            <PrintableBedPage
              key={`form-${form.id}`}
              invoice={invoice}
              form={form as BedOrderForm}
              pageNumber={pageNumber}
              totalPages={totalPages}
              companyName={settings.companyName}
            />
          ) : (
            <PrintableSofaPage
              key={`form-${form.id}`}
              invoice={invoice}
              form={form as SofaOrderForm}
              pageNumber={pageNumber}
              totalPages={totalPages}
              companyName={settings.companyName}
            />
          ),
      });

      const sheets = buildPhotoSheets(
        `${form.formType === 'bed' ? 'Bed' : 'Sofa / Couch'} Sales Order Form #${idx + 1} (${form.productTitle?.trim() || form.productName || 'Order'})`,
        getEffectiveReferencePhotos(form)
      );
      sheets.forEach((sheet) => {
        orderedAttachedPages.push({
          key: `form-${form.id}-${sheet.key}`,
          render: (pageNumber) => (
            <PrintablePhotoSheetPage
              key={`form-${form.id}-${sheet.key}`}
              invoice={invoice}
              sheet={sheet}
              pageNumber={pageNumber}
              totalPages={totalPages}
              companyName={settings.companyName}
            />
          ),
        });
      });
    });

    otherItemsWithSo.forEach((item, oIdx) => {
      const otherPageNumber = 2 + orderedAttachedPages.length;
      otherSoPageById.set(item.id, otherPageNumber);
      orderedAttachedPages.push({
        key: `other-${item.id}`,
        render: (pageNumber) => (
          <PrintableOtherProductPage
            key={`other-${item.id}`}
            invoice={invoice}
            item={item}
            pageNumber={pageNumber}
            totalPages={totalPages}
            companyName={settings.companyName}
          />
        ),
      });

      const sheets = buildPhotoSheets(
        `${item.category} Sales Order Form #${oIdx + 1} (${item.productName || item.category})`,
        getEffectiveReferencePhotos(item)
      );
      sheets.forEach((sheet) => {
        orderedAttachedPages.push({
          key: `other-${item.id}-${sheet.key}`,
          render: (pageNumber) => (
            <PrintablePhotoSheetPage
              key={`other-${item.id}-${sheet.key}`}
              invoice={invoice}
              sheet={sheet}
              pageNumber={pageNumber}
              totalPages={totalPages}
              companyName={settings.companyName}
            />
          ),
        });
      });
    });
  }

  const totalPages = financialOnly ? 1 : 2 + orderedAttachedPages.length;

  const firstCustomerSig =
    invoice.forms.find((f) => f.customerSignatureDataUrl)?.customerSignatureDataUrl ||
    (invoice.otherItems || []).find((o) => o.customerSignatureDataUrl)?.customerSignatureDataUrl;
  const firstStaffSig =
    invoice.forms.find((f) => f.staffSignatureDataUrl)?.staffSignatureDataUrl ||
    (invoice.otherItems || []).find((o) => o.staffSignatureDataUrl)?.staffSignatureDataUrl;

  return (
    <div className="max-w-[794px] mx-auto flex flex-col gap-6 print:max-w-none print:gap-0">
      {/* PAGE 1: OFFICIAL INVOICE & FINANCIAL SUMMARY */}
      <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-6">
        {isDemo && <DemoPageWatermarkOverlay />}
        <div className="flex flex-col gap-6">
          <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-primary pb-5">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded bg-primary text-on-primary flex items-center justify-center shrink-0">
                <Armchair className="w-[24px] h-[24px] shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="font-headline text-headline-md text-primary tracking-tight">
                  {settings.companyName}
                </p>
                <p className="font-body text-body-sm text-on-surface-variant mt-1">
                  {sr.name} ({sr.code}) · {sr.address}
                </p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Tel: {sr.phone} · Email: {sr.email}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <span className="inline-block px-2.5 py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-label text-label-sm uppercase tracking-wider">
                Official Sales Invoice
              </span>
              <p className="font-mono text-headline-sm text-primary tabular-nums mt-1.5">
                {invoice.invoiceNo}
              </p>
              <p className="font-body text-body-sm text-on-surface-variant mt-1">
                Showroom: <span className="text-on-surface font-medium">{sr.code} · {sr.name}</span>
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Invoice Date:{' '}
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatShortDate(invoice.invoiceDate)}
                </span>
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Expected Delivery:{' '}
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatShortDate(invoice.expectedDeliveryDate)}
                </span>
              </p>
            </div>
          </header>

          {/* Customer Details & Order Reference */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-surface-container-low border border-outline-variant rounded p-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-label text-label-sm text-secondary uppercase tracking-wider">
                Customer Details
              </h2>
              <p className="font-title text-title-md text-on-surface mt-1">
                {invoice.customerName}
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Phone:{' '}
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {invoice.customerPhone}
                </span>
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Address: {invoice.customerAddress}
              </p>
              {invoice.customerEmail && (
                <p className="font-body text-body-sm text-on-surface-variant">
                  Email / Alt Contact: {invoice.customerEmail}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-0.5 sm:border-l sm:border-outline-variant sm:pl-4">
              <h2 className="font-label text-label-sm text-secondary uppercase tracking-wider">
                Order &amp; Showroom Reference
              </h2>
              <p className="font-body text-body-sm text-on-surface mt-1">
                Sales Representative:{' '}
                <span className="font-medium">
                  {invoice.staffName} ({sr.code})
                </span>
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Created by:{' '}
                <span className="text-on-surface font-medium">
                  {invoice.createdBy || invoice.staffName}
                </span>
              </p>
              {(invoice.lastEditedBy || invoice.lastEditedAt) && (
                <p className="font-body text-body-sm text-on-surface-variant">
                  Last Edited:{' '}
                  <span className="text-on-surface font-medium">
                    {invoice.lastEditedBy || 'Staff'}
                    {invoice.lastEditedAt ? ` · ${invoice.lastEditedAt}` : ''}
                  </span>
                </p>
              )}
              <p className="font-body text-body-sm text-on-surface-variant">
                Attached Specifications:{' '}
                <span className="text-on-surface font-medium">
                  {formsSummaryParts.length > 0 ? formsSummaryParts.join(', ') : 'None'}
                </span>
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Payment Status:{' '}
                <span
                  className={`inline-block px-2 py-0.5 rounded-full font-label text-label-sm ${
                    totals.paymentStatus === 'Paid'
                      ? 'bg-success-container text-on-success-container'
                      : totals.paymentStatus === 'Partially Paid'
                      ? 'bg-warning-container text-on-warning-container'
                      : 'bg-error-container text-on-error-container'
                  }`}
                >
                  {totals.paymentStatus}
                </span>
              </p>
            </div>
          </section>

          {/* Financial Summary Table */}
          <section className="flex flex-col gap-3">
            <h2 className="font-label text-label-md text-primary uppercase tracking-wider">
              Order &amp; Financial Summary
            </h2>
            <div className="border border-outline-variant rounded overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-tertiary-container text-on-tertiary-container border-b border-outline-variant">
                  <tr>
                    <th scope="col" className="px-3.5 py-2.5 font-label text-label-md whitespace-nowrap">
                      Form / Item
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 font-label text-label-md">
                      Specification Summary
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 font-label text-label-md text-center">
                      Qty
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 font-label text-label-md text-right whitespace-nowrap">
                      Amount (BDT)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant bg-surface">
                  {invoice.forms.map((form, idx) => {
                    const isBed = form.formType === 'bed';
                    const qty = Math.max(1, Number(form.quantity) || 1);
                    const unitPrice = Number(form.unitPrice) || 0;
                    const lineTotal = unitPrice * qty;
                    const primaryTitle = form.productTitle?.trim() || form.productName || (isBed ? `Bed #${idx + 1}` : `Sofa #${idx + 1}`);
                    const specLines = isBed
                      ? getBedSpecLines(form as BedOrderForm)
                      : getSofaSpecLines(form as SofaOrderForm);
                    return (
                      <tr key={form.id}>
                        <td className="px-3.5 py-3 align-top whitespace-nowrap">
                          <p className="font-title text-title-md text-on-surface">
                            {isBed ? `Bed Order Form #${idx + 1}` : `Sofa Order Form #${idx + 1}`}
                          </p>
                          {form.productType?.trim() && (
                            <p className="font-body text-[11px] text-on-surface-variant">
                              {form.productType.trim()}
                            </p>
                          )}
                          {!financialOnly && formPageById.get(form.id) && (
                            <p className="font-mono text-mono-sm text-secondary">
                              Page {formPageById.get(form.id)} Attached
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 align-top">
                          <p className="font-body font-semibold text-body-md text-on-surface">
                            {primaryTitle}
                          </p>
                          {form.productTitle?.trim() && form.productName?.trim() && form.productTitle.trim() !== form.productName.trim() && (
                            <p className="font-body text-[11.5px] text-on-surface-variant">
                              Model: {form.productName.trim()}
                            </p>
                          )}
                          {specLines.map((line, lIdx) => (
                            <p key={lIdx} className="font-body text-[11.5px] text-on-surface-variant mt-0.5">
                              {line}
                            </p>
                          ))}
                          <p className="font-body text-[11px] text-on-surface-variant mt-0.5">
                            Warranty: {formatWarrantyLabel(getEffectiveWarrantyMonths(form))}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 align-top text-center font-mono text-mono-md text-on-surface tabular-nums">
                          {qty}
                        </td>
                        <td className="px-3.5 py-3 align-top text-right font-mono text-mono-md text-on-surface tabular-nums whitespace-nowrap">
                          <span>{formatNumber(lineTotal)}</span>
                          {qty > 1 && (
                            <span className="block text-[11px] text-on-surface-variant">
                              ({formatNumber(unitPrice)} × {qty})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(invoice.otherItems || []).map((item, idx) => {
                    const qty = Math.max(1, Number(item.quantity) || 1);
                    const unitPrice = Number(item.unitPrice) || 0;
                    const lineTotal = unitPrice * qty;
                    const referredByName = formatOtherItemStaffReference(item);
                    const attachedPage = otherSoPageById.get(item.id);
                    return (
                      <tr key={item.id}>
                        <td className="px-3.5 py-3 align-top whitespace-nowrap">
                          <p className="font-title text-title-md text-on-surface">
                            {item.category} #{idx + 1}
                          </p>
                          {!financialOnly && attachedPage ? (
                            <p className="font-mono text-mono-sm text-secondary">
                              Page {attachedPage} Attached
                            </p>
                          ) : (
                            <p className="font-body text-[11px] text-on-surface-variant">
                              Direct Invoice Item
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 align-top">
                          <p className="font-body font-semibold text-body-md text-on-surface">
                            {item.productName}
                          </p>
                          {item.description?.trim() && (
                            <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                              {item.description.trim()}
                            </p>
                          )}
                          {referredByName && (
                            <p className="font-body text-[11.5px] text-secondary mt-0.5">
                              Referred By: {referredByName}
                            </p>
                          )}
                          <p className="font-body text-[11px] text-on-surface-variant mt-0.5">
                            Warranty: {formatWarrantyLabel(getEffectiveWarrantyMonths(item))}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 align-top text-center font-mono text-mono-md text-on-surface tabular-nums">
                          {qty}
                        </td>
                        <td className="px-3.5 py-3 align-top text-right font-mono text-mono-md text-on-surface tabular-nums whitespace-nowrap">
                          <span>{formatNumber(lineTotal)}</span>
                          {qty > 1 && (
                            <span className="block text-[11px] text-on-surface-variant">
                              ({formatNumber(unitPrice)} × {qty})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="border-t border-outline-variant bg-surface-container-low p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end print-avoid-break">
                <div className="sm:col-span-5 flex flex-col gap-1">
                  <p className="font-label text-label-sm text-secondary uppercase">Payment Recorded</p>
                  <p className="font-body text-body-sm text-on-surface">
                    {invoice.payments.length > 0
                      ? invoice.payments.map((p) => p.method).join(' / ')
                      : 'No payment recorded yet'}
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {invoice.paymentNotes || 'Recorded at showroom'}
                  </p>
                </div>
                <div className="sm:col-span-7 flex flex-col gap-1.5">
                  <div className="flex justify-between text-body-sm text-on-surface-variant">
                    <span>Product Subtotal</span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatNumber(totals.subtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-body-sm text-on-surface-variant">
                    <span>Delivery &amp; Installation Fee</span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatNumber(invoice.deliveryFee)}
                    </span>
                  </div>
                  <div className="flex justify-between text-body-sm text-on-surface-variant">
                    <span>VAT ({invoice.vatRate}%)</span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatNumber(totals.vatAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between text-body-sm text-on-surface-variant">
                    <span>Showroom Discount</span>
                    <span className="font-mono text-mono-sm text-secondary tabular-nums">
                      - {formatNumber(invoice.discount)}
                    </span>
                  </div>

                  <div className="flex justify-between items-center gap-4 bg-primary-container/50 border border-primary/25 rounded px-3 py-2 mt-1">
                    <span className="font-title text-title-md text-primary">Grand Total</span>
                    <span className="font-headline text-headline-sm text-primary font-mono tabular-nums whitespace-nowrap">
                      BDT {formatNumber(totals.grandTotal)}
                    </span>
                  </div>

                  <div className="flex justify-between text-body-sm text-on-surface pt-1">
                    <span>Paid Amount</span>
                    <span className="font-mono text-mono-sm text-success tabular-nums">
                      BDT {formatNumber(totals.paidAmount)}
                    </span>
                  </div>

                  <div
                    className={`flex justify-between items-center gap-4 rounded px-3 py-2 border ${
                      totals.dueAmount <= 0
                        ? 'bg-success-container/60 border-success/30 text-on-success-container'
                        : 'bg-warning-container/70 border-warning/30 text-on-warning-container'
                    }`}
                  >
                    <span className="font-label text-label-lg">Due Amount</span>
                    <span className="font-headline text-headline-sm font-mono tabular-nums whitespace-nowrap">
                      BDT {formatNumber(totals.dueAmount)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Optional Additional Details & Special Instructions */}
          {invoice.additionalDetails &&
            (invoice.additionalDetails.customerRequests?.trim() ||
              invoice.additionalDetails.specialSpecs?.trim() ||
              invoice.additionalDetails.additionalDescriptions?.trim() ||
              invoice.additionalDetails.agreedModifications?.trim() ||
              invoice.additionalDetails.deliveryInstructions?.trim()) && (
              <section className="border border-outline-variant rounded bg-surface-container-low p-3.5 flex flex-col gap-2 print-avoid-break">
                <h2 className="font-label text-label-sm text-primary uppercase tracking-wider">
                  Additional Details &amp; Special Instructions
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-body-sm">
                  {invoice.additionalDetails.customerRequests?.trim() && (
                    <div>
                      <span className="font-medium text-on-surface">Customer Requests: </span>
                      <span className="text-on-surface-variant">
                        {invoice.additionalDetails.customerRequests.trim()}
                      </span>
                    </div>
                  )}
                  {invoice.additionalDetails.specialSpecs?.trim() && (
                    <div>
                      <span className="font-medium text-on-surface">Special Specifications: </span>
                      <span className="text-on-surface-variant">
                        {invoice.additionalDetails.specialSpecs.trim()}
                      </span>
                    </div>
                  )}
                  {invoice.additionalDetails.additionalDescriptions?.trim() && (
                    <div>
                      <span className="font-medium text-on-surface">Additional Descriptions: </span>
                      <span className="text-on-surface-variant">
                        {invoice.additionalDetails.additionalDescriptions.trim()}
                      </span>
                    </div>
                  )}
                  {invoice.additionalDetails.agreedModifications?.trim() && (
                    <div>
                      <span className="font-medium text-on-surface">Agreed Modifications: </span>
                      <span className="text-on-surface-variant">
                        {invoice.additionalDetails.agreedModifications.trim()}
                      </span>
                    </div>
                  )}
                  {invoice.additionalDetails.deliveryInstructions?.trim() && (
                    <div className="sm:col-span-2">
                      <span className="font-medium text-on-surface">Delivery Instructions: </span>
                      <span className="text-on-surface-variant">
                        {invoice.additionalDetails.deliveryInstructions.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            )}

          {/* Customer Acknowledgement & Signatures */}
          <section className="flex flex-col gap-3 print-avoid-break">
            <div className="flex items-start gap-2.5 bg-surface-container-low border border-outline-variant rounded px-3.5 py-2.5">
              <SquareCheckBig className="w-[18px] h-[18px] shrink-0 text-secondary mt-0.5" aria-hidden="true" />
              <p className="font-body text-body-sm text-on-surface">
                <strong>Customer Acknowledgement:</strong> I have reviewed and approved all attached
                Bed and Sofa specification forms, dimensions, fabric codes, drawings, and financial
                terms on this invoice.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-outline rounded p-3 bg-surface flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-sm text-primary uppercase">
                    Customer Signature
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                    {formatShortDate(invoice.invoiceDate)}
                  </span>
                </div>
                <div className="h-14 border-b border-outline-variant flex items-center justify-center">
                  {firstCustomerSig ? (
                    <img src={firstCustomerSig} alt="Customer signature" className="h-12 object-contain" />
                  ) : null}
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {invoice.customerName}
                </p>
              </div>

              <div className="border border-outline rounded p-3 bg-surface flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-sm text-secondary uppercase">
                    Authorized Staff Signature
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                    {formatShortDate(invoice.invoiceDate)}
                  </span>
                </div>
                <div className="h-14 border-b border-outline-variant flex items-center justify-center">
                  {firstStaffSig ? (
                    <img src={firstStaffSig} alt="Staff signature" className="h-12 object-contain" />
                  ) : null}
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {invoice.staffName} · {sr.name} ({sr.code})
                </p>
              </div>
            </div>
          </section>
        </div>

        <footer className="border-t border-outline-variant pt-3 flex items-center justify-between text-body-sm text-on-surface-variant">
          <span className="font-mono text-mono-sm tabular-nums">
            Invoice: {invoice.invoiceNo} · {settings.companyName}
          </span>
          <span className="font-mono text-mono-sm tabular-nums">Page 1 of {totalPages}</span>
        </footer>
      </article>

      {/* ATTACHED FORM PAGES + PER-PRODUCT PHOTO SHEETS (ORDERED RIGHT AFTER EACH FORM) */}
      {!financialOnly &&
        orderedAttachedPages.map((entry, idx) => entry.render(idx + 2))}

      {/* FINAL PAGE: TERMS & CONDITIONS (Master v1.0) */}
      {!financialOnly && (
        <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-5">
          {isDemo && <DemoPageWatermarkOverlay />}
          <div className="flex flex-col gap-4">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-primary pb-3">
              <div>
                <p className="font-label text-label-sm text-secondary uppercase tracking-wider">
                  {settings.companyName} · Standard Agreement ({settings.termsVersion})
                </p>
                <h2 className="font-headline text-headline-md text-primary">
                  Terms &amp; Conditions
                </h2>
              </div>
              <div className="text-left sm:text-right">
                <p className="font-mono text-mono-md text-primary tabular-nums">
                  {invoice.invoiceNo}
                </p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {invoice.customerName} · {invoice.showroomCode}
                </p>
              </div>
            </header>

            <div className="flex flex-col gap-3 text-body-sm text-on-surface leading-relaxed">
              <p>Thanks for purchasing our products.</p>
              <p>
                In the event of change of mind or order cancellation, you are eligible for a full
                reimbursement within 24 hours of your purchase.
              </p>
              <p>
                After the 24-hours cooling off period manufacturing will commence and you will no
                longer be eligible to receive a refund.
              </p>

              <div className="bg-surface-container-low border border-outline-variant rounded p-4 flex flex-col gap-2">
                <h3 className="font-title text-title-md text-primary">Additional Information</h3>
                <p>
                  <strong>I. Cooling off period does not apply on urgent orders:</strong> Please
                  note that no refunds will be issued for transactions involving expedited or
                  time-sensitive services as the resources and efforts required for immediate
                  processing are allocated immediately. The following policy applies for urgent
                  orders placed:
                </p>
                <ol className="list-decimal pl-5 flex flex-col gap-1">
                  <li>
                    If you wish to cancel the purchase after an urgent order is placed, the deposit
                    is considered non-refundable.
                  </li>
                  <li>
                    CFS will not cover the cost of material replacement for change of mind. We may
                    accommodate change at an additional cost depending on the material to be
                    replaced.
                  </li>
                </ol>
                <p className="pt-1">
                  <strong>II. Display items/floor stock/Spot Purchase</strong>
                </p>
                <p>
                  All sales of floor stock items are final. Full payment is required on purchase. We
                  do not offer refunds, returns, or exchanges for floor stock purchases. Customers
                  are encouraged to thoroughly inspect the product before purchase.
                </p>
              </div>

              <p>
                We encourage our customers to visit our showrooms to see our products before
                finalising a purchase.
              </p>

              <div className="border border-outline-variant rounded p-4 flex flex-col gap-1.5">
                <h3 className="font-title text-title-md text-primary">Warranty Disclaimer</h3>
                <p>The limited warranty applies to physical goods purchased from Comfort Furniture Solution.</p>
                <p>
                  The limited warranty covers defects in material or workmanship of frame and foam
                  under normal use during the warranty period.
                </p>
                <p>
                  During the warranty period, Comfort Furniture Solution will repair or replace the
                  above defect using new or refurbished parts that proved defective at no cost.
                </p>
                <p>
                  The limited warranty does not cover problems that result from accident, misuse or
                  consumer negligence.
                </p>
                <p>
                  Repair or replacement of parts outside the warranty will incur additional cost(s).
                </p>
              </div>

              <p className="bg-surface-container-low border border-outline-variant rounded px-4 py-2.5 italic text-on-surface">
                &ldquo;For the customer&rsquo;s information, this invoice includes a value-added tax
                (VAT) at a rate of {invoice.vatRate}%.&rdquo;
              </p>

              <div className="border border-outline rounded p-4 flex flex-col gap-5 mt-1 print-avoid-break">
                <div className="flex items-center gap-2.5">
                  <SquareCheckBig className="w-[18px] h-[18px] shrink-0 text-secondary" aria-hidden="true" />
                  <span className="font-label text-label-md text-on-surface">
                    I fully understand and accept the terms and conditions outlined in this
                    agreement.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4">
                  <div className="border-t border-outline pt-1.5">
                    <span className="font-label text-label-sm text-on-surface-variant">
                      Customer signature: {invoice.customerName}
                    </span>
                  </div>
                  <div className="border-t border-outline pt-1.5 text-left sm:text-right">
                    <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                      Date: {formatShortDate(invoice.invoiceDate)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <footer className="border-t border-outline-variant pt-3 flex items-center justify-between text-body-sm text-on-surface-variant">
            <span className="font-mono text-mono-sm tabular-nums">
              Invoice: {invoice.invoiceNo} · {settings.companyName}
            </span>
            <span className="font-mono text-mono-sm tabular-nums">
              Page {totalPages} of {totalPages}
            </span>
          </footer>
        </article>
      )}
    </div>
  );
};

const PrintableBedPage: React.FC<{
  invoice: Invoice;
  form: BedOrderForm;
  pageNumber: number;
  totalPages: number;
  companyName: string;
}> = ({ invoice, form, pageNumber, totalPages, companyName }) => {
  return (
    <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-4">
      {isDemoInvoiceRecord(invoice) && <DemoPageWatermarkOverlay />}
      <div className="flex flex-col gap-3">
        <header className="flex items-start justify-between gap-4 border-b-2 border-primary pb-2.5">
          <div>
            <p className="font-headline text-headline-sm text-primary">{companyName}</p>
            <p className="font-title text-title-md text-on-surface">BED ORDER FORM</p>
          </div>
          <div className="text-right font-body text-body-sm text-on-surface-variant">
            <p>
              <span className="font-medium text-on-surface">Invoice Number:</span>{' '}
              <span className="font-mono text-mono-sm text-primary">{invoice.invoiceNo}</span>
            </p>
            <p>
              <span className="font-medium text-on-surface">Customer Name:</span>{' '}
              {invoice.customerName}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-12 gap-3 text-body-sm border border-outline-variant rounded p-2.5 bg-surface-container-low">
          {form.productType?.trim() && (
            <div className="col-span-4">
              <span className="font-medium text-on-surface">Product Type:</span> {form.productType}
            </div>
          )}
          <div className={form.productType?.trim() ? 'col-span-5' : 'col-span-9'}>
            <span className="font-medium text-on-surface">Product Name:</span>{' '}
            {form.productTitle?.trim() && form.productName?.trim() && form.productTitle.trim() !== form.productName.trim()
              ? `${form.productTitle.trim()} (${form.productName.trim()})`
              : form.productTitle?.trim() || form.productName || '—'}
          </div>
          <div className="col-span-3 text-right font-medium text-primary">
            Qty: {Math.max(1, Number(form.quantity) || 1)}
            {form.readyStock ? ' · [✓] Ready' : ''}
            {form.customised ? ' · [✓] Custom' : ''}
          </div>
          {(form.description?.trim() || form.additionalSpecs?.trim() || form.productNotes?.trim()) && (
            <div className="col-span-12 border-t border-outline-variant pt-1.5 mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-on-surface-variant">
              {form.description?.trim() && (
                <span>
                  <strong className="text-on-surface">Description:</strong> {form.description.trim()}
                </span>
              )}
              {form.additionalSpecs?.trim() && (
                <span>
                  <strong className="text-on-surface">Additional Specs:</strong>{' '}
                  {form.additionalSpecs.trim()}
                </span>
              )}
              {form.productNotes?.trim() && (
                <span>
                  <strong className="text-on-surface">Notes:</strong> {form.productNotes.trim()}
                </span>
              )}
            </div>
          )}
        </div>

        {form.bedSize?.trim() && (
          <div className="border border-outline-variant rounded overflow-hidden">
            <div className="bg-tertiary-container px-3 py-1 border-b border-outline-variant text-center">
              <h3 className="font-label text-label-md text-primary tracking-wider">BED SIZE</h3>
            </div>
            <div className="text-center py-2 font-body text-body-sm font-semibold text-primary">
              [✓] {form.bedSize}
            </div>
          </div>
        )}

        {(() => {
          const leftRows = [
            { label: 'Length', val: form.length, mono: true },
            { label: 'Width', val: form.width, mono: true },
            { label: 'Note', val: form.sizeNote, mono: false },
          ].filter((r) => r.val?.trim());
          const rightRows = [
            { label: 'Height (from floor)', val: form.heightFromFloor, mono: true },
            { label: 'Leg Height', val: form.legHeight, mono: true },
            { label: 'Leg Type', val: form.legType, mono: false },
          ].filter((r) => r.val?.trim());
          if (leftRows.length === 0 && rightRows.length === 0) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-surface-container px-3 py-1 border-b border-outline-variant text-center">
                <h3 className="font-label text-label-md text-primary tracking-wider">
                  BED SIZE CUSTOMISATION DETAILS
                </h3>
              </div>
              <div className="grid grid-cols-2 divide-x divide-outline-variant">
                <table className="w-full text-left border-collapse text-body-sm">
                  <tbody className="divide-y divide-outline-variant">
                    {leftRows.map((r) => (
                      <tr key={r.label}>
                        <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                          {r.label}
                        </td>
                        <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <table className="w-full text-left border-collapse text-body-sm">
                  <tbody className="divide-y divide-outline-variant">
                    {rightRows.map((r) => (
                      <tr key={r.label}>
                        <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                          {r.label}
                        </td>
                        <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {(() => {
          const leftRows = [
            { label: 'Height', val: form.bedheadHeight, mono: true },
            { label: 'Thickness', val: form.bedheadThickness, mono: true },
          ].filter((r) => r.val?.trim());
          const rightRows = [
            { label: 'Width', val: form.bedheadWidth, mono: true },
            { label: 'Extra Note', val: form.bedheadOther, mono: false },
          ].filter((r) => r.val?.trim());
          if (!form.bedheadMode && leftRows.length === 0 && rightRows.length === 0) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-tertiary-container px-3 py-1 border-b border-outline-variant flex items-center justify-between text-body-sm">
                <h3 className="font-label text-label-md text-primary tracking-wider">BEDHEAD SIZE</h3>
                {form.bedheadMode && (
                  <span className="font-medium text-primary">[✓] {form.bedheadMode}</span>
                )}
              </div>
              {(leftRows.length > 0 || rightRows.length > 0) && (
                <div className="grid grid-cols-2 divide-x divide-outline-variant">
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {leftRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                            {r.label}
                          </td>
                          <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {rightRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                            {r.label}
                          </td>
                          <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const leftRows = [{ label: 'Height', val: form.slatHeight, mono: true }].filter((r) => r.val?.trim());
          const rightRows = [
            { label: 'Mattress Space', val: form.slatMattressSpace, mono: true },
            { label: 'Extra Note', val: form.slatOther, mono: false },
          ].filter((r) => r.val?.trim());
          if (!form.slatMode && leftRows.length === 0 && rightRows.length === 0) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-tertiary-container px-3 py-1 border-b border-outline-variant flex items-center justify-between text-body-sm">
                <h3 className="font-label text-label-md text-primary tracking-wider">Slat | (হাইসা)</h3>
                {form.slatMode && (
                  <span className="font-medium text-primary">[✓] {form.slatMode}</span>
                )}
              </div>
              {(leftRows.length > 0 || rightRows.length > 0) && (
                <div className="grid grid-cols-2 divide-x divide-outline-variant">
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {leftRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                            {r.label}
                          </td>
                          <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {rightRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2.5 py-1.5 bg-surface-container-low font-label text-label-sm w-2/5 border-r border-outline-variant">
                            {r.label}
                          </td>
                          <td className={`px-2.5 py-1.5 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const fabricEntries = [
            { label: 'BODY', val: form.fabricBody },
            { label: 'SEAT', val: form.fabricSeat },
            { label: 'BACK CUSHON', val: form.fabricBackCushion },
            { label: 'SMALL CUSHON', val: form.fabricSmallCushion },
          ].filter((f) => f.val?.trim());
          const storageLoc = [form.storageLeft ? 'Left' : '', form.storageRight ? 'Right' : ''].filter(Boolean).join(', ');
          const hasStorage = Boolean(form.bedStorage || storageLoc);
          if (fabricEntries.length === 0 && !hasStorage) return null;
          return (
            <div className="grid grid-cols-12 gap-3">
              {fabricEntries.length > 0 && (
                <div className={`${hasStorage ? 'col-span-7' : 'col-span-12'} border border-outline-variant rounded overflow-hidden`}>
                  <div className="bg-surface-container px-3 py-1 border-b border-outline-variant">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">FABRIC DETAILS</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2.5 text-body-sm">
                    {fabricEntries.map((f) => (
                      <div key={f.label}>
                        <span className="font-medium">{f.label}:</span>{' '}
                        <span className="font-mono text-mono-sm">{f.val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {hasStorage && (
                <div className={`${fabricEntries.length > 0 ? 'col-span-5' : 'col-span-12'} border border-outline-variant rounded overflow-hidden`}>
                  <div className="bg-surface-container px-3 py-1 border-b border-outline-variant">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      STORAGE SPECIFICATION
                    </h3>
                  </div>
                  <div className="p-2.5 text-body-sm flex flex-col gap-1">
                    {form.bedStorage && (
                      <div>
                        <span className="font-medium">BED STORAGE:</span>{' '}
                        <span className="text-primary font-medium">[✓] {form.bedStorage}</span>
                      </div>
                    )}
                    {storageLoc && (
                      <div>
                        <span className="font-medium">Storage Location (after LYING ON THE BED):</span> {storageLoc}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const refPhotos = getEffectiveReferencePhotos(form).filter((p) => Boolean(p.dataUrl));
          if (refPhotos.length > 0) {
            return (
              <div className="border border-outline-variant rounded bg-surface-container-low px-3 py-2 text-[11.5px] text-on-surface-variant">
                <strong className="text-on-surface">Reference Photos Attached:</strong> {refPhotos.length}{' '}
                photo{refPhotos.length === 1 ? '' : 's'} printed on dedicated large-format photo sheet(s) (max 2 photos per page).
              </div>
            );
          }
          if (!form.drawingDataUrl) return null;
          return (
            <div className="border border-outline rounded bg-surface p-3 flex flex-col gap-2 print-avoid-break">
              <h3 className="font-label text-label-sm text-secondary uppercase tracking-wider">
                Reference Drawing
              </h3>
              <img src={form.drawingDataUrl} alt="Bed reference" className="h-24 object-contain" />
            </div>
          );
        })()}

        <div className="flex flex-col gap-2 pt-1 text-body-sm">
          {form.acknowledged && (
            <p className="text-on-surface">
              [✓] I confirm all dimensions, fabric codes, storage specification, and drawing above are accurate.
            </p>
          )}
          <div className="grid grid-cols-12 gap-3 pt-1">
            <div className="col-span-5 border-b border-outline pb-1">
              {form.customerSignatureDataUrl && (
                <img
                  src={form.customerSignatureDataUrl}
                  alt="Customer signature"
                  className="h-8 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Customer Signature:</span> {invoice.customerName}
            </div>
            <div className="col-span-3 border-b border-outline pb-1 flex items-end">
              <span>
                <span className="font-medium">Date:</span> {form.signDate ? formatShortDate(form.signDate) : ''}
              </span>
            </div>
            <div className="col-span-4 border-b border-outline pb-1">
              {form.staffSignatureDataUrl && (
                <img
                  src={form.staffSignatureDataUrl}
                  alt="Staff signature"
                  className="h-8 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Sales Representative:</span> {invoice.staffName}
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-outline-variant pt-2.5 flex items-center justify-between text-body-sm text-on-surface-variant">
        <span className="font-mono text-mono-sm tabular-nums">
          Invoice: {invoice.invoiceNo} · {companyName}
        </span>
        <span className="font-mono text-mono-sm tabular-nums">
          Page {pageNumber} of {totalPages}
        </span>
      </footer>
    </article>
  );
};

const PrintableSofaPage: React.FC<{
  invoice: Invoice;
  form: SofaOrderForm;
  pageNumber: number;
  totalPages: number;
  companyName: string;
}> = ({ invoice, form, pageNumber, totalPages, companyName }) => {
  return (
    <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-4">
      {isDemoInvoiceRecord(invoice) && <DemoPageWatermarkOverlay />}
      <div className="flex flex-col gap-3">
        <header className="flex items-start justify-between gap-4 border-b-2 border-secondary pb-2.5">
          <div>
            <p className="font-headline text-headline-sm text-primary">{companyName}</p>
            <p className="font-title text-title-md text-on-surface">SOFA / COUCH ORDER FORM</p>
          </div>
          <div className="text-right font-body text-body-sm text-on-surface-variant">
            <p>
              <span className="font-medium text-on-surface">Invoice Number:</span>{' '}
              <span className="font-mono text-mono-sm text-primary">{invoice.invoiceNo}</span>
            </p>
            <p>
              <span className="font-medium text-on-surface">Customer Name:</span>{' '}
              {invoice.customerName}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-12 gap-3 text-body-sm border border-outline-variant rounded p-2.5 bg-surface-container-low">
          {form.productType?.trim() && (
            <div className="col-span-4">
              <span className="font-medium text-on-surface">Product Type:</span> {form.productType}
            </div>
          )}
          <div className={form.productType?.trim() ? 'col-span-5' : 'col-span-9'}>
            <span className="font-medium text-on-surface">Product Name:</span>{' '}
            {form.productTitle?.trim() && form.productName?.trim() && form.productTitle.trim() !== form.productName.trim()
              ? `${form.productTitle.trim()} (${form.productName.trim()})`
              : form.productTitle?.trim() || form.productName || '—'}
          </div>
          <div className="col-span-3 text-right font-medium text-primary">
            Qty: {Math.max(1, Number(form.quantity) || 1)}
            {form.readyStock ? ' · [✓] Ready' : ''}
            {form.customised ? ' · [✓] Custom' : ''}
          </div>
          {(form.description?.trim() || form.additionalSpecs?.trim() || form.productNotes?.trim()) && (
            <div className="col-span-12 border-t border-outline-variant pt-1.5 mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-on-surface-variant">
              {form.description?.trim() && (
                <span>
                  <strong className="text-on-surface">Description:</strong> {form.description.trim()}
                </span>
              )}
              {form.additionalSpecs?.trim() && (
                <span>
                  <strong className="text-on-surface">Additional Specs:</strong>{' '}
                  {form.additionalSpecs.trim()}
                </span>
              )}
              {form.productNotes?.trim() && (
                <span>
                  <strong className="text-on-surface">Notes:</strong> {form.productNotes.trim()}
                </span>
              )}
            </div>
          )}
        </div>

        {(() => {
          const selectedTypes = form.sofaTypes.filter((st) => st.checked || st.qty?.trim());
          if (selectedTypes.length === 0 && !form.seatingConfig?.trim()) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-tertiary-container px-3 py-1 border-b border-outline-variant text-center">
                <h3 className="font-label text-label-md text-primary tracking-wider">
                  SOFA/COUCH/LOUNGE TYPE
                </h3>
              </div>
              {selectedTypes.length > 0 ? (
                <div className="flex flex-wrap justify-around gap-3 px-3 py-1.5 font-body text-body-sm">
                  {selectedTypes.map((st) => (
                    <div key={st.key} className="text-center">
                      <span className="font-semibold text-primary block">[✓] {st.label}</span>
                      {st.qty?.trim() && (
                        <span className="text-label-sm text-on-surface-variant">Qnt: {st.qty}</span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-3 py-1.5 text-center font-body text-body-sm text-on-surface">
                  Seating Configuration: {form.seatingConfig}
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const detailRows = [
            { label: 'Size', val: form.sofaDetails.size, mono: true },
            { label: 'Width', val: form.sofaDetails.width, mono: true },
            { label: 'Note', val: form.sofaDetails.note, mono: false },
          ].filter((r) => r.val?.trim());
          const divanRows = [
            { label: 'Divan Length', val: form.divanSpec.length, mono: true },
            { label: 'Position (viewed while seated on sofa)', val: form.divanSpec.position ? `${form.divanSpec.position} Facing` : '', mono: false },
            { label: 'Divan Seat', val: form.divanSpec.seat, mono: false },
          ].filter((r) => r.val?.trim());
          const nonEmptySeaterRows = form.seaterRows.filter((r) => r.label?.trim() || r.size?.trim());
          const cols = [
            detailRows.length > 0 ? 'details' : null,
            divanRows.length > 0 ? 'divan' : null,
            nonEmptySeaterRows.length > 0 ? 'seater' : null,
          ].filter(Boolean);
          const colsClass =
            cols.length === 1
              ? 'grid-cols-1'
              : cols.length === 2
              ? 'grid-cols-2'
              : 'grid-cols-3';
          if (cols.length === 0) return null;
          return (
            <div className={`grid ${colsClass} gap-2.5`}>
              {detailRows.length > 0 && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      SOFA/COUCH DETAILS
                    </h3>
                  </div>
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {detailRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2 py-1 bg-surface-container-low font-label text-label-sm border-r border-outline-variant w-2/5">
                            {r.label}
                          </td>
                          <td className={`px-2 py-1 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {divanRows.length > 0 && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      DIVAN/CHAISE SPECIFICATION
                    </h3>
                  </div>
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {divanRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2 py-1 bg-surface-container-low font-label text-label-sm border-r border-outline-variant w-2/5">
                            {r.label}
                          </td>
                          <td className={`px-2 py-1 ${r.mono ? 'font-mono text-mono-sm' : ''}`}>{r.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {nonEmptySeaterRows.length > 0 && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      1/2/3-SEATER SIZE
                    </h3>
                  </div>
                  <table className="w-full text-left border-collapse text-body-sm">
                    <tbody className="divide-y divide-outline-variant">
                      {nonEmptySeaterRows.map((row, i) => (
                        <tr key={i}>
                          <td className="px-2 py-1 bg-surface-container-low font-label text-label-sm border-r border-outline-variant w-2/5">
                            {row.label || '—'}
                          </td>
                          <td className="px-2 py-1 font-mono text-mono-sm">{row.size || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const hasFrame = Boolean(form.frameSpec.frameBox?.trim() || form.frameSpec.note?.trim());
          const hasLeg = Boolean(form.legSpec.legType?.trim() || form.legSpec.legHeight?.trim());
          const hasFoam = Boolean(form.foamSpec.foamType?.trim() || form.foamSpec.note?.trim());
          const count = [hasFrame, hasLeg, hasFoam].filter(Boolean).length;
          const countClass =
            count === 1 ? 'grid-cols-1' : count === 2 ? 'grid-cols-2' : 'grid-cols-3';
          if (count === 0) return null;
          return (
            <div className={`grid ${countClass} gap-2.5`}>
              {hasFrame && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      FRAME SPECIFICATION
                    </h3>
                  </div>
                  <div className="p-2 text-body-sm flex flex-col gap-0.5">
                    {form.frameSpec.frameBox?.trim() && (
                      <div>
                        <span className="font-medium">Frame:</span> {form.frameSpec.frameBox}
                      </div>
                    )}
                    {form.frameSpec.note?.trim() && (
                      <div>
                        <span className="font-medium">Note:</span> {form.frameSpec.note}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {hasLeg && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      LEG SPECIFICATION
                    </h3>
                  </div>
                  <div className="p-2 text-body-sm flex flex-col gap-0.5">
                    {form.legSpec.legType?.trim() && (
                      <div>
                        <span className="font-medium">Type:</span> {form.legSpec.legType}
                      </div>
                    )}
                    {form.legSpec.legHeight?.trim() && (
                      <div>
                        <span className="font-medium">Height:</span> {form.legSpec.legHeight}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {hasFoam && (
                <div className="border border-outline-variant rounded overflow-hidden">
                  <div className="bg-surface-container px-2.5 py-1 border-b border-outline-variant text-center">
                    <h3 className="font-label text-label-sm text-primary tracking-wider">
                      FOAM SPECIFICATION
                    </h3>
                  </div>
                  <div className="p-2 text-body-sm flex flex-col gap-0.5">
                    {form.foamSpec.foamType?.trim() && (
                      <div>
                        <span className="font-medium">Type:</span> {form.foamSpec.foamType}
                      </div>
                    )}
                    {form.foamSpec.note?.trim() && (
                      <div>
                        <span className="font-medium">Note:</span> {form.foamSpec.note}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const cushionRows = [
            { label: 'Back Pillow', data: form.cushionSpec.backPillow },
            { label: 'Small Cushion', data: form.cushionSpec.smallCushion },
            { label: 'Extra Cushion', data: form.cushionSpec.extraCushion },
          ].filter(
            (r) =>
              Boolean(r.data.number?.trim()) ||
              Boolean(r.data.size?.trim()) ||
              Boolean(r.data.swing?.trim())
          );
          const hasCushionNote = Boolean(form.cushionSpec.note?.trim());
          if (cushionRows.length === 0 && !hasCushionNote) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-surface-container px-3 py-1 border-b border-outline-variant text-center">
                <h3 className="font-label text-label-sm text-primary tracking-wider">
                  CUSHION SPECIFICATION
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-body-sm">
                <thead className="bg-surface-container-low border-b border-outline-variant font-label text-label-sm text-on-surface-variant">
                  <tr>
                    <th className="px-2 py-1 border-r border-outline-variant">CUSHION TYPE</th>
                    <th className="px-2 py-1 border-r border-outline-variant">NUMBER</th>
                    <th className="px-2 py-1 border-r border-outline-variant">SIZE</th>
                    <th className="px-2 py-1">SEWING</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {cushionRows.map((row) => (
                    <tr key={row.label}>
                      <td className="px-2 py-1 font-medium border-r border-outline-variant">
                        {row.label}
                      </td>
                      <td className="px-2 py-1 font-mono border-r border-outline-variant">
                        {row.data.number || '—'}
                      </td>
                      <td className="px-2 py-1 font-mono border-r border-outline-variant">
                        {row.data.size || '—'}
                      </td>
                      <td className="px-2 py-1">{row.data.swing || '—'}</td>
                    </tr>
                  ))}
                  {hasCushionNote && (
                    <tr>
                      <td className="px-2 py-1 font-medium border-r border-outline-variant">NOTE:</td>
                      <td colSpan={3} className="px-2 py-1">
                        {form.cushionSpec.note}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

        {(() => {
          const fabricEntries = [
            { label: 'BODY', val: form.fabricBody },
            { label: 'SEAT', val: form.fabricSeat },
            { label: 'BACK PILLOW', val: form.fabricBackPillow },
            { label: 'CUSHION', val: form.fabricCushion },
          ].filter((f) => f.val?.trim());
          if (fabricEntries.length === 0 && !form.extraNote?.trim()) return null;
          return (
            <div className="border border-outline-variant rounded overflow-hidden">
              <div className="bg-surface-container px-3 py-1 border-b border-outline-variant">
                <h3 className="font-label text-label-sm text-primary tracking-wider">FABRIC DETAILS</h3>
              </div>
              {fabricEntries.length > 0 && (() => {
                const fabricColsClass =
                  fabricEntries.length === 1
                    ? 'grid-cols-1'
                    : fabricEntries.length === 2
                    ? 'grid-cols-2'
                    : fabricEntries.length === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-4';
                return (
                <div className={`grid ${fabricColsClass} divide-x divide-outline-variant text-body-sm`}>
                  {fabricEntries.map((f) => (
                    <div key={f.label} className="p-2">
                      <span className="font-medium block text-label-sm text-on-surface-variant">
                        {f.label}:
                      </span>
                      <span className="font-mono text-mono-sm">{f.val}</span>
                    </div>
                  ))}
                </div>
                );
              })()}
              {form.extraNote?.trim() && (
                <div className="px-3 py-1.5 border-t border-outline-variant bg-surface-container-low text-body-sm">
                  <span className="font-medium mr-1">Extra Note:</span> {form.extraNote}
                </div>
              )}
            </div>
          );
        })()}

        {(() => {
          const refPhotos = getEffectiveReferencePhotos(form).filter((p) => Boolean(p.dataUrl));
          if (refPhotos.length > 0) {
            return (
              <div className="border border-outline-variant rounded bg-surface-container-low px-3 py-2 text-[11.5px] text-on-surface-variant">
                <strong className="text-on-surface">Reference Photos Attached:</strong> {refPhotos.length}{' '}
                photo{refPhotos.length === 1 ? '' : 's'} printed on dedicated large-format photo sheet(s) (max 2 photos per page).
              </div>
            );
          }
          if (!form.drawingDataUrl) return null;
          return (
            <div className="border border-outline rounded bg-surface p-2.5 flex flex-col gap-2 print-avoid-break">
              <h3 className="font-label text-label-sm text-secondary uppercase tracking-wider">
                Reference Drawing
              </h3>
              <img src={form.drawingDataUrl} alt="Sofa reference" className="h-20 object-contain" />
            </div>
          );
        })()}

        <div className="flex flex-col gap-2 pt-1 text-body-sm">
          {form.acknowledged && (
            <p className="text-on-surface">
              [✓] I confirm all dimensions, fabric codes, cushion specification, and drawing above are accurate.
            </p>
          )}
          <div className="grid grid-cols-12 gap-3 pt-1">
            <div className="col-span-5 border-b border-outline pb-1">
              {form.customerSignatureDataUrl && (
                <img
                  src={form.customerSignatureDataUrl}
                  alt="Customer signature"
                  className="h-8 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Customer Signature:</span> {invoice.customerName}
            </div>
            <div className="col-span-3 border-b border-outline pb-1 flex items-end">
              <span>
                <span className="font-medium">Date:</span> {form.signDate ? formatShortDate(form.signDate) : ''}
              </span>
            </div>
            <div className="col-span-4 border-b border-outline pb-1">
              {form.staffSignatureDataUrl && (
                <img
                  src={form.staffSignatureDataUrl}
                  alt="Staff signature"
                  className="h-8 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Sales Representative:</span> {invoice.staffName}
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-outline-variant pt-2.5 flex items-center justify-between text-body-sm text-on-surface-variant">
        <span className="font-mono text-mono-sm tabular-nums">
          Invoice: {invoice.invoiceNo} · {companyName}
        </span>
        <span className="font-mono text-mono-sm tabular-nums">
          Page {pageNumber} of {totalPages}
        </span>
      </footer>
    </article>
  );
};

const PrintableOtherProductPage: React.FC<{
  invoice: Invoice;
  item: OtherProductItem;
  pageNumber: number;
  totalPages: number;
  companyName: string;
}> = ({ invoice, item, pageNumber, totalPages, companyName }) => {
  const referredBy = formatOtherItemStaffReference(item);
  return (
    <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-4">
      {isDemoInvoiceRecord(invoice) && <DemoPageWatermarkOverlay />}
      <div className="flex flex-col gap-3">
        <header className="flex items-start justify-between gap-4 border-b-2 border-primary pb-2.5">
          <div>
            <p className="font-headline text-headline-sm text-primary">{companyName}</p>
            <p className="font-title text-title-md text-on-surface">
              {item.category.toUpperCase()} ORDER FORM
            </p>
          </div>
          <div className="text-right font-body text-body-sm text-on-surface-variant">
            <p>
              <span className="font-medium text-on-surface">Invoice Number:</span>{' '}
              <span className="font-mono text-mono-sm text-primary">{invoice.invoiceNo}</span>
            </p>
            <p>
              <span className="font-medium text-on-surface">Customer Name:</span>{' '}
              {invoice.customerName}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-12 gap-3 text-body-sm border border-outline-variant rounded p-3 bg-surface-container-low">
          <div className="col-span-4">
            <span className="font-medium text-on-surface">Category:</span> {item.category}
          </div>
          <div className="col-span-5">
            <span className="font-medium text-on-surface">Product Name:</span>{' '}
            {item.productName || '—'}
          </div>
          <div className="col-span-3 text-right font-medium text-primary">
            Qty: {Math.max(1, Number(item.quantity) || 1)}
          </div>
          {item.description?.trim() && (
            <div className="col-span-12 border-t border-outline-variant pt-1.5 mt-0.5 text-[12px] text-on-surface-variant">
              <strong className="text-on-surface">Description / Specifications:</strong>{' '}
              {item.description.trim()}
            </div>
          )}
          {referredBy && (
            <div className="col-span-12 text-[11.5px] text-secondary">
              <strong>Referred By:</strong> {referredBy}
            </div>
          )}
        </div>

        {(() => {
          const refPhotos = getEffectiveReferencePhotos(item).filter((p) => Boolean(p.dataUrl));
          if (refPhotos.length > 0) {
            return (
              <div className="border border-outline-variant rounded bg-surface-container-low px-3 py-2 text-[11.5px] text-on-surface-variant">
                <strong className="text-on-surface">Reference Photos Attached:</strong> {refPhotos.length}{' '}
                photo{refPhotos.length === 1 ? '' : 's'} printed on dedicated large-format photo sheet(s) (max 2 photos per page).
              </div>
            );
          }
          if (!item.drawingDataUrl) return null;
          return (
            <div className="border border-outline rounded bg-surface p-3 flex flex-col gap-2 print-avoid-break">
              <h3 className="font-label text-label-sm text-secondary uppercase tracking-wider">
                Reference Drawing
              </h3>
              <img src={item.drawingDataUrl} alt={`${item.category} reference`} className="h-44 object-contain" />
            </div>
          );
        })()}

        <div className="flex flex-col gap-2 pt-2 text-body-sm">
          {item.acknowledged && (
            <p className="text-on-surface">
              [✓] I hereby confirm that I understand and acknowledge my order. Comfort Furniture
              Solution will not take any responsibility for anything outside the scope of the sales order.
            </p>
          )}
          <div className="grid grid-cols-12 gap-3 pt-2">
            <div className="col-span-5 border-b border-outline pb-1">
              {item.customerSignatureDataUrl && (
                <img
                  src={item.customerSignatureDataUrl}
                  alt="Customer signature"
                  className="h-10 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Customer Signature:</span> {invoice.customerName}
            </div>
            <div className="col-span-3 border-b border-outline pb-1 flex items-end">
              <span>
                <span className="font-medium">Date:</span> {item.signDate ? formatShortDate(item.signDate) : ''}
              </span>
            </div>
            <div className="col-span-4 border-b border-outline pb-1">
              {item.staffSignatureDataUrl && (
                <img
                  src={item.staffSignatureDataUrl}
                  alt="Staff signature"
                  className="h-10 object-contain mb-0.5"
                />
              )}
              <span className="font-medium">Sales Representative:</span> {invoice.staffName}
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-outline-variant pt-2.5 flex items-center justify-between text-body-sm text-on-surface-variant">
        <span className="font-mono text-mono-sm tabular-nums">
          Invoice: {invoice.invoiceNo} · {companyName}
        </span>
        <span className="font-mono text-mono-sm tabular-nums">
          Page {pageNumber} of {totalPages}
        </span>
      </footer>
    </article>
  );
};

const PrintablePhotoSheetPage: React.FC<{
  invoice: Invoice;
  sheet: PhotoSheetEntry;
  pageNumber: number;
  totalPages: number;
  companyName: string;
}> = ({ invoice, sheet, pageNumber, totalPages, companyName }) => {
  return (
    <article className="a4-page print-paper relative bg-surface border border-outline-variant rounded-sm p-8 flex flex-col justify-between gap-4">
      {isDemoInvoiceRecord(invoice) && <DemoPageWatermarkOverlay />}
      <div className="flex flex-col gap-3 flex-1">
        <header className="flex items-start justify-between gap-4 border-b-2 border-primary pb-2.5">
          <div>
            <p className="font-headline text-headline-sm text-primary">{companyName}</p>
            <p className="font-title text-title-md text-on-surface">
              {sheet.title} · Photo Sheet ({sheet.sheetNo} of {sheet.sheetCount})
            </p>
          </div>
          <div className="text-right font-body text-body-sm text-on-surface-variant">
            <p>
              <span className="font-medium text-on-surface">Invoice Number:</span>{' '}
              <span className="font-mono text-mono-sm text-primary">{invoice.invoiceNo}</span>
            </p>
            <p>
              <span className="font-medium text-on-surface">Customer:</span> {invoice.customerName}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 flex-1">
          {sheet.photos.map((photo) => (
            <div
              key={photo.id}
              className="border border-outline rounded-md overflow-hidden bg-surface flex flex-col justify-between print-avoid-break"
            >
              <div className="bg-surface-container px-3.5 py-1.5 border-b border-outline-variant flex items-center justify-between">
                <span className="font-label text-label-sm text-primary uppercase tracking-wider">
                  Photo {photo.globalIndex}
                </span>
                <span className="text-[11px] text-on-surface-variant truncate max-w-[360px]">
                  {photo.name}
                </span>
              </div>
              <div className="p-3 bg-white flex items-center justify-center">
                <img
                  src={photo.dataUrl}
                  alt={photo.name || `Photo ${photo.globalIndex}`}
                  className={`${sheet.photos.length === 1 ? 'h-[480px]' : 'h-[310px]'} w-full object-contain`}
                />
              </div>
              <div className="px-3.5 py-2.5 border-t border-outline-variant bg-surface-container-low text-[12.5px] text-on-surface">
                <strong>Note:</strong> {photo.note?.trim() || 'No production note added'}
              </div>
            </div>
          ))}
        </div>
      </div>

      <footer className="border-t border-outline-variant pt-2.5 flex items-center justify-between text-body-sm text-on-surface-variant">
        <span className="font-mono text-mono-sm tabular-nums">
          Invoice: {invoice.invoiceNo} · {companyName}
        </span>
        <span className="font-mono text-mono-sm tabular-nums">
          Page {pageNumber} of {totalPages}
        </span>
      </footer>
    </article>
  );
};

interface Thermal80mmProps {
  invoice: Invoice;
  payment?: PaymentRecord;
}

export const Thermal80mmReceipt: React.FC<Thermal80mmProps> = ({ invoice, payment }) => {
  const { showrooms, settings } = useApp();
  const sr = showrooms.find((s) => s.code === invoice.showroomCode) || showrooms[0];
  const totals = computeInvoiceTotals(invoice);
  const activePayment = payment || invoice.payments[0];
  const isDemo = isDemoInvoiceRecord(invoice);

  return (
    <article className="thermal-strip print-paper relative overflow-hidden w-full max-w-[304px] mx-auto bg-surface border border-outline-variant px-4 py-5 flex flex-col gap-3">
      {isDemo && <DemoPageWatermarkOverlay compact />}
      {/* Store Header */}
      <header className="text-center flex flex-col items-center gap-0.5 border-b border-dashed border-outline pb-3">
        <p className="font-headline text-title-md text-primary tracking-tight">
          {settings.companyName}
        </p>
        <p className="font-body text-body-sm text-on-surface-variant mt-1">
          {sr.name} ({sr.code})
        </p>
        <p className="font-body text-body-sm text-on-surface-variant">{sr.address}</p>
        <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
          Tel: {sr.phone}
        </p>
      </header>

      {/* Receipt Title & Meta */}
      <section className="flex flex-col gap-1 border-b border-dashed border-outline pb-3">
        <p className="text-center font-label text-label-md text-primary uppercase tracking-wider">
          80mm Payment Receipt
        </p>
        <p className="text-center font-body text-[11px] text-on-surface-variant mb-1">
          Payment Transaction Voucher (Full specs on A4 Invoice)
        </p>
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Receipt No:</span>
          <span className="font-mono text-mono-sm text-on-surface tabular-nums">
            {activePayment?.receiptNo || `RCP-${sr.code}-PREVIEW`}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Invoice No:</span>
          <span className="font-mono text-mono-sm text-primary tabular-nums">
            {invoice.invoiceNo}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Payment Date:</span>
          <span className="font-mono text-mono-sm text-on-surface tabular-nums">
            {activePayment?.date || formatShortDate(invoice.invoiceDate)}
          </span>
        </div>
        {activePayment?.stage && (
          <div className="flex justify-between font-body text-body-sm">
            <span className="text-on-surface-variant">Payment Type:</span>
            <span className="text-on-surface font-medium">{activePayment.stage}</span>
          </div>
        )}
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Staff:</span>
          <span className="text-on-surface">{activePayment?.recordedBy || invoice.staffName}</span>
        </div>
      </section>

      {/* Customer */}
      <section className="flex flex-col gap-0.5 border-b border-dashed border-outline pb-3">
        <span className="font-label text-label-sm text-on-surface-variant uppercase">Customer</span>
        <p className="font-label text-label-md text-on-surface">{invoice.customerName}</p>
        <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
          {invoice.customerPhone}
        </p>
      </section>

      {/* Line Items */}
      <section className="flex flex-col gap-2 border-b border-dashed border-outline pb-3">
        <div className="flex justify-between font-label text-label-sm text-on-surface-variant uppercase">
          <span>Item</span>
          <span>BDT</span>
        </div>
        {invoice.forms.map((form, i) => {
          const qty = Math.max(1, Number(form.quantity) || 1);
          const lineTotal = (Number(form.unitPrice) || 0) * qty;
          return (
            <div key={form.id} className="flex justify-between items-start gap-2">
              <div>
                <p className="font-body text-body-sm text-on-surface">
                  {qty}x {form.productTitle?.trim() || form.productName} (Form #{i + 1})
                </p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {form.formType === 'bed'
                    ? `${form.length} × ${form.width} · ${form.fabricBody}`
                    : `${form.sofaDetails.size} · ${form.fabricBody}`}
                </p>
              </div>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums shrink-0">
                {formatNumber(lineTotal)}
              </span>
            </div>
          );
        })}
        {(invoice.otherItems || []).map((item) => {
          const qty = Math.max(1, Number(item.quantity) || 1);
          const lineTotal = (Number(item.unitPrice) || 0) * qty;
          const referredByName = formatOtherItemStaffReference(item);
          return (
            <div key={item.id} className="flex justify-between items-start gap-2">
              <div>
                <p className="font-body text-body-sm text-on-surface">
                  {qty}x {item.productName} ({item.category})
                </p>
                {item.description?.trim() && (
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {item.description.trim()}
                  </p>
                )}
                {referredByName && (
                  <p className="font-body text-body-sm text-secondary">
                    Ref: {referredByName}
                  </p>
                )}
              </div>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums shrink-0">
                {formatNumber(lineTotal)}
              </span>
            </div>
          );
        })}
      </section>

      {/* Totals & Payment */}
      <section className="flex flex-col gap-1 border-b border-dashed border-outline pb-3">
        <div className="flex justify-between font-body text-body-sm text-on-surface-variant">
          <span>Subtotal</span>
          <span className="font-mono text-mono-sm text-on-surface tabular-nums">
            {formatNumber(totals.subtotal)}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm text-on-surface-variant">
          <span>Delivery Fee</span>
          <span className="font-mono text-mono-sm text-on-surface tabular-nums">
            {formatNumber(invoice.deliveryFee)}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm text-on-surface-variant">
          <span>VAT ({invoice.vatRate}%)</span>
          <span className="font-mono text-mono-sm text-on-surface tabular-nums">
            {formatNumber(totals.vatAmount)}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm text-on-surface-variant">
          <span>Discount</span>
          <span className="font-mono text-mono-sm text-secondary tabular-nums">
            - {formatNumber(invoice.discount)}
          </span>
        </div>

        <div className="flex justify-between items-center border-t border-outline-variant pt-1.5 mt-1">
          <span className="font-label text-label-md text-primary">GRAND TOTAL</span>
          <span className="font-mono text-mono-md text-primary font-semibold tabular-nums">
            {formatNumber(totals.grandTotal)}
          </span>
        </div>

        <div className="flex justify-between font-body text-body-sm pt-1">
          <span className="text-on-surface-variant">Payment Method:</span>
          <span className="text-on-surface">{activePayment?.method || 'No payment recorded yet'}</span>
        </div>
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Payment Amount:</span>
          <span className="font-mono text-mono-sm text-success tabular-nums">
            {formatNumber(activePayment ? activePayment.amount : 0)}
          </span>
        </div>
        <div className="flex justify-between font-body text-body-sm">
          <span className="text-on-surface-variant">Total Paid:</span>
          <span className="font-mono text-mono-sm text-success tabular-nums">
            {formatNumber(totals.paidAmount)}
          </span>
        </div>
        <div className="flex justify-between items-center bg-surface-container-low border border-outline-variant rounded px-2 py-1 mt-1">
          <span className="font-label text-label-md text-on-surface">DUE BALANCE</span>
          <span
            className={`font-mono text-mono-md font-semibold tabular-nums ${
              totals.dueAmount <= 0 ? 'text-success' : 'text-warning'
            }`}
          >
            {formatNumber(totals.dueAmount)}
          </span>
        </div>
      </section>

      {/* Footer & Barcode */}
      <footer className="text-center flex flex-col items-center gap-1.5 pt-1">
        <p className="font-body text-body-sm text-on-surface">
          Expected Delivery:{' '}
          <span className="font-mono text-mono-sm tabular-nums">
            {formatShortDate(invoice.expectedDeliveryDate)}
          </span>
        </p>
        <p className="font-body text-body-sm text-on-surface-variant">
          Thank you for your order!
        </p>
        <svg
          viewBox="0 0 180 28"
          className="w-40 h-7 text-on-surface mt-1"
          fill="currentColor"
          aria-label={`Invoice barcode ${invoice.invoiceNo}`}
        >
          <rect x="4" y="0" width="2" height="24" />
          <rect x="9" y="0" width="4" height="24" />
          <rect x="16" y="0" width="1" height="24" />
          <rect x="20" y="0" width="3" height="24" />
          <rect x="26" y="0" width="2" height="24" />
          <rect x="32" y="0" width="5" height="24" />
          <rect x="40" y="0" width="2" height="24" />
          <rect x="45" y="0" width="1" height="24" />
          <rect x="49" y="0" width="4" height="24" />
          <rect x="56" y="0" width="2" height="24" />
          <rect x="61" y="0" width="3" height="24" />
          <rect x="67" y="0" width="1" height="24" />
          <rect x="71" y="0" width="4" height="24" />
          <rect x="78" y="0" width="2" height="24" />
          <rect x="83" y="0" width="2" height="24" />
          <rect x="88" y="0" width="5" height="24" />
          <rect x="96" y="0" width="1" height="24" />
          <rect x="100" y="0" width="3" height="24" />
          <rect x="106" y="0" width="2" height="24" />
          <rect x="111" y="0" width="4" height="24" />
          <rect x="118" y="0" width="1" height="24" />
          <rect x="122" y="0" width="3" height="24" />
          <rect x="128" y="0" width="2" height="24" />
          <rect x="133" y="0" width="4" height="24" />
          <rect x="140" y="0" width="2" height="24" />
          <rect x="145" y="0" width="1" height="24" />
          <rect x="149" y="0" width="3" height="24" />
          <rect x="155" y="0" width="2" height="24" />
          <rect x="160" y="0" width="4" height="24" />
          <rect x="167" y="0" width="2" height="24" />
          <rect x="172" y="0" width="3" height="24" />
        </svg>
        <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
          {invoice.invoiceNo} · Customer Copy
        </p>
      </footer>
    </article>
  );
};

import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Ruler,
  ShieldAlert,
  Store,
  Truck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useMyInvoicesOnly } from '../utils/useMyInvoicesOnly';
import { getLocalTodayIso } from '../data/seedData';
import { buildNoticeText, formatDeliveryTime, formatNoticeDateHeading, formatNoticePaymentSummary } from '../utils/dailyNotices';
import { DeliveryStatusPill, ProductionStatusPill } from './ProductionTracker';
import { Button, CodeChip, Field, Modal, SelectField, inputCls, textareaCls } from './ui';

const NOTICE_LABEL: Record<string, string> = {
  'cf-late': '‼️ Overdue',
  'cf-wait': '⏳ Waiting for factory',
  'cf-ready': '🚚 Ready for delivery',
  'cf-done': '✅ Delivered',
};

const noticeTone = (x: { deliveryStatus: string; productionStatus: string }) =>
  x.deliveryStatus === 'Delivered' ? 'cf-done'
    : x.deliveryStatus === 'Overdue' ? 'cf-late'
    : x.productionStatus !== 'Completed' ? 'cf-wait'
    : 'cf-ready';

export const DailyNoticesPanel: React.FC = () => {
  const {
    role,
    showrooms,
    activeShowroom,
    dailyNotices,
    dailyNoticesDate,
    dailyNoticesLoading,
    loadDailyNotices,
    createMeasurementRequest,
    updateMeasurementStatus,
    openInvoiceDetail,
    openWarrantyClaim,
    isDemoMode,
    showToast,
  } = useApp();
  const mine = useMyInvoicesOnly();

  const [msrOpen, setMsrOpen] = useState(false);
  const [msrShowroomId, setMsrShowroomId] = useState(activeShowroom.id || '');
  const [msrCustomerName, setMsrCustomerName] = useState('');
  const [msrCustomerPhone, setMsrCustomerPhone] = useState('');
  const [msrAddress, setMsrAddress] = useState('');
  const [msrDate, setMsrDate] = useState(() => dailyNoticesDate || getLocalTodayIso());
  const [msrTime, setMsrTime] = useState('');
  const [msrProduct, setMsrProduct] = useState('');
  const [msrNotes, setMsrNotes] = useState('');
  const [savingMsr, setSavingMsr] = useState(false);

  const todayIso = getLocalTodayIso();
  const dateHeading = formatNoticeDateHeading(dailyNotices?.date || dailyNoticesDate);

  const handleOpenMsrModal = () => {
    setMsrShowroomId(activeShowroom.id || showrooms[0]?.id || '');
    setMsrCustomerName('');
    setMsrCustomerPhone('');
    setMsrAddress('');
    setMsrDate(dailyNoticesDate || todayIso);
    setMsrTime('');
    setMsrProduct('');
    setMsrNotes('');
    setMsrOpen(true);
  };

  const handleCreateMsr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMsr) return;
    setSavingMsr(true);
    try {
      const ok = await createMeasurementRequest({
        showroomId: role === 'admin' ? msrShowroomId : activeShowroom.id,
        customerName: msrCustomerName,
        customerPhone: msrCustomerPhone,
        address: msrAddress,
        preferredDate: msrDate,
        preferredTime: msrTime,
        productSummary: msrProduct,
        notes: msrNotes,
      });
      if (ok) setMsrOpen(false);
    } finally {
      setSavingMsr(false);
    }
  };

  const branches = dailyNotices?.branches || [];
  const totalDeliveries = branches.reduce((acc, b) => acc + b.deliveries.length, 0);
  const measurements = dailyNotices?.measurementRequests || [];
  const complaints = dailyNotices?.customerComplaints || [];

  return (
    <section
      aria-label="Daily Notices and Operations Updates"
      className="saas-card overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-outline-variant flex flex-wrap items-center justify-between gap-3 bg-surface-container-low/50">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
            <ClipboardList className="w-4.5 h-4.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-on-surface">
                Daily Notices / Operations Updates
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[11px] font-semibold">
                {isDemoMode || mine ? `${activeShowroom.code} Branch Only` : 'All Showrooms'}
              </span>
            </div>
            <p className="text-[12.5px] font-medium text-primary mt-0.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Date: {dateHeading}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Select notice date"
            value={dailyNoticesDate}
            onChange={(e) => void loadDailyNotices(e.target.value)}
            className={`${inputCls} !h-9 !w-[155px] !px-2.5 font-mono !text-[12.5px]`}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={!dailyNotices || dailyNoticesLoading}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(buildNoticeText(dailyNotices!));
                showToast('Notice copied. Paste it into WhatsApp.');
              } catch {
                showToast('Could not copy. Please allow clipboard access.');
              }
            }}
          >
            Copy message
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={RefreshCw}
            onClick={() => void loadDailyNotices(dailyNoticesDate)}
            disabled={dailyNoticesLoading}
          >
            Refresh
          </Button>
          {!isDemoMode && (
            <Button size="sm" variant="soft" icon={Plus} onClick={handleOpenMsrModal}>
              Measurement Request
            </Button>
          )}
        </div>
      </div>

      <div className="p-5 flex flex-col gap-5">
        {/* 1. Delivery Schedule grouped by Branch */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-semibold text-on-surface flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              Delivery Schedule ({totalDeliveries})
            </h3>
          </div>

          {branches.length === 0 || totalDeliveries === 0 ? (
            <div className="rounded-xl border border-dashed border-outline bg-surface-container-low/60 px-4 py-5 text-[13px] text-on-surface-variant">
              No scheduled deliveries found for {dateHeading}
              {' across showrooms.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {branches
                .filter((b) => b.deliveries.length > 0)
                .map((branch) => (
                  <div
                    key={branch.showroomId}
                    className="rounded-xl border border-outline-variant bg-surface-container-low/40 overflow-hidden flex flex-col"
                  >
                    <div className="px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                        <Store className="w-3.5 h-3.5 text-primary" />
                        {branch.showroomName}
                      </span>
                      <CodeChip>{branch.showroomCode}</CodeChip>
                    </div>

                    <ol className="divide-y divide-outline-variant">
                      {branch.deliveries.map((item, idx) => {
                        const urgent =
                          item.deliveryStatus === 'Overdue' || Boolean(item.deliveryInstructions.trim());
                        const payText = formatNoticePaymentSummary({
                          paymentNote: item.paymentNote,
                          paymentStatus: item.paymentStatus,
                          dueAmount: item.dueAmount,
                        });
                        const extraNotes = [item.deliveryInstructions, item.deliveryNotes, item.customerRequests]
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <li
                            key={item.invoiceId}
                            className={`cf-notice m-2 rounded-xl border-2 p-3.5 flex flex-col gap-2 text-[12.5px] ${noticeTone(item)}`}
                            data-urgent={urgent || undefined}
                          >
                            <span className="cf-tag self-start">{NOTICE_LABEL[noticeTone(item)]}</span>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-[12px] font-semibold text-on-surface-variant">
                                  {idx + 1}.
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openInvoiceDetail(item.invoiceId)}
                                  className="font-mono text-[13px] font-semibold text-primary hover:underline"
                                >
                                  Invoice: {item.invoiceNo}
                                </button>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <ProductionStatusPill status={item.productionStatus} />
                                <DeliveryStatusPill status={item.deliveryStatus} />
                              </div>
                            </div>

                            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-on-surface-variant pl-4">
                              <li>
                                <strong className="text-on-surface">Delivery time:</strong> {formatDeliveryTime(item.deliveryTime)}
                              </li>
                              <li>
                                <strong className="text-on-surface">Customer:</strong> {item.customerName}
                              </li>
                              <li className="flex items-center gap-1">
                                <Phone className="w-3 h-3 text-subtle shrink-0" />
                                <strong className="text-on-surface">Mobile:</strong>{' '}
                                <span className="font-mono">{item.customerPhone}</span>
                              </li>
                              <li className="flex items-start gap-1">
                                <MapPin className="w-3 h-3 text-subtle shrink-0 mt-0.5" />
                                <span>
                                  <strong className="text-on-surface">Address:</strong> {item.customerAddress || '—'}
                                </span>
                              </li>
                            </ul>

                            <div className="pl-4 text-[12px] space-y-1">
                              <p className="text-on-surface">
                                <strong>{item.dueAmount <= 0 ? 'Payment status:' : 'Payment note:'}</strong>{' '}
                                <span className="text-on-surface-variant">{payText}</span>
                              </p>
                              {extraNotes && (
                                <p className="inline-flex items-start gap-1.5 rounded-lg bg-warning-container/60 border border-warning-border/60 px-2.5 py-1 text-on-warning-container">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>
                                    <strong>Important instructions:</strong> {extraNotes}
                                  </span>
                                </p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* 2. Measurement Requests & 3. Customer Complaints */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <div className="rounded-xl border border-outline-variant bg-surface-container-low/40 p-4 flex flex-col gap-2.5">
            <h3 className="text-[13.5px] font-semibold text-on-surface flex items-center gap-2">
              <Ruler className="w-4 h-4 text-primary" />
              Measurement Requests ({measurements.length})
            </h3>
            {measurements.length === 0 ? (
              <p className="text-[12.5px] text-on-surface-variant">No pending measurement requests.</p>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {measurements.map((mr) => (
                  <li key={mr.id} className="cf-notice cf-measure my-2 rounded-xl border-2 p-3 flex flex-wrap items-start justify-between gap-2 text-[12.5px]">
                    <div className="min-w-0">
                      <p className="font-semibold text-on-surface">
                        <span className="font-mono text-primary mr-1.5">{mr.requestCode}</span>
                        {mr.customerName} ({mr.customerPhone})
                      </p>
                      <p className="text-on-surface-variant">
                        {mr.showroomName} · {mr.preferredDate}
                        {mr.preferredTime ? ` at ${mr.preferredTime}` : ''} · {mr.address}
                      </p>
                      {(mr.productSummary || mr.notes) && (
                        <p className="text-tertiary mt-0.5">
                          {[mr.productSummary, mr.notes].filter(Boolean).join(' — ')}
                        </p>
                      )}
                    </div>
                    {!isDemoMode && (
                      <Button
                        size="sm"
                        variant="soft"
                        icon={CheckCircle2}
                        onClick={() => void updateMeasurementStatus(mr.id, 'Completed')}
                      >
                        Done
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-outline-variant bg-surface-container-low/40 p-4 flex flex-col gap-2.5">
            <h3 className="text-[13.5px] font-semibold text-on-surface flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-warning" />
              Customer Complaints ({complaints.length})
            </h3>
            {complaints.length === 0 ? (
              <p className="text-[12.5px] text-on-surface-variant">No pending customer complaints.</p>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {complaints.map((c) => (
                  <li key={c.complaintId} className="cf-notice cf-complaint my-2 rounded-xl border-2 p-3 flex flex-wrap items-start justify-between gap-2 text-[12.5px]">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openWarrantyClaim(c.complaintCode)}
                        className="font-semibold text-primary hover:underline text-left"
                      >
                        {c.complaintCode} · {c.productName}
                      </button>
                      <p className="text-on-surface-variant">
                        {c.showroomCode} · {c.customerName} ({c.customerPhone}) · Invoice {c.invoiceNo}
                      </p>
                      <p className="text-tertiary mt-0.5 line-clamp-2">{c.problemDesc}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-semibold shrink-0">
                      {c.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {msrOpen && (
        <Modal
          size="md"
          icon={Ruler}
          title="Log Measurement Request"
          description="Added immediately to branch Daily Operations Notices"
          onClose={() => setMsrOpen(false)}
          footer={
            <>
              <Button onClick={() => setMsrOpen(false)}>Cancel</Button>
              <Button type="submit" form="create-msr-form" variant="primary" disabled={savingMsr}>
                {savingMsr ? 'Saving...' : 'Save Request'}
              </Button>
            </>
          }
        >
          <form id="create-msr-form" onSubmit={handleCreateMsr} className="flex flex-col gap-3">
            {role === 'admin' && (
              <Field label="Branch / Showroom" required>
                <SelectField value={msrShowroomId} onChange={(e) => setMsrShowroomId(e.target.value)}>
                  {showrooms
                    .filter((s) => s.status === 'Active')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                </SelectField>
              </Field>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Customer Name" required>
                <input
                  type="text"
                  required
                  value={msrCustomerName}
                  onChange={(e) => setMsrCustomerName(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Mobile Number">
                <input
                  type="text"
                  value={msrCustomerPhone}
                  onChange={(e) => setMsrCustomerPhone(e.target.value)}
                  placeholder="017..."
                  className={inputCls}
                />
              </Field>
            </div>
            <Field label="Visit Address" required>
              <input
                type="text"
                required
                value={msrAddress}
                onChange={(e) => setMsrAddress(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Preferred Date" required>
                <input
                  type="date"
                  required
                  value={msrDate}
                  onChange={(e) => setMsrDate(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Preferred Time">
                <input
                  type="text"
                  value={msrTime}
                  onChange={(e) => setMsrTime(e.target.value)}
                  placeholder="e.g. 3:00 PM"
                  className={inputCls}
                />
              </Field>
            </div>
            <Field label="Furniture / Measurement Scope">
              <input
                type="text"
                value={msrProduct}
                onChange={(e) => setMsrProduct(e.target.value)}
                placeholder="e.g. L-Shape Sofa wall measurement"
                className={inputCls}
              />
            </Field>
            <Field label="Instructions / Notes">
              <textarea
                rows={2}
                value={msrNotes}
                onChange={(e) => setMsrNotes(e.target.value)}
                className={textareaCls}
              />
            </Field>
          </form>
        </Modal>
      )}
    </section>
  );
};

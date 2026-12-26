import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, Pencil, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatBDT } from '../data/seedData';
import { PaymentRecord, PaymentStage } from '../types';
import { isPaymentEditable, validateEditedPaymentAmount } from '../utils/paymentEdit';
import { Button, Field, SelectField, StatusBadge, inputCls } from './ui';
import { NumberInput } from './NumberInput';

const DEFAULT_METHODS = ['Cash', 'bKash', 'Nagad', 'Bank Transfer', 'Card', 'Cheque'];
const PAYMENT_STAGES: PaymentStage[] = ['Advance', 'Partial', 'Additional', 'Final Settlement'];

interface EditablePaymentRowProps {
  invoiceId: string;
  payment: PaymentRecord;
  allPayments: PaymentRecord[];
  grandTotal: number;
  canEdit: boolean;
  compact?: boolean;
  extraActions?: React.ReactNode;
}

export const EditablePaymentRow: React.FC<EditablePaymentRowProps> = ({
  invoiceId,
  payment,
  allPayments,
  grandTotal,
  canEdit,
  compact = false,
  extraActions,
}) => {
  const { editInvoicePayment } = useApp();
  const [isEditing, setIsEditing] = useState(false);
  const [amount, setAmount] = useState<number>(payment.amount);
  const [method, setMethod] = useState<string>(payment.method || 'Cash');
  const [stage, setStage] = useState<PaymentStage>(payment.stage || 'Advance');
  const [note, setNote] = useState<string>(payment.note || '');
  const [reason, setReason] = useState<string>('Corrected recorded payment amount');
  const [saving, setSaving] = useState(false);

  const editable = canEdit && isPaymentEditable(payment);
  const isReversal = payment.amount < 0 || payment.receiptNo.startsWith('REV-');

  const methodOptions = useMemo(() => {
    const trimmed = (method || '').trim();
    if (trimmed && !DEFAULT_METHODS.includes(trimmed)) {
      return [trimmed, ...DEFAULT_METHODS];
    }
    return DEFAULT_METHODS;
  }, [method]);

  const validation = useMemo(
    () =>
      validateEditedPaymentAmount({
        payments: allPayments,
        targetPaymentId: payment.id,
        newAmount: amount,
        grandTotal,
        method,
        reason,
      }),
    [allPayments, payment.id, amount, grandTotal, method, reason]
  );

  const openEditor = () => {
    setAmount(payment.amount);
    setMethod(payment.method || 'Cash');
    setStage(payment.stage || 'Advance');
    setNote(payment.note || '');
    setReason('Corrected recorded payment amount');
    setIsEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validation.valid || saving) return;
    setSaving(true);
    try {
      const ok = await editInvoicePayment(
        invoiceId,
        payment.id,
        {
          amount: validation.roundedAmount,
          method: method.trim(),
          stage,
          note: note.trim(),
        },
        reason.trim()
      );
      if (ok) {
        setIsEditing(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`${compact ? 'p-3' : 'p-3.5'} transition-colors ${
        isEditing ? 'bg-surface-container-low/80' : 'hover:bg-surface-container-low'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[12.5px] font-semibold text-on-surface">
              {payment.receiptNo}
            </span>
            <StatusBadge tone={isReversal ? 'error' : 'info'} dot={false}>
              {isReversal ? 'Reversal' : payment.stage || 'Payment'}
            </StatusBadge>
            <span className="text-[12px] font-medium text-tertiary">{payment.method}</span>
          </div>
          <p className="text-[12px] text-on-surface-variant mt-0.5">
            {payment.date} · {payment.recordedBy}
          </p>
          {payment.note && <p className="text-[12px] text-on-surface-variant mt-0.5">{payment.note}</p>}
        </div>

        <div className="text-right shrink-0 flex flex-col items-end gap-1">
          <span
            className={`font-mono ${compact ? 'text-[13px]' : 'text-[14px]'} font-semibold tabular-nums ${
              isReversal ? 'text-error' : 'text-success'
            }`}
          >
            {formatBDT(payment.amount)}
          </span>
          {editable && !isEditing && (
            <button
              type="button"
              onClick={openEditor}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold text-primary bg-primary-container/60 hover:bg-primary-container border border-primary-border/60 transition-colors"
            >
              <Pencil className="w-3 h-3" />
              Edit amount
            </button>
          )}
          {extraActions}
        </div>
      </div>

      {isEditing && (
        <form
          onSubmit={handleSave}
          className="mt-3 pt-3 border-t border-outline-variant flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-variant">
            <span>
              Original: <strong className="font-mono text-on-surface">{formatBDT(payment.amount)}</strong>
            </span>
            <span className="font-mono tabular-nums">
              New paid: <strong className="text-on-surface">{formatBDT(validation.resultingTotalPaid)}</strong> · Due:{' '}
              <strong className="text-primary">{formatBDT(validation.resultingDue)}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Field label="Amount (BDT)" required>
              <NumberInput
                value={amount}
                onChange={(e) =>
                  setAmount(e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0))
                }
                min={1}
                step={1}
                className={`${inputCls} font-mono font-semibold tabular-nums`}
              />
            </Field>
            <Field label="Payment Method" required>
              <SelectField value={method} onChange={(e) => setMethod(e.target.value)}>
                {methodOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Field label="Payment Stage">
              <SelectField
                value={stage}
                onChange={(e) => setStage(e.target.value as PaymentStage)}
              >
                {PAYMENT_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Payment Note">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note or ref..."
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Reason for Correction" required>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Partial advance was 38,000 instead of 40,000"
              className={inputCls}
            />
          </Field>

          {!validation.valid && validation.error && (
            <div className="flex items-start gap-2 rounded-lg border border-error-border bg-error-container/50 px-3 py-2 text-[12px] text-error">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validation.error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={X}
              onClick={() => setIsEditing(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              icon={Check}
              disabled={!validation.valid || saving}
            >
              {saving ? 'Saving...' : 'Save payment'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};

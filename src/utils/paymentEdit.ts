import type { PaymentRecord } from '../types';

export interface ValidateEditedPaymentInput {
  payments: Pick<PaymentRecord, 'id' | 'amount' | 'receiptNo'>[];
  targetPaymentId: string;
  newAmount: number;
  grandTotal: number;
  method: string;
  reason: string;
}

export interface ValidateEditedPaymentResult {
  valid: boolean;
  error?: string;
  roundedAmount: number;
  otherPaidTotal: number;
  resultingTotalPaid: number;
  resultingDue: number;
}

export const WHOLE_TAKA_MESSAGE = 'Enter a whole taka amount, without paisa.';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Check whether an existing payment record on an invoice can be edited directly.
 * Negative/reversal entries and zero/negative payments cannot be edited.
 */
export function isPaymentEditable(payment: Pick<PaymentRecord, 'amount' | 'receiptNo'>): boolean {
  if (!Number.isFinite(payment.amount) || payment.amount <= 0) return false;
  if (typeof payment.receiptNo === 'string' && payment.receiptNo.startsWith('REV-')) return false;
  return true;
}

/**
 * Validate editing a recorded payment amount on a finalized invoice without
 * pushing net paid below zero or above the invoice grand total.
 */
export function validateEditedPaymentAmount(
  input: ValidateEditedPaymentInput
): ValidateEditedPaymentResult {
  const target = input.payments.find((p) => p.id === input.targetPaymentId);
  const otherPaidTotal = roundMoney(
    input.payments
      .filter((p) => p.id !== input.targetPaymentId)
      .reduce((sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0), 0)
  );

  const roundedAmount = roundMoney(input.newAmount);
  const grandTotal = Math.max(0, roundMoney(input.grandTotal));

  if (!target) {
    return {
      valid: false,
      error: 'Selected payment record could not be found.',
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: otherPaidTotal,
      resultingDue: Math.max(0, roundMoney(grandTotal - otherPaidTotal)),
    };
  }

  if (!isPaymentEditable(target)) {
    return {
      valid: false,
      error: 'Reversal entries cannot be edited.',
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: roundMoney(otherPaidTotal + target.amount),
      resultingDue: Math.max(0, roundMoney(grandTotal - (otherPaidTotal + target.amount))),
    };
  }

  if (!Number.isFinite(input.newAmount) || roundedAmount <= 0) {
    return {
      valid: false,
      error: 'Payment amount must be greater than zero.',
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: otherPaidTotal,
      resultingDue: Math.max(0, roundMoney(grandTotal - otherPaidTotal)),
    };
  }

  if (!Number.isInteger(input.newAmount)) {
    return {
      valid: false,
      error: WHOLE_TAKA_MESSAGE,
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: roundMoney(otherPaidTotal + target.amount),
      resultingDue: Math.max(0, roundMoney(grandTotal - (otherPaidTotal + target.amount))),
    };
  }

  if (!input.method.trim()) {
    return {
      valid: false,
      error: 'Payment method is required.',
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: roundMoney(otherPaidTotal + roundedAmount),
      resultingDue: Math.max(0, roundMoney(grandTotal - (otherPaidTotal + roundedAmount))),
    };
  }

  if (!input.reason.trim()) {
    return {
      valid: false,
      error: 'Please provide a brief reason for changing this payment.',
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid: roundMoney(otherPaidTotal + roundedAmount),
      resultingDue: Math.max(0, roundMoney(grandTotal - (otherPaidTotal + roundedAmount))),
    };
  }

  const resultingTotalPaid = roundMoney(otherPaidTotal + roundedAmount);
  if (resultingTotalPaid > grandTotal) {
    const maxAllowed = Math.max(0, roundMoney(grandTotal - otherPaidTotal));
    return {
      valid: false,
      error: `Updated total paid (BDT ${resultingTotalPaid.toLocaleString()}) exceeds invoice total (BDT ${grandTotal.toLocaleString()}). Maximum allowed for this entry is BDT ${maxAllowed.toLocaleString()}.`,
      roundedAmount,
      otherPaidTotal,
      resultingTotalPaid,
      resultingDue: 0,
    };
  }

  return {
    valid: true,
    roundedAmount,
    otherPaidTotal,
    resultingTotalPaid,
    resultingDue: Math.max(0, roundMoney(grandTotal - resultingTotalPaid)),
  };
}

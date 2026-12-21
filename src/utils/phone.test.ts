import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findDuplicateCustomersByPhone,
  matchesCustomerSearch,
  matchesPhoneQuery,
  normalizeBangladeshiPhone,
  validateBangladeshiPhone,
} from './phone';
import { computeInvoiceTotals, createDefaultBedForm, createDefaultSofaForm } from '../data/seedData';
import { Customer } from '../types';

test('normalizeBangladeshiPhone standardizes all valid BD mobile formats', () => {
  assert.equal(normalizeBangladeshiPhone('01761111111'), '01761111111');
  assert.equal(normalizeBangladeshiPhone('+8801761111111'), '01761111111');
  assert.equal(normalizeBangladeshiPhone('880 1761-111111'), '01761111111');
  assert.equal(normalizeBangladeshiPhone('1761111111'), '01761111111');
  assert.equal(normalizeBangladeshiPhone('88001761111111'), '01761111111');
  assert.equal(normalizeBangladeshiPhone('12345'), null);
  assert.equal(normalizeBangladeshiPhone('abc123'), null);
});

test('validateBangladeshiPhone returns helpful errors on invalid inputs', () => {
  assert.equal(validateBangladeshiPhone('').valid, false);
  assert.equal(validateBangladeshiPhone('01711').valid, false);
  assert.equal(validateBangladeshiPhone('+8801812345678').valid, true);
  assert.equal(validateBangladeshiPhone('+8801812345678').normalized, '01812345678');
});

test('matchesPhoneQuery and matchesCustomerSearch support cross-format lookup without false positives', () => {
  assert.equal(matchesPhoneQuery('+880 1711-223344', '01711223344'), true);
  assert.equal(matchesPhoneQuery('01711223344', '1711223344'), true);
  assert.equal(matchesPhoneQuery('01711223344', '8801711'), true);
  assert.equal(matchesPhoneQuery('01711223344', '01711223345'), false);

  assert.equal(
    matchesCustomerSearch('171122', {
      name: 'Nusrat Jahan',
      phone: '+8801711223344',
      extra: 'CFS-DHK-000148',
    }),
    true
  );
  assert.equal(
    matchesCustomerSearch('DHK-000148', {
      name: 'Nusrat Jahan',
      phone: '01711223344',
      extra: 'CFS-DHK-000148',
    }),
    true
  );
});

test('findDuplicateCustomersByPhone finds equivalent numbers across formats', () => {
  const customers: Customer[] = [
    {
      id: 'c1',
      name: 'Customer One',
      phone: '01711223344',
      normalizedPhone: '01711223344',
      address: 'Dhaka',
    },
    {
      id: 'c2',
      name: 'Customer Two',
      phone: '+880 1811-223344',
      address: 'Chattogram',
    },
  ];

  const dupes = findDuplicateCustomersByPhone(customers, '+8801711223344');
  assert.equal(dupes.length, 1);
  assert.equal(dupes[0].id, 'c1');

  const excluded = findDuplicateCustomersByPhone(customers, '+8801711223344', 'c1');
  assert.equal(excluded.length, 0);
});

test('computeInvoiceTotals calculates multi-form grand total, paid, and due correctly', () => {
  const bed = createDefaultBedForm({ unitPrice: 80000, quantity: 1 });
  const sofa = createDefaultSofaForm({ unitPrice: 60000, quantity: 2 });

  const totals = computeInvoiceTotals({
    forms: [bed, sofa], // 80,000 + 120,000 = 200,000 subtotal
    discount: 10000,
    deliveryFee: 2500,
    vatRate: 7.5, // 15,000 VAT
    payments: [
      {
        id: 'p1',
        receiptNo: 'REC-1',
        date: '2026-12-11',
        amount: 50000,
        method: 'Cash at Showroom',
        note: 'Advance',
        recordedBy: 'Staff',
      },
    ],
  });

  assert.equal(totals.subtotal, 200000);
  assert.equal(totals.vatAmount, 15000);
  assert.equal(totals.grandTotal, 207500);
  assert.equal(totals.paidAmount, 50000);
  assert.equal(totals.dueAmount, 157500);
  assert.equal(totals.paymentStatus, 'Partially Paid');
});

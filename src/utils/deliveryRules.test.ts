import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDeliveryChange } from './deliveryRules';
import { buildNotices, bucketForDays } from './notices';

test('note is required for every status', () => {
  assert.ok(validateDeliveryChange({ current: 'Pending', next: 'Scheduled', note: '  ', isAdmin: true }));
  assert.equal(validateDeliveryChange({ current: 'Pending', next: 'Scheduled', note: 'Frame started', isAdmin: false }), null);
});
test('delivered cannot go back, even for admin', () => {
  for (const next of ['Pending', 'Scheduled', 'Overdue'] as const) {
    assert.ok(validateDeliveryChange({ current: 'Delivered', next, note: 'try', isAdmin: true }));
  }
});
test('delivered date correction is admin only', () => {
  assert.ok(validateDeliveryChange({ current: 'Delivered', next: 'Delivered', note: 'fix date', isAdmin: false }));
  assert.equal(validateDeliveryChange({ current: 'Delivered', next: 'Delivered', note: 'fix date', isAdmin: true }), null);
});
test('buckets', () => {
  assert.equal(bucketForDays(-1), 'overdue');
  assert.equal(bucketForDays(0), 'today');
  assert.equal(bucketForDays(3), 'soon');
  assert.equal(bucketForDays(7), 'week');
  assert.equal(bucketForDays(8), 'later');
  assert.equal(bucketForDays(null), 'nodate');
});
test('buildNotices skips delivered, voided, drafts', () => {
  const base: any = { forms: [], otherItems: [], status: 'Finalized', deliveryStatus: 'Scheduled', customerName: 'A', customerPhone: '1', showroomCode: 'SR1' };
  const list = buildNotices(
    [
      { ...base, id: '1', invoiceNo: 'I1', expectedDeliveryDate: '2026-12-27', forms: [{ productName: 'Bed', deliveryStatus: 'Pending' }] },
      { ...base, id: '2', invoiceNo: 'I2', expectedDeliveryDate: '2026-12-28', deliveryStatus: 'Delivered', forms: [{ productName: 'Bed', deliveryStatus: 'Delivered' }] },
      { ...base, id: '3', invoiceNo: 'I3', expectedDeliveryDate: '2026-12-30', voided: true },
      { ...base, id: '4', invoiceNo: 'I4', expectedDeliveryDate: '2026-12-30', status: 'Draft' },
      { ...base, id: '5', invoiceNo: 'I5', expectedDeliveryDate: '2026-12-29', forms: [{ productName: 'Sofa', deliveryStatus: 'Scheduled' }] },
    ],
    '2026-12-28'
  );
  assert.deepEqual(list.map((n) => [n.invoiceNo, n.bucket]), [['I1', 'overdue'], ['I5', 'soon']]);
});

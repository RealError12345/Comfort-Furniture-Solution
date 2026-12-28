import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRODUCTION_STAGES,
  assertNonFinancialFactoryRecord,
  canDeliverInvoiceProducts,
  getDeliveryVisualMeta,
  getProductionVisualMeta,
} from './productionStatus.ts';

test('maps exact colour coding for all three production stages (Red / Yellow / Green)', () => {
  assert.deepEqual(PRODUCTION_STAGES, ['Not Started', 'In Progress', 'Completed']);
  assert.equal(getProductionVisualMeta('Not Started').tone, 'error');
  assert.equal(getProductionVisualMeta('In Progress').tone, 'warning');
  assert.equal(getProductionVisualMeta('Completed').tone, 'success');
  assert.equal(getProductionVisualMeta('Not Started').stageIndex, 0);
  assert.equal(getProductionVisualMeta('In Progress').stageIndex, 1);
  assert.equal(getProductionVisualMeta('Completed').stageIndex, 2);
});

test('separates delivery stages including Out for Delivery and Delivered', () => {
  assert.equal(getDeliveryVisualMeta('Pending').label, 'Pending');
  assert.equal(getDeliveryVisualMeta('Scheduled').label, 'Scheduled');
  assert.equal(getDeliveryVisualMeta('Out for Delivery').label, 'Out for Delivery');
  assert.equal(getDeliveryVisualMeta('Delivered').label, 'Delivered');
  assert.equal(getDeliveryVisualMeta('Overdue').tone, 'error');
});

test('blocks dispatch and delivery until Factory Manager marks production Completed', () => {
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'Not Started' }, 'staff', 'Delivered').allowed, false);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'In Progress' }, 'staff', 'Out for Delivery').allowed, false);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'In Progress' }, 'staff', 'Scheduled').allowed, true);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'Completed' }, 'staff', 'Delivered').allowed, true);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'Completed' }, 'staff', 'Out for Delivery').allowed, true);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'Not Started' }, 'admin', 'Delivered', 'Delivered').allowed, true);
  assert.equal(canDeliverInvoiceProducts({ productionStatus: 'Not Started', isDemo: true }, 'demo', 'Delivered').allowed, true);
});

test('assertNonFinancialFactoryRecord catches any accidentally leaked financial keys', () => {
  assert.equal(assertNonFinancialFactoryRecord({ invoiceNo: 'CFS-DHK-000001', customerName: 'Test' }), true);
  assert.equal(assertNonFinancialFactoryRecord({ invoiceNo: 'CFS-DHK-000001', discount: 500 }), false);
  assert.equal(assertNonFinancialFactoryRecord({ invoiceNo: 'CFS-DHK-000001', unitPrice: 12000 }), false);
});

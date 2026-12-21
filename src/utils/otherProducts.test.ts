import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOtherProductItemTotal,
  countInvoiceProductLines,
  createOtherProductItem,
  createOtherProductItemFromTemplate,
  formatInvoiceItemsSummary,
  formatOtherItemStaffReference,
  formatWarrantyLabel,
  getAuthorizedReferringStaff,
  getEffectiveWarrantyMonths,
  resolveStaffReferenceSelection,
  validateOtherItemsStaffReferences,
} from './otherProducts';
import { BedOrderForm, ProductTemplate, SofaOrderForm, StaffMember } from '../types';

const SAMPLE_STAFF: StaffMember[] = [
  {
    id: 'st-admin',
    name: 'Mahmudul Hasan',
    initials: 'MH',
    email: 'mahmudul@comfortfurniture.com.bd',
    appRole: 'admin',
    roleTitle: 'Central Admin',
    showroomCode: 'DHK',
    status: 'Active',
    invoicesCreated: 38,
    createdAt: '01 Jan 2026',
    lastActive: 'Today',
  },
  {
    id: 'st-arif',
    name: 'Arif Rahman',
    initials: 'AR',
    email: 'arif@comfortfurniture.com.bd',
    appRole: 'staff',
    roleTitle: 'Sales Executive',
    showroomCode: 'DHK',
    status: 'Active',
    invoicesCreated: 142,
    createdAt: '12 Feb 2026',
    lastActive: 'Today',
  },
  {
    id: 'st-nadia',
    name: 'Nadia Chowdhury',
    initials: 'NC',
    email: 'nadia@comfortfurniture.com.bd',
    appRole: 'staff',
    roleTitle: 'Senior Sales Advisor',
    showroomCode: 'DHK',
    status: 'Active',
    invoicesCreated: 98,
    createdAt: '04 Mar 2026',
    lastActive: 'Today',
  },
  {
    id: 'st-sadia',
    name: 'Sadia Afrin',
    initials: 'SA',
    email: 'sadia@comfortfurniture.com.bd',
    appRole: 'staff',
    roleTitle: 'Sales Executive',
    showroomCode: 'CTG',
    status: 'Active',
    invoicesCreated: 84,
    createdAt: '19 Apr 2026',
    lastActive: 'Today',
  },
  {
    id: 'st-kamrul',
    name: 'Kamrul Islam',
    initials: 'KI',
    email: 'kamrul@comfortfurniture.com.bd',
    appRole: 'staff',
    roleTitle: 'Sales Executive',
    showroomCode: 'DHK',
    status: 'Inactive',
    invoicesCreated: 29,
    createdAt: '10 Jun 2026',
    lastActive: 'Last month',
  },
];

test('createOtherProductItem builds direct invoice item with category, title, description, qty, unitPrice, and live total', () => {
  const dining = createOtherProductItem('Dining Table', {
    productName: '6-Seater Teak Marble Dining Table',
    description: '72" × 36" · Italian Quartz Top · 6 Upholstered Chairs',
    quantity: 2,
    unitPrice: 45000,
    warrantyMonths: 12,
  });

  assert.equal('formType' in dining, false);
  assert.equal(dining.category, 'Dining Table');
  assert.equal(dining.productName, '6-Seater Teak Marble Dining Table');
  assert.equal(computeOtherProductItemTotal(dining), 90000);
  assert.equal(getEffectiveWarrantyMonths(dining), 12);
  assert.equal(formatWarrantyLabel(0), 'No Warranty');
  assert.equal(formatWarrantyLabel(12), '1 Year (12 Months)');
  assert.equal(formatWarrantyLabel(222), '18 Years, 6 Months (222 Months)');
});

test('createOtherProductItemFromTemplate maps catalogue Other Product template without creating an SO form', () => {
  const tpl: ProductTemplate = {
    id: 'prod-other-1',
    category: 'other',
    otherCategory: 'Almirah',
    name: '3-Door Teak Mirror Almirah',
    productType: '3-Door Wardrobe',
    dimensions: '72" × 60" × 22"',
    material: 'Seasoned Chittagong Teak',
    defaultFabric: 'Natural Lacquer Polish',
    basePrice: 68000,
    warrantyMonths: 12,
  };

  const item = createOtherProductItemFromTemplate(tpl);
  assert.equal(item.category, 'Almirah');
  assert.equal(item.productName, '3-Door Teak Mirror Almirah');
  assert.match(item.description, /72" × 60" × 22"/);
  assert.equal(item.unitPrice, 68000);
  assert.equal(item.quantity, 1);
});

test('combined invoice counts Beds, Sofas, and direct Other Products accurately', () => {
  const bed = { formType: 'bed', quantity: 1 } as unknown as BedOrderForm;
  const sofa = { formType: 'sofa', quantity: 2 } as unknown as SofaOrderForm;
  const almirah = createOtherProductItem('Almirah', { quantity: 1, unitPrice: 55000 });
  const dressing = createOtherProductItem('Dressing Table', { quantity: 1, unitPrice: 32000 });

  const counts = countInvoiceProductLines({
    forms: [bed, sofa],
    otherItems: [almirah, dressing],
  });

  assert.deepEqual(counts, {
    beds: 1,
    sofas: 1,
    others: 2,
    totalLines: 4,
    totalUnits: 5,
  });
  assert.equal(
    formatInvoiceItemsSummary({ forms: [bed, sofa], otherItems: [almirah, dressing] }),
    '1 Bed · 1 Sofa · 2 Other Items'
  );
});

test('staff permission scopes referring staff strictly to active staff in active showroom', () => {
  const dhkStaff = getAuthorizedReferringStaff({
    staff: SAMPLE_STAFF,
    role: 'staff',
    activeShowroomCode: 'DHK',
  });
  assert.deepEqual(
    dhkStaff.map((s) => s.id),
    ['st-arif', 'st-nadia']
  );

  const adminStaff = getAuthorizedReferringStaff({
    staff: SAMPLE_STAFF,
    role: 'admin',
    activeShowroomCode: 'DHK',
    invoiceShowroomCode: 'CTG',
  });
  assert.equal(adminStaff.some((s) => s.id === 'st-kamrul'), false);
  assert.equal(adminStaff[0]?.id, 'st-sadia');
  assert.deepEqual(
    adminStaff.map((s) => s.id),
    ['st-sadia', 'st-arif', 'st-admin', 'st-nadia']
  );
});

test('multiple Other Furniture items store independent optional staff references and validate authorization', () => {
  const authorizedDhk = getAuthorizedReferringStaff({
    staff: SAMPLE_STAFF,
    role: 'staff',
    activeShowroomCode: 'DHK',
  });

  const item1 = createOtherProductItem('Dining Table', {
    ...resolveStaffReferenceSelection('st-arif', authorizedDhk),
  });
  const item2 = createOtherProductItem('Almirah', {
    ...resolveStaffReferenceSelection('st-nadia', authorizedDhk),
  });
  const item3Optional = createOtherProductItem('Dressing Table', {
    ...resolveStaffReferenceSelection('', authorizedDhk),
  });

  assert.equal(item1.referredByStaffId, 'st-arif');
  assert.equal(item1.referredByStaffName, 'Arif Rahman');
  assert.equal(item2.referredByStaffId, 'st-nadia');
  assert.equal(item2.referredByStaffName, 'Nadia Chowdhury');
  assert.equal(item3Optional.referredByStaffId, undefined);
  assert.equal(formatOtherItemStaffReference(item1), 'Arif Rahman');
  assert.equal(formatOtherItemStaffReference(item3Optional), null);

  assert.deepEqual(
    validateOtherItemsStaffReferences([item1, item2, item3Optional], undefined, authorizedDhk),
    { ok: true }
  );

  // Staff cannot select an unauthorized cross-showroom or inactive staff ID
  const unauthorizedNew = createOtherProductItem('Other Furniture', {
    referredByStaffId: 'st-sadia',
    referredByStaffName: 'Sadia Afrin',
  });
  const blocked = validateOtherItemsStaffReferences([unauthorizedNew], undefined, authorizedDhk);
  assert.equal(blocked.ok, false);

  // Preserved historical reference on an untouched existing item remains valid when editing other fields
  const preservedValid = validateOtherItemsStaffReferences(
    [{ ...unauthorizedNew, unitPrice: 40000 }],
    [unauthorizedNew],
    authorizedDhk
  );
  assert.deepEqual(preservedValid, { ok: true });
});

test('getEffectiveWarrantyMonths supports independent custom durations across Bed, Sofa, and Other Furniture', () => {
  const bedZero = { formType: 'bed', warrantyMonths: 0 } as unknown as BedOrderForm;
  const bed18y6m = { formType: 'bed', warrantyMonths: 222 } as unknown as BedOrderForm;
  const sofa15y = { formType: 'sofa', warrantyMonths: 180 } as unknown as SofaOrderForm;
  const other20y = createOtherProductItem('Almirah', { warrantyMonths: 240 });
  const bedLegacyMissing = { formType: 'bed' } as unknown as BedOrderForm;
  const otherLegacyMissing = createOtherProductItem('Other Furniture');

  assert.equal(getEffectiveWarrantyMonths(bedZero), 0);
  assert.equal(getEffectiveWarrantyMonths(bed18y6m), 222);
  assert.equal(getEffectiveWarrantyMonths(sofa15y), 180);
  assert.equal(getEffectiveWarrantyMonths(other20y), 240);
  assert.equal(getEffectiveWarrantyMonths(bedLegacyMissing), 24);
  assert.equal(getEffectiveWarrantyMonths(otherLegacyMissing), 0);
});


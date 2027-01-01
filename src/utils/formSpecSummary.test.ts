import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultBedForm, createDefaultSofaForm, INITIAL_SHOWROOMS } from '../data/seedData';
import { Invoice } from '../types';
import { buildDocument } from './documents/builders';
import { getBedSpecLines, getOtherItemSpecLines, getSofaSpecLines, hasOtherItemSoAttachments } from './formSpecSummary';
import { createOtherProductItem } from './otherProducts';
import { withPlannedAdvance } from '../components/documents/documentStore';

test('default Bed and Sofa SO forms start blank so staff fill them manually', () => {
  const bed = createDefaultBedForm();
  assert.equal(bed.productType, '');
  assert.equal(bed.productName, '');
  assert.equal(bed.bedSize, '');
  assert.equal(bed.length, '');
  assert.equal(bed.width, '');
  assert.equal(bed.legHeight, '');
  assert.equal(bed.legType, '');
  assert.equal(bed.bedheadMode, '');
  assert.equal(bed.slatMode, '');
  assert.equal(bed.bedStorage, '');
  assert.equal(bed.fabricBody, '');
  assert.equal(bed.customised, false);
  assert.equal(bed.readyStock, false);
  assert.equal(bed.signDate, '');
  assert.equal(bed.drawingDataUrl, undefined);

  const sofa = createDefaultSofaForm();
  assert.equal(sofa.productType, '');
  assert.equal(sofa.productName, '');
  assert.equal(sofa.divanSpec.position, '');
  assert.equal(sofa.divanSpec.seat, '');
  assert.equal(sofa.foamSpec.foamType, '');
  assert.equal(sofa.seaterRows.every((r) => r.size === ''), true);
  assert.equal(sofa.sofaTypes.every((t) => !t.checked && t.qty === ''), true);
  assert.equal(sofa.customised, false);
  assert.equal(sofa.readyStock, false);
  assert.equal(sofa.signDate, '');
  assert.equal(sofa.drawingDataUrl, undefined);
});

test('blank Bed and Sofa forms emit zero unnecessary spec lines in PDF summary', () => {
  const bed = createDefaultBedForm({ productName: 'Custom Bed' });
  assert.deepEqual(getBedSpecLines(bed), []);

  const sofa = createDefaultSofaForm({ productName: 'Custom Sofa' });
  assert.deepEqual(getSofaSpecLines(sofa), []);
});

test('Sofa spec summary and PDF document omit extra fields not on SO form (Filling, Piping, Zip, Seat Height, etc.)', () => {
  const sofa = createDefaultSofaForm({
    productType: 'Sofa / Couch',
    productName: 'Venetian L-Shape',
    unitPrice: 80000,
    customised: true,
    sofaTypes: [
      { key: 'lShape', label: 'L Shape', checked: true, qty: '1' },
      { key: 'iShape', label: 'I Shape', checked: false, qty: '' },
    ],
    sofaDetails: { size: '9 ft', width: '34 in', depth: 'SHOULD_NOT_SHOW', seat: 'SHOULD_NOT_SHOW', note: 'Corner trim' },
    divanSpec: { length: '6 ft', width: '', position: 'Right', corner: '', seat: 'Double', note: '' },
    seatHeight: 'SHOULD_NOT_SHOW',
    cushionSpec: {
      backPillow: { number: '4', size: '18x18', swing: 'Box stitch', filling: 'Polyfiber', piping: 'Self', zip: 'Hidden' },
      smallCushion: { number: '', size: '', swing: '', filling: 'Foam', piping: 'Cord', zip: 'Exposed' },
      extraCushion: { number: '', size: '', swing: '', filling: '', piping: '', zip: '' },
      note: 'Soft edges',
    },
    fabricBody: 'FB-201',
  });

  const specLines = getSofaSpecLines(sofa);
  const joined = specLines.join('\n');
  assert.ok(joined.includes('L Shape (Qty: 1)'));
  assert.ok(joined.includes('Back Pillow: No.: 4, Size: 18x18, Sewing: Box stitch'));
  assert.ok(joined.includes('Body: FB-201'));
  assert.equal(joined.includes('Polyfiber'), false);
  assert.equal(joined.includes('Self'), false);
  assert.equal(joined.includes('Hidden'), false);
  assert.equal(joined.includes('Small Cushion'), false);
  assert.equal(joined.includes('SHOULD_NOT_SHOW'), false);

  const invoice: Invoice = {
    id: 'inv-pdf-1',
    invoiceNo: 'CFS-DHK-000100',
    showroomCode: 'DHK',
    staffName: 'Sadia Rahman',
    createdBy: 'Sadia Rahman',
    invoiceDate: '2026-12-24',
    expectedDeliveryDate: '2027-01-05',
    deliveryStatus: 'Pending',
    deliveryNotes: '',
    customerId: 'cust-1',
    customerName: 'Karim Uddin',
    customerPhone: '01711000000',
    customerAddress: 'Banani, Dhaka',
    status: 'Draft',
    plannedAdvance: { amount: 50000, method: 'Bank Transfer (BEFTN / NPSB)' },
    forms: [sofa],
    otherItems: [
      createOtherProductItem('Dining Table', {
        productName: '6-Seater Marble Dining',
        description: 'Top: Italian White · Frame: Teak',
        quantity: 1,
        unitPrice: 65000,
        drawingDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        acknowledged: true,
        signDate: '2026-12-24',
      }),
      createOtherProductItem('Almirah', {
        productName: 'Plain Wardrobe',
        description: '3-Door',
        quantity: 1,
        unitPrice: 30000,
      }),
    ],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
  };

  assert.equal(hasOtherItemSoAttachments(invoice.otherItems![0]), true);
  assert.equal(hasOtherItemSoAttachments(invoice.otherItems![1]), false);
  assert.deepEqual(getOtherItemSpecLines(invoice.otherItems![0]), ['Description: Top: Italian White · Frame: Teak']);

  const shown = withPlannedAdvance(invoice);
  assert.equal(shown.payments.length, 1);
  assert.equal(shown.payments[0].amount, 50000);

  const draftQuoteDoc = buildDocument(
    { kind: 'quotation', invoiceId: shown.id },
    {
      invoices: [shown],
      showrooms: INITIAL_SHOWROOMS,
      settings: {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Bespoke Furniture',
        defaultVatRate: 0,
        headOfficePhone: '01700000000',
        headOfficeEmail: 'info@comfort.com',
        termsVersion: 'v1.0',
        warrantyNote: '24 Months',
      },
    }
  );
  assert.ok(draftQuoteDoc);
  const finalizedCopy: Invoice = { ...shown, status: 'Finalized' };
  const doc = buildDocument(
    { kind: 'invoice', invoiceId: finalizedCopy.id },
    {
      invoices: [finalizedCopy],
      showrooms: INITIAL_SHOWROOMS,
      settings: {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Bespoke Furniture',
        defaultVatRate: 0,
        headOfficePhone: '01700000000',
        headOfficeEmail: 'info@comfort.com',
        termsVersion: 'v1.0',
        warrantyNote: '24 Months',
      },
    }
  );
  assert.ok(doc);

  // Page 1 summary contains full specs from Sofa & Dining Table
  const summaryTable = doc.sections.find((s) => s.type === 'table' && s.title === 'Order summary');
  assert.ok(summaryTable && summaryTable.type === 'table');
  const firstItemCell = summaryTable.rows[0][1];
  assert.ok(typeof firstItemCell !== 'string' && firstItemCell.sub?.some((l) => l.includes('FB-201')));

  // Separate SO Form pages generated for Sofa and Dining Table (NOT for Plain Wardrobe with no SO attachments)
  const pageBreaks = doc.sections.filter((s) => s.type === 'pageBreak');
  assert.equal(pageBreaks.length, 2);
  assert.equal(pageBreaks[0].type === 'pageBreak' && pageBreaks[0].title, 'Sofa / Couch Sales Order Form #1');
  assert.equal(pageBreaks[1].type === 'pageBreak' && pageBreaks[1].title, 'Dining Table Sales Order Form #1');

  // Cushion table in Sofa SO page has strictly 4 columns: Cushion Type, Number, Size, Sewing (no Filling/Piping/Zip)
  const cushionTable = doc.sections.find((s) => s.type === 'table' && s.title === 'Cushion Specification');
  assert.ok(cushionTable && cushionTable.type === 'table');
  assert.deepEqual(
    cushionTable.columns.map((c) => c.header),
    ['Cushion Type', 'Number', 'Size', 'Sewing']
  );
  assert.equal(cushionTable.rows.length, 1);
});

test('multi-photo SO forms include each uploaded photo and its individual linked note in PDF sections', () => {
  const bed = createDefaultBedForm({
    productName: 'Luxury Bed',
    bedSize: 'KING (7/6 ft)',
    referencePhotos: [
      { id: 'p1', name: 'hb.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Use this headboard design', sortOrder: 0 },
      { id: 'p2', name: 'color.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Follow this colour combination', sortOrder: 1 },
      { id: 'p3', name: 'leg.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Use this leg design', sortOrder: 2 },
    ],
  });
  const invoice: Invoice = {
    id: 'inv-multi-photo',
    invoiceNo: 'CFS-DHK-000999',
    showroomCode: 'DHK',
    staffName: 'Staff A',
    invoiceDate: '2026-12-27',
    expectedDeliveryDate: '2027-01-03',
    deliveryStatus: 'Scheduled',
    customerId: 'cust-1',
    customerName: 'Test Customer',
    customerPhone: '01711000000',
    customerAddress: 'Dhaka',
    status: 'Finalized',
    forms: [bed],
    otherItems: [],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
  };

  const doc = buildDocument(
    { kind: 'invoice', invoiceId: invoice.id },
    {
      invoices: [invoice],
      showrooms: INITIAL_SHOWROOMS,
      settings: {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Bespoke Furniture',
        defaultVatRate: 0,
        headOfficePhone: '01700000000',
        headOfficeEmail: 'info@comfort.com',
        termsVersion: 'v1.0',
        warrantyNote: '24 Months',
      },
    }
  );
  assert.ok(doc);
  const mediaSections = doc.sections.filter((s) => s.type === 'media');
  // Strictly max 2 photos per dedicated photo sheet (3 photos -> 2 sheets: [2, 1])
  assert.equal(mediaSections.length, 2);
  assert.equal(mediaSections[0].type === 'media' && mediaSections[0].items.length, 2);
  assert.equal(mediaSections[1].type === 'media' && mediaSections[1].items.length, 1);
  if (mediaSections[0].type === 'media' && mediaSections[1].type === 'media') {
    assert.equal(mediaSections[0].items[0].caption, 'Use this headboard design');
    assert.equal(mediaSections[0].items[1].caption, 'Follow this colour combination');
    assert.equal(mediaSections[1].items[0].caption, 'Use this leg design');
  }
});

test('demo invoices automatically stamp an anti-fraud Practice watermark on every built document', () => {
  const demoInv: Invoice = {
    id: 'demo-inv-1',
    invoiceNo: 'DEMO-0001',
    showroomCode: 'DEMO',
    isDemo: true,
    staffName: 'Training Staff',
    invoiceDate: '2026-12-28',
    expectedDeliveryDate: '2027-01-04',
    deliveryStatus: 'Scheduled',
    customerId: 'demo-cust-1',
    customerName: 'Demo Customer',
    customerPhone: '01700000000',
    customerAddress: 'Dhaka',
    status: 'Finalized',
    forms: [],
    otherItems: [],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
  };
  const doc = buildDocument(
    { kind: 'invoice', invoiceId: demoInv.id },
    {
      invoices: [demoInv],
      showrooms: INITIAL_SHOWROOMS,
      settings: {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Bespoke Furniture',
        defaultVatRate: 0,
        headOfficePhone: '01700000000',
        headOfficeEmail: 'info@comfort.com',
        termsVersion: 'v1.0',
        warrantyNote: '24 Months',
      },
    }
  );
  assert.ok(doc);
  assert.ok(doc.watermark?.includes('PRACTICE'));
  assert.equal(doc.badge?.text.includes('DEMO'), true);
});

test('places each product photo sheet directly after its own SO form before the next product form', () => {
  const bed = createDefaultBedForm({
    productName: 'Ordered Bed',
    referencePhotos: [
      { id: 'bp1', name: 'bed.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Bed headboard', sortOrder: 0 },
    ],
  });
  const sofa = createDefaultSofaForm({
    productName: 'Ordered Sofa',
    referencePhotos: [
      { id: 'sp1', name: 'sofa.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Sofa fabric', sortOrder: 0 },
    ],
  });
  const dining = createOtherProductItem('Dining Table', {
    productName: 'Oak Dining',
    quantity: 1,
    unitPrice: 45000,
    referencePhotos: [
      { id: 'dp1', name: 'dining.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', note: 'Table top finish', sortOrder: 0 },
    ],
  });
  const inv: Invoice = {
    id: 'inv-interleave-1',
    invoiceNo: 'CFS-DHK-001050',
    showroomCode: 'DHK',
    staffName: 'Staff A',
    invoiceDate: '2026-12-28',
    expectedDeliveryDate: '2027-01-05',
    deliveryStatus: 'Scheduled',
    customerId: 'cust-1',
    customerName: 'Interleave Customer',
    customerPhone: '01711000000',
    customerAddress: 'Dhaka',
    status: 'Finalized',
    forms: [bed, sofa],
    otherItems: [dining],
    deliveryFee: 0,
    vatRate: 0,
    discount: 0,
    payments: [],
    paymentNotes: '',
    revisionLog: [],
  };
  const doc = buildDocument(
    { kind: 'invoice', invoiceId: inv.id },
    {
      invoices: [inv],
      showrooms: INITIAL_SHOWROOMS,
      settings: {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Bespoke Furniture',
        defaultVatRate: 0,
        headOfficePhone: '01700000000',
        headOfficeEmail: 'info@comfort.com',
        termsVersion: 'v1.0',
        warrantyNote: '24 Months',
      },
    }
  );
  assert.ok(doc);
  const pageBreakTitles = doc.sections
    .filter((s): s is Extract<typeof s, { type: 'pageBreak' }> => s.type === 'pageBreak')
    .map((s) => s.title);
  assert.deepEqual(pageBreakTitles, [
    'Bed Sales Order Form #1',
    'Bed Sales Order Form #1 — Reference Photos (1 / 1)',
    'Sofa / Couch Sales Order Form #2',
    'Sofa / Couch Sales Order Form #2 — Reference Photos (1 / 1)',
    'Dining Table Sales Order Form #1',
    'Dining Table Sales Order Form #1 — Reference Photos (1 / 1)',
  ]);
});

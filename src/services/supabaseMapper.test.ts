import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleInvoices,
  assembleWarrantiesAndServiceCharges,
  mapDbActivityLog,
  mapDbCompanySettings,
  mapDbCustomer,
  mapDbProductTemplate,
  mapDbShowroom,
  nullableDate,
  toDbBedFormPayload,
  toDbInvoiceItemPayload,
  toDbSofaFormPayload,
} from './supabaseMapper';

test('maps showrooms, customers, products, and company settings cleanly', () => {
  const showroom = mapDbShowroom(
    {
      id: 'sr-uuid-1',
      code: 'DHK',
      name: 'Dhaka Flagship',
      subtitle: 'Gulshan-2',
      address: 'Road 71, Gulshan-2',
      phone: '+880 1700-000001',
      email: 'dhk@cfs.local',
      status: 'Active',
      monthly_target: '2500000.00',
      updated_at: '2026-12-19T06:00:00Z',
    },
    14
  );
  assert.equal(showroom.nextSequence, 14);
  assert.equal(showroom.monthlyTarget, 2500000);

  const staffNames = new Map([['stf-1', 'Arif Rahman']]);
  const customer = mapDbCustomer(
    {
      id: 'cust-uuid-1',
      name: 'Nusrat Jahan',
      phone: '01711482910',
      normalized_phone: '01711482910',
      address: 'Banani, Dhaka',
      email: 'nusrat@example.com',
      notes: 'VIP client',
      change_log: [{ at: '19 Dec 2026 · 12:00 PM', by: 'Arif Rahman', summary: 'Updated notes' }],
      created_by: 'stf-1',
      created_at: '2026-12-10T09:00:00Z',
    },
    staffNames
  );
  assert.equal(customer.notes, 'VIP client');
  assert.equal(customer.createdBy, 'Arif Rahman');
  assert.equal(customer.createdAt, '2026-12-10');
  assert.equal(customer.changeLog?.length, 1);

  const tpl = mapDbProductTemplate({
    id: 'prod-1',
    category: 'bed',
    other_category: null,
    name: 'Royal Tufted Bed',
    product_type: 'Storage Bed',
    dimensions: '72" x 84"',
    material: 'Solid Teak',
    default_fabric: 'Charcoal Velvet',
    base_price: '82000.00',
    warranty_months: 24,
    is_active: true,
  });
  assert.equal(tpl.basePrice, 82000);
  assert.equal(tpl.warrantyMonths, 24);

  const settings = mapDbCompanySettings({
    id: 1,
    company_name: 'COMFORT FURNITURE SOLUTION',
    tagline: 'Sales & Order System',
    default_vat_rate: '7.50',
    head_office_phone: '+880 2-9884512',
    head_office_email: 'orders@comfortfurniture.com.bd',
    terms_version: 'Master v1.0',
    warranty_note: 'Standard warranty note',
  });
  assert.equal(settings.defaultVatRate, 7.5);
});

test('assembles invoices with bed/sofa forms, signed storage URLs, other items, payments, and warranties', () => {
  const showroomCodes = new Map([['sr-1', 'DHK']]);
  const staffNames = new Map([['stf-1', 'Nadia Karim']]);
  const orderMediaUrls = new Map([
    ['DHK/invoices/inv-1/item-bed/drawing.png', 'https://signed.local/drawing.png'],
    ['DHK/invoices/inv-1/item-bed/cust-sig.png', 'https://signed.local/cust-sig.png'],
  ]);

  const invoices = assembleInvoices({
    invoices: [
      {
        id: 'inv-1',
        invoice_no: 'CFS-DHK-000001',
        showroom_id: 'sr-1',
        customer_id: 'cust-1',
        salesperson_id: 'stf-1',
        salesperson_name: 'Nadia Karim',
        created_by: 'stf-1',
        last_edited_by: 'stf-1',
        last_edited_at: '2026-12-19T07:00:00Z',
        invoice_date: '2026-12-19',
        expected_delivery_date: '2026-12-26',
        actual_delivery_date: null,
        delivery_time: null,
        delivery_status: 'Scheduled',
        delivery_notes: '',
        customer_name_snapshot: 'Nusrat Jahan',
        customer_phone_snapshot: '01711482910',
        customer_address_snapshot: 'Banani',
        customer_email_snapshot: null,
        additional_details: { deliveryInstructions: 'Evening slot' },
        status: 'Finalized',
        voided: false,
        voided_at: null,
        voided_by: null,
        void_reason: null,
        delivery_fee: '3500',
        vat_rate: '7.5',
        discount: '2000',
        payment_notes: '',
        created_at: '2026-12-19T06:00:00Z',
        updated_at: '2026-12-19T07:00:00Z',
      },
    ],
    items: [
      {
        id: 'item-bed',
        invoice_id: 'inv-1',
        showroom_id: 'sr-1',
        sort_order: 1,
        item_kind: 'bed',
        other_category: null,
        product_type: 'Storage Bed',
        product_name: 'Royal King Bed',
        product_title: null,
        description: '',
        additional_specs: 'Hydraulic box',
        product_notes: null,
        quantity: 1,
        unit_price: '80000',
        warranty_months: 24,
        referred_by_staff_id: null,
        referred_by_staff_name: null,
        delivery_status: 'Delivered',
        actual_delivery_date: '2026-12-22',
        delivery_note: 'Delivered cleanly',
      },
      {
        id: 'item-other',
        invoice_id: 'inv-1',
        showroom_id: 'sr-1',
        sort_order: 2,
        item_kind: 'other',
        other_category: 'Dining Table',
        product_type: 'Dining Table',
        product_name: '6-Seater Dining Table',
        product_title: null,
        description: 'Solid Teak',
        additional_specs: null,
        product_notes: null,
        quantity: 1,
        unit_price: '60000',
        warranty_months: 12,
        referred_by_staff_id: 'stf-1',
        referred_by_staff_name: 'Nadia Karim',
        delivery_status: 'Pending',
        actual_delivery_date: null,
        delivery_note: null,
      },
    ],
    bedForms: [
      {
        invoice_item_id: 'item-bed',
        showroom_id: 'sr-1',
        form_status: 'Completed',
        ready_stock: false,
        customised: true,
        bed_size: 'KING (7/6 ft)',
        length: '84"',
        width: '72"',
        size_note: '',
        height_from_floor: '16"',
        leg_height: '3.5"',
        leg_type: 'Teak',
        bedhead_mode: 'CUSTOMISED',
        bedhead_height: '48"',
        bedhead_thickness: '4"',
        bedhead_design: 'Tufted',
        bedhead_swing: '',
        bedhead_width: '76"',
        bedhead_other: '',
        slat_mode: 'STANDARD',
        slat_height: '',
        slat_thickness: '',
        slat_mattress_space: '',
        slat_other: '',
        fabric_body: 'Velvet',
        fabric_seat: 'Velvet',
        fabric_back_cushion: '',
        fabric_small_cushion: '',
        bed_storage: 'YES',
        storage_left: true,
        storage_right: true,
        storage_location_note: '',
        drawing_path: 'DHK/invoices/inv-1/item-bed/drawing.png',
        reference_image_name: null,
        reference_image_path: null,
        acknowledged: true,
        customer_signature_path: 'DHK/invoices/inv-1/item-bed/cust-sig.png',
        staff_signature_path: null,
        sign_date: '2026-12-19',
      },
    ],
    sofaForms: [],
    payments: [
      {
        id: 'pay-1',
        invoice_id: 'inv-1',
        showroom_id: 'sr-1',
        receipt_no: 'RCP-DHK-000001',
        payment_date: '2026-12-19T10:00:00Z',
        amount: '50000',
        method: 'Cash at Showroom',
        stage: 'Advance',
        note: 'Initial deposit',
        recorded_by: 'stf-1',
        recorded_by_name: 'Nadia Karim',
      },
    ],
    revisions: [
      {
        id: 'rev-1',
        invoice_id: 'inv-1',
        showroom_id: 'sr-1',
        revision_date: '2026-12-19T07:00:00Z',
        note: 'Finalized invoice',
        actor_id: 'stf-1',
        actor_name: 'Nadia Karim',
      },
    ],
    showroomCodeById: showroomCodes,
    staffNameById: staffNames,
    orderMediaUrls,
  });

  assert.equal(invoices.length, 1);
  const inv = invoices[0];
  assert.equal(inv.forms.length, 1);
  assert.equal(inv.otherItems?.length, 1);
  assert.equal(inv.forms[0].drawingDataUrl, 'https://signed.local/drawing.png');
  assert.equal(inv.forms[0].customerSignatureDataUrl, 'https://signed.local/cust-sig.png');
  assert.equal(inv.forms[0].mediaPaths?.drawingPath, 'DHK/invoices/inv-1/item-bed/drawing.png');
  assert.equal(inv.payments[0].receiptNo, 'RCP-DHK-000001');
  assert.equal(inv.payments[0].amount, 50000);
  assert.equal(inv.otherItems?.[0].referredByStaffName, 'Nadia Karim');

  const invMap = new Map(invoices.map((i) => [i.id, i]));
  const custMap = new Map([
    [
      'cust-1',
      { id: 'cust-1', name: 'Nusrat Jahan', phone: '01711482910', address: 'Banani' },
    ],
  ]);

  const { warranties, serviceCharges } = assembleWarrantiesAndServiceCharges({
    warranties: [
      {
        id: 'war-1',
        warranty_code: 'WRN-DHK-000001',
        invoice_id: 'inv-1',
        invoice_item_id: 'item-bed',
        showroom_id: 'sr-1',
        customer_id: 'cust-1',
        product_name: 'Royal King Bed',
        product_spec: 'Hydraulic box',
        duration_months: 24,
        delivery_date: '2026-12-22',
        is_active_record: true,
        created_at: '2026-12-19T07:00:00Z',
      },
    ],
    complaints: [
      {
        id: 'clm-1',
        complaint_code: 'CLM-DHK-000001',
        warranty_id: 'war-1',
        showroom_id: 'sr-1',
        complaint_date: '2026-12-25',
        status: 'Accepted / In Progress',
        problem_desc: 'Hinge sound',
        inspection_notes: 'Needs replacement bolt',
        rejection_reason: '',
        photo_paths: ['DHK/complaints/clm-1/photo.jpg'],
        created_by: 'stf-1',
        accepted_by: 'stf-1',
        accepted_at: '2026-12-25T10:00:00Z',
        completed_by: null,
        completed_at: null,
        rejected_by: null,
        rejected_at: null,
        updated_by: 'stf-1',
        updated_at: '2026-12-25T10:00:00Z',
        created_at: '2026-12-25T09:00:00Z',
      },
    ],
    complaintLogs: [
      {
        id: 'clog-1',
        complaint_id: 'clm-1',
        showroom_id: 'sr-1',
        actor_id: 'stf-1',
        actor_label: 'Nadia Karim (Staff · DHK)',
        action: 'Accepted complaint',
        created_at: '2026-12-25T10:00:00Z',
      },
    ],
    serviceCharges: [
      {
        id: 'sc-1',
        service_code: 'SVC-DHK-000001',
        complaint_id: 'clm-1',
        showroom_id: 'sr-1',
        customer_id: 'cust-1',
        invoice_id: 'inv-1',
        product_name: 'Royal King Bed',
        description: 'On-site hinge tuning',
        charge_amount: '1500',
        created_by: 'stf-1',
        updated_by: 'stf-1',
        created_at: '2026-12-25T10:05:00Z',
        updated_at: '2026-12-25T10:05:00Z',
      },
    ],
    servicePayments: [
      {
        id: 'sp-1',
        service_charge_id: 'sc-1',
        showroom_id: 'sr-1',
        amount: '500',
        payment_date: '2026-12-25',
        method: 'Cash at Showroom',
        note: 'Partial',
        recorded_by: 'stf-1',
        recorded_by_name: 'Nadia Karim',
        created_at: '2026-12-25T10:10:00Z',
      },
    ],
    invoicesById: invMap,
    customersById: custMap,
    showroomCodeById: showroomCodes,
    staffNameById: staffNames,
    warrantyPhotoUrls: new Map([['DHK/complaints/clm-1/photo.jpg', 'https://signed.local/photo.jpg']]),
  });

  assert.equal(warranties.length, 1);
  assert.equal(warranties[0].id, 'CLM-DHK-000001');
  assert.equal(warranties[0].photos[0], 'https://signed.local/photo.jpg');
  assert.equal(warranties[0].serviceCharge?.chargeAmount, 1500);
  assert.equal(serviceCharges.length, 1);
  assert.equal(serviceCharges[0].id, 'SVC-DHK-000001');
  assert.equal(serviceCharges[0].remainingAmount, 1000);
  assert.equal(serviceCharges[0].paymentStatus, 'Partially Paid');

  const act = mapDbActivityLog(
    {
      id: 'act-1',
      actor_id: 'stf-1',
      actor_name: 'Nadia Karim',
      showroom_id: 'sr-1',
      showroom_code: 'DHK',
      event_type: 'invoice',
      message: 'finalized invoice CFS-DHK-000001',
      invoice_id: 'inv-1',
      invoice_no: 'CFS-DHK-000001',
      created_at: '2026-12-19T07:00:00Z',
    },
    new Map([['DHK', 'Dhaka Flagship']])
  );
  assert.ok(act.timestamp.includes('Dhaka Flagship'));

  // Verify outbound DB serializer handles nullable dates and payloads cleanly
  assert.equal(nullableDate(''), null);
  assert.equal(nullableDate('2026-12-19'), '2026-12-19');
  const bedPayload = toDbBedFormPayload(inv.forms[0] as any, 'item-bed', 'sr-1', {
    drawingPath: 'DHK/invoices/inv-1/item-bed/drawing.png',
  });
  assert.equal(bedPayload.drawing_path, 'DHK/invoices/inv-1/item-bed/drawing.png');
  assert.equal(bedPayload.sign_date, '2026-12-19');

  const otherPayload = toDbInvoiceItemPayload(inv.otherItems![0], 'inv-1', 'sr-1', 2);
  assert.equal(otherPayload.item_kind, 'other');
  assert.equal(otherPayload.other_category, 'Dining Table');

  const emptySofaPayload = toDbSofaFormPayload(
    {
      id: 's-1',
      formType: 'sofa',
      status: 'Unfinished',
      productType: 'Sofa',
      productName: 'Sofa',
      readyStock: false,
      customised: true,
      unitPrice: 1000,
      seatingConfig: '',
      sofaTypes: [],
      sofaDetails: { size: '', width: '', depth: '', seat: '', note: '' },
      divanSpec: { length: '', width: '', position: 'Left', corner: '', seat: 'Single', note: '' },
      seaterRows: [],
      seatHeight: '',
      frameSpec: { frameBox: '', note: '' },
      legSpec: { legType: '', legHeight: '' },
      foamSpec: { foamType: 'Foam', note: '' },
      cushionSpec: {
        backPillow: { number: '', size: '', swing: '', filling: '', piping: '', zip: '' },
        smallCushion: { number: '', size: '', swing: '', filling: '', piping: '', zip: '' },
        extraCushion: { number: '', size: '', swing: '', filling: '', piping: '', zip: '' },
        note: '',
      },
      fabricBody: '',
      fabricSeat: '',
      fabricBackPillow: '',
      fabricCushion: '',
      extraNote: '',
      acknowledged: false,
      signDate: '',
    },
    'item-s',
    'sr-1',
    {}
  );
  assert.equal(emptySofaPayload.sign_date, null);
});

test('assembleInvoices preserves editable draft plannedAdvance without polluting additionalDetails & maps Other item SO media', () => {
  const showroomCodes = new Map([['sr-1', 'DHK']]);
  const staffNames = new Map([['stf-1', 'Nadia Karim']]);
  const orderMediaUrls = new Map([
    ['DHK/invoices/inv-draft/other-1/drawing.png', 'https://signed.local/other-drawing.png'],
    ['DHK/invoices/inv-draft/other-1/ref.jpg', 'https://signed.local/other-ref.jpg'],
    ['DHK/invoices/inv-draft/other-1/cust-sig.png', 'https://signed.local/other-cust.png'],
    ['DHK/invoices/inv-draft/other-1/staff-sig.png', 'https://signed.local/other-staff.png'],
  ]);

  const invoices = assembleInvoices({
    invoices: [
      {
        id: 'inv-draft',
        invoice_no: 'DRF-DHK-001',
        showroom_id: 'sr-1',
        customer_id: 'cust-1',
        salesperson_id: 'stf-1',
        salesperson_name: 'Nadia Karim',
        created_by: 'stf-1',
        last_edited_by: null,
        last_edited_at: null,
        status: 'Draft',
        voided: false,
        voided_at: null,
        voided_by: null,
        void_reason: null,
        invoice_date: '2026-12-24',
        expected_delivery_date: '2027-01-05',
        actual_delivery_date: null,
        delivery_time: null,
        delivery_status: 'Pending',
        delivery_notes: '',
        customer_name_snapshot: 'Arafat',
        customer_phone_snapshot: '01700000000',
        customer_address_snapshot: 'Dhaka',
        customer_email_snapshot: null,
        additional_details: {
          customerRequests: 'Call 1h before',
          plannedAdvance: { amount: 50000, method: 'Card / POS Terminal' },
        } as unknown as Record<string, string>,
        delivery_fee: 0,
        vat_rate: 0,
        discount: 0,
        payment_notes: '',
        created_at: '2026-12-24T00:00:00Z',
      },
    ],
    items: [
      {
        id: 'other-1',
        invoice_id: 'inv-draft',
        showroom_id: 'sr-1',
        sort_order: 1,
        item_kind: 'other',
        other_category: 'Dining Table',
        product_type: 'Dining Table',
        product_name: 'Marble Table',
        product_title: null,
        description: 'White top',
        additional_specs: null,
        product_notes: null,
        quantity: 1,
        unit_price: 80000,
        warranty_months: 24,
        referred_by_staff_id: null,
        referred_by_staff_name: null,
        delivery_status: 'Pending',
        actual_delivery_date: null,
        delivery_note: null,
        drawing_path: 'DHK/invoices/inv-draft/other-1/drawing.png',
        reference_image_name: 'table-ref.jpg',
        reference_image_path: 'DHK/invoices/inv-draft/other-1/ref.jpg',
        acknowledged: true,
        customer_signature_path: 'DHK/invoices/inv-draft/other-1/cust-sig.png',
        staff_signature_path: 'DHK/invoices/inv-draft/other-1/staff-sig.png',
        sign_date: '2026-12-24',
      },
    ],
    bedForms: [],
    sofaForms: [],
    payments: [],
    revisions: [],
    showroomCodeById: showroomCodes,
    staffNameById: staffNames,
    orderMediaUrls,
  });

  assert.equal(invoices.length, 1);
  const inv = invoices[0];
  assert.deepEqual(inv.plannedAdvance, { amount: 50000, method: 'Card / POS Terminal' });
  assert.deepEqual(inv.additionalDetails, { customerRequests: 'Call 1h before' });
  const other = inv.otherItems?.[0];
  assert.ok(other);
  assert.equal(other.drawingDataUrl, 'https://signed.local/other-drawing.png');
  assert.equal(other.referenceImageName, 'table-ref.jpg');
  assert.equal(other.referenceImageDataUrl, 'https://signed.local/other-ref.jpg');
  assert.equal(other.acknowledged, true);
  assert.equal(other.customerSignatureDataUrl, 'https://signed.local/other-cust.png');
  assert.equal(other.staffSignatureDataUrl, 'https://signed.local/other-staff.png');
  assert.equal(other.signDate, '2026-12-24');
});

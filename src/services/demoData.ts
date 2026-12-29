import { fetchAll } from './fetchAll';
import { supabase } from '../lib/supabase';
import {
  ActivityEvent,
  BedOrderForm,
  CompanySettings,
  Customer,
  CustomerChange,
  CustomerUpdates,
  FormMediaPaths,
  Invoice,
  OrderForm,
  OtherProductItem,
  PaymentRecord,
  ProductTemplate,
  Showroom,
  SofaOrderForm,
} from '../types';
import { ORDER_MEDIA_BUCKET, getSignedUrlMap } from './storageService';
import {
  DbBedOrderFormRow,
  DbCompanySettingsRow,
  DbCustomerRow,
  DbInvoiceItemRow,
  DbInvoicePaymentRow,
  DbInvoiceRow,
  DbProductTemplateRow,
  DbShowroomRow,
  DbSofaOrderFormRow,
  assembleInvoices,
  mapDbCompanySettings,
  mapDbCustomer,
  mapDbInvoicePayment,
  mapDbProductTemplate,
  mapDbShowroom,
  nullableDate,
  toDbBedFormPayload,
  toDbInvoiceItemPayload,
  toDbSofaFormPayload,
} from './supabaseMapper';
import { WorkspaceDataset, resolveFormMediaPaths } from './supabaseData';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Isolated Demo / Practice Supabase Data Service
 * Reads and mutates ONLY `demo_*` tables and `DEMO/...` storage objects.
 * Never touches production `invoices`, `customers`, `invoice_payments`,
 * `warranties`, or `admin_notifications`.
 */
export async function loadDemoWorkspaceDataset(ownerId: string, staffName: string): Promise<WorkspaceDataset> {
  // Ensure starter sandbox records exist for this demo account
  await supabase.rpc('demo_rpc_seed_sandbox');

  const [
    showroomsRes,
    settingsRes,
    productsRes,
    customersRes,
    invoicesRes,
    itemsRes,
    bedFormsRes,
    sofaFormsRes,
    paymentsRes,
    seqRes,
    activitiesRes,
  ] = await Promise.all([
    supabase.from('showrooms').select('*').order('code', { ascending: true }),
    supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
    fetchAll(() => supabase.from('product_templates').select('*').eq('is_active', true).order('name', { ascending: true })),
    fetchAll(() => supabase.from('demo_customers').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('demo_invoices').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('demo_invoice_items').select('*').order('sort_order', { ascending: true })),
    fetchAll(() => supabase.from('demo_bed_order_forms').select('*'), { tieBreaker: 'invoice_item_id' }),
    fetchAll(() => supabase.from('demo_sofa_order_forms').select('*'), { tieBreaker: 'invoice_item_id' }),
    fetchAll(() => supabase.from('demo_invoice_payments').select('*').order('payment_date', { ascending: false })),
    supabase.from('demo_sequences').select('next_invoice_seq').eq('owner_user_id', ownerId).maybeSingle(),
    supabase.from('demo_activity_logs').select('*').order('created_at', { ascending: false }).limit(50),
  ]);

  const firstErr = [
    showroomsRes.error,
    customersRes.error,
    invoicesRes.error,
    itemsRes.error,
    paymentsRes.error,
  ].find(Boolean);
  if (firstErr) {
    throw new Error(firstErr.message);
  }

  const nextSeq = Number((seqRes.data as { next_invoice_seq?: number } | null)?.next_invoice_seq ?? 1);
  const showrooms: Showroom[] = ((showroomsRes.data || []) as DbShowroomRow[]).map((sr) =>
    mapDbShowroom(sr, nextSeq)
  );
  const showroomCodeById = new Map(showrooms.map((sr) => [sr.id, sr.code]));

  const staffNameById = new Map<string, string>([[ownerId, staffName || 'Training Account']]);

  const settings: CompanySettings = settingsRes.data
    ? mapDbCompanySettings(settingsRes.data as DbCompanySettingsRow)
    : {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Practice & Training Sandbox',
        defaultVatRate: 7.5,
        headOfficePhone: '+880 2-9884512',
        headOfficeEmail: 'orders@comfortfurniture.com.bd',
        termsVersion: 'Master v1.0',
        warrantyNote: 'Practice sandbox terms preview.',
      };

  const products: ProductTemplate[] = ((productsRes.data || []) as DbProductTemplateRow[]).map(
    mapDbProductTemplate
  );
  const customers: Customer[] = ((customersRes.data || []) as DbCustomerRow[]).map((c) =>
    mapDbCustomer(c, staffNameById)
  );

  const dbBedForms = (bedFormsRes.data || []) as DbBedOrderFormRow[];
  const dbSofaForms = (sofaFormsRes.data || []) as DbSofaOrderFormRow[];
  const dbItems = (itemsRes.data || []) as DbInvoiceItemRow[];

  const mediaPaths: string[] = [];
  for (const f of [...dbBedForms, ...dbSofaForms]) {
    if (f.reference_image_path) mediaPaths.push(f.reference_image_path);
    if (Array.isArray(f.reference_photos)) {
      for (const rp of f.reference_photos) {
        if (rp?.storage_path) mediaPaths.push(rp.storage_path);
      }
    }
    if (f.customer_signature_path) mediaPaths.push(f.customer_signature_path);
    if (f.staff_signature_path) mediaPaths.push(f.staff_signature_path);
  }
  for (const item of dbItems) {
    if (item.reference_image_path) mediaPaths.push(item.reference_image_path);
    if (Array.isArray(item.reference_photos)) {
      for (const rp of item.reference_photos) {
        if (rp?.storage_path) mediaPaths.push(rp.storage_path);
      }
    }
    if (item.customer_signature_path) mediaPaths.push(item.customer_signature_path);
    if (item.staff_signature_path) mediaPaths.push(item.staff_signature_path);
  }
  const orderMediaUrls = await getSignedUrlMap(ORDER_MEDIA_BUCKET, mediaPaths);

  const invoices = assembleInvoices({
    invoices: (invoicesRes.data || []) as DbInvoiceRow[],
    items: dbItems,
    bedForms: dbBedForms,
    sofaForms: dbSofaForms,
    payments: (paymentsRes.data || []) as DbInvoicePaymentRow[],
    revisions: [],
    productionLogs: [],
    showroomCodeById,
    staffNameById,
    orderMediaUrls,
  }).map((inv) => ({ ...inv, isDemo: true }));

  const activities: ActivityEvent[] = (
    (activitiesRes.data || []) as Array<{
      id: string;
      actor_name: string;
      showroom_code: string;
      event_type: ActivityEvent['type'];
      message: string;
      invoice_no: string | null;
      created_at: string;
    }>
  ).map((a) => ({
    id: a.id,
    actor: a.actor_name,
    showroomCode: a.showroom_code || 'DEMO',
    type: a.event_type || 'invoice',
    message: a.message,
    invoiceNo: a.invoice_no || undefined,
    timestamp: a.created_at,
  }));

  return {
    showrooms,
    staff: [],
    customers,
    invoices,
    warranties: [],
    serviceCharges: [],
    products,
    activities,
    settings,
    syncedAt: new Date().toISOString(),
  };
}

export async function createDemoCustomerDb(
  ownerId: string,
  customer: Omit<Customer, 'id'>,
  staffNameById: Map<string, string>
): Promise<Customer> {
  const { data, error } = await supabase
    .from('demo_customers')
    .insert({
      owner_user_id: ownerId,
      name: customer.name.trim(),
      phone: customer.phone.trim(),
      normalized_phone: customer.normalizedPhone || null,
      address: customer.address.trim(),
      email: customer.email?.trim() || null,
      notes: customer.notes?.trim() || '',
      change_log: [],
      created_by: ownerId,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapDbCustomer(data as DbCustomerRow, staffNameById);
}

export async function updateDemoCustomerDb(params: {
  customerId: string;
  updates: CustomerUpdates & { normalizedPhone?: string };
  nextChangeLogEntry: CustomerChange;
  existingChangeLog: CustomerChange[];
  staffNameById: Map<string, string>;
}): Promise<Customer> {
  const patch: Record<string, unknown> = {
    change_log: [params.nextChangeLogEntry, ...params.existingChangeLog].slice(0, 50),
  };
  if (params.updates.name !== undefined) patch.name = params.updates.name.trim();
  if (params.updates.phone !== undefined) patch.phone = params.updates.phone.trim();
  if (params.updates.normalizedPhone !== undefined) patch.normalized_phone = params.updates.normalizedPhone || null;
  if (params.updates.address !== undefined) patch.address = params.updates.address.trim();
  if (params.updates.email !== undefined) patch.email = params.updates.email.trim() || null;
  if (params.updates.notes !== undefined) patch.notes = params.updates.notes.trim();

  const { data, error } = await supabase
    .from('demo_customers')
    .update(patch)
    .eq('id', params.customerId)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapDbCustomer(data as DbCustomerRow, params.staffNameById);
}

export async function saveDemoInvoiceDb(params: {
  ownerId: string;
  invoice: Invoice;
  existing: Invoice | undefined;
  showroomId: string;
  finalize: boolean;
  revisionReason?: string;
  initialAdvancePayment?: Omit<PaymentRecord, 'id' | 'receiptNo'>;
}): Promise<{ invoiceId: string; invoiceNo: string }> {
  const { ownerId, invoice, existing, showroomId, finalize, revisionReason, initialAdvancePayment } = params;
  const wasFinalized = existing?.status === 'Finalized';

  const additionalDetails: Record<string, unknown> = { ...(invoice.additionalDetails || {}) };
  if (!finalize && invoice.status === 'Draft' && invoice.plannedAdvance && invoice.plannedAdvance.amount > 0) {
    additionalDetails.plannedAdvance = {
      amount: Math.max(0, Number(invoice.plannedAdvance.amount) || 0),
      method: invoice.plannedAdvance.method || 'Bank Transfer (BEFTN / NPSB)',
    };
  }

  const headerPayload = {
    owner_user_id: ownerId,
    showroom_id: showroomId,
    customer_id: invoice.customerId,
    salesperson_id: ownerId,
    salesperson_name: invoice.staffName,
    invoice_date: nullableDate(invoice.invoiceDate) || new Date().toISOString().slice(0, 10),
    expected_delivery_date: nullableDate(invoice.expectedDeliveryDate) || new Date().toISOString().slice(0, 10),
    delivery_time: invoice.deliveryTime || null,
    delivery_notes: invoice.deliveryNotes || '',
    customer_name_snapshot: invoice.customerName.trim(),
    customer_phone_snapshot: invoice.customerPhone.trim(),
    customer_address_snapshot: invoice.customerAddress.trim(),
    customer_email_snapshot: invoice.customerEmail?.trim() || null,
    additional_details: additionalDetails,
    delivery_fee: Math.max(0, Number(invoice.deliveryFee) || 0),
    vat_rate: Math.max(0, Number(invoice.vatRate) || 0),
    discount: Math.max(0, Number(invoice.discount) || 0),
    payment_notes: invoice.paymentNotes || '',
  };

  let realInvoiceId = invoice.id;
  let currentInvoiceNo = invoice.invoiceNo;

  if (existing && UUID_RE.test(existing.id)) {
    const { data: upd, error: updErr } = await supabase
      .from('demo_invoices')
      .update(headerPayload)
      .eq('id', existing.id)
      .select('id, invoice_no')
      .single();
    if (updErr) throw new Error(updErr.message);
    realInvoiceId = upd.id;
    currentInvoiceNo = upd.invoice_no;
  } else {
    const draftNo = `DEMO-DRAFT-${Date.now().toString(36).toUpperCase()}`;
    const { data: ins, error: insErr } = await supabase
      .from('demo_invoices')
      .insert({
        ...headerPayload,
        invoice_no: draftNo,
        created_by: ownerId,
        status: 'Draft',
        voided: false,
        delivery_status: invoice.deliveryStatus || 'Pending',
      })
      .select('id, invoice_no')
      .single();
    if (insErr) throw new Error(insErr.message);
    realInvoiceId = ins.id;
    currentInvoiceNo = ins.invoice_no;
  }

  // Sync demo items + forms cleanly under DEMO/ storage prefix
  const { data: existingItems, error: exErr } = await supabase
    .from('demo_invoice_items')
    .select('id')
    .eq('invoice_id', realInvoiceId);
  if (exErr) throw new Error(exErr.message);
  const existingIds = new Set((existingItems || []).map((r: { id: string }) => r.id));
  const keptIds = new Set<string>();

  const combined: Array<{ item: OrderForm | OtherProductItem; sortOrder: number }> = [
    ...invoice.forms.map((item, idx) => ({ item, sortOrder: idx + 1 })),
    ...(invoice.otherItems || []).map((item, idx) => ({ item, sortOrder: invoice.forms.length + idx + 1 })),
  ];

  for (const { item, sortOrder } of combined) {
    const isFormItem = 'formType' in item;
    let realItemId = item.id;
    const basePayload = toDbInvoiceItemPayload(item, realInvoiceId, showroomId, sortOrder);
    delete basePayload.referred_by_staff_id;
    delete basePayload.referred_by_staff_name;

    if (UUID_RE.test(item.id) && existingIds.has(item.id)) {
      const paths: FormMediaPaths = await resolveFormMediaPaths({
        form: item,
        showroomCode: 'DEMO',
        invoiceId: realInvoiceId,
        itemId: item.id,
      });
      const updPayload = {
        ...basePayload,
        owner_user_id: ownerId,
        ...(!isFormItem
          ? {
              reference_image_name: paths.referencePhotos?.[0]?.name || (item as OtherProductItem).referenceImageName || null,
              reference_image_path: paths.referenceImagePath || null,
              reference_photos: paths.referencePhotos || [],
              acknowledged: Boolean((item as OtherProductItem).acknowledged),
              customer_signature_path: paths.customerSignaturePath || null,
              staff_signature_path: paths.staffSignaturePath || null,
              sign_date: nullableDate((item as OtherProductItem).signDate),
            }
          : {}),
      };
      const { error: uErr } = await supabase.from('demo_invoice_items').update(updPayload).eq('id', item.id);
      if (uErr) throw new Error(uErr.message);
      keptIds.add(item.id);
    } else {
      const { data: insertedItem, error: iErr } = await supabase
        .from('demo_invoice_items')
        .insert({ ...basePayload, owner_user_id: ownerId })
        .select('id')
        .single();
      if (iErr) throw new Error(iErr.message);
      realItemId = insertedItem.id;
      keptIds.add(realItemId);

      if (!isFormItem) {
        const other = item as OtherProductItem;
        const paths = await resolveFormMediaPaths({
          form: other,
          showroomCode: 'DEMO',
          invoiceId: realInvoiceId,
          itemId: realItemId,
        });
        await supabase
          .from('demo_invoice_items')
          .update({
            reference_image_name: paths.referencePhotos?.[0]?.name || other.referenceImageName || null,
            reference_image_path: paths.referenceImagePath || null,
            reference_photos: paths.referencePhotos || [],
            acknowledged: Boolean(other.acknowledged),
            customer_signature_path: paths.customerSignaturePath || null,
            staff_signature_path: paths.staffSignaturePath || null,
            sign_date: nullableDate(other.signDate),
          })
          .eq('id', realItemId);
      }
    }

    if (isFormItem) {
      const paths = await resolveFormMediaPaths({
        form: item,
        showroomCode: 'DEMO',
        invoiceId: realInvoiceId,
        itemId: realItemId,
      });
      if (item.formType === 'bed') {
        const payload = toDbBedFormPayload(item as BedOrderForm, realItemId, showroomId, paths);
        delete payload.showroom_id;
        const { error: bErr } = await supabase
          .from('demo_bed_order_forms')
          .upsert({ ...payload, owner_user_id: ownerId }, { onConflict: 'invoice_item_id' });
        if (bErr) throw new Error(bErr.message);
      } else {
        const payload = toDbSofaFormPayload(item as SofaOrderForm, realItemId, showroomId, paths);
        delete payload.showroom_id;
        const { error: sErr } = await supabase
          .from('demo_sofa_order_forms')
          .upsert({ ...payload, owner_user_id: ownerId }, { onConflict: 'invoice_item_id' });
        if (sErr) throw new Error(sErr.message);
      }
    }
  }

  for (const staleId of existingIds) {
    if (!keptIds.has(staleId)) {
      await supabase.from('demo_invoice_items').delete().eq('id', staleId);
    }
  }

  if (!wasFinalized && finalize) {
    const { data: finInv, error: finErr } = await supabase.rpc('demo_rpc_finalize_invoice', {
      p_invoice_id: realInvoiceId,
      p_revision_note: revisionReason?.trim() || 'Finalized practice invoice',
    });
    if (finErr) throw new Error(finErr.message);
    if (finInv && typeof (finInv as { invoice_no?: string }).invoice_no === 'string') {
      currentInvoiceNo = (finInv as { invoice_no: string }).invoice_no;
    }

    if (initialAdvancePayment && initialAdvancePayment.amount > 0) {
      await recordDemoPaymentDb({
        invoiceId: realInvoiceId,
        amount: initialAdvancePayment.amount,
        method: initialAdvancePayment.method,
        stage: initialAdvancePayment.stage || null,
        paymentDate: initialAdvancePayment.date,
        note: initialAdvancePayment.note,
      });
    }
  }

  return { invoiceId: realInvoiceId, invoiceNo: currentInvoiceNo };
}

export async function recordDemoPaymentDb(params: {
  invoiceId: string;
  amount: number;
  method: string;
  stage: string | null;
  paymentDate: string;
  note: string;
}): Promise<void> {
  const isoTimestamp = /^\d{4}-\d{2}-\d{2}$/.test(params.paymentDate)
    ? `${params.paymentDate}T12:00:00.000Z`
    : params.paymentDate || new Date().toISOString();
  const { error } = await supabase.rpc('demo_rpc_record_payment', {
    p_invoice_id: params.invoiceId,
    p_amount: Math.round(params.amount * 100) / 100,
    p_method: params.method,
    p_stage: params.stage,
    p_payment_date: isoTimestamp,
    p_note: params.note || '',
  });
  if (error) throw new Error(error.message);
}

export async function editDemoPaymentDb(params: {
  paymentId: string;
  amount: number;
  method: string;
  stage: string | null;
  note: string;
}): Promise<PaymentRecord> {
  const { data, error } = await supabase.rpc('demo_rpc_edit_payment', {
    p_payment_id: params.paymentId,
    p_amount: Math.round(params.amount * 100) / 100,
    p_method: params.method.trim(),
    p_stage: params.stage || null,
    p_note: params.note || '',
  });
  if (error) throw new Error(error.message);
  return mapDbInvoicePayment(data as DbInvoicePaymentRow);
}

export async function updateDemoDeliveryDb(params: {
  invoiceId: string;
  deliveryDate: string;
  status: Invoice['deliveryStatus'];
  deliveryNotes?: string;
  expectedDeliveryDate?: string;
}): Promise<void> {
  const patch: Record<string, unknown> = {
    delivery_status: params.status,
    actual_delivery_date: params.status === 'Delivered' ? nullableDate(params.deliveryDate) : null,
  };
  if (params.expectedDeliveryDate) {
    patch.expected_delivery_date = nullableDate(params.expectedDeliveryDate);
  }
  if (params.deliveryNotes !== undefined) {
    patch.delivery_notes = params.deliveryNotes;
  }
  const { error } = await supabase.from('demo_invoices').update(patch).eq('id', params.invoiceId);
  if (error) throw new Error(error.message);
}

export async function updateDemoItemDeliveryDb(params: {
  itemId: string;
  deliveryDate: string;
  status: Invoice['deliveryStatus'];
  deliveryNote?: string;
}): Promise<void> {
  const { error } = await supabase
    .from('demo_invoice_items')
    .update({
      delivery_status: params.status,
      actual_delivery_date: params.status === 'Delivered' ? nullableDate(params.deliveryDate) : null,
      delivery_note: params.deliveryNote || null,
    })
    .eq('id', params.itemId);
  if (error) throw new Error(error.message);
}

export async function deleteDemoDraftDb(invoiceId: string): Promise<void> {
  const { error } = await supabase
    .from('demo_invoices')
    .delete()
    .eq('id', invoiceId)
    .eq('status', 'Draft');
  if (error) throw new Error(error.message);
}

export async function resetDemoSandboxDb(): Promise<void> {
  const { error } = await supabase.rpc('demo_rpc_reset_sandbox');
  if (error) throw new Error(error.message);
}

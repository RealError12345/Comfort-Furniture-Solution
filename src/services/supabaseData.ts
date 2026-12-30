import { fetchAll } from './fetchAll';
import { supabase } from '../lib/supabase';
import {
  ActivityEvent,
  BedOrderForm,
  CompanySettings,
  Customer,
  CustomerChange,
  CustomerUpdates,
  DailyOperationsNotice,
  FactoryOrder,
  FormMediaPaths,
  Invoice,
  MeasurementRequest,
  OrderForm,
  OtherProductItem,
  PaymentRecord,
  ProductTemplate,
  ProductionStatus,
  ServiceChargeRecord,
  Showroom,
  SofaOrderForm,
  StaffMember,
  UserRole,
  WarrantyRecord,
} from '../types';
import {
  ORDER_MEDIA_BUCKET,
  WARRANTY_PHOTOS_BUCKET,
  getSignedUrlMap,
  isDataImageUrl,
  uploadOrderMediaDataUrl,
  uploadWarrantyComplaintFiles,
} from './storageService';
import {
  DbActivityLogRow,
  DbBedOrderFormRow,
  DbCompanySettingsRow,
  DbCustomerRow,
  DbFactoryOrderJsonRow,
  DbInvoiceItemRow,
  DbInvoicePaymentRow,
  DbInvoiceRevisionRow,
  DbInvoiceRow,
  DbProductTemplateRow,
  DbProductionStatusLogRow,
  DbServiceChargePaymentRow,
  DbServiceChargeRow,
  DbShowroomRow,
  DbShowroomSequenceRow,
  DbSofaOrderFormRow,
  DbStaffProfileRow,
  DbWarrantyComplaintLogRow,
  DbWarrantyComplaintRow,
  DbWarrantyRow,
  OtherItemMediaFallback,
  assembleInvoices,
  assembleWarrantiesAndServiceCharges,
  mapDbActivityLog,
  mapDbCompanySettings,
  mapDbCustomer,
  mapDbFactoryOrders,
  mapDbInvoicePayment,
  mapDbProductTemplate,
  mapDbShowroom,
  mapDbStaffMember,
  nullableDate,
  toDbBedFormPayload,
  toDbInvoiceItemPayload,
  toDbSofaFormPayload,
} from './supabaseMapper';
import { MAX_REFERENCE_PHOTOS, sanitizeReferencePhotosInput } from '../utils/referencePhotos';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ConcurrencyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConcurrencyConflictError';
  }
}

export interface WorkspaceDataset {
  showrooms: Showroom[];
  staff: StaffMember[];
  customers: Customer[];
  invoices: Invoice[];
  warranties: WarrantyRecord[];
  serviceCharges: ServiceChargeRecord[];
  products: ProductTemplate[];
  activities: ActivityEvent[];
  settings: CompanySettings;
  syncedAt: string;
}

function makeDraftNumber(showroomCode: string): string {
  const token =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()
      : `${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  return `DRAFT-${showroomCode}-${token}`;
}

export function friendlySupabaseError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (err instanceof ConcurrencyConflictError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return fallback;
}

function isMissingSchemaColumnError(message: string): boolean {
  return /PGRST204|Could not find the|column .* does not exist/i.test(message);
}

function buildDbAdditionalDetails(
  invoice: Invoice,
  finalize: boolean,
  otherMediaFallbackMap?: Record<string, OtherItemMediaFallback>
): Record<string, unknown> {
  const details: Record<string, unknown> = { ...(invoice.additionalDetails || {}) };
  if (!finalize && invoice.status === 'Draft' && invoice.plannedAdvance && invoice.plannedAdvance.amount > 0) {
    details.plannedAdvance = {
      amount: Math.max(0, Number(invoice.plannedAdvance.amount) || 0),
      method: invoice.plannedAdvance.method || 'Bank Transfer (BEFTN / NPSB)',
    };
  }
  if (otherMediaFallbackMap && Object.keys(otherMediaFallbackMap).length > 0) {
    details.__otherMedia = otherMediaFallbackMap;
  }
  return details;
}

function toOtherItemMediaFallback(
  item: OtherProductItem,
  paths: FormMediaPaths
): OtherItemMediaFallback | null {
  const hasAny = Boolean(
    paths.drawingPath ||
      paths.referenceImagePath ||
      item.referenceImageName ||
      item.acknowledged ||
      paths.customerSignaturePath ||
      paths.staffSignaturePath ||
      item.signDate
  );
  if (!hasAny) return null;
  return {
    drawingPath: paths.drawingPath || null,
    referenceImageName: item.referenceImageName || null,
    referenceImagePath: paths.referenceImagePath || null,
    acknowledged: Boolean(item.acknowledged),
    customerSignaturePath: paths.customerSignaturePath || null,
    staffSignaturePath: paths.staffSignaturePath || null,
    signDate: nullableDate(item.signDate),
  };
}

export async function resolveFormMediaPaths(params: {
  form: OrderForm | OtherProductItem;
  showroomCode: string;
  invoiceId: string;
  itemId: string;
}): Promise<FormMediaPaths> {
  const { form, showroomCode, invoiceId, itemId } = params;
  const existing = form.mediaPaths || {};

  let drawingPath = existing.drawingPath;
  if (isDataImageUrl(form.drawingDataUrl)) {
    drawingPath = await uploadOrderMediaDataUrl({
      showroomCode,
      invoiceId,
      itemId,
      kind: 'drawing',
      dataUrl: form.drawingDataUrl,
    });
  } else if (!form.drawingDataUrl) {
    drawingPath = undefined;
  }

  const sanitizedPhotos = sanitizeReferencePhotosInput(form.referencePhotos || []).photos;
  const resolvedPhotos: NonNullable<FormMediaPaths['referencePhotos']> = [];

  if (sanitizedPhotos.length > 0) {
    for (let idx = 0; idx < sanitizedPhotos.length && resolvedPhotos.length < MAX_REFERENCE_PHOTOS; idx += 1) {
      const photo = sanitizedPhotos[idx];
      let storagePath = photo.storagePath;
      if (isDataImageUrl(photo.dataUrl)) {
        storagePath = await uploadOrderMediaDataUrl({
          showroomCode,
          invoiceId,
          itemId,
          kind: 'reference',
          dataUrl: photo.dataUrl,
          fileName: photo.name,
        });
      }
      if (!storagePath) continue;
      resolvedPhotos.push({
        id: photo.id || `ref-${idx + 1}`,
        name: photo.name || `Reference Photo ${idx + 1}`,
        storage_path: storagePath,
        note: (photo.note || '').trim(),
        sort_order: resolvedPhotos.length,
      });
    }
  } else {
    let referenceImagePath = existing.referenceImagePath;
    if (isDataImageUrl(form.referenceImageDataUrl)) {
      referenceImagePath = await uploadOrderMediaDataUrl({
        showroomCode,
        invoiceId,
        itemId,
        kind: 'reference',
        dataUrl: form.referenceImageDataUrl,
        fileName: form.referenceImageName,
      });
    } else if (!form.referenceImageDataUrl) {
      referenceImagePath = undefined;
    }
    if (referenceImagePath) {
      resolvedPhotos.push({
        id: 'ref-1',
        name: form.referenceImageName || 'Reference Photo 1',
        storage_path: referenceImagePath,
        note: '',
        sort_order: 0,
      });
    }
  }

  const referenceImagePath = resolvedPhotos[0]?.storage_path;

  let customerSignaturePath = existing.customerSignaturePath;
  if (isDataImageUrl(form.customerSignatureDataUrl)) {
    customerSignaturePath = await uploadOrderMediaDataUrl({
      showroomCode,
      invoiceId,
      itemId,
      kind: 'customer-sig',
      dataUrl: form.customerSignatureDataUrl,
    });
  } else if (!form.customerSignatureDataUrl) {
    customerSignaturePath = undefined;
  }

  let staffSignaturePath = existing.staffSignaturePath;
  if (isDataImageUrl(form.staffSignatureDataUrl)) {
    staffSignaturePath = await uploadOrderMediaDataUrl({
      showroomCode,
      invoiceId,
      itemId,
      kind: 'staff-sig',
      dataUrl: form.staffSignatureDataUrl,
    });
  } else if (!form.staffSignatureDataUrl) {
    staffSignaturePath = undefined;
  }

  return {
    drawingPath,
    referenceImagePath,
    referencePhotos: resolvedPhotos,
    customerSignaturePath,
    staffSignaturePath,
  };
}

// ============================================================================
// Stage 3 & Stage 4: Full Workspace Read / Hydration
// ============================================================================

export async function loadWorkspaceDataset(role: UserRole): Promise<WorkspaceDataset> {
  const [
    showroomsRes,
    sequencesRes,
    staffRes,
    settingsRes,
    productsRes,
    customersRes,
    invoicesRes,
    itemsRes,
    bedFormsRes,
    sofaFormsRes,
    paymentsRes,
    warrantiesRes,
    complaintsRes,
    complaintLogsRes,
    serviceChargesRes,
    servicePaymentsRes,
    revisionsRes,
    activitiesRes,
    prodLogsRes,
  ] = await Promise.all([
    supabase.from('showrooms').select('*').order('code', { ascending: true }),
    supabase.from('showroom_sequences').select('*'),
    fetchAll(() => supabase.from('staff_profiles').select('*').order('full_name', { ascending: true })),
    supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
    fetchAll(() => supabase.from('product_templates').select('*').eq('is_active', true).order('name', { ascending: true })),
    fetchAll(() => supabase.from('customers').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('invoices').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('invoice_items').select('*').order('sort_order', { ascending: true })),
    fetchAll(() => supabase.from('bed_order_forms').select('*'), { tieBreaker: 'invoice_item_id' }),
    fetchAll(() => supabase.from('sofa_order_forms').select('*'), { tieBreaker: 'invoice_item_id' }),
    fetchAll(() => supabase.from('invoice_payments').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('warranties').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('warranty_complaints').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('warranty_complaint_logs').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('service_charges').select('*').order('created_at', { ascending: false })),
    fetchAll(() => supabase.from('service_charge_payments').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false })),
    role === 'admin'
      ? supabase.from('invoice_revisions').select('*').order('revision_date', { ascending: false })
      : Promise.resolve({ data: [] as DbInvoiceRevisionRow[], error: null }),
    role === 'admin'
      ? supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100)
      : Promise.resolve({ data: [] as DbActivityLogRow[], error: null }),
    fetchAll(() => supabase.from('production_status_logs').select('*').order('created_at', { ascending: false })),
  ]);

  const criticalErrors = [
    showroomsRes.error,
    staffRes.error,
    customersRes.error,
    invoicesRes.error,
    itemsRes.error,
    paymentsRes.error,
    warrantiesRes.error,
    complaintsRes.error,
    serviceChargesRes.error,
  ].filter(Boolean);

  if (criticalErrors.length > 0) {
    throw new Error(criticalErrors[0]?.message || 'Failed to load workspace data from Supabase.');
  }

  const dbShowrooms = (showroomsRes.data || []) as DbShowroomRow[];
  const dbSequences = (sequencesRes.data || []) as DbShowroomSequenceRow[];
  const seqByShowroomId = new Map(dbSequences.map((s) => [s.showroom_id, s.next_invoice_seq]));
  const showrooms = dbShowrooms.map((sr) => mapDbShowroom(sr, seqByShowroomId.get(sr.id) ?? 1));

  const showroomCodeById = new Map(showrooms.map((sr) => [sr.id, sr.code]));
  const showroomNameByCode = new Map(showrooms.map((sr) => [sr.code, sr.name]));

  const dbInvoices = (invoicesRes.data || []) as DbInvoiceRow[];
  const invoiceCountByStaffId = new Map<string, number>();
  for (const inv of dbInvoices) {
    const owner = inv.salesperson_id || inv.created_by;
    if (owner) {
      invoiceCountByStaffId.set(owner, (invoiceCountByStaffId.get(owner) || 0) + 1);
    }
  }

  const dbStaff = (staffRes.data || []) as DbStaffProfileRow[];
  const staff = dbStaff.map((row) => mapDbStaffMember(row, showroomCodeById, invoiceCountByStaffId));
  const staffNameById = new Map(staff.map((m) => [m.id, m.name]));
  // Deleted accounts: keep showing their name on the records they created (best-effort; table may not exist yet).
  try {
    const { data: archived } = await supabase.from('deleted_staff_archive').select('id, full_name');
    for (const a of (archived || []) as Array<{ id: string; full_name: string }>) {
      if (!staffNameById.has(a.id)) staffNameById.set(a.id, a.full_name);
    }
  } catch {
    // ignore: archive is optional until the Phase 2 migration is applied
  }

  const settings = settingsRes.data
    ? mapDbCompanySettings(settingsRes.data as DbCompanySettingsRow)
    : {
        companyName: 'COMFORT FURNITURE SOLUTION',
        tagline: 'Sales & Order System',
        defaultVatRate: 7.5,
        headOfficePhone: '+880 2-9884512',
        headOfficeEmail: 'orders@comfortfurniture.com.bd',
        termsVersion: 'Master v1.0',
        warrantyNote:
          'Covers defects in material or workmanship of frame and foam under normal use during the warranty period.',
      };

  const products = ((productsRes.data || []) as DbProductTemplateRow[]).map(mapDbProductTemplate);
  const customers = ((customersRes.data || []) as DbCustomerRow[]).map((c) => mapDbCustomer(c, staffNameById));

  const dbBedForms = (bedFormsRes.data || []) as DbBedOrderFormRow[];
  const dbSofaForms = (sofaFormsRes.data || []) as DbSofaOrderFormRow[];
  const dbItems = (itemsRes.data || []) as DbInvoiceItemRow[];
  const dbComplaints = (complaintsRes.data || []) as DbWarrantyComplaintRow[];

  // Collect all private storage paths and batch-sign them
  const orderMediaPaths: string[] = [];
  for (const f of [...dbBedForms, ...dbSofaForms]) {
    if (f.drawing_path) orderMediaPaths.push(f.drawing_path);
    if (f.reference_image_path) orderMediaPaths.push(f.reference_image_path);
    if (Array.isArray(f.reference_photos)) {
      for (const rp of f.reference_photos) {
        if (rp?.storage_path) orderMediaPaths.push(rp.storage_path);
      }
    }
    if (f.customer_signature_path) orderMediaPaths.push(f.customer_signature_path);
    if (f.staff_signature_path) orderMediaPaths.push(f.staff_signature_path);
  }
  for (const item of dbItems) {
    if (item.drawing_path) orderMediaPaths.push(item.drawing_path);
    if (item.reference_image_path) orderMediaPaths.push(item.reference_image_path);
    if (Array.isArray(item.reference_photos)) {
      for (const rp of item.reference_photos) {
        if (rp?.storage_path) orderMediaPaths.push(rp.storage_path);
      }
    }
    if (item.customer_signature_path) orderMediaPaths.push(item.customer_signature_path);
    if (item.staff_signature_path) orderMediaPaths.push(item.staff_signature_path);
  }
  for (const inv of dbInvoices) {
    const rawOtherMedia =
      inv.additional_details && typeof inv.additional_details === 'object'
        ? (inv.additional_details as Record<string, any>).__otherMedia
        : null;
    if (rawOtherMedia && typeof rawOtherMedia === 'object') {
      for (const entry of Object.values(rawOtherMedia as Record<string, OtherItemMediaFallback>)) {
        if (entry?.drawingPath) orderMediaPaths.push(entry.drawingPath);
        if (entry?.referenceImagePath) orderMediaPaths.push(entry.referenceImagePath);
        if (entry?.customerSignaturePath) orderMediaPaths.push(entry.customerSignaturePath);
        if (entry?.staffSignaturePath) orderMediaPaths.push(entry.staffSignaturePath);
      }
    }
  }
  const warrantyPhotoPaths: string[] = [];
  for (const clm of dbComplaints) {
    for (const p of clm.photo_paths || []) {
      if (p) warrantyPhotoPaths.push(p);
    }
  }

  const [orderMediaUrls, warrantyPhotoUrls] = await Promise.all([
    getSignedUrlMap(ORDER_MEDIA_BUCKET, orderMediaPaths),
    getSignedUrlMap(WARRANTY_PHOTOS_BUCKET, warrantyPhotoPaths),
  ]);

  const invoices = assembleInvoices({
    invoices: dbInvoices,
    items: dbItems,
    bedForms: dbBedForms,
    sofaForms: dbSofaForms,
    payments: (paymentsRes.data || []) as DbInvoicePaymentRow[],
    revisions: (revisionsRes.data || []) as DbInvoiceRevisionRow[],
    productionLogs: prodLogsRes.error ? [] : ((prodLogsRes.data || []) as DbProductionStatusLogRow[]),
    showroomCodeById,
    staffNameById,
    orderMediaUrls,
  });

  const invoicesById = new Map(invoices.map((i) => [i.id, i]));
  const customersById = new Map(customers.map((c) => [c.id, c]));

  const { warranties, serviceCharges } = assembleWarrantiesAndServiceCharges({
    warranties: (warrantiesRes.data || []) as DbWarrantyRow[],
    complaints: dbComplaints,
    complaintLogs: (complaintLogsRes.data || []) as DbWarrantyComplaintLogRow[],
    serviceCharges: (serviceChargesRes.data || []) as DbServiceChargeRow[],
    servicePayments: (servicePaymentsRes.data || []) as DbServiceChargePaymentRow[],
    invoicesById,
    customersById,
    showroomCodeById,
    staffNameById,
    warrantyPhotoUrls,
  });

  const activities = ((activitiesRes.data || []) as DbActivityLogRow[]).map((a) =>
    mapDbActivityLog(a, showroomNameByCode)
  );

  return {
    showrooms,
    staff,
    customers,
    invoices,
    warranties,
    serviceCharges,
    products,
    activities,
    settings,
    syncedAt: new Date().toISOString(),
  };
}

// ============================================================================
// Stage 3.1: Showrooms, Customers, Company Settings
// ============================================================================

export async function saveShowroomDb(
  input: Omit<Showroom, 'id'> & { id?: string },
  expectedUpdatedAt?: string
): Promise<Showroom> {
  const payload = {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    subtitle: input.subtitle.trim() || 'Showroom Branch',
    address: input.address.trim(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    status: input.status,
    monthly_target: input.monthlyTarget ?? null,
  };

  if (input.id && UUID_RE.test(input.id)) {
    let query = supabase.from('showrooms').update(payload).eq('id', input.id);
    if (expectedUpdatedAt) {
      query = query.eq('updated_at', expectedUpdatedAt);
    }
    const { data, error } = await query.select('*').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      throw new ConcurrencyConflictError(
        'This showroom was modified by another user. Data has been refreshed—please review and save again.'
      );
    }
    const { data: seqRow } = await supabase
      .from('showroom_sequences')
      .select('next_invoice_seq')
      .eq('showroom_id', data.id)
      .maybeSingle();
    return mapDbShowroom(data as DbShowroomRow, seqRow?.next_invoice_seq ?? input.nextSequence);
  }

  const { data, error } = await supabase.from('showrooms').insert(payload).select('*').single();
  if (error) throw new Error(error.message);
  return mapDbShowroom(data as DbShowroomRow, 1);
}

export async function updateSettingsDb(settings: CompanySettings, actorId: string): Promise<CompanySettings> {
  const { data, error } = await supabase
    .from('company_settings')
    .update({
      company_name: settings.companyName.trim(),
      tagline: settings.tagline.trim(),
      default_vat_rate: Math.max(0, Number(settings.defaultVatRate) || 0),
      head_office_phone: settings.headOfficePhone.trim(),
      head_office_email: settings.headOfficeEmail.trim(),
      terms_version: settings.termsVersion.trim(),
      warranty_note: settings.warrantyNote.trim(),
      updated_by: actorId,
    })
    .eq('id', 1)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapDbCompanySettings(data as DbCompanySettingsRow);
}

export async function createCustomerDb(
  customer: Omit<Customer, 'id'>,
  staffNameById: Map<string, string>
): Promise<Customer> {
  const { data, error } = await supabase
    .from('customers')
    .insert({
      name: customer.name.trim(),
      phone: customer.phone.trim(),
      normalized_phone: customer.normalizedPhone || null,
      address: customer.address.trim(),
      email: customer.email?.trim() || null,
      notes: customer.notes?.trim() || '',
      change_log: [],
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapDbCustomer(data as DbCustomerRow, staffNameById);
}

export async function updateCustomerDb(params: {
  customerId: string;
  updates: CustomerUpdates & { normalizedPhone?: string };
  nextChangeLogEntry: CustomerChange;
  existingChangeLog: CustomerChange[];
  expectedUpdatedAt?: string;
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

  let query = supabase.from('customers').update(patch).eq('id', params.customerId);
  if (params.expectedUpdatedAt) {
    query = query.eq('updated_at', params.expectedUpdatedAt);
  }
  const { data, error } = await query.select('*').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    throw new ConcurrencyConflictError(
      'This customer profile was updated by another user. Refreshed latest profile—please review and retry.'
    );
  }
  return mapDbCustomer(data as DbCustomerRow, params.staffNameById);
}

// ============================================================================
// Stage 3.2 & 3.3 & Stage 4: Invoices, Order Forms, Payments, Delivery, Revisions
// ============================================================================

async function syncDraftItemsAndForms(params: {
  invoiceId: string;
  showroomId: string;
  showroomCode: string;
  forms: OrderForm[];
  otherItems: OtherProductItem[];
}): Promise<Record<string, OtherItemMediaFallback>> {
  const { invoiceId, showroomId, showroomCode, forms, otherItems } = params;

  const { data: existingItemRows, error: fetchErr } = await supabase
    .from('invoice_items')
    .select('id')
    .eq('invoice_id', invoiceId);
  if (fetchErr) throw new Error(fetchErr.message);

  const existingIds = new Set((existingItemRows || []).map((r: { id: string }) => r.id));
  const keptIds = new Set<string>();
  const otherMediaFallbackMap: Record<string, OtherItemMediaFallback> = {};

  const combined: Array<{ item: OrderForm | OtherProductItem; sortOrder: number }> = [
    ...forms.map((item, idx) => ({ item, sortOrder: idx + 1 })),
    ...otherItems.map((item, idx) => ({ item, sortOrder: forms.length + idx + 1 })),
  ];

  for (const { item, sortOrder } of combined) {
    const isFormItem = 'formType' in item;
    let realItemId = item.id;
    let resolvedOtherPaths: FormMediaPaths | undefined;

    if (!isFormItem && UUID_RE.test(item.id) && existingIds.has(item.id)) {
      resolvedOtherPaths = await resolveFormMediaPaths({
        form: item,
        showroomCode,
        invoiceId,
        itemId: item.id,
      });
    }

    const payload = toDbInvoiceItemPayload(
      item,
      invoiceId,
      showroomId,
      sortOrder,
      !isFormItem ? resolvedOtherPaths : undefined
    );

    if (UUID_RE.test(item.id) && existingIds.has(item.id)) {
      const { error: updErr } = await supabase.from('invoice_items').update(payload).eq('id', item.id);
      if (updErr) {
        if (!isFormItem && resolvedOtherPaths && isMissingSchemaColumnError(updErr.message)) {
          const corePayload = toDbInvoiceItemPayload(item, invoiceId, showroomId, sortOrder);
          const { error: retryErr } = await supabase.from('invoice_items').update(corePayload).eq('id', item.id);
          if (retryErr) throw new Error(retryErr.message);
          const fallbackEntry = toOtherItemMediaFallback(item as OtherProductItem, resolvedOtherPaths);
          if (fallbackEntry) otherMediaFallbackMap[item.id] = fallbackEntry;
        } else {
          throw new Error(updErr.message);
        }
      }
      keptIds.add(item.id);
    } else {
      const { data: insertedItem, error: insErr } = await supabase
        .from('invoice_items')
        .insert(payload)
        .select('id')
        .single();
      if (insErr) throw new Error(insErr.message);
      realItemId = insertedItem.id;
      keptIds.add(realItemId);

      if (!isFormItem) {
        const other = item as OtherProductItem;
        const paths = await resolveFormMediaPaths({
          form: other,
          showroomCode,
          invoiceId,
          itemId: realItemId,
        });
        const mediaPatch: Record<string, unknown> = {
          drawing_path: paths.drawingPath || null,
          reference_image_name: paths.referencePhotos?.[0]?.name || other.referenceImageName || null,
          reference_image_path: paths.referenceImagePath || null,
          reference_photos: paths.referencePhotos || [],
          acknowledged: Boolean(other.acknowledged),
          customer_signature_path: paths.customerSignaturePath || null,
          staff_signature_path: paths.staffSignaturePath || null,
          sign_date: nullableDate(other.signDate),
        };
        const hasAny =
          Boolean(
            paths.drawingPath ||
              paths.referenceImagePath ||
              (paths.referencePhotos && paths.referencePhotos.length > 0) ||
              other.referenceImageName ||
              other.acknowledged ||
              paths.customerSignaturePath ||
              paths.staffSignaturePath ||
              other.signDate
          );
        if (hasAny) {
          const { error: mediaUpdErr } = await supabase
            .from('invoice_items')
            .update(mediaPatch)
            .eq('id', realItemId);
          if (mediaUpdErr) {
            if (isMissingSchemaColumnError(mediaUpdErr.message)) {
              const fallbackEntry = toOtherItemMediaFallback(other, paths);
              if (fallbackEntry) otherMediaFallbackMap[realItemId] = fallbackEntry;
            } else {
              throw new Error(mediaUpdErr.message);
            }
          }
        }
      }
    }

    if (isFormItem) {
      const paths = await resolveFormMediaPaths({
        form: item,
        showroomCode,
        invoiceId,
        itemId: realItemId,
      });
      if (item.formType === 'bed') {
        const bedPayload = toDbBedFormPayload(item as BedOrderForm, realItemId, showroomId, paths);
        const { error: bedErr } = await supabase
          .from('bed_order_forms')
          .upsert(bedPayload, { onConflict: 'invoice_item_id' });
        if (bedErr) throw new Error(bedErr.message);
      } else {
        const sofaPayload = toDbSofaFormPayload(item as SofaOrderForm, realItemId, showroomId, paths);
        const { error: sofaErr } = await supabase
          .from('sofa_order_forms')
          .upsert(sofaPayload, { onConflict: 'invoice_item_id' });
        if (sofaErr) throw new Error(sofaErr.message);
      }
    }
  }

  for (const staleId of existingIds) {
    if (!keptIds.has(staleId)) {
      const { error: delErr } = await supabase.from('invoice_items').delete().eq('id', staleId);
      if (delErr) throw new Error(delErr.message);
    }
  }

  return otherMediaFallbackMap;
}

export async function saveInvoiceDb(params: {
  invoice: Invoice;
  existing: Invoice | undefined;
  showroomId: string;
  actorId: string;
  finalize: boolean;
  revisionReason?: string;
  initialAdvancePayment?: Omit<PaymentRecord, 'id' | 'receiptNo'>;
}): Promise<{ invoiceId: string; invoiceNo: string }> {
  const { invoice, existing, showroomId, actorId, finalize, revisionReason, initialAdvancePayment } = params;
  const wasFinalized = existing?.status === 'Finalized';

  if (!wasFinalized) {
    // Path A: Brand-new Draft OR updating an existing Draft (then optional finalize via RPC)
    const headerPayload = {
      showroom_id: showroomId,
      customer_id: invoice.customerId,
      salesperson_id: invoice.salespersonId || actorId,
      salesperson_name: invoice.staffName,
      invoice_date: nullableDate(invoice.invoiceDate) || new Date().toISOString().slice(0, 10),
      expected_delivery_date: nullableDate(invoice.expectedDeliveryDate) || new Date().toISOString().slice(0, 10),
      delivery_time: invoice.deliveryTime || null,
      delivery_notes: invoice.deliveryNotes || '',
      customer_name_snapshot: invoice.customerName.trim(),
      customer_phone_snapshot: invoice.customerPhone.trim(),
      customer_address_snapshot: invoice.customerAddress.trim(),
      customer_email_snapshot: invoice.customerEmail?.trim() || null,
      additional_details: buildDbAdditionalDetails(invoice, finalize),
      delivery_fee: Math.max(0, Number(invoice.deliveryFee) || 0),
      vat_rate: Math.max(0, Number(invoice.vatRate) || 0),
      discount: Math.max(0, Number(invoice.discount) || 0),
      payment_notes: invoice.paymentNotes || '',
      // The representative can be changed while the invoice is still a draft.
      ...(existing && existing.status !== 'Finalized' && invoice.salespersonId
        ? { salesperson_id: invoice.salespersonId, salesperson_name: invoice.staffName }
        : {}),
    };

    let realInvoiceId = invoice.id;
    let currentInvoiceNo = invoice.invoiceNo;

    if (existing && UUID_RE.test(existing.id)) {
      let query = supabase.from('invoices').update(headerPayload).eq('id', existing.id);
      if (existing.updatedAtIso) {
        query = query.eq('updated_at', existing.updatedAtIso);
      }
      const { data: updInv, error: updErr } = await query.select('id, invoice_no').maybeSingle();
      if (updErr) throw new Error(updErr.message);
      if (!updInv) {
        throw new ConcurrencyConflictError(
          'This draft invoice was updated by another user. Latest data has been loaded—please review and save again.'
        );
      }
      realInvoiceId = updInv.id;
      currentInvoiceNo = updInv.invoice_no;
    } else {
      currentInvoiceNo = makeDraftNumber(invoice.showroomCode);
      const { data: insInv, error: insErr } = await supabase
        .from('invoices')
        .insert({
          ...headerPayload,
          invoice_no: currentInvoiceNo,
          created_by: actorId,
          status: 'Draft',
          voided: false,
          delivery_status: invoice.deliveryStatus || 'Pending',
        })
        .select('id, invoice_no')
        .single();
      if (insErr) throw new Error(insErr.message);
      realInvoiceId = insInv.id;
      currentInvoiceNo = insInv.invoice_no;
    }

    const otherMediaFallbackMap = await syncDraftItemsAndForms({
      invoiceId: realInvoiceId,
      showroomId,
      showroomCode: invoice.showroomCode,
      forms: invoice.forms,
      otherItems: invoice.otherItems || [],
    });

    if (Object.keys(otherMediaFallbackMap).length > 0) {
      const { error: fallbackErr } = await supabase
        .from('invoices')
        .update({
          additional_details: buildDbAdditionalDetails(invoice, finalize, otherMediaFallbackMap),
        })
        .eq('id', realInvoiceId);
      if (fallbackErr) throw new Error(fallbackErr.message);
    }

    if (finalize) {
      const { data: finalizedInv, error: finErr } = await supabase.rpc('rpc_finalize_invoice', {
        p_invoice_id: realInvoiceId,
        p_revision_note: revisionReason?.trim() || 'Finalized invoice & locked sequential ID',
      });
      if (finErr) throw new Error(finErr.message);
      if (finalizedInv && typeof finalizedInv.invoice_no === 'string') {
        currentInvoiceNo = finalizedInv.invoice_no;
      }

      if (initialAdvancePayment && initialAdvancePayment.amount > 0) {
        await recordInvoicePaymentDb({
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

  // Path B: Editing an ALREADY-Finalized invoice through audited RPCs (zero silent edits)
  if (!existing) {
    throw new Error('Existing finalized invoice reference missing.');
  }

  // Optimistic concurrency check before invoking audited finalized RPCs
  if (existing.updatedAtIso) {
    const { data: currentRow, error: curErr } = await supabase
      .from('invoices')
      .select('updated_at, voided')
      .eq('id', existing.id)
      .maybeSingle();
    if (curErr) throw new Error(curErr.message);
    if (!currentRow) throw new Error('Invoice no longer exists.');
    if (currentRow.voided) throw new Error('Voided invoices cannot be modified.');
    if (currentRow.updated_at !== existing.updatedAtIso) {
      throw new ConcurrencyConflictError(
        'Another user modified this finalized invoice while you were editing. Workspace refreshed—please review before saving again.'
      );
    }
  }

  const auditReason = revisionReason?.trim() || 'Updated finalized invoice details/specifications';

  const headerChanged =
    existing.expectedDeliveryDate !== invoice.expectedDeliveryDate ||
    (existing.deliveryTime || '') !== (invoice.deliveryTime || '') ||
    (existing.deliveryNotes || '') !== (invoice.deliveryNotes || '') ||
    Number(existing.deliveryFee) !== Number(invoice.deliveryFee) ||
    Number(existing.vatRate) !== Number(invoice.vatRate) ||
    Number(existing.discount) !== Number(invoice.discount) ||
    (existing.paymentNotes || '') !== (invoice.paymentNotes || '') ||
    existing.customerName !== invoice.customerName ||
    existing.customerPhone !== invoice.customerPhone ||
    existing.customerAddress !== invoice.customerAddress ||
    (existing.customerEmail || '') !== (invoice.customerEmail || '') ||
    JSON.stringify(existing.additionalDetails || {}) !== JSON.stringify(invoice.additionalDetails || {});

  if (headerChanged) {
    const { error: hdrErr } = await supabase.rpc('rpc_edit_finalized_invoice', {
      p_invoice_id: existing.id,
      p_patch: {
        expected_delivery_date: nullableDate(invoice.expectedDeliveryDate) || existing.expectedDeliveryDate,
        delivery_time: invoice.deliveryTime || '',
        delivery_notes: invoice.deliveryNotes || '',
        delivery_fee: Math.max(0, Number(invoice.deliveryFee) || 0),
        vat_rate: Math.max(0, Number(invoice.vatRate) || 0),
        discount: Math.max(0, Number(invoice.discount) || 0),
        payment_notes: invoice.paymentNotes || '',
        customer_name_snapshot: invoice.customerName.trim(),
        customer_phone_snapshot: invoice.customerPhone.trim(),
        customer_address_snapshot: invoice.customerAddress.trim(),
        customer_email_snapshot: invoice.customerEmail?.trim() || null,
        additional_details: invoice.additionalDetails || {},
      },
      p_reason: auditReason,
    });
    if (hdrErr) throw new Error(hdrErr.message);
  }

  const prevFormsById = new Map(existing.forms.map((f) => [f.id, f]));
  const prevOthersById = new Map((existing.otherItems || []).map((o) => [o.id, o]));

  for (let idx = 0; idx < invoice.forms.length; idx += 1) {
    const form = invoice.forms[idx];
    const prevForm = prevFormsById.get(form.id);

    if (!prevForm || !UUID_RE.test(form.id)) {
      // Newly added form on a finalized invoice -> insert via rpc_add_finalized_item, then upload media if present
      const { data: insertedItem, error: addErr } = await supabase.rpc('rpc_add_finalized_item', {
        p_invoice_id: existing.id,
        p_item: toDbInvoiceItemPayload(form, existing.id, showroomId, idx + 1),
        p_form:
          form.formType === 'bed'
            ? toDbBedFormPayload(form as BedOrderForm, existing.id, showroomId, {})
            : toDbSofaFormPayload(form as SofaOrderForm, existing.id, showroomId, {}),
        p_reason: auditReason,
      });
      if (addErr) throw new Error(addErr.message);

      const newItemId = insertedItem?.id as string;
      const paths = await resolveFormMediaPaths({
        form,
        showroomCode: invoice.showroomCode,
        invoiceId: existing.id,
        itemId: newItemId,
      });
      if (
        paths.drawingPath ||
        paths.referenceImagePath ||
        (paths.referencePhotos && paths.referencePhotos.length > 0) ||
        paths.customerSignaturePath ||
        paths.staffSignaturePath
      ) {
        const { error: mediaErr } = await supabase.rpc('rpc_edit_finalized_order_form', {
          p_item_id: newItemId,
          p_form_kind: form.formType,
          p_patch: {
            drawing_path: paths.drawingPath || null,
            reference_image_name: paths.referencePhotos?.[0]?.name || form.referenceImageName || null,
            reference_image_path: paths.referenceImagePath || null,
            reference_photos: paths.referencePhotos || [],
            customer_signature_path: paths.customerSignaturePath || null,
            staff_signature_path: paths.staffSignaturePath || null,
          },
          p_reason: auditReason,
        });
        if (mediaErr) throw new Error(mediaErr.message);
      }
      continue;
    }

    const itemCoreChanged =
      prevForm.productName !== form.productName ||
      (prevForm.productTitle || '') !== (form.productTitle || '') ||
      prevForm.productType !== form.productType ||
      (prevForm.description || '') !== (form.description || '') ||
      (prevForm.additionalSpecs || '') !== (form.additionalSpecs || '') ||
      (prevForm.productNotes || '') !== (form.productNotes || '') ||
      Number(prevForm.quantity || 1) !== Number(form.quantity || 1) ||
      Number(prevForm.unitPrice) !== Number(form.unitPrice) ||
      Number(prevForm.warrantyMonths || 0) !== Number(form.warrantyMonths || 0);

    if (itemCoreChanged) {
      const { error: itemErr } = await supabase.rpc('rpc_edit_finalized_item', {
        p_item_id: form.id,
        p_patch: {
          product_name: form.productName,
          product_title: form.productTitle || '',
          product_type: form.productType,
          description: form.description || '',
          additional_specs: form.additionalSpecs || '',
          product_notes: form.productNotes || '',
          quantity: Math.max(1, Number(form.quantity) || 1),
          unit_price: Math.max(0, Number(form.unitPrice) || 0),
          warranty_months: Math.max(0, Number(form.warrantyMonths) || 0),
        },
        p_reason: auditReason,
      });
      if (itemErr) throw new Error(itemErr.message);
    }

    const hasMediaChange =
      isDataImageUrl(form.drawingDataUrl) ||
      isDataImageUrl(form.referenceImageDataUrl) ||
      isDataImageUrl(form.customerSignatureDataUrl) ||
      isDataImageUrl(form.staffSignatureDataUrl) ||
      (form.referencePhotos || []).some((rp) => isDataImageUrl(rp.dataUrl)) ||
      (prevForm.referencePhotos || []).length !== (form.referencePhotos || []).length ||
      (prevForm.referenceImageDataUrl && !form.referenceImageDataUrl) ||
      (prevForm.customerSignatureDataUrl && !form.customerSignatureDataUrl) ||
      (prevForm.staffSignatureDataUrl && !form.staffSignatureDataUrl);

    if (JSON.stringify(prevForm) !== JSON.stringify(form) || hasMediaChange) {
      const paths = await resolveFormMediaPaths({
        form,
        showroomCode: invoice.showroomCode,
        invoiceId: existing.id,
        itemId: form.id,
      });
      const patch =
        form.formType === 'bed'
          ? toDbBedFormPayload(form as BedOrderForm, form.id, showroomId, paths)
          : toDbSofaFormPayload(form as SofaOrderForm, form.id, showroomId, paths);
      delete patch.invoice_item_id;
      delete patch.showroom_id;

      const { error: formErr } = await supabase.rpc('rpc_edit_finalized_order_form', {
        p_item_id: form.id,
        p_form_kind: form.formType,
        p_patch: patch,
        p_reason: auditReason,
      });
      if (formErr) throw new Error(formErr.message);
    }
  }

  const otherList = invoice.otherItems || [];
  const otherMediaFallbackMap: Record<string, OtherItemMediaFallback> = {};
  for (let idx = 0; idx < otherList.length; idx += 1) {
    const item = otherList[idx];
    const prevOther = prevOthersById.get(item.id);
    if (!prevOther || !UUID_RE.test(item.id)) {
      const { data: insertedItem, error: addErr } = await supabase.rpc('rpc_add_finalized_item', {
        p_invoice_id: existing.id,
        p_item: toDbInvoiceItemPayload(item, existing.id, showroomId, invoice.forms.length + idx + 1),
        p_form: null,
        p_reason: auditReason,
      });
      if (addErr) throw new Error(addErr.message);

      const newItemId = (insertedItem?.id as string) || '';
      if (newItemId) {
        const paths = await resolveFormMediaPaths({
          form: item,
          showroomCode: invoice.showroomCode,
          invoiceId: existing.id,
          itemId: newItemId,
        });
        const hasAny =
          Boolean(
            paths.drawingPath ||
              paths.referenceImagePath ||
              (paths.referencePhotos && paths.referencePhotos.length > 0) ||
              item.referenceImageName ||
              item.acknowledged ||
              paths.customerSignaturePath ||
              paths.staffSignaturePath ||
              item.signDate
          );
        if (hasAny) {
          const { error: mediaErr } = await supabase.rpc('rpc_edit_finalized_item', {
            p_item_id: newItemId,
            p_patch: {
              drawing_path: paths.drawingPath || null,
              reference_image_name: paths.referencePhotos?.[0]?.name || item.referenceImageName || null,
              reference_image_path: paths.referenceImagePath || null,
              reference_photos: paths.referencePhotos || [],
              acknowledged: Boolean(item.acknowledged),
              customer_signature_path: paths.customerSignaturePath || null,
              staff_signature_path: paths.staffSignaturePath || null,
              sign_date: nullableDate(item.signDate),
            },
            p_reason: auditReason,
          });
          if (mediaErr) {
            if (isMissingSchemaColumnError(mediaErr.message)) {
              const fallbackEntry = toOtherItemMediaFallback(item, paths);
              if (fallbackEntry) otherMediaFallbackMap[newItemId] = fallbackEntry;
            } else {
              throw new Error(mediaErr.message);
            }
          }
        }
      }
      continue;
    }

    if (JSON.stringify(prevOther) !== JSON.stringify(item)) {
      const paths = await resolveFormMediaPaths({
        form: item,
        showroomCode: invoice.showroomCode,
        invoiceId: existing.id,
        itemId: item.id,
      });
      const basePatch = {
        other_category: item.category,
        product_name: item.productName,
        description: item.description || '',
        quantity: Math.max(1, Number(item.quantity) || 1),
        unit_price: Math.max(0, Number(item.unitPrice) || 0),
        warranty_months: Math.max(0, Number(item.warrantyMonths) || 0),
        referred_by_staff_id: item.referredByStaffId || '',
        referred_by_staff_name: item.referredByStaffName || null,
      };
      const mediaPatch = {
        drawing_path: paths.drawingPath || null,
        reference_image_name: paths.referencePhotos?.[0]?.name || item.referenceImageName || null,
        reference_image_path: paths.referenceImagePath || null,
        reference_photos: paths.referencePhotos || [],
        acknowledged: Boolean(item.acknowledged),
        customer_signature_path: paths.customerSignaturePath || null,
        staff_signature_path: paths.staffSignaturePath || null,
        sign_date: nullableDate(item.signDate),
      };
      const { error: itemErr } = await supabase.rpc('rpc_edit_finalized_item', {
        p_item_id: item.id,
        p_patch: { ...basePatch, ...mediaPatch },
        p_reason: auditReason,
      });
      if (itemErr) {
        if (isMissingSchemaColumnError(itemErr.message)) {
          const { error: retryErr } = await supabase.rpc('rpc_edit_finalized_item', {
            p_item_id: item.id,
            p_patch: basePatch,
            p_reason: auditReason,
          });
          if (retryErr) throw new Error(retryErr.message);
          const fallbackEntry = toOtherItemMediaFallback(item, paths);
          if (fallbackEntry) otherMediaFallbackMap[item.id] = fallbackEntry;
        } else {
          throw new Error(itemErr.message);
        }
      }
    }
  }

  if (Object.keys(otherMediaFallbackMap).length > 0) {
    const { error: fallbackHdrErr } = await supabase.rpc('rpc_edit_finalized_invoice', {
      p_invoice_id: existing.id,
      p_patch: {
        additional_details: buildDbAdditionalDetails(invoice, true, otherMediaFallbackMap),
      },
      p_reason: auditReason,
    });
    if (fallbackHdrErr) throw new Error(fallbackHdrErr.message);
  }

  return { invoiceId: existing.id, invoiceNo: existing.invoiceNo };
}

export async function removeFinalizedItemDb(itemId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('rpc_remove_finalized_item', {
    p_item_id: itemId,
    p_reason: reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function recordInvoicePaymentDb(params: {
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

  const { error } = await supabase.rpc('rpc_record_invoice_payment', {
    p_invoice_id: params.invoiceId,
    p_amount: Math.round(params.amount * 100) / 100,
    p_method: params.method,
    p_stage: params.stage,
    p_payment_date: isoTimestamp,
    p_note: params.note || '',
  });
  if (error) throw new Error(error.message);
}

export async function editInvoicePaymentDb(params: {
  paymentId: string;
  amount: number;
  method: string;
  stage: string | null;
  note: string;
  reason: string;
}): Promise<PaymentRecord> {
  const { data, error } = await supabase.rpc('rpc_edit_invoice_payment', {
    p_payment_id: params.paymentId,
    p_amount: Math.round(params.amount * 100) / 100,
    p_method: params.method.trim(),
    p_stage: params.stage || null,
    p_note: params.note || '',
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Payment update did not return a record.');
  return mapDbInvoicePayment(data as DbInvoicePaymentRow);
}

export async function updateInvoiceDeliveryDb(params: {
  invoiceId: string;
  deliveryDate: string;
  status: Invoice['deliveryStatus'];
  deliveryNotes?: string;
  expectedDeliveryDate?: string;
  isFinalized: boolean;
}): Promise<void> {
  if (params.expectedDeliveryDate) {
    if (params.isFinalized) {
      const { error: hdrErr } = await supabase.rpc('rpc_edit_finalized_invoice', {
        p_invoice_id: params.invoiceId,
        p_patch: {
          expected_delivery_date: nullableDate(params.expectedDeliveryDate),
          delivery_notes: params.deliveryNotes || '',
        },
        p_reason: params.deliveryNotes?.trim() || 'Updated expected delivery date',
      });
      if (hdrErr) throw new Error(hdrErr.message);
    } else {
      const { error: draftErr } = await supabase
        .from('invoices')
        .update({
          expected_delivery_date: nullableDate(params.expectedDeliveryDate),
          delivery_notes: params.deliveryNotes || '',
        })
        .eq('id', params.invoiceId);
      if (draftErr) throw new Error(draftErr.message);
    }
  }

  const effectiveDate =
    params.status === 'Delivered'
      ? nullableDate(params.deliveryDate) || new Date().toISOString().slice(0, 10)
      : nullableDate(params.deliveryDate);

  const noteOrDefault =
    params.deliveryNotes?.trim() ||
    (params.isFinalized ? `Delivery status updated to ${params.status}` : null);

  const { error } = await supabase.rpc('rpc_update_invoice_delivery', {
    p_invoice_id: params.invoiceId,
    p_delivery_date: effectiveDate,
    p_status: params.status,
    p_note: noteOrDefault,
  });
  if (error) throw new Error(error.message);
}

export async function updateItemDeliveryDb(params: {
  itemId: string;
  deliveryDate: string;
  status: Invoice['deliveryStatus'];
  deliveryNote?: string;
  isFinalized: boolean;
}): Promise<void> {
  const effectiveDate =
    params.status === 'Delivered'
      ? nullableDate(params.deliveryDate) || new Date().toISOString().slice(0, 10)
      : nullableDate(params.deliveryDate);

  const noteOrDefault =
    params.deliveryNote?.trim() ||
    (params.isFinalized ? `Product delivery marked ${params.status}` : null);

  const { error } = await supabase.rpc('rpc_update_item_delivery', {
    p_invoice_item_id: params.itemId,
    p_delivery_date: effectiveDate,
    p_status: params.status,
    p_delivery_note: noteOrDefault,
  });
  if (error) throw new Error(error.message);
}

export async function updateInvoiceRevisionDb(params: {
  invoice: Invoice;
  updates: Record<string, unknown>;
  reason: string;
}): Promise<void> {
  if (params.invoice.status === 'Finalized') {
    const patch: Record<string, unknown> = {};
    if (params.updates.expectedDeliveryDate !== undefined) {
      patch.expected_delivery_date = nullableDate(String(params.updates.expectedDeliveryDate));
    }
    if (params.updates.customerName !== undefined) patch.customer_name_snapshot = params.updates.customerName;
    if (params.updates.customerPhone !== undefined) patch.customer_phone_snapshot = params.updates.customerPhone;
    if (params.updates.customerAddress !== undefined) patch.customer_address_snapshot = params.updates.customerAddress;
    if (params.updates.customerEmail !== undefined) patch.customer_email_snapshot = params.updates.customerEmail || null;
    if (params.updates.additionalDetails !== undefined) patch.additional_details = params.updates.additionalDetails;
    if (params.updates.deliveryFee !== undefined) patch.delivery_fee = Number(params.updates.deliveryFee) || 0;
    if (params.updates.vatRate !== undefined) patch.vat_rate = Number(params.updates.vatRate) || 0;
    if (params.updates.discount !== undefined) patch.discount = Number(params.updates.discount) || 0;
    if (params.updates.paymentNotes !== undefined) patch.payment_notes = params.updates.paymentNotes;
    if (params.updates.deliveryNotes !== undefined) patch.delivery_notes = params.updates.deliveryNotes;

    const { error } = await supabase.rpc('rpc_edit_finalized_invoice', {
      p_invoice_id: params.invoice.id,
      p_patch: patch,
      p_reason: params.reason.trim(),
    });
    if (error) throw new Error(error.message);
    return;
  }

  // Draft invoice header update
  const patch: Record<string, unknown> = {};
  if (params.updates.expectedDeliveryDate !== undefined) {
    patch.expected_delivery_date = nullableDate(String(params.updates.expectedDeliveryDate));
  }
  if (params.updates.customerName !== undefined) patch.customer_name_snapshot = params.updates.customerName;
  if (params.updates.customerPhone !== undefined) patch.customer_phone_snapshot = params.updates.customerPhone;
  if (params.updates.customerAddress !== undefined) patch.customer_address_snapshot = params.updates.customerAddress;
  if (params.updates.customerEmail !== undefined) patch.customer_email_snapshot = params.updates.customerEmail || null;
  if (params.updates.additionalDetails !== undefined) patch.additional_details = params.updates.additionalDetails;
  if (params.updates.deliveryFee !== undefined) patch.delivery_fee = Number(params.updates.deliveryFee) || 0;
  if (params.updates.vatRate !== undefined) patch.vat_rate = Number(params.updates.vatRate) || 0;
  if (params.updates.discount !== undefined) patch.discount = Number(params.updates.discount) || 0;
  if (params.updates.paymentNotes !== undefined) patch.payment_notes = params.updates.paymentNotes;
  if (params.updates.deliveryNotes !== undefined) patch.delivery_notes = params.updates.deliveryNotes;

  const { error } = await supabase.from('invoices').update(patch).eq('id', params.invoice.id);
  if (error) throw new Error(error.message);
}

export async function voidInvoiceDb(invoiceId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('rpc_void_invoice', {
    p_invoice_id: invoiceId,
    p_reason: reason.trim() || 'Voided by Central Admin',
  });
  if (error) throw new Error(error.message);
}

export async function deleteDraftInvoiceDb(invoiceId: string): Promise<void> {
  const { error } = await supabase
    .from('invoices')
    .delete()
    .eq('id', invoiceId)
    .eq('status', 'Draft');
  if (error) throw new Error(error.message);
}

// ============================================================================
// Stage 3.4 & Stage 4: Warranties, Complaints, Service Charges & Activity Logs
// ============================================================================

export async function ensureWarrantyRecordForItemDb(params: {
  invoiceId: string;
  itemId: string;
  warranties: WarrantyRecord[];
}): Promise<string> {
  const existing = params.warranties.find(
    (w) => w.dbWarrantyId && (w.formId === params.itemId || w.id === params.itemId)
  );
  if (existing?.dbWarrantyId) return existing.dbWarrantyId;

  const { data, error } = await supabase
    .from('warranties')
    .select('id')
    .eq('invoice_item_id', params.itemId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.id) return data.id;

  // Finalizing the invoice auto-creates warranty rows; if the invoice wasn't finalized yet, inform user clearly
  throw new Error(
    'This product does not have a registered warranty entitlement yet (finalize the invoice or confirm warranty duration > 0 months).'
  );
}

export async function registerWarrantyComplaintDb(params: {
  warrantyId: string;
  showroomCode: string;
  complaintDate: string;
  problemDesc: string;
  photoFiles: File[];
}): Promise<DbWarrantyComplaintRow> {
  let uploadedPaths: string[] = [];
  if (params.photoFiles.length > 0) {
    const folderKey = `pending-${Date.now()}`;
    uploadedPaths = await uploadWarrantyComplaintFiles({
      showroomCode: params.showroomCode,
      complaintIdOrKey: folderKey,
      files: params.photoFiles,
    });
  }

  const { data, error } = await supabase.rpc('rpc_register_warranty_complaint', {
    p_warranty_id: params.warrantyId,
    p_complaint_date: nullableDate(params.complaintDate) || new Date().toISOString().slice(0, 10),
    p_problem_desc: params.problemDesc.trim(),
    p_photo_paths: uploadedPaths,
  });
  if (error) throw new Error(error.message);
  return data as DbWarrantyComplaintRow;
}

export async function updateWarrantyComplaintDb(params: {
  complaintId: string;
  showroomCode: string;
  action: 'accept' | 'note' | 'complete' | 'reject' | 'attach_photos';
  inspectionNotes?: string;
  rejectionReason?: string;
  photoFiles?: File[];
}): Promise<DbWarrantyComplaintRow> {
  let appendedPaths: string[] | null = null;
  if (params.photoFiles && params.photoFiles.length > 0) {
    appendedPaths = await uploadWarrantyComplaintFiles({
      showroomCode: params.showroomCode,
      complaintIdOrKey: params.complaintId,
      files: params.photoFiles,
    });
  }

  const { data, error } = await supabase.rpc('rpc_update_warranty_complaint', {
    p_complaint_id: params.complaintId,
    p_action: params.action,
    p_inspection_notes: params.inspectionNotes ?? null,
    p_rejection_reason: params.rejectionReason ?? null,
    p_append_photo_paths: appendedPaths,
  });
  if (error) throw new Error(error.message);
  return data as DbWarrantyComplaintRow;
}

export async function upsertServiceChargeDb(params: {
  complaintDbId: string;
  description: string;
  chargeAmount: number;
}): Promise<DbServiceChargeRow | null> {
  const { data, error } = await supabase.rpc('rpc_upsert_service_charge', {
    p_complaint_id: params.complaintDbId,
    p_description: params.description.trim(),
    p_charge_amount: Math.max(0, Number(params.chargeAmount) || 0),
  });
  if (error) throw new Error(error.message);
  return (data as DbServiceChargeRow | null) || null;
}

export async function recordServiceChargePaymentDb(params: {
  serviceChargeDbId: string;
  amount: number;
  method: string;
  date: string;
  note?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('rpc_record_service_charge_payment', {
    p_service_charge_id: params.serviceChargeDbId,
    p_amount: Math.round(params.amount * 100) / 100,
    p_method: params.method,
    p_payment_date: nullableDate(params.date) || new Date().toISOString().slice(0, 10),
    p_note: params.note?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function logActivityDb(params: {
  eventType: ActivityEvent['type'];
  message: string;
  invoiceId?: string | null;
  showroomId?: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc('rpc_log_activity', {
    p_event_type: params.eventType,
    p_message: params.message,
    p_invoice_id: params.invoiceId || null,
    p_showroom_id: params.showroomId || null,
  });
  if (error) {
    // Non-fatal auxiliary audit logging error
    console.warn('Activity log write skipped:', error.message);
  }
}

// ============================================================================
// Factory Manager (Strictly Non-Financial), Production Tracking & Daily Notices
// ============================================================================

export async function loadFactoryOrdersDataset(): Promise<FactoryOrder[]> {
  const { data, error } = await supabase.rpc('rpc_get_factory_orders');
  if (error) throw new Error(error.message);
  const rows = (Array.isArray(data) ? data : []) as DbFactoryOrderJsonRow[];

  const mediaPaths: string[] = [];
  for (const row of rows) {
    for (const item of row.items || []) {
      const sources = [item, item.bed_form, item.sofa_form];
      for (const s of sources) {
        if (!s) continue;
        if (s.reference_image_path) mediaPaths.push(s.reference_image_path);
        if (s.customer_signature_path) mediaPaths.push(s.customer_signature_path);
        if (s.staff_signature_path) mediaPaths.push(s.staff_signature_path);
        if (Array.isArray(s.reference_photos)) {
          for (const rp of s.reference_photos) {
            if (rp?.storage_path) mediaPaths.push(rp.storage_path);
          }
        }
      }
    }
  }

  const orderMediaUrls = await getSignedUrlMap(ORDER_MEDIA_BUCKET, mediaPaths);
  return mapDbFactoryOrders(rows, orderMediaUrls);
}

export async function updateProductionStatusDb(params: {
  invoiceId: string;
  status: ProductionStatus;
  note: string;
}): Promise<void> {
  const { error } = await supabase.rpc('rpc_update_production_status', {
    p_invoice_id: params.invoiceId,
    p_status: params.status,
    p_note: params.note.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function syncDailyAdminNotificationsDb(): Promise<void> {
  await supabase.rpc('rpc_sync_daily_admin_notifications');
}

export async function getDailyOperationsNoticesDb(dateIso?: string): Promise<DailyOperationsNotice> {
  const { data, error } = await supabase.rpc('rpc_get_daily_operations_notices', {
    p_date: dateIso || null,
  });
  if (error) throw new Error(error.message);
  const raw = (data || {}) as {
    date?: string;
    branches?: Array<{
      showroom_id: string;
      showroom_code: string;
      showroom_name: string;
      deliveries?: Array<Record<string, unknown>>;
    }>;
    measurement_requests?: Array<Record<string, unknown>>;
    customer_complaints?: Array<Record<string, unknown>>;
  };

  return {
    date: String(raw.date || dateIso || ''),
    branches: (raw.branches || []).map((b) => ({
      showroomId: b.showroom_id,
      showroomCode: b.showroom_code,
      showroomName: b.showroom_name,
      deliveries: (b.deliveries || []).map((d) => ({
        invoiceId: String(d.invoice_id || ''),
        invoiceNo: String(d.invoice_no || ''),
        deliveryTime: String(d.delivery_time || 'Flexible'),
        deliveryStatus: (d.delivery_status as Invoice['deliveryStatus']) || 'Pending',
        productionStatus: (d.production_status as ProductionStatus) || 'Not Started',
        expectedDeliveryDate: String(d.expected_delivery_date || ''),
        customerName: String(d.customer_name || ''),
        customerPhone: String(d.customer_phone || ''),
        customerAddress: String(d.customer_address || ''),
        paymentNote: String(d.payment_note || ''),
        paymentStatus: String(d.payment_status || 'Unpaid'),
        dueAmount: Number(d.due_amount) || 0,
        deliveryNotes: String(d.delivery_notes || ''),
        deliveryInstructions: String(d.delivery_instructions || ''),
        salespersonName: String(d.salesperson_name || ''),
        customerRequests: String(d.customer_requests || ''),
      })),
    })),
    measurementRequests: (raw.measurement_requests || []).map((m) => ({
      id: String(m.id || ''),
      requestCode: String(m.request_code || ''),
      showroomId: String(m.showroom_id || ''),
      showroomCode: String(m.showroom_code || ''),
      showroomName: String(m.showroom_name || ''),
      customerName: String(m.customer_name || ''),
      customerPhone: String(m.customer_phone || ''),
      address: String(m.address || ''),
      preferredDate: String(m.preferred_date || ''),
      preferredTime: String(m.preferred_time || ''),
      productSummary: String(m.product_summary || ''),
      notes: String(m.notes || ''),
      status: (m.status as MeasurementRequest['status']) || 'Pending',
      createdByName: String(m.created_by_name || ''),
    })),
    customerComplaints: (raw.customer_complaints || []).map((c) => ({
      complaintId: String(c.complaint_id || ''),
      complaintCode: String(c.complaint_code || ''),
      showroomCode: String(c.showroom_code || ''),
      showroomName: String(c.showroom_name || ''),
      invoiceId: String(c.invoice_id || ''),
      invoiceNo: String(c.invoice_no || ''),
      customerName: String(c.customer_name || ''),
      customerPhone: String(c.customer_phone || ''),
      productName: String(c.product_name || ''),
      status: (c.status as WarrantyRecord['status']) || 'New Complaint',
      complaintDate: String(c.complaint_date || ''),
      problemDesc: String(c.problem_desc || ''),
    })),
  };
}

export async function createMeasurementRequestDb(params: {
  showroomId?: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  address: string;
  preferredDate: string;
  preferredTime: string;
  productSummary: string;
  notes: string;
}): Promise<MeasurementRequest> {
  const { data, error } = await supabase.rpc('rpc_create_measurement_request', {
    p_showroom_id: params.showroomId || null,
    p_customer_id: params.customerId || null,
    p_customer_name: params.customerName.trim(),
    p_customer_phone: params.customerPhone.trim(),
    p_address: params.address.trim(),
    p_preferred_date: params.preferredDate,
    p_preferred_time: params.preferredTime.trim(),
    p_product_summary: params.productSummary.trim(),
    p_notes: params.notes.trim(),
  });
  if (error) throw new Error(error.message);
  const r = data as Record<string, unknown>;
  return {
    id: String(r.id || ''),
    requestCode: String(r.request_code || ''),
    showroomId: String(r.showroom_id || ''),
    showroomCode: '',
    showroomName: '',
    customerName: String(r.customer_name || ''),
    customerPhone: String(r.customer_phone || ''),
    address: String(r.address || ''),
    preferredDate: String(r.preferred_date || ''),
    preferredTime: String(r.preferred_time || ''),
    productSummary: String(r.product_summary || ''),
    notes: String(r.notes || ''),
    status: (r.status as MeasurementRequest['status']) || 'Pending',
    createdByName: String(r.created_by_name || ''),
  };
}

export async function updateMeasurementStatusDb(
  id: string,
  status: MeasurementRequest['status']
): Promise<void> {
  const { error } = await supabase.rpc('rpc_update_measurement_status', {
    p_id: id,
    p_status: status,
  });
  if (error) throw new Error(error.message);
}

export async function setDeliveryTimeDb(invoiceId: string, time: string): Promise<void> {
  const { error } = await supabase.rpc('rpc_set_delivery_time', { p_invoice_id: invoiceId, p_time: time });
  if (error) throw new Error(error.message);
}

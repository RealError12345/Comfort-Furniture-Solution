import { formatAuditTimestamp, formatShortDate } from '../data/seedData';
import {
  ActivityEvent,
  BedOrderForm,
  CompanySettings,
  Customer,
  CustomerChange,
  DeliveryStatus,
  FactoryOrder,
  FormMediaPaths,
  Invoice,
  InvoiceAdditionalDetails,
  OrderForm,
  OtherProductCategory,
  OtherProductItem,
  PaymentRecord,
  PaymentStage,
  ProductTemplate,
  ProductionStatus,
  ProductionStatusLog,
  ReferencePhoto,
  RevisionEntry,
  ServiceChargeRecord,
  ServicePaymentEntry,
  Showroom,
  SofaOrderForm,
  SofaTypeItem,
  StaffMember,
  UserRole,
  WarrantyRecord,
} from '../types';
import {
  MAX_REFERENCE_PHOTOS,
  RawDbReferencePhoto,
  normalizeReferencePhotosFromDb,
} from '../utils/referencePhotos';
import { computeServiceChargeAmounts } from '../utils/serviceCharges';
import { formatWarrantyPeriodText } from '../utils/warranty';

// ============================================================================
// Raw Database Row Shapes (matching PostgreSQL schema 0002..202612190001)
// ============================================================================

export interface DbShowroomRow {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  address: string;
  phone: string;
  email: string;
  status: 'Active' | 'Inactive';
  monthly_target: number | string | null;
  updated_at?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geofence_radius_m?: number | null;
  attendance_code_required?: boolean | null;
}

export interface DbShowroomSequenceRow {
  showroom_id: string;
  next_invoice_seq: number;
  next_receipt_seq: number;
  next_warranty_seq: number;
  next_complaint_seq: number;
  next_service_seq: number;
}

export interface DbStaffProfileRow {
  id: string;
  full_name: string;
  initials: string;
  username: string;
  login_email: string;
  role: UserRole;
  role_title: string;
  showroom_id: string | null;
  status: 'Active' | 'Inactive';
  last_login_at: string | null;
  password_updated_at: string | null;
  created_at: string | null;
}

export interface DbCompanySettingsRow {
  id: number;
  company_name: string;
  tagline: string;
  default_vat_rate: number | string;
  head_office_phone: string;
  head_office_email: string;
  terms_version: string;
  warranty_note: string;
  updated_at?: string | null;
}

export interface DbProductTemplateRow {
  id: string;
  category: 'bed' | 'sofa' | 'other';
  other_category: OtherProductCategory | null;
  name: string;
  product_type: string;
  dimensions: string;
  material: string;
  default_fabric: string;
  base_price: number | string;
  warranty_months: number;
  is_active: boolean;
}

export interface DbCustomerRow {
  id: string;
  name: string;
  phone: string;
  normalized_phone: string | null;
  address: string;
  email: string | null;
  notes?: string | null;
  change_log?: CustomerChange[] | null;
  created_by: string | null;
  created_at: string | null;
  updated_at?: string | null;
}

export interface DbInvoiceRow {
  id: string;
  invoice_no: string;
  showroom_id: string;
  customer_id: string;
  salesperson_id: string | null;
  salesperson_name: string;
  created_by: string;
  last_edited_by: string | null;
  last_edited_at: string | null;
  invoice_date: string;
  expected_delivery_date: string;
  actual_delivery_date: string | null;
  delivery_time: string | null;
  delivery_status: DeliveryStatus;
  delivery_notes: string;
  production_status?: ProductionStatus | null;
  production_updated_at?: string | null;
  production_updated_by_name?: string | null;
  production_note?: string | null;
  customer_name_snapshot: string;
  customer_phone_snapshot: string;
  customer_address_snapshot: string;
  customer_email_snapshot: string | null;
  additional_details: InvoiceAdditionalDetails | null;
  status: 'Draft' | 'Finalized';
  voided: boolean;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
  delivery_fee: number | string;
  vat_rate: number | string;
  discount: number | string;
  payment_notes: string;
  created_at: string | null;
  updated_at?: string | null;
}

export interface DbInvoiceItemRow {
  id: string;
  invoice_id: string;
  showroom_id: string;
  sort_order: number;
  item_kind: 'bed' | 'sofa' | 'other';
  other_category: OtherProductCategory | null;
  product_type: string;
  product_name: string;
  product_title: string | null;
  description: string;
  additional_specs: string | null;
  product_notes: string | null;
  quantity: number;
  unit_price: number | string;
  warranty_months: number;
  referred_by_staff_id: string | null;
  referred_by_staff_name: string | null;
  delivery_status: DeliveryStatus;
  actual_delivery_date: string | null;
  delivery_note: string | null;
  drawing_path?: string | null;
  reference_image_name?: string | null;
  reference_image_path?: string | null;
  reference_photos?: RawDbReferencePhoto[] | null;
  acknowledged?: boolean | null;
  customer_signature_path?: string | null;
  staff_signature_path?: string | null;
  sign_date?: string | null;
}

export interface OtherItemMediaFallback {
  drawingPath?: string | null;
  referenceImageName?: string | null;
  referenceImagePath?: string | null;
  acknowledged?: boolean | null;
  customerSignaturePath?: string | null;
  staffSignaturePath?: string | null;
  signDate?: string | null;
}

export interface DbBedOrderFormRow {
  invoice_item_id: string;
  showroom_id: string;
  form_status: 'Completed' | 'Unfinished';
  ready_stock: boolean;
  customised: boolean;
  bed_size: BedOrderForm['bedSize'];
  length: string;
  width: string;
  size_note: string;
  height_from_floor: string;
  leg_height: string;
  leg_type: string;
  bedhead_mode: 'STANDARD' | 'CUSTOMISED';
  bedhead_height: string;
  bedhead_thickness: string;
  bedhead_design: string;
  bedhead_swing: string;
  bedhead_width: string;
  bedhead_other: string;
  slat_mode: 'STANDARD' | 'CUSTOMISED';
  slat_height: string;
  slat_thickness: string;
  slat_mattress_space: string;
  slat_other: string;
  fabric_body: string;
  fabric_seat: string;
  fabric_back_cushion: string;
  fabric_small_cushion: string;
  bed_storage: 'YES' | 'NO';
  storage_left: boolean;
  storage_right: boolean;
  storage_location_note: string;
  drawing_path: string | null;
  reference_image_name: string | null;
  reference_image_path: string | null;
  reference_photos?: RawDbReferencePhoto[] | null;
  acknowledged: boolean;
  customer_signature_path: string | null;
  staff_signature_path: string | null;
  sign_date: string | null;
}

export interface DbProductionStatusLogRow {
  id: string;
  invoice_id: string;
  showroom_id: string;
  previous_status: ProductionStatus | null;
  new_status: ProductionStatus;
  note: string;
  actor_name: string;
  actor_role: 'factory_manager' | 'admin';
  is_admin_correction: boolean;
  created_at: string;
}

export interface DbFactoryOrderJsonRow {
  id: string;
  invoice_no: string;
  showroom_id: string;
  showroom_code: string;
  showroom_name: string;
  salesperson_name: string;
  invoice_date: string;
  expected_delivery_date: string;
  actual_delivery_date: string | null;
  delivery_time: string | null;
  delivery_status: DeliveryStatus;
  delivery_notes: string;
  production_status: ProductionStatus;
  production_updated_at: string | null;
  production_updated_by_name: string | null;
  production_note: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_email: string | null;
  additional_details: InvoiceAdditionalDetails | null;
  items: Array<
    DbInvoiceItemRow & {
      bed_form?: DbBedOrderFormRow | null;
      sofa_form?: DbSofaOrderFormRow | null;
    }
  >;
  production_logs?: DbProductionStatusLogRow[];
}

export interface DbSofaOrderFormRow {
  invoice_item_id: string;
  showroom_id: string;
  form_status: 'Completed' | 'Unfinished';
  ready_stock: boolean;
  customised: boolean;
  seating_config: string;
  sofa_types: SofaTypeItem[] | null;
  sofa_details: SofaOrderForm['sofaDetails'] | null;
  divan_spec: SofaOrderForm['divanSpec'] | null;
  seater_rows: Array<{ label: string; size: string }> | null;
  seat_height: string;
  frame_spec: SofaOrderForm['frameSpec'] | null;
  leg_spec: SofaOrderForm['legSpec'] | null;
  foam_spec: SofaOrderForm['foamSpec'] | null;
  cushion_spec: SofaOrderForm['cushionSpec'] | null;
  fabric_body: string;
  fabric_seat: string;
  fabric_back_pillow: string;
  fabric_cushion: string;
  extra_note: string;
  drawing_path: string | null;
  reference_image_name: string | null;
  reference_image_path: string | null;
  reference_photos?: RawDbReferencePhoto[] | null;
  acknowledged: boolean;
  customer_signature_path: string | null;
  staff_signature_path: string | null;
  sign_date: string | null;
}

export interface DbProductionStatusLogRow {
  id: string;
  invoice_id: string;
  showroom_id: string;
  previous_status: ProductionStatus | null;
  new_status: ProductionStatus;
  note: string;
  actor_name: string;
  actor_role: 'factory_manager' | 'admin';
  is_admin_correction: boolean;
  created_at: string;
}

export interface DbFactoryOrderJsonRow {
  id: string;
  invoice_no: string;
  showroom_id: string;
  showroom_code: string;
  showroom_name: string;
  salesperson_name: string;
  invoice_date: string;
  expected_delivery_date: string;
  actual_delivery_date: string | null;
  delivery_time: string | null;
  delivery_status: DeliveryStatus;
  delivery_notes: string;
  production_status: ProductionStatus;
  production_updated_at: string | null;
  production_updated_by_name: string | null;
  production_note: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_email: string | null;
  additional_details: InvoiceAdditionalDetails | null;
  items: Array<
    DbInvoiceItemRow & {
      bed_form?: DbBedOrderFormRow | null;
      sofa_form?: DbSofaOrderFormRow | null;
    }
  >;
  production_logs?: DbProductionStatusLogRow[];
}

export interface DbInvoicePaymentRow {
  id: string;
  invoice_id: string;
  showroom_id: string;
  receipt_no: string;
  payment_date: string;
  amount: number | string;
  method: string;
  stage: PaymentStage | null;
  note: string;
  recorded_by: string;
  recorded_by_name: string;
  entry_type?: 'payment' | 'reversal';
  created_at?: string | null;
}

export interface DbInvoiceRevisionRow {
  id: string;
  invoice_id: string;
  showroom_id: string;
  revision_date: string;
  note: string;
  actor_id: string | null;
  actor_name: string;
}

export interface DbWarrantyRow {
  id: string;
  warranty_code: string;
  invoice_id: string;
  invoice_item_id: string;
  showroom_id: string;
  customer_id: string;
  product_name: string;
  product_spec: string;
  duration_months: number;
  delivery_date: string | null;
  is_active_record: boolean;
  created_at: string | null;
  updated_at?: string | null;
}

export interface DbWarrantyComplaintRow {
  id: string;
  complaint_code: string;
  warranty_id: string;
  showroom_id: string;
  complaint_date: string;
  status: WarrantyRecord['status'];
  problem_desc: string;
  inspection_notes: string;
  rejection_reason: string;
  photo_paths: string[] | null;
  created_by: string | null;
  accepted_by: string | null;
  accepted_at: string | null;
  completed_by: string | null;
  completed_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
  created_at: string | null;
}

export interface DbWarrantyComplaintLogRow {
  id: string;
  complaint_id: string;
  showroom_id: string;
  actor_id: string | null;
  actor_label: string;
  action: string;
  created_at: string;
}

export interface DbServiceChargeRow {
  id: string;
  service_code: string;
  complaint_id: string;
  showroom_id: string;
  customer_id: string;
  invoice_id: string;
  product_name: string;
  description: string;
  charge_amount: number | string;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface DbServiceChargePaymentRow {
  id: string;
  service_charge_id: string;
  showroom_id: string;
  amount: number | string;
  payment_date: string;
  method: string;
  note: string | null;
  recorded_by: string;
  recorded_by_name: string;
  entry_type?: 'payment' | 'reversal';
  created_at: string;
}

export interface DbActivityLogRow {
  id: string;
  actor_id: string | null;
  actor_name: string;
  showroom_id: string | null;
  showroom_code: string;
  event_type: ActivityEvent['type'];
  message: string;
  invoice_id: string | null;
  invoice_no: string | null;
  created_at: string;
}

// ============================================================================
// Formatting & Normalization Helpers
// ============================================================================

const num = (v: number | string | null | undefined, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function toIsoDateOnly(value: string | null | undefined): string {
  if (!value) return '';
  const s = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function formatDbTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return formatAuditTimestamp(d);
}

export function nullableDate(value: string | undefined | null): string | null {
  const trimmed = (value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

// ============================================================================
// DB Row -> Frontend Model Mappers
// ============================================================================

export function mapDbShowroom(row: DbShowroomRow, nextSeq = 1): Showroom {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    subtitle: row.subtitle || '',
    address: row.address,
    phone: row.phone,
    email: row.email,
    status: row.status,
    nextSequence: nextSeq >= 1 ? nextSeq : 1,
    monthlyTarget: row.monthly_target !== null && row.monthly_target !== undefined ? num(row.monthly_target) : undefined,
    updatedAtIso: row.updated_at || undefined,
    latitude: row.latitude ?? undefined,
    longitude: row.longitude ?? undefined,
    geofenceRadiusM: row.geofence_radius_m ?? 150,
    attendanceCodeRequired: row.attendance_code_required ?? false,
  };
}

export function mapDbStaffMember(
  row: DbStaffProfileRow,
  showroomCodeById: Map<string, string>,
  invoiceCountByStaffId: Map<string, number>
): StaffMember {
  return {
    id: row.id,
    name: row.full_name,
    initials: row.initials,
    username: row.username || undefined,
    email: row.login_email,
    appRole: row.role,
    roleTitle: row.role_title,
    showroomCode: row.showroom_id ? showroomCodeById.get(row.showroom_id) || '' : '',
    status: row.status,
    invoicesCreated: invoiceCountByStaffId.get(row.id) || 0,
    createdAt: row.created_at ? formatShortDate(row.created_at) : formatShortDate(new Date().toISOString()),
    createdAtIso: row.created_at ? row.created_at.slice(0, 10) : undefined,
    invoiceScope: (row as { invoice_scope?: 'showroom' | 'assigned' }).invoice_scope || 'showroom',
    weeklyOff: (row as { weekly_off?: StaffMember['weeklyOff'] }).weekly_off || [],
    lastLoginAt: row.last_login_at ? formatDbTimestamp(row.last_login_at) : undefined,
    passwordUpdatedAt: row.password_updated_at ? formatShortDate(row.password_updated_at) : undefined,
    lastActive: row.last_login_at ? formatShortDate(row.last_login_at) : 'Account provisioned (never logged in)',
  };
}

export function mapDbCompanySettings(row: DbCompanySettingsRow): CompanySettings {
  return {
    companyName: row.company_name,
    tagline: row.tagline,
    defaultVatRate: num(row.default_vat_rate, 7.5),
    headOfficePhone: row.head_office_phone,
    headOfficeEmail: row.head_office_email,
    termsVersion: row.terms_version,
    warrantyNote: row.warranty_note,
  };
}

export function mapDbProductTemplate(row: DbProductTemplateRow): ProductTemplate {
  return {
    id: row.id,
    category: row.category,
    otherCategory: row.other_category || undefined,
    name: row.name,
    productType: row.product_type,
    dimensions: row.dimensions || '',
    material: row.material || '',
    defaultFabric: row.default_fabric || '',
    basePrice: num(row.base_price, 0),
    warrantyMonths: Number(row.warranty_months) || 0,
  };
}

export function mapDbCustomer(row: DbCustomerRow, staffNameById: Map<string, string>): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    normalizedPhone: row.normalized_phone || undefined,
    address: row.address || '',
    email: row.email || undefined,
    notes: row.notes || undefined,
    createdAt: row.created_at ? toIsoDateOnly(row.created_at) : undefined,
    createdBy: row.created_by ? staffNameById.get(row.created_by) || 'Showroom Staff' : undefined,
    changeLog: Array.isArray(row.change_log) ? row.change_log : [],
    updatedAtIso: row.updated_at || undefined,
  };
}

function mapMediaFields(
  row: Pick<
    DbBedOrderFormRow,
    'drawing_path' | 'reference_image_name' | 'reference_image_path' | 'reference_photos' | 'customer_signature_path' | 'staff_signature_path'
  >,
  signedUrls: Map<string, string>
): {
  drawingDataUrl?: string;
  referenceImageName?: string;
  referenceImageDataUrl?: string;
  referencePhotos: ReferencePhoto[];
  customerSignatureDataUrl?: string;
  staffSignatureDataUrl?: string;
  mediaPaths: FormMediaPaths;
} {
  const drawingPath = row.drawing_path || undefined;
  const referenceImagePath = row.reference_image_path || undefined;
  const customerSignaturePath = row.customer_signature_path || undefined;
  const staffSignaturePath = row.staff_signature_path || undefined;
  const referencePhotos = normalizeReferencePhotosFromDb({
    rawPhotos: row.reference_photos,
    legacyPath: referenceImagePath,
    legacyName: row.reference_image_name,
    signedUrls,
  });

  return {
    drawingDataUrl: drawingPath ? signedUrls.get(drawingPath) : undefined,
    referenceImageName: referencePhotos[0]?.name || row.reference_image_name || undefined,
    referenceImageDataUrl: referencePhotos[0]?.dataUrl || (referenceImagePath ? signedUrls.get(referenceImagePath) : undefined),
    referencePhotos,
    customerSignatureDataUrl: customerSignaturePath ? signedUrls.get(customerSignaturePath) : undefined,
    staffSignatureDataUrl: staffSignaturePath ? signedUrls.get(staffSignaturePath) : undefined,
    mediaPaths: {
      drawingPath,
      referenceImagePath: referencePhotos[0]?.storagePath || referenceImagePath,
      referencePhotos: referencePhotos
        .filter((p) => Boolean(p.storagePath))
        .map((p, idx) => ({
          id: p.id,
          name: p.name,
          storage_path: p.storagePath!,
          note: p.note,
          sort_order: idx,
        })),
      customerSignaturePath,
      staffSignaturePath,
    },
  };
}

export function mapDbBedOrderForm(
  item: DbInvoiceItemRow,
  form: DbBedOrderFormRow | undefined,
  orderMediaUrls: Map<string, string>
): BedOrderForm {
  const media = form
    ? mapMediaFields(form, orderMediaUrls)
    : { mediaPaths: {} as FormMediaPaths };
  return {
    id: item.id,
    formType: 'bed',
    status: form?.form_status || 'Unfinished',
    productType: item.product_type || '',
    productName: item.product_name || '',
    productTitle: item.product_title || undefined,
    description: item.description || undefined,
    additionalSpecs: item.additional_specs || undefined,
    productNotes: item.product_notes || undefined,
    quantity: Math.max(1, Number(item.quantity) || 1),
    readyStock: Boolean(form?.ready_stock),
    customised: form ? Boolean(form.customised) : false,
    unitPrice: num(item.unit_price, 0),
    bedSize: form?.bed_size ?? '',
    length: form?.length || '',
    width: form?.width || '',
    sizeNote: form?.size_note || '',
    heightFromFloor: form?.height_from_floor || '',
    legHeight: form?.leg_height || '',
    legType: form?.leg_type || '',
    bedheadMode: form?.bedhead_mode ?? '',
    bedheadHeight: form?.bedhead_height || '',
    bedheadThickness: form?.bedhead_thickness || '',
    bedheadDesign: form?.bedhead_design || '',
    bedheadSwing: form?.bedhead_swing || '',
    bedheadWidth: form?.bedhead_width || '',
    bedheadOther: form?.bedhead_other || '',
    slatMode: form?.slat_mode ?? '',
    slatHeight: form?.slat_height || '',
    slatThickness: form?.slat_thickness || '',
    slatMattressSpace: form?.slat_mattress_space || '',
    slatOther: form?.slat_other || '',
    fabricBody: form?.fabric_body || '',
    fabricSeat: form?.fabric_seat || '',
    fabricBackCushion: form?.fabric_back_cushion || '',
    fabricSmallCushion: form?.fabric_small_cushion || '',
    bedStorage: form?.bed_storage ?? '',
    storageLeft: Boolean(form?.storage_left),
    storageRight: Boolean(form?.storage_right),
    storageLocationNote: form?.storage_location_note || '',
    ...media,
    acknowledged: Boolean(form?.acknowledged),
    signDate: toIsoDateOnly(form?.sign_date),
    warrantyMonths: Number(item.warranty_months) || 0,
    deliveryStatus: item.delivery_status || 'Pending',
    actualDeliveryDate: toIsoDateOnly(item.actual_delivery_date) || undefined,
    deliveryNote: item.delivery_note || undefined,
  };
}

const DEFAULT_SOFA_CUSHION_ROW = { number: '', size: '', swing: '', filling: '', piping: '', zip: '' };

export function mapDbSofaOrderForm(
  item: DbInvoiceItemRow,
  form: DbSofaOrderFormRow | undefined,
  orderMediaUrls: Map<string, string>
): SofaOrderForm {
  const media = form
    ? mapMediaFields(form, orderMediaUrls)
    : { mediaPaths: {} as FormMediaPaths };
  return {
    id: item.id,
    formType: 'sofa',
    status: form?.form_status || 'Unfinished',
    productType: item.product_type || '',
    productName: item.product_name || '',
    productTitle: item.product_title || undefined,
    description: item.description || undefined,
    additionalSpecs: item.additional_specs || undefined,
    productNotes: item.product_notes || undefined,
    quantity: Math.max(1, Number(item.quantity) || 1),
    readyStock: Boolean(form?.ready_stock),
    customised: form ? Boolean(form.customised) : false,
    unitPrice: num(item.unit_price, 0),
    seatingConfig: form?.seating_config || '',
    sofaTypes: Array.isArray(form?.sofa_types) ? form!.sofa_types : [],
    sofaDetails: {
      size: form?.sofa_details?.size || '',
      width: form?.sofa_details?.width || '',
      depth: form?.sofa_details?.depth || '',
      seat: form?.sofa_details?.seat || '',
      note: form?.sofa_details?.note || '',
    },
    divanSpec: {
      length: form?.divan_spec?.length || '',
      width: form?.divan_spec?.width || '',
      position: form?.divan_spec?.position ?? '',
      corner: form?.divan_spec?.corner || '',
      seat: form?.divan_spec?.seat ?? '',
      note: form?.divan_spec?.note || '',
    },
    seaterRows: Array.isArray(form?.seater_rows) ? form!.seater_rows : [],
    seatHeight: form?.seat_height || '',
    frameSpec: {
      frameBox: form?.frame_spec?.frameBox || '',
      note: form?.frame_spec?.note || '',
    },
    legSpec: {
      legType: form?.leg_spec?.legType || '',
      legHeight: form?.leg_spec?.legHeight || '',
    },
    foamSpec: {
      foamType: form?.foam_spec?.foamType ?? '',
      note: form?.foam_spec?.note || '',
    },
    cushionSpec: {
      backPillow: { ...DEFAULT_SOFA_CUSHION_ROW, ...(form?.cushion_spec?.backPillow || {}) },
      smallCushion: { ...DEFAULT_SOFA_CUSHION_ROW, ...(form?.cushion_spec?.smallCushion || {}) },
      extraCushion: { ...DEFAULT_SOFA_CUSHION_ROW, ...(form?.cushion_spec?.extraCushion || {}) },
      note: form?.cushion_spec?.note || '',
    },
    fabricBody: form?.fabric_body || '',
    fabricSeat: form?.fabric_seat || '',
    fabricBackPillow: form?.fabric_back_pillow || '',
    fabricCushion: form?.fabric_cushion || '',
    extraNote: form?.extra_note || '',
    ...media,
    acknowledged: Boolean(form?.acknowledged),
    signDate: toIsoDateOnly(form?.sign_date),
    warrantyMonths: Number(item.warranty_months) || 0,
    deliveryStatus: item.delivery_status || 'Pending',
    actualDeliveryDate: toIsoDateOnly(item.actual_delivery_date) || undefined,
    deliveryNote: item.delivery_note || undefined,
  };
}

export function mapDbOtherItem(
  item: DbInvoiceItemRow,
  orderMediaUrls: Map<string, string> = new Map(),
  fallbackMedia?: OtherItemMediaFallback | null
): OtherProductItem {
  const mediaRow = {
    drawing_path: item.drawing_path ?? fallbackMedia?.drawingPath ?? null,
    reference_image_name: item.reference_image_name ?? fallbackMedia?.referenceImageName ?? null,
    reference_image_path: item.reference_image_path ?? fallbackMedia?.referenceImagePath ?? null,
    reference_photos: item.reference_photos ?? null,
    customer_signature_path: item.customer_signature_path ?? fallbackMedia?.customerSignaturePath ?? null,
    staff_signature_path: item.staff_signature_path ?? fallbackMedia?.staffSignaturePath ?? null,
  };
  const hasMedia = Boolean(
    mediaRow.drawing_path ||
      mediaRow.reference_image_name ||
      mediaRow.reference_image_path ||
      (Array.isArray(mediaRow.reference_photos) && mediaRow.reference_photos.length > 0) ||
      mediaRow.customer_signature_path ||
      mediaRow.staff_signature_path
  );
  const media = hasMedia
    ? mapMediaFields(mediaRow, orderMediaUrls)
    : { mediaPaths: {} as FormMediaPaths };
  const acknowledged = Boolean(item.acknowledged ?? fallbackMedia?.acknowledged);
  const signDate = toIsoDateOnly(item.sign_date ?? fallbackMedia?.signDate);

  return {
    id: item.id,
    category: item.other_category || 'Other Furniture',
    productName: item.product_name || '',
    description: item.description || '',
    quantity: Math.max(1, Number(item.quantity) || 1),
    unitPrice: num(item.unit_price, 0),
    warrantyMonths: Number(item.warranty_months) || 0,
    referredByStaffId: item.referred_by_staff_id || undefined,
    referredByStaffName: item.referred_by_staff_name || undefined,
    ...media,
    ...(acknowledged ? { acknowledged: true } : {}),
    ...(signDate ? { signDate } : {}),
    deliveryStatus: item.delivery_status || 'Pending',
    actualDeliveryDate: toIsoDateOnly(item.actual_delivery_date) || undefined,
    deliveryNote: item.delivery_note || undefined,
  };
}

export function mapDbInvoicePayment(row: DbInvoicePaymentRow): PaymentRecord {
  const datePart = toIsoDateOnly(row.payment_date);
  return {
    id: row.id,
    receiptNo: row.receipt_no,
    date: datePart || row.payment_date,
    amount: num(row.amount, 0),
    method: row.method,
    stage: row.stage || undefined,
    note: row.note || '',
    recordedBy: row.recorded_by_name || 'Showroom Staff',
  };
}

export function mapDbInvoiceRevision(row: DbInvoiceRevisionRow): RevisionEntry {
  return {
    date: formatDbTimestamp(row.revision_date),
    note: row.note,
    actor: row.actor_name || 'Showroom Staff',
  };
}

export function mapDbProductionLog(row: DbProductionStatusLogRow): ProductionStatusLog {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    previousStatus: row.previous_status || null,
    newStatus: row.new_status,
    note: row.note || '',
    actorName: row.actor_name || 'Manager',
    actorRole: row.actor_role,
    isAdminCorrection: Boolean(row.is_admin_correction),
    createdAt: formatDbTimestamp(row.created_at),
  };
}

export function assembleInvoices(params: {
  invoices: DbInvoiceRow[];
  items: DbInvoiceItemRow[];
  bedForms: DbBedOrderFormRow[];
  sofaForms: DbSofaOrderFormRow[];
  payments: DbInvoicePaymentRow[];
  revisions: DbInvoiceRevisionRow[];
  productionLogs?: DbProductionStatusLogRow[];
  showroomCodeById: Map<string, string>;
  staffNameById: Map<string, string>;
  orderMediaUrls: Map<string, string>;
}): Invoice[] {
  const bedByItemId = new Map(params.bedForms.map((f) => [f.invoice_item_id, f]));
  const sofaByItemId = new Map(params.sofaForms.map((f) => [f.invoice_item_id, f]));

  const itemsByInvId = new Map<string, DbInvoiceItemRow[]>();
  for (const item of params.items) {
    const list = itemsByInvId.get(item.invoice_id) || [];
    list.push(item);
    itemsByInvId.set(item.invoice_id, list);
  }

  const paymentsByInvId = new Map<string, PaymentRecord[]>();
  for (const p of params.payments) {
    const list = paymentsByInvId.get(p.invoice_id) || [];
    list.push(mapDbInvoicePayment(p));
    paymentsByInvId.set(p.invoice_id, list);
  }

  const revisionsByInvId = new Map<string, RevisionEntry[]>();
  for (const r of params.revisions) {
    const list = revisionsByInvId.get(r.invoice_id) || [];
    list.push(mapDbInvoiceRevision(r));
    revisionsByInvId.set(r.invoice_id, list);
  }

  const prodLogsByInvId = new Map<string, ProductionStatusLog[]>();
  for (const pl of params.productionLogs || []) {
    const list = prodLogsByInvId.get(pl.invoice_id) || [];
    list.push(mapDbProductionLog(pl));
    prodLogsByInvId.set(pl.invoice_id, list);
  }

  return params.invoices.map((row) => {
    const rawAdditional =
      row.additional_details && typeof row.additional_details === 'object'
        ? (row.additional_details as Record<string, any>)
        : undefined;
    const rawOtherMedia =
      rawAdditional && rawAdditional.__otherMedia && typeof rawAdditional.__otherMedia === 'object'
        ? (rawAdditional.__otherMedia as Record<string, OtherItemMediaFallback>)
        : undefined;
    const rowPayments = paymentsByInvId.get(row.id) || [];
    const rawPlannedAdvance =
      row.status === 'Draft' &&
      rowPayments.length === 0 &&
      rawAdditional?.plannedAdvance &&
      typeof rawAdditional.plannedAdvance === 'object' &&
      Number(rawAdditional.plannedAdvance.amount) > 0
        ? {
            amount: Number(rawAdditional.plannedAdvance.amount),
            method: String(rawAdditional.plannedAdvance.method || 'Bank Transfer (BEFTN / NPSB)'),
          }
        : undefined;

    let cleanAdditionalDetails: Record<string, string> | undefined;
    if (rawAdditional) {
      const nextDetails: Record<string, string> = {};
      for (const [key, val] of Object.entries(rawAdditional)) {
        if (key === 'plannedAdvance' || key === '__otherMedia' || val === undefined || val === null) continue;
        nextDetails[key] = String(val);
      }
      if (Object.keys(nextDetails).length > 0) cleanAdditionalDetails = nextDetails;
    }

    const rowItems = (itemsByInvId.get(row.id) || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const forms: OrderForm[] = [];
    const otherItems: OtherProductItem[] = [];

    for (const item of rowItems) {
      if (item.item_kind === 'bed') {
        forms.push(mapDbBedOrderForm(item, bedByItemId.get(item.id), params.orderMediaUrls));
      } else if (item.item_kind === 'sofa') {
        forms.push(mapDbSofaOrderForm(item, sofaByItemId.get(item.id), params.orderMediaUrls));
      } else {
        otherItems.push(mapDbOtherItem(item, params.orderMediaUrls, rawOtherMedia?.[item.id]));
      }
    }

    const showroomCode = params.showroomCodeById.get(row.showroom_id) || '';
    const createdByName = params.staffNameById.get(row.created_by) || row.salesperson_name || 'Showroom Staff';
    const lastEditedByName = row.last_edited_by ? params.staffNameById.get(row.last_edited_by) || undefined : undefined;
    const voidedByName = row.voided_by ? params.staffNameById.get(row.voided_by) || 'Central Admin' : undefined;

    return {
      id: row.id,
      invoiceNo: row.invoice_no,
      showroomCode,
      salespersonId: row.salesperson_id || undefined,
    staffName: row.salesperson_name,
      createdBy: createdByName,
      lastEditedBy: lastEditedByName,
      lastEditedAt: row.last_edited_at ? formatDbTimestamp(row.last_edited_at) : undefined,
      invoiceDate: toIsoDateOnly(row.invoice_date),
      expectedDeliveryDate: toIsoDateOnly(row.expected_delivery_date),
      actualDeliveryDate: toIsoDateOnly(row.actual_delivery_date) || undefined,
      deliveryTime: row.delivery_time || undefined,
      deliveryStatus: row.delivery_status,
      deliveryNotes: row.delivery_notes || '',
      productionStatus: row.production_status || 'Not Started',
      productionUpdatedAt: row.production_updated_at ? formatDbTimestamp(row.production_updated_at) : undefined,
      productionUpdatedBy: row.production_updated_by_name || undefined,
      productionNote: row.production_note || '',
      productionLogs: prodLogsByInvId.get(row.id) || [],
      customerId: row.customer_id,
      customerName: row.customer_name_snapshot,
      customerPhone: row.customer_phone_snapshot,
      customerAddress: row.customer_address_snapshot,
      customerEmail: row.customer_email_snapshot || undefined,
      additionalDetails: cleanAdditionalDetails,
      plannedAdvance: rawPlannedAdvance,
      status: row.status,
      voided: Boolean(row.voided),
      voidedAt: row.voided_at ? formatShortDate(row.voided_at) : undefined,
      voidedBy: voidedByName,
      voidReason: row.void_reason || undefined,
      forms,
      otherItems,
      deliveryFee: num(row.delivery_fee, 0),
      vatRate: num(row.vat_rate, 0),
      discount: num(row.discount, 0),
      payments: rowPayments,
      paymentNotes: row.payment_notes || '',
      revisionLog: revisionsByInvId.get(row.id) || [],
      updatedAtIso: row.updated_at || undefined,
    };
  });
}

export function assembleWarrantiesAndServiceCharges(params: {
  warranties: DbWarrantyRow[];
  complaints: DbWarrantyComplaintRow[];
  complaintLogs: DbWarrantyComplaintLogRow[];
  serviceCharges: DbServiceChargeRow[];
  servicePayments: DbServiceChargePaymentRow[];
  invoicesById: Map<string, Invoice>;
  customersById: Map<string, Customer>;
  showroomCodeById: Map<string, string>;
  staffNameById: Map<string, string>;
  warrantyPhotoUrls: Map<string, string>;
}): { warranties: WarrantyRecord[]; serviceCharges: ServiceChargeRecord[] } {
  const warrantyById = new Map(params.warranties.map((w) => [w.id, w]));
  const complaintById = new Map(params.complaints.map((c) => [c.id, c]));

  const logsByComplaintId = new Map<string, DbWarrantyComplaintLogRow[]>();
  for (const log of params.complaintLogs) {
    const list = logsByComplaintId.get(log.complaint_id) || [];
    list.push(log);
    logsByComplaintId.set(log.complaint_id, list);
  }

  const spByChargeId = new Map<string, ServicePaymentEntry[]>();
  for (const sp of params.servicePayments) {
    const list = spByChargeId.get(sp.service_charge_id) || [];
    list.push({
      id: sp.id,
      amount: num(sp.amount, 0),
      date: toIsoDateOnly(sp.payment_date),
      method: sp.method,
      note: sp.note || undefined,
      recordedBy: sp.recorded_by_name || 'Showroom Staff',
      createdAtIso: sp.created_at,
    });
    spByChargeId.set(sp.service_charge_id, list);
  }

  const chargeByComplaintId = new Map<string, DbServiceChargeRow>();
  for (const sc of params.serviceCharges) {
    chargeByComplaintId.set(sc.complaint_id, sc);
  }

  const serviceCharges: ServiceChargeRecord[] = params.serviceCharges.map((sc) => {
    const clm = complaintById.get(sc.complaint_id);
    const inv = params.invoicesById.get(sc.invoice_id);
    const cust = params.customersById.get(sc.customer_id);
    const showroomCode = params.showroomCodeById.get(sc.showroom_id) || '';
    const payments = spByChargeId.get(sc.id) || [];
    const computed = computeServiceChargeAmounts(num(sc.charge_amount, 0), payments);

    return {
      id: sc.service_code,
      dbId: sc.id,
      dbComplaintId: sc.complaint_id,
      complaintId: clm?.complaint_code || sc.complaint_id,
      customerName: inv?.customerName || cust?.name || 'Customer',
      customerPhone: inv?.customerPhone || cust?.phone || '',
      invoiceNo: inv?.invoiceNo || '',
      showroomCode,
      productName: sc.product_name,
      description: sc.description,
      chargeAmount: computed.chargeAmount,
      amountPaid: computed.amountPaid,
      remainingAmount: computed.remainingAmount,
      paymentStatus: computed.paymentStatus,
      paymentMethod: computed.paymentMethod,
      paymentDate: computed.paymentDate,
      payments,
      createdBy: params.staffNameById.get(sc.created_by) || 'Showroom Staff',
      createdDate: toIsoDateOnly(sc.created_at),
      updatedAt: toIsoDateOnly(sc.updated_at),
      updatedBy: params.staffNameById.get(sc.updated_by) || 'Showroom Staff',
      updatedAtIso: sc.updated_at,
    };
  });

  const paymentSummaryLabel = (inv: Invoice | undefined): string => {
    if (!inv) return 'Due';
    const itemsSubtotal =
      inv.forms.reduce((s, f) => s + (Number(f.unitPrice) || 0) * Math.max(1, Number(f.quantity) || 1), 0) +
      (inv.otherItems || []).reduce((s, i) => s + (Number(i.unitPrice) || 0) * Math.max(1, Number(i.quantity) || 1), 0);
    const vat = itemsSubtotal * ((Number(inv.vatRate) || 0) / 100);
    const grand = Math.max(0, itemsSubtotal + (Number(inv.deliveryFee) || 0) + vat - (Number(inv.discount) || 0));
    const paid = inv.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    if (grand > 0 && paid >= grand) return 'Paid in Full';
    if (paid > 0) return 'Partially Paid';
    return 'Due';
  };

  const warranties: WarrantyRecord[] = [];
  const warrantiesWithComplaints = new Set<string>();

  // 1) Map every logged complaint merged with its parent warranty + optional service charge
  for (const clm of params.complaints) {
    const war = warrantyById.get(clm.warranty_id);
    if (!war) continue;
    warrantiesWithComplaints.add(war.id);

    const inv = params.invoicesById.get(war.invoice_id);
    const cust = params.customersById.get(war.customer_id);
    const showroomCode = params.showroomCodeById.get(clm.showroom_id) || '';
    const logs = (logsByComplaintId.get(clm.id) || []).map((l) => ({
      who: l.actor_label,
      action: l.action,
      time: formatDbTimestamp(l.created_at),
    }));
    const sc = chargeByComplaintId.get(clm.id);
    const scPayments = sc ? spByChargeId.get(sc.id) || [] : [];
    const photoPaths = Array.isArray(clm.photo_paths) ? clm.photo_paths : [];
    const photos = photoPaths.map((p) => params.warrantyPhotoUrls.get(p) || p);

    const prevClaims = params.complaints
      .filter((other) => other.warranty_id === war.id && other.id !== clm.id)
      .map((other) => ({
        date: formatShortDate(other.complaint_date),
        note: `${other.complaint_code} (${other.status}): ${other.problem_desc}`,
      }));

    warranties.push({
      id: clm.complaint_code,
      dbWarrantyId: war.id,
      dbComplaintId: clm.id,
      formId: war.invoice_item_id,
      showroom: showroomCode,
      customerName: inv?.customerName || cust?.name || 'Customer',
      phone: inv?.customerPhone || cust?.phone || '',
      address: inv?.customerAddress || cust?.address || '',
      invoiceNo: inv?.invoiceNo || '',
      invoiceDate: inv ? formatShortDate(inv.invoiceDate) : '—',
      invoicePayment: paymentSummaryLabel(inv),
      productName: war.product_name,
      productSpec: war.product_spec,
      durationMonths: Number(war.duration_months) || 0,
      durationLabel: formatWarrantyPeriodText(Number(war.duration_months) || 0),
      deliveryDate: toIsoDateOnly(war.delivery_date),
      hasComplaint: true,
      complaintDate: toIsoDateOnly(clm.complaint_date),
      status: clm.status,
      problemDesc: clm.problem_desc,
      inspectionNotes: clm.inspection_notes || '',
      rejectionReason: clm.rejection_reason || '',
      serviceCharge: sc
        ? {
            description: sc.description,
            chargeAmount: num(sc.charge_amount, 0),
            payments: scPayments,
            updatedBy: params.staffNameById.get(sc.updated_by) || undefined,
            updatedAt: formatDbTimestamp(sc.updated_at),
          }
        : undefined,
      photos,
      photoPaths,
      createdBy: clm.created_by ? params.staffNameById.get(clm.created_by) || undefined : undefined,
      createdAt: clm.created_at ? formatDbTimestamp(clm.created_at) : undefined,
      acceptedBy: clm.accepted_by ? params.staffNameById.get(clm.accepted_by) || undefined : undefined,
      acceptedAt: clm.accepted_at ? formatDbTimestamp(clm.accepted_at) : undefined,
      updatedBy: clm.updated_by ? params.staffNameById.get(clm.updated_by) || undefined : undefined,
      updatedAt: clm.updated_at ? formatDbTimestamp(clm.updated_at) : undefined,
      completedBy: clm.completed_by ? params.staffNameById.get(clm.completed_by) || undefined : undefined,
      completedAt: clm.completed_at ? formatDbTimestamp(clm.completed_at) : undefined,
      rejectedBy: clm.rejected_by ? params.staffNameById.get(clm.rejected_by) || undefined : undefined,
      rejectedAt: clm.rejected_at ? formatDbTimestamp(clm.rejected_at) : undefined,
      prevClaims,
      activityLog: logs,
      updatedAtIso: clm.updated_at || undefined,
    });
  }

  // 2) Include complaint-free active warranty entitlement rows so WarrantyDashboardView counts match DB
  for (const war of params.warranties) {
    if (!war.is_active_record || warrantiesWithComplaints.has(war.id)) continue;
    const inv = params.invoicesById.get(war.invoice_id);
    if (inv?.voided) continue;
    const cust = params.customersById.get(war.customer_id);
    const showroomCode = params.showroomCodeById.get(war.showroom_id) || '';

    warranties.push({
      id: war.warranty_code,
      dbWarrantyId: war.id,
      formId: war.invoice_item_id,
      showroom: showroomCode,
      customerName: inv?.customerName || cust?.name || 'Customer',
      phone: inv?.customerPhone || cust?.phone || '',
      address: inv?.customerAddress || cust?.address || '',
      invoiceNo: inv?.invoiceNo || '',
      invoiceDate: inv ? formatShortDate(inv.invoiceDate) : '—',
      invoicePayment: paymentSummaryLabel(inv),
      productName: war.product_name,
      productSpec: war.product_spec,
      durationMonths: Number(war.duration_months) || 0,
      durationLabel: formatWarrantyPeriodText(Number(war.duration_months) || 0),
      deliveryDate: toIsoDateOnly(war.delivery_date),
      hasComplaint: false,
      complaintDate: '',
      status: 'New Complaint',
      problemDesc: '',
      inspectionNotes: '',
      rejectionReason: '',
      photos: [],
      photoPaths: [],
      prevClaims: [],
      activityLog: [
        {
          who: inv?.createdBy || inv?.staffName || 'System',
          action: `Registered product warranty (${formatWarrantyPeriodText(Number(war.duration_months) || 0)})`,
          time: war.created_at ? formatDbTimestamp(war.created_at) : '—',
        },
      ],
      updatedAtIso: war.updated_at || undefined,
    });
  }

  return { warranties, serviceCharges };
}

export function mapDbActivityLog(row: DbActivityLogRow, showroomNameByCode: Map<string, string>): ActivityEvent {
  const srLabel = showroomNameByCode.get(row.showroom_code) || row.showroom_code || 'System';
  return {
    id: row.id,
    actor: row.actor_name,
    showroomCode: row.showroom_code,
    type: row.event_type,
    message: row.message,
    invoiceNo: row.invoice_no || undefined,
    timestamp: `${formatDbTimestamp(row.created_at)} · ${srLabel}`,
  };
}

// ============================================================================
// Frontend Model -> DB Payload Serialization Helpers
// ============================================================================

export function toDbInvoiceItemPayload(
  item: OrderForm | OtherProductItem,
  invoiceId: string,
  showroomId: string,
  sortOrder: number,
  otherMediaPaths?: FormMediaPaths
): Record<string, unknown> {
  if ('formType' in item) {
    return {
      invoice_id: invoiceId,
      showroom_id: showroomId,
      sort_order: sortOrder,
      item_kind: item.formType,
      other_category: null,
      product_type: item.productType || '',
      product_name: item.productName || '',
      product_title: item.productTitle || null,
      description: item.description || '',
      additional_specs: item.additionalSpecs || null,
      product_notes: item.productNotes || null,
      quantity: Math.max(1, Number(item.quantity) || 1),
      unit_price: Math.max(0, Number(item.unitPrice) || 0),
      warranty_months: Math.max(0, Number(item.warrantyMonths) || 0),
      referred_by_staff_id: null,
      referred_by_staff_name: null,
      delivery_status: item.deliveryStatus || 'Pending',
      actual_delivery_date:
        item.deliveryStatus === 'Delivered' ? nullableDate(item.actualDeliveryDate) : null,
      delivery_note: item.deliveryNote || null,
    };
  }

  return {
    invoice_id: invoiceId,
    showroom_id: showroomId,
    sort_order: sortOrder,
    item_kind: 'other',
    other_category: item.category,
    product_type: item.category,
    product_name: item.productName || '',
    product_title: null,
    description: item.description || '',
    additional_specs: null,
    product_notes: null,
    quantity: Math.max(1, Number(item.quantity) || 1),
    unit_price: Math.max(0, Number(item.unitPrice) || 0),
    warranty_months: Math.max(0, Number(item.warrantyMonths) || 0),
    referred_by_staff_id: item.referredByStaffId || null,
    referred_by_staff_name: item.referredByStaffName || null,
    delivery_status: item.deliveryStatus || 'Pending',
    actual_delivery_date:
      item.deliveryStatus === 'Delivered' ? nullableDate(item.actualDeliveryDate) : null,
    delivery_note: item.deliveryNote || null,
  };
}

export function toDbBedFormPayload(
  form: BedOrderForm,
  itemId: string,
  showroomId: string,
  paths: FormMediaPaths
): Record<string, unknown> {
  return {
    invoice_item_id: itemId,
    showroom_id: showroomId,
    form_status: form.status,
    ready_stock: Boolean(form.readyStock),
    customised: Boolean(form.customised),
    bed_size: form.bedSize,
    length: form.length || '',
    width: form.width || '',
    size_note: form.sizeNote || '',
    height_from_floor: form.heightFromFloor || '',
    leg_height: form.legHeight || '',
    leg_type: form.legType || '',
    bedhead_mode: form.bedheadMode,
    bedhead_height: form.bedheadHeight || '',
    bedhead_thickness: form.bedheadThickness || '',
    bedhead_design: form.bedheadDesign || '',
    bedhead_swing: form.bedheadSwing || '',
    bedhead_width: form.bedheadWidth || '',
    bedhead_other: form.bedheadOther || '',
    slat_mode: form.slatMode,
    slat_height: form.slatHeight || '',
    slat_thickness: form.slatThickness || '',
    slat_mattress_space: form.slatMattressSpace || '',
    slat_other: form.slatOther || '',
    fabric_body: form.fabricBody || '',
    fabric_seat: form.fabricSeat || '',
    fabric_back_cushion: form.fabricBackCushion || '',
    fabric_small_cushion: form.fabricSmallCushion || '',
    bed_storage: form.bedStorage,
    storage_left: Boolean(form.storageLeft),
    storage_right: Boolean(form.storageRight),
    storage_location_note: form.storageLocationNote || '',
    drawing_path: paths.drawingPath || null,
    reference_image_name: paths.referencePhotos?.[0]?.name || form.referenceImageName || null,
    reference_image_path: paths.referencePhotos?.[0]?.storage_path || paths.referenceImagePath || null,
    reference_photos: (paths.referencePhotos || []).slice(0, MAX_REFERENCE_PHOTOS),
    acknowledged: Boolean(form.acknowledged),
    customer_signature_path: paths.customerSignaturePath || null,
    staff_signature_path: paths.staffSignaturePath || null,
    sign_date: nullableDate(form.signDate),
  };
}

export function toDbSofaFormPayload(
  form: SofaOrderForm,
  itemId: string,
  showroomId: string,
  paths: FormMediaPaths
): Record<string, unknown> {
  return {
    invoice_item_id: itemId,
    showroom_id: showroomId,
    form_status: form.status,
    ready_stock: Boolean(form.readyStock),
    customised: Boolean(form.customised),
    seating_config: form.seatingConfig || '',
    sofa_types: form.sofaTypes || [],
    sofa_details: form.sofaDetails || {},
    divan_spec: form.divanSpec || {},
    seater_rows: form.seaterRows || [],
    seat_height: form.seatHeight || '',
    frame_spec: form.frameSpec || {},
    leg_spec: form.legSpec || {},
    foam_spec: form.foamSpec || {},
    cushion_spec: form.cushionSpec || {},
    fabric_body: form.fabricBody || '',
    fabric_seat: form.fabricSeat || '',
    fabric_back_pillow: form.fabricBackPillow || '',
    fabric_cushion: form.fabricCushion || '',
    extra_note: form.extraNote || '',
    drawing_path: paths.drawingPath || null,
    reference_image_name: paths.referencePhotos?.[0]?.name || form.referenceImageName || null,
    reference_image_path: paths.referencePhotos?.[0]?.storage_path || paths.referenceImagePath || null,
    reference_photos: (paths.referencePhotos || []).slice(0, MAX_REFERENCE_PHOTOS),
    acknowledged: Boolean(form.acknowledged),
    customer_signature_path: paths.customerSignaturePath || null,
    staff_signature_path: paths.staffSignaturePath || null,
    sign_date: nullableDate(form.signDate),
  };
}

export function mapDbFactoryOrders(
  rows: DbFactoryOrderJsonRow[],
  orderMediaUrls: Map<string, string>
): FactoryOrder[] {
  return rows.map((row) => {
    const forms: OrderForm[] = [];
    const otherItems: OtherProductItem[] = [];

    for (const rawItem of (row.items || []).slice().sort((a, b) => a.sort_order - b.sort_order)) {
      const zeroPriceItem: DbInvoiceItemRow = {
        ...rawItem,
        unit_price: 0,
        warranty_months: 0,
      };
      if (rawItem.item_kind === 'bed') {
        forms.push(mapDbBedOrderForm(zeroPriceItem, rawItem.bed_form || undefined, orderMediaUrls));
      } else if (rawItem.item_kind === 'sofa') {
        forms.push(mapDbSofaOrderForm(zeroPriceItem, rawItem.sofa_form || undefined, orderMediaUrls));
      } else {
        otherItems.push(mapDbOtherItem(zeroPriceItem, orderMediaUrls));
      }
    }

    return {
      id: row.id,
      invoiceNo: row.invoice_no,
      showroomId: row.showroom_id,
      showroomCode: row.showroom_code,
      showroomName: row.showroom_name,
      salespersonName: row.salesperson_name,
      invoiceDate: toIsoDateOnly(row.invoice_date),
      expectedDeliveryDate: toIsoDateOnly(row.expected_delivery_date),
      actualDeliveryDate: toIsoDateOnly(row.actual_delivery_date) || undefined,
      deliveryTime: row.delivery_time || undefined,
      deliveryStatus: row.delivery_status,
      deliveryNotes: row.delivery_notes || '',
      productionStatus: row.production_status || 'Not Started',
      productionUpdatedAt: row.production_updated_at ? formatDbTimestamp(row.production_updated_at) : undefined,
      productionUpdatedByName: row.production_updated_by_name || undefined,
      productionNote: row.production_note || '',
      customerName: row.customer_name,
      customerPhone: row.customer_phone,
      customerAddress: row.customer_address,
      customerEmail: row.customer_email || undefined,
      additionalDetails: row.additional_details || undefined,
      forms,
      otherItems,
      productionLogs: (row.production_logs || []).map((pl) => ({
        ...mapDbProductionLog({ ...pl, invoice_id: row.id, showroom_id: row.showroom_id }),
      })),
    };
  });
}

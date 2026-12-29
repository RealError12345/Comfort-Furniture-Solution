import { fetchAll } from './fetchAll';
import { getNativePosition, isNativeApp } from '../utils/native';
import { supabase } from '../lib/supabase';
import {
  AdminNotification,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceVerification,
  StoredDocument,
  StoredDocumentKind,
  UserRole,
} from '../types';

/**
 * Data access for the Phase 2 features (stored documents, attendance, alerts, showroom delete).
 * Every read is tolerant: if the Phase 2 migration has not been applied yet, the call returns empty
 * data and `ready: false` instead of breaking the rest of the app.
 */

export const DOCUMENTS_BUCKET = 'documents';
const SIGNED_URL_TTL_SECONDS = 600;

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const optNum = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined);

export function mapAttendanceRow(r: Row): AttendanceRecord {
  return {
    id: str(r.id),
    staffId: str(r.staff_id),
    staffName: str(r.staff_name),
    showroomCode: str(r.showroom_code),
    workDate: str(r.work_date).slice(0, 10),
    status: str(r.status) as AttendanceStatus,
    source: r.source === 'admin' ? 'admin' : 'self',
    checkInAt: optStr(r.check_in_at),
    distanceM: optNum(r.distance_m),
    accuracyM: optNum(r.accuracy_m),
    deviceId: optStr(r.device_id),
    verification: str(r.verification) as AttendanceVerification,
    flagReason: optStr(r.flag_reason),
    note: optStr(r.note),
    markedByName: optStr(r.marked_by_name),
    reviewedByName: optStr(r.reviewed_by_name),
    reviewedAt: optStr(r.reviewed_at),
  };
}

export function mapStoredDocumentRow(r: Row): StoredDocument {
  return {
    id: str(r.id),
    docKey: str(r.doc_key),
    kind: str(r.kind) as StoredDocumentKind,
    number: str(r.number),
    title: str(r.title),
    invoiceId: optStr(r.invoice_id),
    invoiceNo: optStr(r.invoice_no),
    customerName: optStr(r.customer_name),
    showroomCode: str(r.showroom_code),
    storagePath: optStr(r.storage_path),
    fileName: optStr(r.file_name),
    sizeBytes: optNum(r.size_bytes),
    contentHash: optStr(r.content_hash),
    version: optNum(r.version) ?? 1,
    isSensitive: r.is_sensitive === true,
    createdByName: optStr(r.created_by_name),
    createdAt: str(r.created_at),
    deletedAt: optStr(r.deleted_at),
    deletedByName: optStr(r.deleted_by_name),
    deleteReason: optStr(r.delete_reason),
    restoredAt: optStr(r.restored_at),
    restoredByName: optStr(r.restored_by_name),
  };
}

export function mapNotificationRow(r: Row): AdminNotification {
  return {
    id: str(r.id),
    eventType: str(r.event_type),
    title: str(r.title),
    message: str(r.message),
    showroomCode: optStr(r.showroom_code),
    actorName: str(r.actor_name),
    recipientRole: (optStr(r.recipient_role) as AdminNotification['recipientRole']) || 'admin',
    entityType: optStr(r.entity_type),
    entityId: optStr(r.entity_id),
    isRead: r.is_read === true,
    createdAt: str(r.created_at),
  };
}

export interface Phase2Dataset {
  ready: boolean;
  attendance: AttendanceRecord[];
  documents: StoredDocument[];
  /** Keys of documents hidden by deletion (visible to staff too, without content). */
  deletedKeys: string[];
  notifications: AdminNotification[];
}

/** First day (YYYY-MM-DD) of the month `monthsBack` months ago. */
function monthStartIso(monthsBack: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - monthsBack);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export async function loadPhase2Dataset(role: UserRole): Promise<Phase2Dataset> {
  if (role === 'factory_manager' || role === 'demo') {
    return { ready: false, attendance: [], documents: [], deletedKeys: [], notifications: [] };
  }
  const [attRes, docRes, notRes, keysRes] = await Promise.all([
    fetchAll(() => supabase.from('attendance_records').select('*').gte('work_date', monthStartIso(13)).order('work_date', { ascending: false })),
    fetchAll(() => supabase.from('generated_documents').select('*').order('created_at', { ascending: false }), { max: 3000 }),
    supabase.from('admin_notifications').select('*').order('created_at', { ascending: false }).limit(150),
    supabase.rpc('list_deleted_document_keys'),
  ]);
  // Missing tables (migration not applied yet) => treat the feature set as not ready.
  const ready = !attRes.error && !docRes.error;
  return {
    ready,
    attendance: attRes.error ? [] : ((attRes.data || []) as Row[]).map(mapAttendanceRow),
    documents: docRes.error ? [] : ((docRes.data || []) as Row[]).map(mapStoredDocumentRow),
    deletedKeys: keysRes.error ? [] : ((keysRes.data || []) as string[]),
    notifications: notRes.error ? [] : ((notRes.data || []) as Row[]).map(mapNotificationRow),
  };
}

// ---------------------------------------------------------------------------
// Showroom delete / location
// ---------------------------------------------------------------------------
export async function deleteShowroomDb(showroomId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_showroom', { p_showroom_id: showroomId });
  if (error) throw new Error(error.message);
}

export async function setShowroomLocationDb(input: {
  showroomId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  codeRequired: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('admin_set_showroom_location', {
    p_showroom_id: input.showroomId,
    p_lat: input.latitude,
    p_lng: input.longitude,
    p_radius: input.radiusM,
    p_code_required: input.codeRequired,
  });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------
const DEVICE_KEY = 'cfs-device-id';

/** Random per-browser id. Used only to spot one phone marking attendance for several people. */
export function getDeviceId(): string {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export interface GeoFix {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export function getCurrentPosition(timeoutMs = 20000): Promise<GeoFix> {
  if (isNativeApp()) return getNativePosition(timeoutMs);
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This device or browser cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location access is blocked. Allow location for this site in your browser settings, then try again.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Could not get your location in time. Go near a window or outside and try again.'));
        } else {
          reject(new Error('Could not get your location. Turn on GPS / location services and try again.'));
        }
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}

export async function markMyAttendanceDb(input: { fix: GeoFix; code: string }): Promise<AttendanceRecord> {
  const { data, error } = await supabase.rpc('mark_my_attendance', {
    p_lat: input.fix.latitude,
    p_lng: input.fix.longitude,
    p_accuracy: input.fix.accuracy,
    p_code: input.code.trim(),
    p_device_id: getDeviceId(),
    p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });
  if (error) throw new Error(error.message);
  return mapAttendanceRow(data as Row);
}

export async function adminSetAttendanceDb(input: {
  staffId: string;
  date: string;
  status: AttendanceStatus;
  note: string;
}): Promise<void> {
  const { error } = await supabase.rpc('admin_set_attendance', {
    p_staff_id: input.staffId,
    p_date: input.date,
    p_status: input.status,
    p_note: input.note,
  });
  if (error) throw new Error(error.message);
}

export async function adminReviewAttendanceDb(id: string, decision: 'approved' | 'rejected', note: string): Promise<void> {
  const { error } = await supabase.rpc('admin_review_attendance', { p_id: id, p_decision: decision, p_note: note });
  if (error) throw new Error(error.message);
}

export async function getShowroomAttendanceCodeDb(showroomId: string): Promise<{ code: string; expiresInSeconds: number }> {
  const { data, error } = await supabase.rpc('get_showroom_attendance_code', { p_showroom_id: showroomId });
  if (error) throw new Error(error.message);
  const d = data as { code?: string; expiresInSeconds?: number } | null;
  return { code: d?.code || '------', expiresInSeconds: d?.expiresInSeconds ?? 0 };
}

export type LocationProposal =
  | { status: 'confirmed' | 'already_set' }
  | { status: 'waiting'; needed: number; agreeing: number };

/** Staff standing in the showroom propose its position; it is confirmed once enough staff agree. */
export async function proposeShowroomLocationDb(lat: number, lng: number, accuracy: number): Promise<LocationProposal> {
  const { data, error } = await supabase.rpc('propose_showroom_location', { p_lat: lat, p_lng: lng, p_accuracy: accuracy, p_device_id: getDeviceId() });
  if (error) throw new Error(error.message);
  return data as LocationProposal;
}

/** Admin: clear a showroom's attendance location so staff can confirm it again. */
export async function resetShowroomLocationDb(showroomId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_reset_showroom_location', { p_showroom_id: showroomId });
  if (error) throw new Error(error.message);
}

export interface DailyCodeState {
  code: string | null;
  releasedAt: string | null;
}

/** Admin: today's code for a showroom (null until sent). */
export async function getDailyCodeStatusDb(showroomId: string): Promise<DailyCodeState> {
  const { data, error } = await supabase.rpc('admin_daily_code_status', { p_showroom_id: showroomId });
  if (error) throw new Error(error.message);
  const d = (data || {}) as { code?: string | null; releasedAt?: string | null };
  return { code: d.code ?? null, releasedAt: d.releasedAt ?? null };
}

/** Admin: create today's code (once) and send it to the showroom's staff. */
export async function releaseDailyCodeDb(showroomId: string): Promise<DailyCodeState> {
  const { data, error } = await supabase.rpc('admin_release_daily_code', { p_showroom_id: showroomId });
  if (error) throw new Error(error.message);
  const d = (data || {}) as { code?: string | null; releasedAt?: string | null };
  return { code: d.code ?? null, releasedAt: d.releasedAt ?? null };
}

/** Staff: today's code, only once the Admin has sent it. */
export async function getMyDailyCodeDb(): Promise<{ released: boolean; code: string | null }> {
  const { data, error } = await supabase.rpc('get_my_daily_code');
  if (error) throw new Error(error.message);
  const d = (data || {}) as { released?: boolean; code?: string | null };
  return { released: !!d.released, code: d.code ?? null };
}

// ---------------------------------------------------------------------------
// Stored documents
// ---------------------------------------------------------------------------
const safeSegment = (s: string) => s.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'doc';

export interface DocumentMeta {
  docKey: string;
  kind: StoredDocumentKind;
  number: string;
  title: string;
  invoiceId?: string;
  invoiceNo?: string;
  customerName?: string;
  /** Showroom code, or 'ALL' for admin-only company-wide reports. */
  showroomCode: string;
  fileName: string;
  /** Fingerprint of the document content; identical re-prints are not stored again. */
  contentHash?: string;
}

/** Uploads the PDF snapshot and registers it. Returns the stored record. */
export async function storeDocumentPdf(blob: Blob, meta: DocumentMeta): Promise<StoredDocument> {
  const path = `${meta.showroomCode}/${meta.kind}/${Date.now()}-${safeSegment(meta.fileName)}`;
  const { error: upErr } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .upload(path, blob, { contentType: 'application/pdf', upsert: false });
  if (upErr) throw new Error(upErr.message);

  const { data, error } = await supabase.rpc('register_generated_document', {
    p_doc_key: meta.docKey,
    p_kind: meta.kind,
    p_number: meta.number,
    p_title: meta.title,
    p_invoice_id: meta.invoiceId && /^[0-9a-f-]{36}$/i.test(meta.invoiceId) ? meta.invoiceId : null,
    p_invoice_no: meta.invoiceNo ?? null,
    p_customer_name: meta.customerName ?? null,
    p_showroom_code: meta.showroomCode,
    p_storage_path: path,
    p_file_name: meta.fileName,
    p_size_bytes: blob.size,
    p_content_hash: meta.contentHash ?? null,
  });
  if (error) throw new Error(error.message);
  return mapStoredDocumentRow(data as Row);
}

export async function deleteStoredDocumentDb(docKey: string, reason: string): Promise<StoredDocument> {
  const { data, error } = await supabase.rpc('delete_generated_document', { p_doc_key: docKey, p_reason: reason });
  if (error) throw new Error(error.message);
  return mapStoredDocumentRow(data as Row);
}

export async function restoreStoredDocumentDb(docKey: string): Promise<StoredDocument> {
  const { data, error } = await supabase.rpc('restore_generated_document', { p_doc_key: docKey });
  if (error) throw new Error(error.message);
  return mapStoredDocumentRow(data as Row);
}

export async function getStoredDocumentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Could not open the stored PDF.');
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
export async function markNotificationsReadDb(ids: string[], actorId: string): Promise<void> {
  if (ids.length === 0) return;
  const { error: rpcErr } = await supabase.rpc('rpc_mark_notifications_read', { p_ids: ids });
  if (!rpcErr) return;
  const { error } = await supabase
    .from('admin_notifications')
    .update({ is_read: true, read_by: actorId, read_at: new Date().toISOString() })
    .in('id', ids);
  if (error) throw new Error(error.message);
}

export async function adminSetWeeklyOffDb(staffId: string, from: string, days: number[]): Promise<void> {
  const { error } = await supabase.rpc('admin_set_weekly_off', { p_staff_id: staffId, p_from: from, p_days: days });
  if (error) throw new Error(error.message);
}

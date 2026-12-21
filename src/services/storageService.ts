import { supabase } from '../lib/supabase';

export const ORDER_MEDIA_BUCKET = 'order-media';
export const WARRANTY_PHOTOS_BUCKET = 'warranty-photos';
export const MAX_STORAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB matching 0008_storage_buckets.sql
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SIGNED_URL_TTL_SECONDS = 3600;
const CACHE_REFRESH_MARGIN_MS = 10 * 60 * 1000;

interface CachedSignedUrl {
  url: string;
  expiresAtMs: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

function cacheKey(bucket: string, path: string): string {
  return `${bucket}:${path}`;
}

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

export function isDataImageUrl(value: string | undefined | null): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}

function sanitizeFileSegment(raw: string): string {
  const base = raw.trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return (base || 'file').slice(0, 64);
}

function uniqueSuffix(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

export function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    throw new Error('Invalid image data URL.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+);base64$/i.exec(header);
  const mimeType = (mimeMatch?.[1] || 'image/png').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error('Unsupported image format. Only PNG, JPEG, and WebP images are allowed.');
  }

  const binary = atob(body);
  const len = binary.length;
  if (len > MAX_STORAGE_FILE_BYTES) {
    throw new Error('Image exceeds the 5 MB upload limit.');
  }
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

function normalizeImageFileMime(file: File): string {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(mime)) return mime;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  throw new Error(`Unsupported file "${file.name}". Upload PNG, JPEG, or WebP images only.`);
}

export async function uploadOrderMediaDataUrl(params: {
  showroomCode: string;
  invoiceId: string;
  itemId: string;
  kind: 'drawing' | 'reference' | 'customer-sig' | 'staff-sig';
  dataUrl: string;
  fileName?: string;
}): Promise<string> {
  const { blob, mimeType } = dataUrlToBlob(params.dataUrl);
  const ext = extForMime(mimeType);
  const sr = sanitizeFileSegment(params.showroomCode.toUpperCase());
  const safeName = params.fileName ? `-${sanitizeFileSegment(params.fileName.replace(/\.[^.]+$/, ''))}` : '';
  const path = `${sr}/invoices/${params.invoiceId}/${params.itemId}/${params.kind}-${Date.now()}-${uniqueSuffix()}${safeName}.${ext}`;

  const { error } = await supabase.storage.from(ORDER_MEDIA_BUCKET).upload(path, blob, {
    contentType: mimeType,
    cacheControl: '3600',
    upsert: false,
  });

  if (error) {
    throw new Error(`Failed to upload ${params.kind} media: ${error.message}`);
  }
  return path;
}

export async function uploadWarrantyComplaintFiles(params: {
  showroomCode: string;
  complaintIdOrKey: string;
  files: File[];
}): Promise<string[]> {
  const uploaded: string[] = [];
  const sr = sanitizeFileSegment(params.showroomCode.toUpperCase());
  const keySeg = sanitizeFileSegment(params.complaintIdOrKey);

  for (const file of params.files) {
    if (file.size > MAX_STORAGE_FILE_BYTES) {
      throw new Error(`"${file.name}" exceeds the 5 MB file limit.`);
    }
    const contentType = normalizeImageFileMime(file);
    const safeName = sanitizeFileSegment(file.name);
    const path = `${sr}/complaints/${keySeg}/${Date.now()}-${uniqueSuffix()}-${safeName}`;

    const { error } = await supabase.storage.from(WARRANTY_PHOTOS_BUCKET).upload(path, file, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) {
      throw new Error(`Failed to upload complaint photo "${file.name}": ${error.message}`);
    }
    uploaded.push(path);
  }
  return uploaded;
}

export async function getSignedUrlMap(
  bucket: typeof ORDER_MEDIA_BUCKET | typeof WARRANTY_PHOTOS_BUCKET,
  paths: string[]
): Promise<Map<string, string>> {
  const uniquePaths = Array.from(new Set(paths.map((p) => p.trim()).filter(Boolean)));
  const result = new Map<string, string>();
  if (uniquePaths.length === 0) return result;

  const now = Date.now();
  const missing: string[] = [];

  for (const p of uniquePaths) {
    const cached = signedUrlCache.get(cacheKey(bucket, p));
    if (cached && cached.expiresAtMs - CACHE_REFRESH_MARGIN_MS > now) {
      result.set(p, cached.url);
    } else {
      missing.push(p);
    }
  }

  if (missing.length === 0) return result;

  // Supabase createSignedUrls accepts batches of paths cleanly
  const BATCH_SIZE = 100;
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);

    if (error || !Array.isArray(data)) continue;
    const expiresAtMs = now + SIGNED_URL_TTL_SECONDS * 1000;
    for (const entry of data) {
      if (entry.path && entry.signedUrl) {
        signedUrlCache.set(cacheKey(bucket, entry.path), {
          url: entry.signedUrl,
          expiresAtMs,
        });
        result.set(entry.path, entry.signedUrl);
      }
    }
  }

  return result;
}

export function extractStorageFilename(pathOrUrl: string): string {
  const withoutQuery = pathOrUrl.split('?')[0] || pathOrUrl;
  const lastSegment = withoutQuery.split('/').pop() || withoutQuery;
  return decodeURIComponent(lastSegment).replace(/^\d+-[a-z0-9-]+-/, '');
}

import type { ReferencePhoto } from '../types';

export const MAX_REFERENCE_PHOTOS = 10;

export interface RawDbReferencePhoto {
  id?: string;
  name?: string;
  storage_path?: string;
  note?: string;
  sort_order?: number;
}

/**
 * Normalize database multi-photo entries (and preserve any legacy single
 * reference_image_path rows cleanly without duplicates).
 * Never emits standalone notes without a valid photo URL or storage path.
 */
export function normalizeReferencePhotosFromDb(params: {
  rawPhotos?: RawDbReferencePhoto[] | null;
  legacyPath?: string | null;
  legacyName?: string | null;
  signedUrls: Map<string, string>;
}): ReferencePhoto[] {
  const result: ReferencePhoto[] = [];
  const seenPaths = new Set<string>();

  if (Array.isArray(params.rawPhotos)) {
    const sorted = params.rawPhotos
      .slice()
      .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));

    for (let idx = 0; idx < sorted.length && result.length < MAX_REFERENCE_PHOTOS; idx += 1) {
      const entry = sorted[idx];
      const storagePath = typeof entry?.storage_path === 'string' ? entry.storage_path.trim() : '';
      if (!storagePath || seenPaths.has(storagePath)) continue;
      seenPaths.add(storagePath);
      result.push({
        id: (typeof entry.id === 'string' && entry.id.trim()) || `ref-${idx + 1}`,
        name: (typeof entry.name === 'string' && entry.name.trim()) || `Reference Photo ${result.length + 1}`,
        storagePath,
        dataUrl: params.signedUrls.get(storagePath),
        note: typeof entry.note === 'string' ? entry.note : '',
        sortOrder: result.length,
      });
    }
  }

  const legacyPath = typeof params.legacyPath === 'string' ? params.legacyPath.trim() : '';
  if (result.length === 0 && legacyPath) {
    result.push({
      id: 'ref-legacy-1',
      name: (typeof params.legacyName === 'string' && params.legacyName.trim()) || 'Reference Photo 1',
      storagePath: legacyPath,
      dataUrl: params.signedUrls.get(legacyPath),
      note: '',
      sortOrder: 0,
    });
  }

  return result;
}

/**
 * Resolve the effective photo list for UI display / editing / PDFs,
 * automatically falling back to legacy single referenceImageDataUrl if present.
 */
export function getEffectiveReferencePhotos(form: {
  referencePhotos?: ReferencePhoto[];
  referenceImageDataUrl?: string;
  referenceImageName?: string;
  mediaPaths?: { referenceImagePath?: string };
}): ReferencePhoto[] {
  const fromArray = Array.isArray(form.referencePhotos)
    ? form.referencePhotos.filter((p) => Boolean(p && (p.dataUrl || p.storagePath)))
    : [];
  if (fromArray.length > 0) {
    return fromArray.slice(0, MAX_REFERENCE_PHOTOS).map((p, idx) => ({
      ...p,
      note: p.note || '',
      sortOrder: idx,
    }));
  }
  if (form.referenceImageDataUrl || form.mediaPaths?.referenceImagePath) {
    return [
      {
        id: 'ref-legacy-1',
        name: form.referenceImageName || 'Reference Photo',
        dataUrl: form.referenceImageDataUrl,
        storagePath: form.mediaPaths?.referenceImagePath,
        note: '',
        sortOrder: 0,
      },
    ];
  }
  return [];
}

/**
 * Enforce max 10 photos and reject any entry missing a valid photo reference
 * (no standalone notes without an image).
 */
export function sanitizeReferencePhotosInput(
  photos: ReferencePhoto[]
): { photos: ReferencePhoto[]; error?: string } {
  const withImage = photos.filter((p) => Boolean(p && (p.dataUrl || p.storagePath)));
  if (withImage.length > MAX_REFERENCE_PHOTOS) {
    return {
      photos: withImage.slice(0, MAX_REFERENCE_PHOTOS).map((p, idx) => ({
        ...p,
        note: (p.note || '').slice(0, 280),
        sortOrder: idx,
      })),
      error: `Maximum ${MAX_REFERENCE_PHOTOS} reference photos are allowed per form.`,
    };
  }
  return {
    photos: withImage.map((p, idx) => ({
      id: p.id || `ref-${idx + 1}`,
      name: (p.name || '').trim() || `Reference Photo ${idx + 1}`,
      ...(p.dataUrl ? { dataUrl: p.dataUrl } : {}),
      ...(p.storagePath ? { storagePath: p.storagePath } : {}),
      note: (p.note || '').slice(0, 280),
      sortOrder: idx,
    })),
  };
}

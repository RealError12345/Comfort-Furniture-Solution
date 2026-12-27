import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_REFERENCE_PHOTOS,
  getEffectiveReferencePhotos,
  normalizeReferencePhotosFromDb,
  sanitizeReferencePhotosInput,
} from './referencePhotos.ts';

test('normalizes DB reference_photos and attaches signed URLs cleanly', () => {
  const signed = new Map<string, string>([
    ['DHK/invoices/1/ref-1.jpg', 'https://example.com/signed-1.jpg'],
    ['DHK/invoices/1/ref-2.jpg', 'https://example.com/signed-2.jpg'],
  ]);

  const list = normalizeReferencePhotosFromDb({
    rawPhotos: [
      { id: 'b', name: 'leg.jpg', storage_path: 'DHK/invoices/1/ref-2.jpg', note: 'Use this leg design', sort_order: 1 },
      { id: 'a', name: 'hb.jpg', storage_path: 'DHK/invoices/1/ref-1.jpg', note: 'Use this headboard design', sort_order: 0 },
      { id: 'orphan', name: 'orphan', storage_path: '', note: 'Should never persist without image', sort_order: 2 },
    ],
    signedUrls: signed,
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].note, 'Use this headboard design');
  assert.equal(list[0].dataUrl, 'https://example.com/signed-1.jpg');
  assert.equal(list[1].note, 'Use this leg design');
  assert.equal(list[1].sortOrder, 1);
});

test('falls back cleanly to legacy single reference image when reference_photos is empty', () => {
  const signed = new Map<string, string>([['DHK/invoices/legacy.png', 'https://example.com/legacy.png']]);
  const list = normalizeReferencePhotosFromDb({
    rawPhotos: [],
    legacyPath: 'DHK/invoices/legacy.png',
    legacyName: 'legacy-photo.png',
    signedUrls: signed,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'legacy-photo.png');
  assert.equal(list[0].dataUrl, 'https://example.com/legacy.png');
});

test('caps photos at 10 and drops standalone notes without an image', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => ({
    id: `p-${i}`,
    name: `photo-${i}.jpg`,
    dataUrl: `data:image/jpeg;base64,AAA${i}`,
    note: `Note ${i}`,
    sortOrder: i,
  }));
  const res = sanitizeReferencePhotosInput([
    ...twelve,
    { id: 'orphan-note', name: '', note: 'Dangling note', sortOrder: 99 },
  ]);

  assert.equal(res.photos.length, MAX_REFERENCE_PHOTOS);
  assert.ok(res.error);
  assert.equal(res.photos.some((p) => p.id === 'orphan-note'), false);

  const effective = getEffectiveReferencePhotos({ referencePhotos: res.photos });
  assert.equal(effective.length, 10);
});

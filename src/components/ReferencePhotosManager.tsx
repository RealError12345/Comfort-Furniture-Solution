import React, { useRef, useState } from 'react';
import { ImagePlus, Paperclip, Trash2, AlertCircle } from 'lucide-react';
import { ReferencePhoto } from '../types';
import { MAX_STORAGE_FILE_BYTES } from '../services/storageService';
import {
  MAX_REFERENCE_PHOTOS,
  getEffectiveReferencePhotos,
  sanitizeReferencePhotosInput,
} from '../utils/referencePhotos';
import { DepthCarousel } from './DepthCarousel';
import { collapse } from './Motion';

interface ReferencePhotosManagerProps {
  photos?: ReferencePhoto[];
  legacyImageDataUrl?: string;
  legacyImageName?: string;
  legacyStoragePath?: string;
  onChange?: (nextPhotos: ReferencePhoto[]) => void;
  readOnly?: boolean;
  title?: string;
}

const makeId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 12)
    : `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const ReferencePhotosManager: React.FC<ReferencePhotosManagerProps> = ({
  photos,
  legacyImageDataUrl,
  legacyImageName,
  legacyStoragePath,
  onChange,
  readOnly = false,
  title = 'Reference Photos & Production Notes',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const effective = getEffectiveReferencePhotos({
    referencePhotos: photos,
    referenceImageDataUrl: legacyImageDataUrl,
    referenceImageName: legacyImageName,
    mediaPaths: legacyStoragePath ? { referenceImagePath: legacyStoragePath } : undefined,
  });

  // Read after the collapse animation, so notes typed meanwhile are not lost.
  const latest = useRef(effective);
  latest.current = effective;

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!onChange || fileList.length === 0) return;

    setUploadError(null);
    const remainingSlots = MAX_REFERENCE_PHOTOS - effective.length;
    if (remainingSlots <= 0) {
      setUploadError(`Maximum ${MAX_REFERENCE_PHOTOS} reference photos are allowed per form.`);
      return;
    }

    const toProcess = fileList.slice(0, remainingSlots);
    const added: ReferencePhoto[] = [];

    for (let i = 0; i < toProcess.length; i += 1) {
      const file = toProcess[i];
      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '') && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
        setUploadError(`"${file.name}" is not supported. Upload PNG, JPEG, or WebP images only.`);
        continue;
      }
      if (file.size > MAX_STORAGE_FILE_BYTES) {
        setUploadError(`"${file.name}" exceeds the 5 MB image size limit.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(String(ev.target?.result || ''));
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;
      added.push({
        id: makeId(),
        name: file.name,
        dataUrl,
        note: '',
        sortOrder: effective.length + added.length,
      });
    }

    if (fileList.length > remainingSlots) {
      setUploadError(`Only ${remainingSlots} more photo${remainingSlots === 1 ? '' : 's'} could be added (max ${MAX_REFERENCE_PHOTOS}).`);
    }

    if (added.length > 0) {
      const res = sanitizeReferencePhotosInput([...effective, ...added]);
      onChange(res.photos);
    }
  };

  const handleNoteChange = (id: string, note: string) => {
    if (!onChange) return;
    const next = effective.map((p) => (p.id === id ? { ...p, note } : p));
    onChange(sanitizeReferencePhotosInput(next).photos);
  };

  const handleRemove = async (id: string, card: Element | null) => {
    if (!onChange) return;
    setUploadError(null);
    const restore = await collapse(card);
    if (!restore) return;
    latest.current = latest.current.filter((p) => p.id !== id);
    onChange(sanitizeReferencePhotosInput(latest.current).photos);
    requestAnimationFrame(restore);
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low/60 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="w-4 h-4 text-primary shrink-0" />
          <span className="font-label text-label-sm font-semibold text-on-surface uppercase tracking-wider">
            {title}
          </span>
          <span className="text-[11.5px] font-mono text-on-surface-variant tabular-nums">
            ({effective.length}/{MAX_REFERENCE_PHOTOS})
          </span>
        </div>

        {!readOnly && onChange && (
          <label
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
              effective.length >= MAX_REFERENCE_PHOTOS
                ? 'bg-surface-container text-subtle cursor-not-allowed'
                : 'bg-primary text-on-primary cursor-pointer hover:bg-primary-hover shadow-[var(--shadow-sm)]'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span>
              {effective.length === 0 ? 'Add Reference Photos' : 'Add More Photos'}
            </span>
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              disabled={effective.length >= MAX_REFERENCE_PHOTOS}
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />
          </label>
        )}
      </div>

      {uploadError && (
        <div className="flex items-center gap-2 rounded-lg border border-error-border bg-error-container/50 px-3 py-2 text-[12px] text-error">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {effective.length === 0 ? (
        <p className="text-[12.5px] text-on-surface-variant py-2">
          {readOnly
            ? 'No reference photos attached to this order form.'
            : 'Upload up to 10 reference photos (headboard design, colour combination, leg style, etc.). Each photo gets its own note directly underneath.'}
        </p>
      ) : (
        <DepthCarousel className="flex overflow-x-auto snap-x snap-mandatory gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:overflow-visible">
          {effective.map((photo, idx) => (
            <div
              key={photo.id}
              data-collapse
              className="shrink-0 basis-[82%] snap-center sm:basis-auto rounded-xl border border-outline-variant bg-surface overflow-hidden flex flex-col shadow-[var(--shadow-sm)]"
            >
              <div className="relative bg-surface-container-low aspect-[4/3] flex items-center justify-center overflow-hidden border-b border-outline-variant">
                {photo.dataUrl ? (
                  <img
                    src={photo.dataUrl}
                    alt={photo.name || `Reference Photo ${idx + 1}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[12px] text-on-surface-variant px-3 text-center">
                    {photo.name || `Photo ${idx + 1}`}
                  </span>
                )}
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-scrim/75 text-white text-[11px] font-semibold font-mono">
                  Photo {idx + 1}
                </span>
                {!readOnly && onChange && (
                  <button
                    type="button"
                    onClick={(e) => void handleRemove(photo.id, e.currentTarget.closest('[data-collapse]'))}
                    aria-label={`Remove Photo ${idx + 1}`}
                    title={`Remove Photo ${idx + 1}`}
                    className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-surface/90 border border-outline-variant text-error hover:bg-error-container flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="p-2.5 flex flex-col gap-1">
                <p className="text-[11px] text-on-surface-variant truncate" title={photo.name}>
                  {photo.name}
                </p>
                {readOnly ? (
                  <p className="text-[12.5px] font-medium text-on-surface leading-snug">
                    {photo.note ? photo.note : <span className="text-subtle italic">No note added</span>}
                  </p>
                ) : (
                  <input
                    type="text"
                    value={photo.note}
                    maxLength={280}
                    onChange={(e) => handleNoteChange(photo.id, e.target.value)}
                    placeholder={`Note for Photo ${idx + 1} (e.g. Use this headboard design)`}
                    className="w-full rounded-lg border border-outline bg-surface-container-low px-2.5 py-1.5 text-[12.5px] text-on-surface placeholder:text-subtle focus:bg-surface focus:border-primary focus:outline-none"
                  />
                )}
              </div>
            </div>
          ))}
        </DepthCarousel>
      )}
    </div>
  );
};

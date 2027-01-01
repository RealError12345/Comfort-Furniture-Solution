import { BedOrderForm, OtherProductItem, SofaOrderForm } from '../types';
import { formatOtherItemStaffReference } from './otherProducts';

const clean = (value: string | undefined | null): string => (value || '').trim();

const formatPair = (label: string, value: string | undefined | null): string | null => {
  const v = clean(value);
  return v ? `${label}: ${v}` : null;
};

/**
 * Extracts ONLY filled / selected specification lines from a Bed SO Form.
 * Unfilled fields and options not in BedOrderFormView are never emitted.
 */
export function getBedSpecLines(form: BedOrderForm): string[] {
  const lines: string[] = [];

  const stockFlags: string[] = [];
  if (form.readyStock) stockFlags.push('Ready Stock');
  if (form.customised) stockFlags.push('Customised');
  if (stockFlags.length > 0) lines.push(`Order Type: ${stockFlags.join(', ')}`);

  if (clean(form.description)) lines.push(`Description: ${clean(form.description)}`);
  if (clean(form.additionalSpecs)) lines.push(`Additional Specs: ${clean(form.additionalSpecs)}`);
  if (clean(form.productNotes)) lines.push(`Product Notes: ${clean(form.productNotes)}`);

  if (clean(form.bedSize)) lines.push(`Bed Size: ${clean(form.bedSize)}`);

  const dimParts = [
    formatPair('Length', form.length),
    formatPair('Width', form.width),
    formatPair('Height from floor', form.heightFromFloor),
    formatPair('Leg Height', form.legHeight),
    formatPair('Leg Type', form.legType),
    formatPair('Size Note', form.sizeNote),
  ].filter(Boolean) as string[];
  if (dimParts.length > 0) lines.push(dimParts.join(' · '));

  const headParts = [
    clean(form.bedheadMode) ? `Mode: ${clean(form.bedheadMode)}` : null,
    formatPair('Height', form.bedheadHeight),
    formatPair('Thickness', form.bedheadThickness),
    formatPair('Width', form.bedheadWidth),
    formatPair('Other', form.bedheadOther),
  ].filter(Boolean) as string[];
  if (headParts.length > 0) lines.push(`Bedhead — ${headParts.join(' · ')}`);

  const slatParts = [
    clean(form.slatMode) ? `Mode: ${clean(form.slatMode)}` : null,
    formatPair('Height', form.slatHeight),
    formatPair('Mattress Space', form.slatMattressSpace),
    formatPair('Other', form.slatOther),
  ].filter(Boolean) as string[];
  if (slatParts.length > 0) lines.push(`Slat (হাইসা) — ${slatParts.join(' · ')}`);

  const fabricParts = [
    formatPair('Body', form.fabricBody),
    formatPair('Seat', form.fabricSeat),
    formatPair('Back Cushion', form.fabricBackCushion),
    formatPair('Small Cushion', form.fabricSmallCushion),
  ].filter(Boolean) as string[];
  if (fabricParts.length > 0) lines.push(`Fabric — ${fabricParts.join(' · ')}`);

  const storageLoc = [form.storageLeft ? 'Left' : null, form.storageRight ? 'Right' : null]
    .filter(Boolean)
    .join(', ');
  const storageParts = [
    clean(form.bedStorage) ? `Bed Storage: ${clean(form.bedStorage)}` : null,
    storageLoc ? `Location: ${storageLoc}` : null,
  ].filter(Boolean) as string[];
  if (storageParts.length > 0) lines.push(storageParts.join(' · '));

  return lines;
}

/**
 * Extracts ONLY filled / selected specification lines from a Sofa SO Form.
 * Unfilled fields and fields not in SofaOrderFormView (e.g. Filling, Piping, Zip, Seat Height) are never emitted.
 */
export function getSofaSpecLines(form: SofaOrderForm): string[] {
  const lines: string[] = [];

  const stockFlags: string[] = [];
  if (form.readyStock) stockFlags.push('Ready Stock');
  if (form.customised) stockFlags.push('Customized');
  if (stockFlags.length > 0) lines.push(`Order Type: ${stockFlags.join(', ')}`);

  if (clean(form.description)) lines.push(`Description: ${clean(form.description)}`);
  if (clean(form.additionalSpecs)) lines.push(`Additional Specs: ${clean(form.additionalSpecs)}`);
  if (clean(form.productNotes)) lines.push(`Product Notes: ${clean(form.productNotes)}`);

  const selectedTypes = (form.sofaTypes || [])
    .filter((t) => t.checked || clean(t.qty))
    .map((t) => (clean(t.qty) ? `${t.label} (Qty: ${clean(t.qty)})` : t.label));
  if (selectedTypes.length > 0) lines.push(`Sofa Type: ${selectedTypes.join(' · ')}`);
  else if (clean(form.seatingConfig)) lines.push(`Seating: ${clean(form.seatingConfig)}`);

  const detailParts = [
    formatPair('Size', form.sofaDetails?.size),
    formatPair('Width', form.sofaDetails?.width),
    formatPair('Note', form.sofaDetails?.note),
  ].filter(Boolean) as string[];
  if (detailParts.length > 0) lines.push(`Sofa Details — ${detailParts.join(' · ')}`);

  const divanParts = [
    formatPair('Divan Length', form.divanSpec?.length),
    clean(form.divanSpec?.position) ? `Position: ${clean(form.divanSpec.position)}` : null,
    clean(form.divanSpec?.seat) ? `Divan Seat: ${clean(form.divanSpec.seat)}` : null,
  ].filter(Boolean) as string[];
  if (divanParts.length > 0) lines.push(`Divan — ${divanParts.join(' · ')}`);

  const seaterParts = (form.seaterRows || [])
    .map((r) => {
      const l = clean(r.label);
      const s = clean(r.size);
      if (!l && !s) return null;
      return l && s ? `${l}: ${s}` : l || s;
    })
    .filter(Boolean) as string[];
  if (seaterParts.length > 0) lines.push(`Seaters — ${seaterParts.join(' · ')}`);

  const frameParts = [
    formatPair('Frame Box', form.frameSpec?.frameBox),
    formatPair('Note', form.frameSpec?.note),
  ].filter(Boolean) as string[];
  if (frameParts.length > 0) lines.push(`Frame — ${frameParts.join(' · ')}`);

  const legParts = [
    formatPair('Leg Type', form.legSpec?.legType),
    formatPair('Leg Height', form.legSpec?.legHeight),
  ].filter(Boolean) as string[];
  if (legParts.length > 0) lines.push(`Leg — ${legParts.join(' · ')}`);

  const foamParts = [
    clean(form.foamSpec?.foamType) ? `Type: ${clean(form.foamSpec.foamType)}` : null,
    formatPair('Note', form.foamSpec?.note),
  ].filter(Boolean) as string[];
  if (foamParts.length > 0) lines.push(`Foam — ${foamParts.join(' · ')}`);

  // Cushion specs: ONLY fields present in SofaOrderFormView (Number, Size, Sewing, Note)
  const cushionEntries: Array<{ label: string; row: { number: string; size: string; swing: string } }> = [
    { label: 'Back Pillow', row: form.cushionSpec.backPillow },
    { label: 'Small Cushion', row: form.cushionSpec.smallCushion },
    { label: 'Extra Cushion', row: form.cushionSpec.extraCushion },
  ];
  const cushionSummaries = cushionEntries
    .map(({ label, row }) => {
      const parts = [
        formatPair('No.', row?.number),
        formatPair('Size', row?.size),
        formatPair('Sewing', row?.swing),
      ].filter(Boolean) as string[];
      return parts.length > 0 ? `${label}: ${parts.join(', ')}` : null;
    })
    .filter(Boolean) as string[];
  if (clean(form.cushionSpec?.note)) cushionSummaries.push(`Note: ${clean(form.cushionSpec.note)}`);
  if (cushionSummaries.length > 0) lines.push(`Cushion — ${cushionSummaries.join(' · ')}`);

  const fabricParts = [
    formatPair('Body', form.fabricBody),
    formatPair('Seat', form.fabricSeat),
    formatPair('Back Pillow', form.fabricBackPillow),
    formatPair('Cushion', form.fabricCushion),
  ].filter(Boolean) as string[];
  if (fabricParts.length > 0) lines.push(`Fabric — ${fabricParts.join(' · ')}`);

  if (clean(form.extraNote)) lines.push(`Extra Note: ${clean(form.extraNote)}`);

  return lines;
}

export function hasOtherItemSoAttachments(item: OtherProductItem): boolean {
  return Boolean(
    clean(item.drawingDataUrl) ||
      clean(item.referenceImageDataUrl) ||
      (Array.isArray(item.referencePhotos) && item.referencePhotos.some((p) => Boolean(p?.dataUrl || p?.storagePath))) ||
      item.acknowledged ||
      clean(item.customerSignatureDataUrl) ||
      clean(item.staffSignatureDataUrl) ||
      clean(item.signDate)
  );
}

export function getOtherItemSpecLines(item: OtherProductItem): string[] {
  const lines: string[] = [];
  if (clean(item.description)) lines.push(`Description: ${clean(item.description)}`);
  const ref = formatOtherItemStaffReference(item);
  if (ref) lines.push(`Referred By: ${ref}`);
  return lines;
}

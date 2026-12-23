import { normalizeBangladeshiPhone } from '../phone';
import { PaperDocument } from './model';
import { isNativeApp, saveFileNative } from '../native';
import { renderDocumentPdf } from './renderPdf';

export interface PdfBundle {
  blob: Blob;
  file: File;
}

export async function createPdfBundle(doc: PaperDocument): Promise<PdfBundle> {
  const blob = await renderDocumentPdf(doc);
  const file = new File([blob], doc.fileName, { type: 'application/pdf' });
  return { blob, file };
}

export function downloadBlob(blob: Blob, fileName: string) {
  if (isNativeApp()) {
    // WebViews cannot save <a download> links; hand the file to the system share / save sheet.
    void saveFileNative(blob, fileName).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** True when this browser can hand a PDF *file* to the system share sheet (mostly phones / tablets). */
export function supportsNativeFileShare(): boolean {
  if (isNativeApp()) return true;
  try {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
      return false;
    }
    const probe = new File([new Blob(['x'])], 'probe.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export type ShareStatus = 'shared' | 'cancelled' | 'whatsapp-opened' | 'downloaded' | 'error';

export interface ShareOutcome {
  status: ShareStatus;
  /** Honest, user-facing description of what actually happened. */
  message: string;
  /** Channel for the activity log (only set when an action really happened). */
  channel?: 'share-sheet' | 'whatsapp-link';
}

export function buildShareMessage(doc: PaperDocument, customerName?: string): string {
  const greeting = customerName?.trim() ? `Hello ${customerName.trim()},` : 'Hello,';
  return `${greeting} please find your ${doc.title.toLowerCase()} ${doc.number} from ${doc.brand.name}. Thank you.`;
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Opens the device share sheet with the PDF attached. Must be called straight from a click. */
export async function shareFileNative(doc: PaperDocument, bundle: PdfBundle, customerName?: string): Promise<ShareOutcome> {
  if (!supportsNativeFileShare()) {
    downloadBlob(bundle.blob, doc.fileName);
    return {
      status: 'downloaded',
      message: 'This browser cannot share files directly, so the PDF was downloaded instead. Attach it from your device.',
    };
  }
  if (isNativeApp()) {
    try {
      const r = await saveFileNative(bundle.blob, doc.fileName, `${doc.title} ${doc.number}`);
      return r === 'cancelled'
        ? { status: 'cancelled', message: 'Sharing was cancelled.' }
        : { status: 'shared', message: 'Shared through the device share sheet.', channel: 'share-sheet' };
    } catch {
      return { status: 'error', message: 'The PDF could not be shared. Please try again.' };
    }
  }
  try {
    await navigator.share({
      files: [bundle.file],
      title: `${doc.title} ${doc.number}`,
      text: buildShareMessage(doc, customerName),
    });
    return { status: 'shared', message: 'Shared through the device share sheet.', channel: 'share-sheet' };
  } catch (e) {
    if (isAbort(e)) return { status: 'cancelled', message: 'Sharing was cancelled.' };
    downloadBlob(bundle.blob, doc.fileName);
    return {
      status: 'downloaded',
      message: 'Sharing was blocked by the browser, so the PDF was downloaded instead. Attach it from your device.',
    };
  }
}

/**
 * WhatsApp sharing.
 * - Where the device supports file sharing, the real PDF goes to the share sheet (user picks WhatsApp).
 * - Otherwise WhatsApp opens with a pre-filled message and the PDF is downloaded for manual attaching.
 *   A browser cannot attach a file to WhatsApp or send it automatically, and no hosted document
 *   link exists, so none is claimed.
 */
export async function shareViaWhatsApp(
  doc: PaperDocument,
  bundle: PdfBundle,
  customer: { name?: string; phone?: string }
): Promise<ShareOutcome> {
  if (supportsNativeFileShare()) {
    const outcome = await shareFileNative(doc, bundle, customer.name);
    if (outcome.status === 'shared') {
      return { ...outcome, message: 'Share sheet opened with the PDF. Choose WhatsApp to send it — nothing is sent until you confirm there.' };
    }
    return outcome;
  }

  const local = customer.phone ? normalizeBangladeshiPhone(customer.phone) : null;
  const text = encodeURIComponent(buildShareMessage(doc, customer.name));
  const url = local ? `https://wa.me/88${local}?text=${text}` : `https://wa.me/?text=${text}`;
  downloadBlob(bundle.blob, doc.fileName);
  const win = window.open(url, '_blank', 'noopener');
  if (!win) {
    return {
      status: 'downloaded',
      message: 'The PDF was downloaded, but the browser blocked the WhatsApp window. Allow pop-ups and try again.',
    };
  }
  return {
    status: 'whatsapp-opened',
    message:
      'WhatsApp opened with a ready message, and the PDF was downloaded. Attach the downloaded PDF in the chat yourself — it is not sent automatically.',
    channel: 'whatsapp-link',
  };
}

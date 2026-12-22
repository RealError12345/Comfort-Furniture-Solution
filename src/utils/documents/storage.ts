import { StoredDocument, StoredDocumentKind } from '../../types';
import { DocumentMeta, storeDocumentPdf } from '../../services/phase2Data';
import { PaperDocument } from './model';
import { PdfBundle } from './share';

/**
 * Fingerprint of what the document SAYS (ignores the "generated at" time), so printing the same
 * unchanged invoice ten times keeps one stored copy instead of ten.
 */
export async function documentFingerprint(doc: PaperDocument): Promise<string> {
  const { generatedAt: _ignored, ...stable } = doc;
  void _ignored;
  const text = JSON.stringify(stable);
  try {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // very old browsers / insecure origins: fall back to a cheap hash
    let h = 5381;
    for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return `x${(h >>> 0).toString(16)}`;
  }
}

export interface SnapshotInput {
  doc: PaperDocument;
  bundle: PdfBundle;
  docKey: string;
  kind: StoredDocumentKind;
  showroomCode: string;
  invoiceId?: string;
  invoiceNo?: string;
  customerName?: string;
  /** The currently stored record for this key, if any. */
  existing?: StoredDocument;
}

/**
 * Saves the generated PDF to private storage and registers it, unless an identical copy is already stored.
 * Returns the stored record, or null when nothing needed saving.
 */
export async function saveDocumentSnapshot(input: SnapshotInput): Promise<StoredDocument | null> {
  const hash = await documentFingerprint(input.doc);
  if (input.existing && input.existing.contentHash === hash && input.existing.storagePath && !input.existing.deletedAt) return null;
  const meta: DocumentMeta = {
    docKey: input.docKey,
    kind: input.kind,
    number: input.doc.number,
    title: input.doc.title,
    invoiceId: input.invoiceId,
    invoiceNo: input.invoiceNo,
    customerName: input.customerName,
    showroomCode: input.showroomCode,
    fileName: input.doc.fileName,
    contentHash: hash,
  };
  return storeDocumentPdf(input.bundle.blob, meta);
}

import { DocumentContext, DocumentRef, buildDocument } from './builders';
import { createPdfBundle, downloadBlob } from './share';

/** Builds a document from current records and downloads it as a PDF. */
export async function downloadDocumentPdf(ref: DocumentRef, ctx: DocumentContext): Promise<'ok' | 'unavailable' | 'error'> {
  const doc = buildDocument(ref, ctx);
  if (!doc) return 'unavailable';
  try {
    const bundle = await createPdfBundle(doc);
    downloadBlob(bundle.blob, doc.fileName);
    return 'ok';
  } catch {
    return 'error';
  }
}

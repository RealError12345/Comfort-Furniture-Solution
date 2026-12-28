/**
 * Renderer-independent description of a printable business document.
 * The same structure is drawn by the on-screen / print preview (DocumentPaper)
 * and by the PDF generator (renderPdf), so what users preview is what they download.
 */

export type DocumentKind = 'invoice' | 'quotation' | 'receipt' | 'challan' | 'warranty' | 'service_receipt';
export type DocTone = 'neutral' | 'success' | 'warning' | 'error';

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Sales Invoice',
  quotation: 'Quotation',
  receipt: 'Payment Receipt',
  challan: 'Delivery Challan',
  warranty: 'Warranty Certificate',
  service_receipt: 'Service Receipt',
};

export interface DocCell {
  text: string;
  sub?: string[];
  bold?: boolean;
  tone?: DocTone;
}

export interface DocColumn {
  header: string;
  align?: 'left' | 'right' | 'center';
  /** Relative width weight. */
  weight: number;
}

export type DocSection =
  | { type: 'table'; title?: string; columns: DocColumn[]; rows: Array<Array<DocCell | string>>; emptyText?: string }
  | { type: 'totals'; rows: Array<{ label: string; value: string; strong?: boolean; tone?: DocTone }> }
  | { type: 'details'; title?: string; items: Array<{ label: string; value: string }> }
  | { type: 'text'; title?: string; lines: string[] }
  | { type: 'pageBreak'; title: string; subtitle?: string }
  | { type: 'media'; title?: string; items: Array<{ label: string; src: string; caption?: string }> }
  | { type: 'signatures'; items: Array<{ label: string; name?: string; date?: string; imageSrc?: string }> };

export interface PaperDocument {
  kind: DocumentKind | 'report';
  paper: 'a4' | 'a5';
  title: string;
  number: string;
  fileName: string;
  brand: { name: string; tagline?: string; lines: string[] };
  meta: Array<{ label: string; value: string }>;
  badge?: { text: string; tone: DocTone };
  parties: Array<{ title: string; lines: string[] }>;
  sections: DocSection[];
  signatures?: string[];
  /** Translucent anti-fraud seal + diagonal stamp across every page (e.g. Demo / Training invoices). */
  watermark?: string;
  generatedAt: string;
  author?: string;
}

export const cellOf = (c: DocCell | string): DocCell => (typeof c === 'string' ? { text: c } : c);

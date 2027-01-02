import { parseSpecLine } from '../specLine';
import { PdfBuilder, RGB, measureText, wrapText } from '../pdf/pdfWriter';
import { LOGO_BED, LOGO_BED_RATIO, LOGO_WATERMARK, LOGO_WATERMARK_RATIO } from '../../components/logoData';
import { DocCell, DocSection, DocTone, PaperDocument, cellOf } from './model';

const BRONZE: RGB = [138, 90, 43];
const INK: RGB = [29, 25, 18];
const MUTED: RGB = [106, 97, 82];
const LINE: RGB = [232, 225, 209];
const HEAD_BG: RGB = [243, 237, 224];
const WHITE: RGB = [255, 255, 255];
const TONE: Record<DocTone, RGB> = {
  neutral: INK,
  success: [46, 125, 79],
  warning: [180, 83, 9],
  error: [209, 52, 56],
};
const TONE_BG: Record<DocTone, RGB> = {
  neutral: [243, 237, 224],
  success: [233, 245, 238],
  warning: [255, 247, 224],
  error: [253, 240, 239],
};

/** The official logo mark on a cream tile. */
function drawLogo(pdf: PdfBuilder, x: number, y: number, s: number) {
  pdf.rect(x, y, s, s, { fill: [245, 236, 217], stroke: [59, 42, 79], lineWidth: 1.2, radius: s * 0.16 });
  const w = s * 0.72;
  const h = w / LOGO_BED_RATIO;
  pdf.image(x + (s - w) / 2, y + (s - h) / 2, w, h, LOGO_BED);
}

/** Lays a PaperDocument out as a PDF. */
export async function renderDocumentPdf(doc: PaperDocument): Promise<Blob> {
  const pdf = new PdfBuilder(doc.paper, {
    title: `${doc.title} ${doc.number}`,
    author: doc.author || doc.brand.name,
    subject: doc.title,
  });
  const a5 = doc.paper === 'a5';
  const M = a5 ? 30 : 40;
  const W = pdf.width;
  const H = pdf.height;
  const contentW = W - M * 2;
  const right = W - M;
  const bottomLimit = H - 44;
  const base = a5 ? 8.5 : 9;
  let y = M;

  const continuationHeader = () => {
    pdf.text(M, M + 6, doc.brand.name, { size: 9, bold: true, color: BRONZE });
    pdf.text(right, M + 6, `${doc.title} · ${doc.number}`, { size: 8.5, color: MUTED }, 'right');
    pdf.line(M, M + 14, right, M + 14, LINE, 0.8);
    y = M + 30;
  };

  const ensure = (h: number, redraw?: () => void) => {
    if (y + h <= bottomLimit) return;
    pdf.addPage();
    continuationHeader();
    redraw?.();
  };

  /* ---------- Header ---------- */
  const logo = a5 ? 30 : 36;
  drawLogo(pdf, M, y, logo);
  const titleSize = a5 ? 13 : 16;
  const titleText = doc.title.toUpperCase();
  // Right column grows (up to ~48% of the page) so long titles never collide with the brand block.
  const metaW = Math.min(contentW * 0.48, Math.max(a5 ? 150 : 190, measureText(titleText, titleSize, true) + 4));
  const titleLines = wrapText(titleText, titleSize, true, metaW);
  const brandX = M + logo + 10;
  const brandW = contentW - metaW - logo - 22;
  const nameSize = a5 ? 11 : 14;
  const nameLines = wrapText(doc.brand.name, nameSize, true, brandW);
  nameLines.forEach((ln, i) => pdf.text(brandX, y + 13 + i * (nameSize + 2), ln, { size: nameSize, bold: true, serif: true, color: INK }));
  let by = y + 25 + (nameLines.length - 1) * (nameSize + 2);
  if (doc.brand.tagline) {
    pdf.text(brandX, by, doc.brand.tagline, { size: 8, color: BRONZE });
    by += 11;
  }
  for (const raw of doc.brand.lines) {
    for (const ln of wrapText(raw, 8, false, brandW)) {
      pdf.text(brandX, by, ln, { size: 8, color: MUTED });
      by += 10;
    }
  }

  titleLines.forEach((ln, i) => pdf.text(right, y + 14 + i * (titleSize + 3), ln, { size: titleSize, bold: true, serif: true, color: BRONZE }, 'right'));
  let my = y + 30 + (titleLines.length - 1) * (titleSize + 3);
  if (doc.badge) {
    const bw = measureText(doc.badge.text, 8, true) + 14;
    pdf.rect(right - bw, my - 9, bw, 14, { fill: TONE_BG[doc.badge.tone], stroke: TONE[doc.badge.tone], lineWidth: 0.6, radius: 7 });
    pdf.text(right - bw / 2, my + 1, doc.badge.text, { size: 8, bold: true, color: TONE[doc.badge.tone] }, 'center');
    my += 17;
  }
  for (const m of doc.meta) {
    pdf.text(right - metaW, my, m.label, { size: 8, color: MUTED });
    const valueLines = wrapText(m.value, 8.5, true, metaW - 70);
    valueLines.forEach((ln, i) => pdf.text(right, my + i * 10, ln, { size: 8.5, bold: true, color: INK }, 'right'));
    my += 12 + (valueLines.length - 1) * 10;
  }
  y = Math.max(by, my, y + logo) + 8;
  pdf.line(M, y, right, y, BRONZE, 1.2);
  y += 16;

  /* ---------- Parties ---------- */
  if (doc.parties.length) {
    const gap = 18;
    const colW = (contentW - gap * (doc.parties.length - 1)) / doc.parties.length;
    const blocks = doc.parties.map((p) => ({
      title: p.title,
      lines: p.lines.flatMap((l, i) => wrapText(l, base + 0.5, i === 0, colW).map((t) => ({ t, bold: i === 0 }))),
    }));
    const tallest = Math.max(...blocks.map((b) => b.lines.length));
    ensure(18 + tallest * 12);
    blocks.forEach((b, i) => {
      const x = M + i * (colW + gap);
      pdf.text(x, y, b.title.toUpperCase(), { size: 7.5, bold: true, color: BRONZE });
      b.lines.forEach((ln, j) => pdf.text(x, y + 13 + j * 12, ln.t, { size: base + 0.5, bold: ln.bold, color: INK }));
    });
    y += 18 + tallest * 12 + 6;
  }

  /* ---------- Sections ---------- */
  const sectionTitle = (title?: string) => {
    if (!title) return;
    ensure(26);
    pdf.text(M, y, title.toUpperCase(), { size: 8, bold: true, color: BRONZE });
    y += 8;
  };

  const drawTable = (s: Extract<DocSection, { type: 'table' }>) => {
    sectionTitle(s.title);
    const totalWeight = s.columns.reduce((t, c) => t + c.weight, 0);
    const widths = s.columns.map((c) => (c.weight / totalWeight) * contentW);
    const pad = 6;
    const drawHead = () => {
      pdf.rect(M, y, contentW, 20, { fill: HEAD_BG });
      let x = M;
      s.columns.forEach((c, i) => {
        const tx = c.align === 'right' ? x + widths[i] - pad : c.align === 'center' ? x + widths[i] / 2 : x + pad;
        pdf.text(tx, y + 13, c.header, { size: 8, bold: true, color: INK }, c.align ?? 'left');
        x += widths[i];
      });
      y += 20;
    };
    ensure(20 + 28, undefined);
    drawHead();
    if (s.rows.length === 0) {
      pdf.text(M + pad, y + 15, s.emptyText || 'No records.', { size: base, color: MUTED });
      y += 26;
      pdf.line(M, y, right, y, LINE, 0.6);
      y += 14;
      return;
    }
    for (const row of s.rows) {
      const cells: DocCell[] = row.map(cellOf);
      const laid = cells.map((c, i) => {
        const inner = widths[i] - pad * 2;
        const main = wrapText(c.text, base, !!c.bold, inner);
        const half = (inner - 10) / 2;
        const subs: { text: string; head: boolean; key: boolean; gap: number; dx: number; dy: number; w: number }[] = [];
        let used = 0;
        let pending: number | null = null; // height of a lone left-hand block waiting for a neighbour
        for (const t of c.sub ?? []) {
          const spec = parseSpecLine(t);
          const pair = !!spec && !spec.key && inner > 250 && wrapText(spec.value, base - 1, false, half).length <= 3;
          const w = pair ? half : inner;
          const lines = spec
            ? [
                { text: spec.label.toUpperCase(), head: true, key: spec.key },
                ...wrapText(spec.value, base - 1, spec.key, w - 4).map((text) => ({ text, head: false, key: spec.key })),
              ]
            : wrapText(t, base - 1, false, inner).map((text) => ({ text, head: false, key: false }));
          const gap = spec ? 4 : 0;
          const right = pair && pending !== null;
          const top = right ? used - (pending as number) : used + gap;
          lines.forEach((ln, i) => subs.push({ ...ln, gap: 0, dx: right ? half + 10 : 0, dy: top + i * (base + 2.2), w }));
          const height = lines.length * (base + 2.2);
          if (right) {
            used = Math.max(used, top + height);
            pending = null;
          } else {
            used += gap + height;
            pending = pair ? height : null;
          }
        }
        return { main, subs, subsH: used, cell: c };
      });
      const heights = laid.map((l) => l.main.length * (base + 3.2) + l.subsH);
      const rowH = Math.max(...heights, base + 3.2) + 9;
      ensure(rowH, drawHead);
      let x = M;
      laid.forEach((l, i) => {
        const align = s.columns[i].align ?? 'left';
        const tx = align === 'right' ? x + widths[i] - pad : align === 'center' ? x + widths[i] / 2 : x + pad;
        let ty = y + 5 + base;
        const color = TONE[l.cell.tone ?? 'neutral'];
        l.main.forEach((ln) => {
          pdf.text(tx, ty, ln, { size: base, bold: l.cell.bold, color }, align);
          ty += base + 3.2;
        });
        const subTop = ty;
        l.subs.forEach((ln) => {
          const sy = subTop + ln.dy;
          if (ln.key) {
            pdf.rect(x + 2, sy - base + 0.4, widths[i] - 4, base + 2.2, { fill: [245, 239, 227] });
            pdf.rect(x + 2, sy - base + 0.4, 2, base + 2.2, { fill: BRONZE });
          }
          const style = ln.head ? { size: base - 1.5, bold: true, color: BRONZE } : { size: base - 1, bold: ln.key, color: INK };
          pdf.text((ln.key ? tx + 4 : tx) + ln.dx, sy - 0.6, ln.text, style, align);
        });
        x += widths[i];
      });
      y += rowH;
      pdf.line(M, y, right, y, LINE, 0.6);
    }
    y += 14;
  };

  const drawTotals = (s: Extract<DocSection, { type: 'totals'}>) => {
    const boxW = a5 ? 200 : 230;
    const x0 = right - boxW;
    ensure(s.rows.length * 17 + 8);
    for (const r of s.rows) {
      if (r.strong) {
        pdf.line(x0, y - 4, right, y - 4, BRONZE, 0.9);
        pdf.text(x0, y + 8, r.label, { size: base + 1.5, bold: true, color: INK });
        pdf.text(right, y + 8, r.value, { size: base + 1.5, bold: true, color: BRONZE }, 'right');
        y += 20;
      } else {
        pdf.text(x0, y + 7, r.label, { size: base, color: MUTED });
        pdf.text(right, y + 7, r.value, { size: base, bold: !!r.tone, color: TONE[r.tone ?? 'neutral'] }, 'right');
        y += 15;
      }
    }
    y += 10;
  };

  const drawDetails = (s: Extract<DocSection, { type: 'details'}>) => {
    sectionTitle(s.title);
    const gap = 16;
    const colW = (contentW - gap) / 2;
    for (let i = 0; i < s.items.length; i += 2) {
      const pair = s.items.slice(i, i + 2).map((it) => ({ ...it, lines: wrapText(it.value || '—', base + 0.5, true, colW) }));
      const h = Math.max(...pair.map((p) => 11 + p.lines.length * 12)) + 6;
      ensure(h);
      pair.forEach((p, j) => {
        const x = M + j * (colW + gap);
        pdf.text(x, y + 8, p.label, { size: 7.5, color: MUTED });
        p.lines.forEach((ln, k) => pdf.text(x, y + 20 + k * 12, ln, { size: base + 0.5, bold: true, color: INK }));
      });
      y += h + 4;
    }
    y += 6;
  };

  const drawText = (s: Extract<DocSection, { type: 'text'}>) => {
    sectionTitle(s.title);
    for (const line of s.lines) {
      const wrapped = wrapText(line, base - 0.5, false, contentW);
      ensure(wrapped.length * 11 + 4);
      wrapped.forEach((ln) => {
        pdf.text(M, y + 8, ln, { size: base - 0.5, color: MUTED });
        y += 11;
      });
      y += 3;
    }
    y += 8;
  };

  const drawPageBreak = (s: Extract<DocSection, { type: 'pageBreak' }>) => {
    pdf.addPage();
    pdf.text(M, M + 8, doc.brand.name, { size: 9, bold: true, color: BRONZE });
    pdf.text(right, M + 8, `${doc.number}`, { size: 8.5, bold: true, color: MUTED }, 'right');
    pdf.text(M, M + 24, s.title.toUpperCase(), { size: 12, bold: true, color: INK });
    if (s.subtitle) {
      pdf.text(right, M + 24, s.subtitle, { size: 8.5, color: MUTED }, 'right');
    }
    pdf.line(M, M + 32, right, M + 32, BRONZE, 1.0);
    y = M + 46;
  };

  const drawMedia = (s: Extract<DocSection, { type: 'media' }>) => {
    if (!s.items.length) return;
    // Large, crystal-clear 1-column cards (max 2 photos per page) with full notes below each photo
    const isSingle = s.items.length === 1;
    const boxH = isSingle ? 430 : 300;
    ensure(Math.min(boxH + 34, bottomLimit - y));
    sectionTitle(s.title);
    s.items.forEach((item, idx) => {
      if (idx > 0) {
        y += 14;
        ensure(boxH);
      }
      pdf.rect(M, y, contentW, boxH, { fill: [252, 250, 246], stroke: LINE, lineWidth: 0.8, radius: 4 });
      pdf.rect(M, y, contentW, 20, { fill: HEAD_BG, radius: 2 });
      pdf.text(M + 10, y + 13.5, item.label.toUpperCase(), { size: 8.5, bold: true, color: BRONZE });

      const captionLines = item.caption ? wrapText(item.caption, 8.5, false, contentW - 20).slice(0, 2) : [];
      const captionH = captionLines.length > 0 ? 14 + captionLines.length * 11 : 8;
      const imgH = Math.max(120, boxH - 26 - captionH);
      pdf.image(M + 12, y + 24, contentW - 24, imgH, item.src);

      if (captionLines.length > 0) {
        const noteY = y + 26 + imgH;
        pdf.line(M + 8, noteY, right - 8, noteY, LINE, 0.5);
        captionLines.forEach((ln, li) => {
          pdf.text(M + 10, noteY + 12 + li * 11, ln, { size: 8.5, bold: li === 0, color: INK });
        });
      }
      y += boxH;
    });
    y += 10;
  };

  const drawSignaturesSection = (s: Extract<DocSection, { type: 'signatures' }>) => {
    if (!s.items.length) return;
    ensure(66);
    y += 10;
    const gap = 18;
    const colW = (contentW - gap * (s.items.length - 1)) / s.items.length;
    s.items.forEach((sig, i) => {
      const x = M + i * (colW + gap);
      if (sig.imageSrc) {
        pdf.image(x + 8, y, colW - 16, 32, sig.imageSrc);
      } else if (sig.date) {
        pdf.text(x + colW / 2, y + 26, sig.date, { size: base, bold: true, color: INK }, 'center');
      }
      pdf.line(x, y + 36, x + colW, y + 36, MUTED, 0.6);
      const caption = sig.name ? `${sig.label} · ${sig.name}` : sig.label;
      pdf.text(x + colW / 2, y + 47, caption, { size: 7.8, color: MUTED }, 'center');
    });
    y += 58;
  };

  for (const s of doc.sections) {
    if (s.type === 'table') drawTable(s);
    else if (s.type === 'totals') drawTotals(s);
    else if (s.type === 'details') drawDetails(s);
    else if (s.type === 'pageBreak') drawPageBreak(s);
    else if (s.type === 'media') drawMedia(s);
    else if (s.type === 'signatures') drawSignaturesSection(s);
    else drawText(s);
  }

  /* ---------- Signatures ---------- */
  if (doc.signatures?.length) {
    ensure(70);
    y = Math.max(y + 24, Math.min(bottomLimit - 18, y + 24));
    const gap = 28;
    const colW = (contentW - gap * (doc.signatures.length - 1)) / doc.signatures.length;
    doc.signatures.forEach((label, i) => {
      const x = M + i * (colW + gap);
      pdf.line(x, y, x + colW, y, MUTED, 0.6);
      pdf.text(x + colW / 2, y + 11, label, { size: 8, color: MUTED }, 'center');
    });
    y += 20;
  }

  /* ---------- Footer + Anti-Fraud Practice Seal on every page ---------- */
  const total = pdf.pageCount;
  for (let p = 0; p < total; p++) {
    pdf.setPage(p);
    const markW = W * 0.72;
    const markH = markW / LOGO_WATERMARK_RATIO;
    pdf.backdrop((W - markW) / 2, (H - markH) / 2, markW, markH, LOGO_WATERMARK);
    if (doc.watermark) {
      pdf.stampWatermark(doc.watermark, 'PRACTICE COPY');
    }
    pdf.line(M, H - 34, right, H - 34, LINE, 0.6);
    pdf.text(M, H - 24, `${doc.brand.name} · ${doc.number}`, { size: 7.5, color: MUTED });
    pdf.text(M, H - 14, `Generated ${doc.generatedAt}`, { size: 7, color: MUTED });
    pdf.text(right, H - 24, `Page ${p + 1} of ${total}`, { size: 7.5, color: MUTED }, 'right');
  }
  return pdf.finish();
}

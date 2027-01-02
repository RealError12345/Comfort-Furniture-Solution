/**
 * Minimal, dependency-free PDF writer.
 *
 * - Vector text using the PDF standard Helvetica / Helvetica-Bold fonts (no font files needed).
 * - Lines and (rounded) rectangles.
 * - Characters outside Helvetica's WinAnsi set (for example Bengali names) are drawn onto a
 *   canvas with the browser's own fonts and embedded as small transparent images, so they
 *   still appear correctly in the PDF.
 *
 * Coordinates are in points (1/72 inch) measured from the TOP-LEFT of the page.
 */

export type RGB = [number, number, number];

export const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89 },
  a5: { width: 419.53, height: 595.28 },
} as const;
export type PageSizeName = keyof typeof PAGE_SIZES;

export interface TextStyle {
  size: number;
  bold?: boolean;
  color?: RGB;
  /** Times Bold, for the shop name and headings. */
  serif?: boolean;
}

/* ---------- Helvetica metrics (units per 1000 em), ASCII 32..126 ---------- */
const W_REG = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
];
const W_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611,
  556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389,
  280, 389, 584,
];

const W_SERIF = [
  250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500,
  500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944,
  722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556,
  444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394,
  220, 394, 520,
];

/** Extra WinAnsi characters supported: [byte, regular width, bold width]. */
const EXTRA: Record<string, [number, number, number]> = {
  '×': [0xd7, 584, 584],
  '·': [0xb7, 278, 278],
  '–': [0x96, 556, 556],
  '—': [0x97, 1000, 1000],
  '‘': [0x91, 222, 278],
  '’': [0x92, 222, 278],
  '“': [0x93, 333, 500],
  '”': [0x94, 333, 500],
  '•': [0x95, 350, 350],
  '…': [0x85, 1000, 1000],
  '©': [0xa9, 737, 737],
  '°': [0xb0, 400, 400],
  '\u00a0': [0x20, 278, 278],
};

function isEncodable(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 0x20 && code <= 0x7e) || ch in EXTRA;
}

function glyphWidth(ch: string, bold: boolean, serif = false): number {
  const code = ch.charCodeAt(0);
  if (serif && code >= 0x20 && code <= 0x7e) return W_SERIF[code - 32];
  if (code >= 0x20 && code <= 0x7e) return (bold ? W_BOLD : W_REG)[code - 32];
  const extra = EXTRA[ch];
  return extra ? (bold ? extra[2] : extra[1]) : 556;
}

interface Segment {
  text: string;
  raster: boolean;
}

function segmentText(text: string): Segment[] {
  const out: Segment[] = [];
  for (const ch of Array.from(text.replace(/[\r\n\t]+/g, ' '))) {
    const raster = !isEncodable(ch);
    const last = out[out.length - 1];
    if (last && last.raster === raster) last.text += ch;
    else out.push({ text: ch, raster });
  }
  return out;
}

/* ---------- Canvas measuring for non-Latin runs ---------- */
let measureCtx: CanvasRenderingContext2D | null | undefined;
const RASTER_FONT = '"Inter", "Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", system-ui, sans-serif';

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  try {
    measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

function measureRaster(text: string, size: number, bold: boolean): number {
  const ctx = getMeasureCtx();
  if (!ctx) return text.length * size * 0.6;
  ctx.font = `${bold ? 700 : 400} ${size}px ${RASTER_FONT}`;
  return ctx.measureText(text).width;
}

/** Width of a string in points at the given size. */
export function measureText(text: string, size: number, bold = false, serif = false): number {
  let total = 0;
  for (const seg of segmentText(text)) {
    if (seg.raster) total += measureRaster(seg.text, size, bold);
    else {
      let units = 0;
      for (const ch of seg.text) units += glyphWidth(ch, bold, serif);
      total += (units * size) / 1000;
    }
  }
  return total;
}

/** Wraps text to a maximum width. Respects explicit newlines; breaks over-long words. */
export function wrapText(text: string, size: number, bold: boolean, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of String(text ?? '').split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    const flush = () => {
      if (current) lines.push(current);
      current = '';
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate, size, bold) <= maxWidth) {
        current = candidate;
        continue;
      }
      flush();
      if (measureText(word, size, bold) <= maxWidth) {
        current = word;
        continue;
      }
      // Word longer than the line: split by characters.
      let chunk = '';
      for (const ch of Array.from(word)) {
        if (measureText(chunk + ch, size, bold) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      current = chunk;
    }
    flush();
  }
  return lines;
}

/* ---------- Low-level helpers ---------- */
function latin1(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgbOps = (c: RGB) => `${num(c[0] / 255)} ${num(c[1] / 255)} ${num(c[2] / 255)}`;

function encodePdfString(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    let byte: number;
    if (code >= 0x20 && code <= 0x7e) byte = code;
    else byte = EXTRA[ch]?.[0] ?? 0x3f;
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += `\\${String.fromCharCode(byte)}`;
    else if (byte < 0x20 || byte > 0x7e) out += `\\${byte.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(byte);
  }
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

interface RasterJob {
  page: number;
  x: number;
  baselineY: number; // top-origin
  text: string;
  size: number;
  bold: boolean;
  color: RGB;
}

interface ImageJob {
  page: number;
  x: number;
  y: number; // top-origin
  w: number;
  h: number;
  src: string;
  under?: boolean;
}

interface PageData {
  underOps: string[];
  ops: string[];
  rasterOps: string[];
}

export interface PdfInfo {
  title: string;
  author?: string;
  subject?: string;
}

export class PdfBuilder {
  readonly width: number;
  readonly height: number;
  private pages: PageData[] = [];
  private rasterJobs: RasterJob[] = [];
  private imageJobs: ImageJob[] = [];
  private current = -1;

  constructor(size: PageSizeName, private info: PdfInfo) {
    this.width = PAGE_SIZES[size].width;
    this.height = PAGE_SIZES[size].height;
    this.addPage();
  }

  get pageCount() {
    return this.pages.length;
  }

  get currentPage() {
    return this.current;
  }

  addPage() {
    this.pages.push({ underOps: [], ops: [], rasterOps: [] });
    this.current = this.pages.length - 1;
  }

  setPage(index: number) {
    if (index >= 0 && index < this.pages.length) this.current = index;
  }

  private push(op: string) {
    this.pages[this.current].ops.push(op);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: RGB, width = 0.5, dash?: [number, number]) {
    const H = this.height;
    this.push(
      `q ${rgbOps(color)} RG ${num(width)} w ${dash ? `[${dash[0]} ${dash[1]}] 0 d ` : ''}${num(x1)} ${num(H - y1)} m ${num(
        x2
      )} ${num(H - y2)} l S Q`
    );
  }

  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    opts: { fill?: RGB; stroke?: RGB; lineWidth?: number; radius?: number } = {}
  ) {
    const { fill, stroke, lineWidth = 0.5, radius = 0 } = opts;
    if (!fill && !stroke) return;
    const H = this.height;
    const py = H - y - h;
    let path: string;
    if (radius > 0) {
      const r = Math.min(radius, w / 2, h / 2);
      const k = r * 0.5523;
      path =
        `${num(x + r)} ${num(py)} m ${num(x + w - r)} ${num(py)} l ` +
        `${num(x + w - r + k)} ${num(py)} ${num(x + w)} ${num(py + r - k)} ${num(x + w)} ${num(py + r)} c ` +
        `${num(x + w)} ${num(py + h - r)} l ` +
        `${num(x + w)} ${num(py + h - r + k)} ${num(x + w - r + k)} ${num(py + h)} ${num(x + w - r)} ${num(py + h)} c ` +
        `${num(x + r)} ${num(py + h)} l ` +
        `${num(x + r - k)} ${num(py + h)} ${num(x)} ${num(py + h - r + k)} ${num(x)} ${num(py + h - r)} c ` +
        `${num(x)} ${num(py + r)} l ` +
        `${num(x)} ${num(py + r - k)} ${num(x + r - k)} ${num(py)} ${num(x + r)} ${num(py)} c h`;
    } else {
      path = `${num(x)} ${num(py)} ${num(w)} ${num(h)} re`;
    }
    const paint = fill && stroke ? 'B' : fill ? 'f' : 'S';
    this.push(
      `q ${fill ? `${rgbOps(fill)} rg ` : ''}${stroke ? `${rgbOps(stroke)} RG ${num(lineWidth)} w ` : ''}${path} ${paint} Q`
    );
  }

  /** Draws a single line of text. `y` is the text baseline. Returns the drawn width. */
  text(x: number, y: number, str: string, style: TextStyle, align: 'left' | 'right' | 'center' = 'left'): number {
    const { size, bold = false, color = [29, 25, 18], serif = false } = style;
    const total = measureText(str, size, bold, serif);
    let cursor = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    const H = this.height;
    for (const seg of segmentText(str)) {
      if (seg.raster) {
        const w = measureRaster(seg.text, size, bold);
        this.rasterJobs.push({
          page: this.current,
          x: cursor,
          baselineY: y,
          text: seg.text,
          size,
          bold,
          color,
        });
        cursor += w;
      } else {
        const w = measureText(seg.text, size, bold, serif);
        if (seg.text.trim()) {
          this.push(
            `BT /${serif ? 'F3' : bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgbOps(color)} rg ${num(cursor)} ${num(H - y)} Td (${encodePdfString(
              seg.text
            )}) Tj ET`
          );
        }
        cursor += w;
      }
    }
    return total;
  }

  /** Draws an anti-fraud header strip and translucent diagonal watermark across the current page. */
  stampWatermark(bannerText: string, centerStamp = 'PRACTICE COPY') {
    const W = this.width;
    const H = this.height;
    // Top bordered warning banner above normal top margin
    this.rect(28, 8, W - 56, 15, { fill: [254, 242, 242], stroke: [209, 52, 56], lineWidth: 0.7, radius: 3 });
    this.text(W / 2, 18.5, bannerText, { size: 7.2, bold: true, color: [185, 28, 28] }, 'center');

    // Rotated translucent diagonal seal in center of page
    const rad = (34 * Math.PI) / 180;
    const c = num(Math.cos(rad));
    const s = num(Math.sin(rad));
    const ns = num(-Math.sin(rad));
    const cx = W / 2;
    const cy = H / 2;
    const mainW = measureText(centerStamp, 42, true);
    const subText = 'NOT VALID FOR OFFICIAL USE';
    const subW = measureText(subText, 13, true);
    this.push(
      `q /GSwm gs 0.78 0.14 0.14 rg 0.78 0.14 0.14 RG 1.8 w ` +
        `${c} ${s} ${ns} ${c} ${num(cx)} ${num(cy)} cm ` +
        `-165 -36 330 78 re S ` +
        `BT /F2 42 Tf ${num(-mainW / 2)} 2 Td (${encodePdfString(centerStamp)}) Tj ET ` +
        `BT /F2 13 Tf ${num(-subW / 2)} -22 Td (${encodePdfString(subText)}) Tj ET ` +
        `Q`
    );
  }

  /** Draws an image (data URL or signed URL) inside the given box, preserving aspect ratio. */
  image(x: number, y: number, w: number, h: number, src: string) {
    if (!src) return;
    this.imageJobs.push({ page: this.current, x, y, w, h, src });
  }

  /** Places a faint image behind everything on the current page. Opacity comes from the image itself. */
  backdrop(x: number, y: number, w: number, h: number, src: string) {
    this.imageJobs.push({ page: this.current, x, y, w, h, src, under: true });
  }

  /* ---------- Assembly ---------- */

  private async buildRasterImages(
    objects: Uint8Array[][],
    alloc: () => number
  ): Promise<Map<number, { name: string; id: number }[]>> {
    const byPage = new Map<number, { name: string; id: number }[]>();
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;
    if (!canvas || !ctx) return byPage;
    const SCALE = 3;
    let counter = 0;

    const addStream = async (dict: string, data: Uint8Array): Promise<number> => {
      const packed = await deflate(data);
      const body = packed ?? data;
      const id = alloc();
      objects[id - 1] = [
        latin1(`<< ${dict} /Length ${body.length}${packed ? ' /Filter /FlateDecode' : ''} >>\nstream\n`),
        body,
        latin1('\nendstream'),
      ];
      return id;
    };

    for (const imgJob of this.imageJobs) {
      if (typeof Image === 'undefined') continue;
      try {
        const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image load failed'));
          el.src = imgJob.src;
        });
        const natW = loaded.naturalWidth || loaded.width;
        const natH = loaded.naturalHeight || loaded.height;
        if (!natW || !natH) continue;

        const targetScale = 2;
        const maxPxW = Math.max(1, Math.round(imgJob.w * targetScale));
        const maxPxH = Math.max(1, Math.round(imgJob.h * targetScale));
        const ratio = Math.min(maxPxW / natW, maxPxH / natH, 1);
        const pxW = Math.max(1, Math.round(natW * ratio));
        const pxH = Math.max(1, Math.round(natH * ratio));
        canvas.width = pxW;
        canvas.height = pxH;
        ctx.clearRect(0, 0, pxW, pxH);
        ctx.drawImage(loaded, 0, 0, pxW, pxH);

        const px = ctx.getImageData(0, 0, pxW, pxH).data;
        const pixels = pxW * pxH;
        const rgb = new Uint8Array(pixels * 3);
        const alpha = new Uint8Array(pixels);
        let hasAlpha = false;
        for (let i = 0; i < pixels; i++) {
          rgb[i * 3] = px[i * 4];
          rgb[i * 3 + 1] = px[i * 4 + 1];
          rgb[i * 3 + 2] = px[i * 4 + 2];
          const a = px[i * 4 + 3];
          alpha[i] = a;
          if (a < 255) hasAlpha = true;
        }

        const maskId = hasAlpha
          ? await addStream(
              `/Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceGray /BitsPerComponent 8`,
              alpha
            )
          : null;
        const imgId = await addStream(
          `/Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8${
            maskId ? ` /SMask ${maskId} 0 R` : ''
          }`,
          rgb
        );

        const fitScale = Math.min(imgJob.w / pxW, imgJob.h / pxH);
        const drawW = pxW * fitScale;
        const drawH = pxH * fitScale;
        const drawX = imgJob.x + (imgJob.w - drawW) / 2;
        const drawYTop = imgJob.y + (imgJob.h - drawH) / 2;
        const py = this.height - drawYTop - drawH;

        const name = `Im${++counter}`;
        const list = byPage.get(imgJob.page) ?? [];
        list.push({ name, id: imgId });
        byPage.set(imgJob.page, list);
        this.pages[imgJob.page][imgJob.under ? 'underOps' : 'rasterOps'].push(`q ${num(drawW)} 0 0 ${num(drawH)} ${num(drawX)} ${num(py)} cm /${name} Do Q`);
      } catch {
        // Ignore unrenderable image assets rather than failing the PDF download
      }
    }

    for (const job of this.rasterJobs) {
      const textW = measureRaster(job.text, job.size, job.bold);
      const boxW = Math.max(1, Math.ceil(textW + 2));
      const boxH = Math.ceil(job.size * 2);
      const baselineInBox = job.size * 1.35;
      canvas.width = boxW * SCALE;
      canvas.height = boxH * SCALE;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.scale(SCALE, SCALE);
      ctx.font = `${job.bold ? 700 : 400} ${job.size}px ${RASTER_FONT}`;
      ctx.fillStyle = '#000';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(job.text, 1, baselineInBox);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const pixels = canvas.width * canvas.height;
      const rgb = new Uint8Array(pixels * 3);
      const alpha = new Uint8Array(pixels);
      for (let i = 0; i < pixels; i++) {
        rgb[i * 3] = job.color[0];
        rgb[i * 3 + 1] = job.color[1];
        rgb[i * 3 + 2] = job.color[2];
        alpha[i] = px[i * 4 + 3];
      }

      const addStreamLocal = async (dict: string, data: Uint8Array): Promise<number> => {
        const packed = await deflate(data);
        const body = packed ?? data;
        const id = alloc();
        objects[id - 1] = [
          latin1(`<< ${dict} /Length ${body.length}${packed ? ' /Filter /FlateDecode' : ''} >>\nstream\n`),
          body,
          latin1('\nendstream'),
        ];
        return id;
      };

      const maskId = await addStreamLocal(
        `/Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceGray /BitsPerComponent 8`,
        alpha
      );
      const imgId = await addStreamLocal(
        `/Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${maskId} 0 R`,
        rgb
      );

      const name = `Im${++counter}`;
      const list = byPage.get(job.page) ?? [];
      list.push({ name, id: imgId });
      byPage.set(job.page, list);
      const py = this.height - job.baselineY - (boxH - baselineInBox);
      this.pages[job.page].rasterOps.push(`q ${num(boxW)} 0 0 ${num(boxH)} ${num(job.x - 1)} ${num(py)} cm /${name} Do Q`);
    }
    return byPage;
  }

  async finish(): Promise<Blob> {
    const objects: Uint8Array[][] = [];
    const alloc = () => {
      objects.push([]);
      return objects.length;
    };
    const catalogId = alloc();
    const pagesId = alloc();
    const f1 = alloc();
    const f2 = alloc();
    const f3 = alloc();
    const gsId = alloc();
    const infoId = alloc();

    const images = await this.buildRasterImages(objects, alloc);

    const pageIds: number[] = [];
    this.pages.forEach((page, index) => {
      const contentId = alloc();
      const pageId = alloc();
      const content = latin1([...page.underOps, ...page.ops, ...page.rasterOps].join('\n'));
      objects[contentId - 1] = [latin1(`<< /Length ${content.length} >>\nstream\n`), content, latin1('\nendstream')];
      const xo = (images.get(index) ?? []).map((im) => `/${im.name} ${im.id} 0 R`).join(' ');
      objects[pageId - 1] = [
        latin1(
          `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] ` +
            `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> /ExtGState << /GSwm ${gsId} 0 R >>${xo ? ` /XObject << ${xo} >>` : ''} >> ` +
            `/Contents ${contentId} 0 R >>`
        ),
      ];
      pageIds.push(pageId);
    });

    objects[catalogId - 1] = [latin1(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)];
    objects[pagesId - 1] = [
      latin1(`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`),
    ];
    objects[f1 - 1] = [latin1('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')];
    objects[f2 - 1] = [latin1('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')];
    objects[f3 - 1] = [latin1('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>')];
    objects[gsId - 1] = [latin1('<< /Type /ExtGState /ca 0.14 /CA 0.20 >>')];

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `D:${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(
      now.getMinutes()
    )}${pad(now.getSeconds())}`;
    const metaStr = (s: string) => `(${encodePdfString(s.replace(/[^\x20-\x7e]/g, '?'))})`;
    objects[infoId - 1] = [
      latin1(
        `<< /Title ${metaStr(this.info.title)} /Producer (Comfort Furniture Solution)` +
          `${this.info.author ? ` /Author ${metaStr(this.info.author)}` : ''}` +
          `${this.info.subject ? ` /Subject ${metaStr(this.info.subject)}` : ''} /CreationDate (${stamp}) >>`
      ),
    ];

    const chunks: Uint8Array[] = [latin1('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    let offset = chunks[0].length;
    const offsets: number[] = [];
    objects.forEach((parts, i) => {
      offsets.push(offset);
      const head = latin1(`${i + 1} 0 obj\n`);
      const tail = latin1('\nendobj\n');
      chunks.push(head, ...parts, tail);
      offset += head.length + parts.reduce((s, p) => s + p.length, 0) + tail.length;
    });
    const xrefStart = offset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.forEach((o) => {
      xref += `${String(o).padStart(10, '0')} 00000 n \n`;
    });
    xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    chunks.push(latin1(xref));
    return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
  }
}

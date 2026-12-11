// A minimal PDF 1.4 writer (text, rectangles, lines, JPEG images) with the standard Helvetica fonts.
// Runs in the vault worker; nothing is uploaded. Streams are uncompressed ASCII, so
// tests can read the text back. Non-ASCII characters are replaced with "?". A JPEG is
// written hex-encoded (ASCIIHexDecode then DCTDecode), so the file stays ASCII too.
export type Color = [number, number, number];
export type JpegInfo = { width: number; height: number; colors: 1 | 3 };
let watermark: string | null = null;
/** Open Playground (blueprint item 44): a demo worker sets this, and every page of every PDF it makes carries the line. */
export function setPdfWatermark(text: string | null) { watermark = text; }
export class Pdf {
  private pages: string[][] = [];
  private images: { data: Uint8Array; info: JpegInfo }[] = [];
  /** Width, height and colour channels of a baseline or progressive JPEG; null for anything else (CMYK included). */
  static jpegInfo(b: Uint8Array): JpegInfo | null {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (b[i + 5] << 8) | b[i + 6], width = (b[i + 7] << 8) | b[i + 8], colors = b[i + 9];
        return width > 0 && height > 0 && (colors === 1 || colors === 3) ? { width, height, colors } : null;
      }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }
  /** Draws a JPEG with its lower-left corner at (x, y), scaled to w by h points. */
  image(x: number, y: number, w: number, h: number, jpeg: Uint8Array) {
    const info = Pdf.jpegInfo(jpeg); if (!info) throw new Error("Not a supported JPEG");
    const n = this.images.push({ data: jpeg, info }) - 1;
    this.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${n} Do Q`);
    return this;
  }
  readonly width = 612; readonly height = 792;
  page() { this.pages.push([]); this.annots.push([]); return this; }
  private cursor: number | null = null;
  private get ops() { if (!this.pages.length) this.page(); return this.pages[this.cursor ?? this.pages.length - 1]; }
  get pageCount() { return this.pages.length; }
  /** The page now being drawn on (0-based): the last page, or the one `eachPage`/`onPage` is visiting. */
  get pageIndex() { if (!this.pages.length) this.page(); return this.cursor ?? this.pages.length - 1; }
  /** Draws on every page after the layout is done (page numbers, footers), then returns to the last page. */
  eachPage(draw: (index: number, count: number) => void) { const n = this.pages.length; try { for (let i = 0; i < n; i++) { this.cursor = i; draw(i, n); } } finally { this.cursor = null; } return this; }
  /** Draws on one earlier page (a contents list, a page reference), then returns to the last page. */
  onPage(index: number, draw: () => void) { if (index < 0 || index >= this.pages.length) throw new Error("No such page"); try { this.cursor = index; draw(); } finally { this.cursor = null; } return this; }
  // Bookmarks (the viewer's outline panel) and in-document links (30 Nov 2026 document format).
  private outlines: { title: string; page: number; y: number }[] = [];
  private annots: { x: number; y: number; w: number; h: number; page: number; destY: number }[][] = [];
  /** Adds a bookmark to the document outline that opens `page` (0-based) at height `y`. */
  outline(title: string, page: number, y: number) { this.outlines.push({ title, page, y }); return this; }
  /** Makes the rectangle (lower-left x, y; w by h) on the current page a link to `page` at height `destY`. */
  link(x: number, y: number, w: number, h: number, page: number, destY: number) { const at = this.pageIndex; this.annots[at].push({ x, y, w, h, page, destY }); return this; }
  /**
   * Fills a shape given as an SVG path (M, L, H, V, C, S, Z, absolute or relative) in a `size`-unit box,
   * drawn with its top-left corner at (x, y) and scaled so the box is `w` points wide. Even-odd fill, so
   * an inner sub-path cuts a hole (the counter of a letter).
   */
  path(d: string, box: number, x: number, y: number, w: number, color: Color) {
    const k = w / box, X = (v: number) => (x + v * k).toFixed(2), Y = (v: number) => (y - v * k).toFixed(2);
    const tokens = d.match(/[MmLlHhVvCcSsZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
    const ops: string[] = []; let i = 0, cmd = "", cx = 0, cy = 0, sx = 0, sy = 0, px = 0, py = 0, last = "";
    const num = () => Number(tokens[i++]);
    while (i < tokens.length) {
      if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
      const rel = cmd === cmd.toLowerCase(), c = cmd.toUpperCase(), ox = rel ? cx : 0, oy = rel ? cy : 0;
      if (c === "Z") { ops.push("h"); cx = sx; cy = sy; last = "Z"; continue; }
      if (c === "M") { cx = ox + num(); cy = oy + num(); sx = cx; sy = cy; ops.push(`${X(cx)} ${Y(cy)} m`); cmd = rel ? "l" : "L"; last = "M"; continue; }
      if (c === "L") { cx = ox + num(); cy = oy + num(); ops.push(`${X(cx)} ${Y(cy)} l`); last = "L"; continue; }
      if (c === "H") { cx = ox + num(); ops.push(`${X(cx)} ${Y(cy)} l`); last = "L"; continue; }
      if (c === "V") { cy = (rel ? cy : 0) + num(); ops.push(`${X(cx)} ${Y(cy)} l`); last = "L"; continue; }
      if (c === "C" || c === "S") {
        let x1: number, y1: number;
        if (c === "C") { x1 = ox + num(); y1 = oy + num(); } else { x1 = last === "C" ? 2 * cx - px : cx; y1 = last === "C" ? 2 * cy - py : cy; }
        const x2 = ox + num(), y2 = oy + num(), ex = ox + num(), ey = oy + num();
        ops.push(`${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} ${X(ex)} ${Y(ey)} c`); px = x2; py = y2; cx = ex; cy = ey; last = "C"; continue;
      }
      throw new Error("Unsupported path command " + cmd);
    }
    this.ops.push(`${color.map(v => v.toFixed(3)).join(" ")} rg ${ops.join(" ")} f*`);
    return this;
  }
  /** A filled rectangle with rounded corners of radius r. */
  roundRect(x: number, y: number, w: number, h: number, r: number, color: Color) {
    const q = Math.min(r, w / 2, h / 2), k = q * 0.5523, f = (v: number) => v.toFixed(2);
    this.ops.push(`${color.map(v => v.toFixed(3)).join(" ")} rg ${f(x + q)} ${f(y)} m ${f(x + w - q)} ${f(y)} l ${f(x + w - q + k)} ${f(y)} ${f(x + w)} ${f(y + q - k)} ${f(x + w)} ${f(y + q)} c ${f(x + w)} ${f(y + h - q)} l ${f(x + w)} ${f(y + h - q + k)} ${f(x + w - q + k)} ${f(y + h)} ${f(x + w - q)} ${f(y + h)} c ${f(x + q)} ${f(y + h)} l ${f(x + q - k)} ${f(y + h)} ${f(x)} ${f(y + h - q + k)} ${f(x)} ${f(y + h - q)} c ${f(x)} ${f(y + q)} l ${f(x)} ${f(y + q - k)} ${f(x + q - k)} ${f(y)} ${f(x + q)} ${f(y)} c h f`);
    return this;
  }
  /** Word-wraps text into lines no wider than `max` points. A single word wider than `max` (a long SKU, an invoice
   *  number) is broken across lines at the width, never cut, so the whole identifier stays in the document as
   *  searchable, copyable text (UI audit I10, 30 Nov 2026). */
  static wrap(s: string, size: number, max: number): string[] {
    const out: string[] = []; let line = "";
    for (const word of s.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (Pdf.widthOf(next, size) <= max) { line = next; continue; }
      if (line) out.push(line);
      if (Pdf.widthOf(word, size) <= max) { line = word; continue; }
      const pieces = Pdf.breakWord(word, size, max);
      out.push(...pieces.slice(0, -1)); line = pieces[pieces.length - 1];
    }
    if (line) out.push(line);
    return out.length ? out : [""];
  }
  /** Splits one word into pieces that each fit `max` points (at least one character per piece). */
  static breakWord(word: string, size: number, max: number): string[] {
    const pieces: string[] = []; let piece = "";
    for (const ch of word) { if (piece && Pdf.widthOf(piece + ch, size) > max) { pieces.push(piece); piece = ch; } else piece += ch; }
    if (piece) pieces.push(piece);
    return pieces;
  }
  static ascii(s: string) { return s.replace(/[‒-―]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/×/g, "x").replace(/[^\x20-\x7e]/g, "?"); }
  /**
   * PDF string escape in WinAnsiEncoding (chunk 7U): accented Latin letters used by Spanish and
   * French (é, ñ, ç, à, œ, «, €…) are written as octal escapes, so the stream stays ASCII.
   * Spaces Intl uses in French numbers become ordinary spaces; anything else outside WinAnsi is "?".
   */
  static esc(s: string) {
    let out = "";
    for (const ch of s) {
      if (ch === "\\" || ch === "(" || ch === ")") { out += "\\" + ch; continue; }
      const code = Pdf.winAnsi(ch);
      out += code === null ? "?" : code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : "\\" + code.toString(8).padStart(3, "0");
    }
    return out;
  }
  private static readonly CP1252: Record<string, number> = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
  static winAnsi(ch: string): number | null {
    const p = ch.codePointAt(0)!;
    if (p >= 0x20 && p < 0x7f) return p;
    if (p === 0x202f || p === 0x2009 || p === 0x2007 || p === 0x00a0) return 0x20;
    if (p === 0x2212 || p === 0x2012 || p === 0x2011) return 0x2d;
    if (p >= 0xa1 && p <= 0xff) return p;
    return Pdf.CP1252[ch] ?? null;
  }
  /** Approximate Helvetica width (points) for layout; good enough for truncation. */
  static widthOf(s: string, size: number) { let w = 0; for (const ch of s) w += /[il.,:;'|!]/.test(ch) ? 0.28 : /[mwMW]/.test(ch) ? 0.86 : /[A-Z0-9$%]/.test(ch) ? 0.64 : 0.52; return w * size; }
  static fit(s: string, size: number, max: number) { if (Pdf.widthOf(s, size) <= max) return s; let t = s; while (t.length > 1 && Pdf.widthOf(t + "...", size) > max) t = t.slice(0, -1); return t + "..."; }
  text(x: number, y: number, s: string, size = 10, bold = false, color: Color = [0.1, 0.1, 0.12], align: "left" | "right" = "left") {
    const at = align === "right" ? x - Pdf.widthOf(s, size) : x;
    this.ops.push(`BT ${color.map(c => c.toFixed(3)).join(" ")} rg /${bold ? "F2" : "F1"} ${size} Tf ${at.toFixed(2)} ${y.toFixed(2)} Td (${Pdf.esc(s)}) Tj ET`);
    return this;
  }
  rect(x: number, y: number, w: number, h: number, color: Color) { this.ops.push(`${color.map(c => c.toFixed(3)).join(" ")} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); return this; }
  line(x1: number, y1: number, x2: number, y2: number, color: Color = [0.8, 0.8, 0.82], width = 0.5) { this.ops.push(`${color.map(c => c.toFixed(3)).join(" ")} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`); return this; }
  /** The finished file. `meta` adds the document's author and subject to its properties. */
  bytes(title: string, meta: { author?: string; subject?: string } = {}): Uint8Array {
    if (!this.pages.length) this.page();
    if (watermark) {
      const mark = Pdf.esc(watermark), size = 9, x = Math.max(12, (this.width - Pdf.widthOf(watermark, size)) / 2);
      for (const ops of this.pages) ops.push(`q BT 0.780 0.160 0.160 rg /F2 ${size} Tf ${x.toFixed(2)} ${(this.height - 14).toFixed(2)} Td (${mark}) Tj ET Q`, `q BT 0.780 0.160 0.160 rg /F2 ${size} Tf ${x.toFixed(2)} 10.00 Td (${mark}) Tj ET Q`);
    }
    const objects: string[] = [], n = this.pages.length;
    // 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then (page, content) pairs, images, the outline, then link annotations
    const first = 6 + n * 2, hex = (d: Uint8Array) => { let s = ""; for (let i = 0; i < d.length; i++) { s += d[i].toString(16).padStart(2, "0"); if (i % 64 === 63) s += "\n"; } return s + ">"; };
    const outlineRoot = first + this.images.length, marks = this.outlines.filter(o => o.page >= 0 && o.page < n);
    let next = outlineRoot + (marks.length ? 1 + marks.length : 0);
    const pageRef = (i: number) => `${6 + i * 2} 0 R`, dest = (page: number, y: number) => `[${pageRef(page)} /XYZ 0 ${Math.min(this.height, Math.round(y + 14))} null]`;
    objects[1] = `<< /Type /Catalog /Pages 2 0 R${marks.length ? ` /Outlines ${outlineRoot} 0 R /PageMode /UseOutlines` : ""} >>`;
    objects[2] = `<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => pageRef(i)).join(" ")}] >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    objects[5] = `<< /Title (${Pdf.esc(title)})${meta.author ? ` /Author (${Pdf.esc(meta.author)})` : ""}${meta.subject ? ` /Subject (${Pdf.esc(meta.subject)})` : ""} /Creator (RebateHQ) /Producer (RebateHQ local report) >>`;
    const xobjects = this.images.length ? ` /XObject << ${this.images.map((_, k) => `/Im${k} ${first + k} 0 R`).join(" ")} >>` : "";
    this.pages.forEach((ops, i) => {
      const content = ops.join("\n"), links = (this.annots[i] ?? []).filter(a => a.page >= 0 && a.page < n);
      const refs = links.map(a => { const id = next++; objects[id] = `<< /Type /Annot /Subtype /Link /Rect [${[a.x, a.y, a.x + a.w, a.y + a.h].map(v => v.toFixed(2)).join(" ")}] /Border [0 0 0] /Dest ${dest(a.page, a.destY)} >>`; return `${id} 0 R`; });
      objects[6 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >>${refs.length ? ` /Annots [${refs.join(" ")}]` : ""} /Contents ${7 + i * 2} 0 R >>`;
      objects[7 + i * 2] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });
    this.images.forEach(({ data, info }, k) => {
      const body = hex(data);
      objects[first + k] = `<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace /${info.colors === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${body.length} >>\nstream\n${body}\nendstream`;
    });
    if (marks.length) {
      const item = (k: number) => outlineRoot + 1 + k;
      objects[outlineRoot] = `<< /Type /Outlines /First ${item(0)} 0 R /Last ${item(marks.length - 1)} 0 R /Count ${marks.length} >>`;
      marks.forEach((m, k) => { objects[item(k)] = `<< /Title (${Pdf.esc(m.title)}) /Parent ${outlineRoot} 0 R${k ? ` /Prev ${item(k - 1)} 0 R` : ""}${k < marks.length - 1 ? ` /Next ${item(k + 1)} 0 R` : ""} /Dest ${dest(m.page, m.y)} >>`; });
    }
    let out = "%PDF-1.4\n"; const offsets: number[] = [];
    for (let i = 1; i < objects.length; i++) { offsets[i] = out.length; out += `${i} 0 obj\n${objects[i]}\nendobj\n`; }
    const xref = out.length;
    out += `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}`;
    out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out); // ASCII only, so string offsets equal byte offsets
  }
}

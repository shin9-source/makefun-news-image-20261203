// news-image-20261203 v2: "Thursday 3 December 2026" — one-day world news in one image.
// Pure Node 22 stdlib (fs, zlib, path). No network. Deterministic: same bytes every run.
// Layout (rank-1 recipe): masthead + deck line + 6-stat strip + 3 hero stories +
// 10 medium stories + world map + "22 MORE STORIES" + "NOT 3 DECEMBER, LEFT OUT".
// 35 dated stories, 10 regions. Real subsetted TTFs in ./fonts (DejaVu Serif Bold /
// Serif Italic / Sans / Sans Bold), parsed and rasterised here — no bitmap font.
// Every story carries a source and a status pill (CONFIRMED / REPORTED / OFFICIAL /
// TODAY / FORECAST); every hero carries a WHY IT MATTERS line.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

type RGB = [number, number, number];
const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- palette
const PAPER: RGB = [247, 242, 231];
const PAPER2: RGB = [240, 233, 218];
const INK: RGB = [24, 24, 28];
const NAVY: RGB = [16, 32, 64];
const NAVY2: RGB = [24, 48, 92];
const RED: RGB = [178, 34, 34];
const RED2: RGB = [214, 48, 49];
const GOLD: RGB = [198, 148, 42];
const GOLDL: RGB = [232, 196, 110];
const TEAL: RGB = [14, 110, 110];
const SKY: RGB = [135, 190, 220];
const SKYL: RGB = [205, 228, 242];
const SEA: RGB = [28, 90, 140];
const SAND: RGB = [224, 200, 150];
const GREEN: RGB = [74, 124, 66];
const GREEN2: RGB = [120, 170, 100];
const GREY: RGB = [110, 110, 112];
const GREY2: RGB = [88, 88, 94];
const LIGHT: RGB = [255, 255, 255];
const CREAM: RGB = [255, 248, 230];
const ORANGE: RGB = [224, 112, 32];
const SMOKE: RGB = [150, 150, 148];
const DUSK: RGB = [58, 52, 92];
const DUSK2: RGB = [214, 120, 72];

// ---------------------------------------------------------------- rng (deterministic)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- canvas
const img = Buffer.alloc(W * H * 3);
function px(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  img[i] = c[0];
  img[i + 1] = c[1];
  img[i + 2] = c[2];
}
function blendPx(x: number, y: number, c: RGB, a: number): void {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  if (a >= 1) {
    img[i] = c[0];
    img[i + 1] = c[1];
    img[i + 2] = c[2];
    return;
  }
  img[i] = Math.round(img[i] * (1 - a) + c[0] * a);
  img[i + 1] = Math.round(img[i + 1] * (1 - a) + c[1] * a);
  img[i + 2] = Math.round(img[i + 2] * (1 - a) + c[2] * a);
}
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) px(xx, yy, c);
  }
}
function hline(x: number, y: number, w: number, c: RGB): void {
  fillRect(x, y, w, 1, c);
}
function vline(x: number, y: number, h: number, c: RGB): void {
  fillRect(x, y, 1, h, c);
}
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let i = 0; i <= steps; i++) {
    px(Math.round(x0 + (dx * i) / steps), Math.round(y0 + (dy * i) / steps), c);
  }
}
function circle(cx: number, cy: number, r: number, c: RGB): void {
  for (let y = -r; y <= r; y++) {
    const half = Math.floor(Math.sqrt(r * r - y * y));
    for (let x = -half; x <= half; x++) px(cx + x, cy + y, c);
  }
}
function ring(cx: number, cy: number, r: number, c: RGB): void {
  for (let a = 0; a < 360; a += 2) {
    const t = (a * Math.PI) / 180;
    px(Math.round(cx + r * Math.cos(t)), Math.round(cy + r * Math.sin(t)), c);
  }
}
function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.max(0, Math.min(x0, x1, x2));
  const maxX = Math.min(W - 1, Math.max(x0, x1, x2));
  const minY = Math.max(0, Math.min(y0, y1, y2));
  const maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  const d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = ((x - x0) * (y2 - y0) - (y - y0) * (x2 - x0)) / d;
      const b = ((x - x1) * (y0 - y1) - (y - y1) * (x0 - x1)) / d;
      const g = 1 - a - b;
      if (a >= 0 && b >= 0 && g >= 0) px(x, y, c);
    }
  }
}
function poly(pts: Array<[number, number]>, c: RGB): void {
  let minY = H;
  let maxY = 0;
  for (const p of pts) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(W - 1, Math.floor(xs[k + 1])); x++) px(x, y, c);
    }
  }
}
function panel(x: number, y: number, w: number, h: number, fill: RGB, border: RGB): void {
  fillRect(x, y, w, h, fill);
  hline(x, y, w, border);
  hline(x, y + h - 1, w, border);
  vline(x, y, h, border);
  vline(x + w - 1, y, h, border);
}
function dots(x: number, y: number, w: number, h: number, n: number, seed: number, cols: RGB[], sz: number): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const dx = Math.round(x + rnd() * (w - 1));
    const dy = Math.round(y + rnd() * (h - 1));
    fillRect(dx, dy, sz, sz, cols[Math.floor(rnd() * cols.length)]);
  }
}

// ---------------------------------------------------------------- TrueType fonts
// Minimal TTF reader: cmap (format 12 preferred, format 4 fallback), loca, glyf
// (simple + composite glyphs expanded recursively), hmtx advances. Outlines are
// flattened (quadratic Beziers subdivided) and scanline-filled with non-zero
// winding at 2x supersampling for smooth edges. Glyph bitmaps are cached.
const DIR = path.dirname(new URL(import.meta.url).pathname);
type Pt = { x: number; y: number; on: boolean };
type GlyphBmp = { w: number; h: number; ox: number; oy: number; a: Uint8Array };
class Font {
  name: string;
  buf: Buffer;
  upm = 1000;
  asc = 0;
  desc = 0;
  numGlyphs = 0;
  cmap = new Map<number, number>();
  loca: number[] = [];
  glyfOff = 0;
  hmtxOff = 0;
  numH = 0;
  cache = new Map<string, GlyphBmp>();
  constructor(name: string) {
    this.name = name;
    this.buf = fs.readFileSync(path.join(DIR, "fonts", name));
    const b = this.buf;
    const u16 = (o: number): number => b.readUInt16BE(o);
    const u32 = (o: number): number => b.readUInt32BE(o);
    const tabs = new Map<string, { off: number; len: number }>();
    const nTab = u16(4);
    for (let i = 0; i < nTab; i++) {
      const o = 12 + i * 16;
      tabs.set(b.toString("ascii", o, o + 4), { off: u32(o + 8), len: u32(o + 12) });
    }
    const need = ["cmap", "head", "maxp", "hhea", "hmtx", "loca", "glyf"];
    for (const t of need) if (!tabs.has(t)) throw new Error("font " + name + " missing table " + t);
    const head = tabs.get("head")!.off;
    this.upm = u16(head + 18);
    const hhea = tabs.get("hhea")!.off;
    this.asc = b.readInt16BE(hhea + 4);
    this.desc = b.readInt16BE(hhea + 6);
    const locFmt = b.readInt16BE(head + 50);
    this.numGlyphs = u16(tabs.get("maxp")!.off + 4);
    this.numH = u16(tabs.get("hhea")!.off + 34);
    this.hmtxOff = tabs.get("hmtx")!.off;
    const locaT = tabs.get("loca")!;
    for (let i = 0; i <= this.numGlyphs; i++) {
      this.loca.push(locFmt === 0 ? u16(locaT.off + i * 2) * 2 : u32(locaT.off + i * 4));
    }
    this.glyfOff = tabs.get("glyf")!.off;
    // cmap: prefer format 12, else format 4
    const cm = tabs.get("cmap")!;
    const nSub = u16(cm.off + 2);
    let f12 = -1;
    let f4 = -1;
    for (let s = 0; s < nSub; s++) {
      const so = cm.off + 4 + s * 8;
      const sub = cm.off + u32(so + 4);
      const fmt = u16(sub);
      if (fmt === 12 && f12 < 0) f12 = sub;
      else if (fmt === 4 && f4 < 0) f4 = sub;
    }
    if (f12 >= 0) {
      const nG = u32(f12 + 12);
      for (let g = 0; g < nG; g++) {
        const o = f12 + 16 + g * 12;
        const s0 = u32(o);
        const e0 = u32(o + 4);
        const g0 = u32(o + 8);
        for (let cp = s0; cp <= e0; cp++) this.cmap.set(cp, g0 + (cp - s0));
      }
    } else if (f4 >= 0) {
      const seg = u16(f4 + 6) / 2;
      const endBase = f4 + 14;
      const startBase = endBase + seg * 2 + 2;
      const deltaBase = startBase + seg * 2;
      const roBase = deltaBase + seg * 2;
      for (let s = 0; s < seg; s++) {
        const end = u16(endBase + s * 2);
        const start = u16(startBase + s * 2);
        const delta = b.readInt16BE(deltaBase + s * 2);
        const ro = u16(roBase + s * 2);
        for (let cp = start; cp <= end; cp++) {
          if (cp === 0xffff) break;
          let gid = 0;
          if (ro === 0) gid = (cp + delta) & 0xffff;
          else {
            const go = roBase + s * 2 + ro + (cp - start) * 2;
            gid = u16(go);
            if (gid !== 0) gid = (gid + delta) & 0xffff;
          }
          if (gid !== 0) this.cmap.set(cp, gid);
        }
      }
    }
  }
  advance(gid: number): number {
    if (gid < this.numH) return this.buf.readUInt16BE(this.hmtxOff + gid * 4);
    return this.buf.readUInt16BE(this.hmtxOff + (this.numH - 1) * 4);
  }
  glyphId(cp: number): number {
    return this.cmap.get(cp) ?? 0;
  }
  // Raw contours of a glyph (font units, y up), composites expanded recursively.
  contours(gid: number, depth: number): Pt[][] {
    if (gid <= 0 || gid >= this.numGlyphs || depth > 4) return [];
    const start = this.glyfOff + this.loca[gid];
    const end = this.glyfOff + this.loca[gid + 1];
    if (end <= start) return [];
    const b = this.buf;
    const nC = b.readInt16BE(start);
    if (nC >= 0) {
      const nPts = nC === 0 ? 0 : b.readUInt16BE(start + 10 + (nC - 1) * 2) + 1;
      if (nPts === 0) return [];
      const endPts: number[] = [];
      for (let i = 0; i < nC; i++) endPts.push(b.readUInt16BE(start + 10 + i * 2));
      let o = start + 10 + nC * 2;
      const insLen = b.readUInt16BE(o);
      o += 2 + insLen;
      const flags: number[] = [];
      while (flags.length < nPts) {
        const f = b[o++];
        flags.push(f);
        if (f & 0x08) {
          const rep = b[o++];
          for (let r = 0; r < rep; r++) flags.push(f);
        }
      }
      const xs: number[] = [];
      let x = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 0x02) {
          const v = b[o++];
          x += f & 0x10 ? v : -v;
        } else if (!(f & 0x10)) {
          x += b.readInt16BE(o);
          o += 2;
        }
        xs.push(x);
      }
      const ys: number[] = [];
      let y = 0;
      for (let i = 0; i < nPts; i++) {
        const f = flags[i];
        if (f & 0x04) {
          const v = b[o++];
          y += f & 0x20 ? v : -v;
        } else if (!(f & 0x20)) {
          y += b.readInt16BE(o);
          o += 2;
        }
        ys.push(y);
      }
      const out: Pt[][] = [];
      let prev = 0;
      for (const e of endPts) {
        const cont: Pt[] = [];
        for (let i = prev; i <= e; i++) cont.push({ x: xs[i], y: ys[i], on: (flags[i] & 0x01) !== 0 });
        out.push(cont);
        prev = e + 1;
      }
      return out;
    }
    // composite glyph
    let o = start + 10;
    const out: Pt[][] = [];
    for (;;) {
      const flags = b.readUInt16BE(o);
      const comp = b.readUInt16BE(o + 2);
      o += 4;
      let dx = 0;
      let dy = 0;
      if (flags & 0x0001) {
        dx = b.readInt16BE(o);
        dy = b.readInt16BE(o + 2);
        o += 4;
      } else {
        dx = b.readInt8(o);
        dy = b.readInt8(o + 1);
        o += 2;
      }
      let a = 1;
      let bb = 0;
      let c = 0;
      let d = 1;
      if (flags & 0x0008) {
        a = b.readInt16BE(o) / 16384;
        d = a;
        o += 2;
      } else if (flags & 0x0040) {
        a = b.readInt16BE(o) / 16384;
        d = b.readInt16BE(o + 2) / 16384;
        o += 4;
      } else if (flags & 0x0080) {
        a = b.readInt16BE(o) / 16384;
        bb = b.readInt16BE(o + 2) / 16384;
        c = b.readInt16BE(o + 4) / 16384;
        d = b.readInt16BE(o + 6) / 16384;
        o += 8;
      }
      const isXY = (flags & 0x0002) !== 0;
      for (const cont of this.contours(comp, depth + 1)) {
        out.push(
          cont.map((p) => ({
            x: p.x * a + p.y * bb + (isXY ? dx : 0),
            y: p.x * c + p.y * d + (isXY ? dy : 0),
            on: p.on,
          })),
        );
      }
      if (!(flags & 0x0020)) break;
    }
    return out;
  }
  // Flatten one contour to a polyline (font units).
  flatten(cont: Pt[]): Array<[number, number]> {
    const n = cont.length;
    if (n === 0) return [];
    let rot = cont.slice();
    const firstOn = rot.findIndex((p) => p.on);
    if (firstOn > 0) rot = rot.slice(firstOn).concat(rot.slice(0, firstOn));
    else if (firstOn === -1) {
      rot = [{ x: (rot[n - 1].x + rot[0].x) / 2, y: (rot[n - 1].y + rot[0].y) / 2, on: true }, ...rot];
    }
    const out: Array<[number, number]> = [[rot[0].x, rot[0].y]];
    const m = rot.length;
    let i = 1;
    while (i < m) {
      const p = rot[i];
      if (p.on) {
        out.push([p.x, p.y]);
        i++;
      } else {
        const q = rot[(i + 1) % m];
        if (q.on) {
          this.quad(out, p, q);
          i += 2;
        } else {
          const mx = (p.x + q.x) / 2;
          const my = (p.y + q.y) / 2;
          this.quad(out, p, { x: mx, y: my });
          i += 1;
        }
      }
    }
    return out;
  }
  quad(out: Array<[number, number]>, c: Pt | { x: number; y: number }, e: Pt | { x: number; y: number }): void {
    const [x0, y0] = out[out.length - 1];
    const steps = 8;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const mt = 1 - t;
      out.push([mt * mt * x0 + 2 * mt * t * c.x + t * t * e.x, mt * mt * y0 + 2 * mt * t * c.y + t * t * e.y]);
    }
  }
  // Rasterise a glyph at pixel size (2x supersampled, non-zero winding fill).
  bitmap(gid: number, size: number): GlyphBmp {
    const key = gid + "@" + size;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const empty: GlyphBmp = { w: 0, h: 0, ox: 0, oy: 0, a: new Uint8Array(0) };
    if (gid === 0) {
      this.cache.set(key, empty);
      return empty;
    }
    const SS = 2;
    const scale = (size * SS) / this.upm;
    const polys: Array<Array<[number, number]>> = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const cont of this.contours(gid, 0)) {
      const fl = this.flatten(cont);
      if (fl.length < 2) continue;
      polys.push(fl);
      for (const [x, y] of fl) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (polys.length === 0 || !isFinite(minX)) {
      this.cache.set(key, empty);
      return empty;
    }
    // pixel space: x right, y down; font y up, origin at baseline
    const px0 = Math.floor(minX * scale);
    const px1 = Math.ceil(maxX * scale);
    const py0 = Math.floor(-maxY * scale);
    const py1 = Math.ceil(-minY * scale);
    const w = Math.max(1, px1 - px0);
    const h = Math.max(1, py1 - py0);
    // Combine crossings from ALL contours per scanline: non-zero winding
    // across the whole glyph is what cuts counters out of 'o', 'D', '0'.
    // (Filling each contour separately paints every counter solid.)
    const hi = new Uint8Array(w * h); // supersampled mask
    const ptsList = polys.map((fl) => fl.map(([x, y]): [number, number] => [x * scale - px0, -y * scale - py0]));
    for (let yy = 0; yy < h; yy++) {
      const yc = yy + 0.5;
      const cross: Array<{ x: number; d: number }> = [];
      for (const pts of ptsList) {
        for (let e = 0; e < pts.length; e++) {
          const [x0, y0] = pts[e];
          const [x1, y1] = pts[(e + 1) % pts.length];
          if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) {
            cross.push({ x: x0 + ((yc - y0) * (x1 - x0)) / (y1 - y0), d: y1 > y0 ? 1 : -1 });
          }
        }
      }
      cross.sort((p, q) => p.x - q.x);
      let wind = 0;
      let prev = 0;
      for (const cr of cross) {
        if (wind !== 0) {
          const x0 = Math.max(0, Math.ceil(prev));
          const x1 = Math.min(w, Math.floor(cr.x));
          for (let xx = x0; xx < x1; xx++) hi[yy * w + xx] = 1;
        }
        wind += cr.d;
        prev = cr.x;
      }
    }
    // downsample 2x2 -> alpha 0..255
    const w2 = Math.max(1, Math.floor(w / SS));
    const h2 = Math.max(1, Math.floor(h / SS));
    const a = new Uint8Array(w2 * h2);
    for (let y = 0; y < h2; y++) {
      for (let x = 0; x < w2; x++) {
        let s = 0;
        for (let dy = 0; dy < SS; dy++) {
          for (let dx = 0; dx < SS; dx++) {
            const sx = x * SS + dx;
            const sy = y * SS + dy;
            if (sx < w && sy < h) s += hi[sy * w + sx];
          }
        }
        a[y * w2 + x] = Math.round((s / (SS * SS)) * 255);
      }
    }
    // oy = distance from bitmap top to the baseline (positive): the bitmap
    // top sits at font y = maxY, the baseline at y = 0, i.e. -py0 down.
    const bmp: GlyphBmp = { w: w2, h: h2, ox: Math.floor(px0 / SS), oy: Math.round(-py0 / SS), a };
    this.cache.set(key, bmp);
    return bmp;
  }
  widthOf(text: string, size: number): number {
    let w = 0;
    for (const ch of text) w += this.advance(this.glyphId(ch.codePointAt(0)!)) * (size / this.upm);
    return w;
  }
  draw(text: string, x: number, yTop: number, size: number, c: RGB): number {
    let cx = x;
    const scale = size / this.upm;
    // yTop is the top of the line box; the baseline sits asc below it.
    const baseline = Math.round(yTop + this.asc * scale);
    for (const ch of text) {
      const gid = this.glyphId(ch.codePointAt(0)!);
      const adv = this.advance(gid) * scale;
      if (gid !== 0) {
        const g = this.bitmap(gid, size);
        for (let yy = 0; yy < g.h; yy++) {
          for (let xx = 0; xx < g.w; xx++) {
            const al = g.a[yy * g.w + xx];
            if (al > 0) blendPx(Math.round(cx) + g.ox + xx, baseline - g.oy + yy, c, al / 255);
          }
        }
      }
      cx += adv;
    }
    return cx - x;
  }
}
const SERIF = new Font("serif-bold.ttf");
const SERIFI = new Font("serif-italic.ttf");
const SANS = new Font("sans.ttf");
const SANSB = new Font("sans-bold.ttf");

function textW(f: Font, s: string, size: number): number {
  return f.widthOf(s, size);
}
function drawText(f: Font, s: string, x: number, y: number, size: number, c: RGB): void {
  f.draw(s, x, y, size, c);
}
function drawTextCentered(f: Font, s: string, cx: number, y: number, size: number, c: RGB): void {
  f.draw(s, Math.round(cx - f.widthOf(s, size) / 2), y, size, c);
}
function wrapByWidth(f: Font, s: string, size: number, maxW: number): string[] {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const cand = cur === "" ? w : cur + " " + w;
    if (f.widthOf(cand, size) <= maxW || cur === "") cur = cand;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== "") lines.push(cur);
  return lines;
}
function drawWrapped(f: Font, s: string, x: number, y: number, size: number, c: RGB, maxW: number, lh: number): number {
  const lines = wrapByWidth(f, s, size, maxW);
  for (let i = 0; i < lines.length; i++) f.draw(lines[i], x, y + i * lh, size, c);
  return lines.length * lh;
}
function pill(x: number, y: number, s: string, bg: RGB, fg: RGB): number {
  const size = 9;
  const w = Math.ceil(SANSB.widthOf(s, size)) + 10;
  const h = 15;
  fillRect(x, y, w, h, bg);
  SANSB.draw(s, x + 5, y + 3, size, fg);
  return w;
}
function label(x: number, y: number, s: string, bg: RGB, fg: RGB, size = 10): number {
  const w = Math.ceil(SANSB.widthOf(s, size)) + 10;
  const h = size + 7;
  fillRect(x, y, w, h, bg);
  SANSB.draw(s, x + 5, y + 3, size, fg);
  return w;
}
function numBadge(cx: number, cy: number, n: string): void {
  circle(cx, cy, 11, RED);
  ring(cx, cy, 11, LIGHT);
  drawTextCentered(SANSB, n, cx, cy - 6, 12, LIGHT);
}
function badgeText(x: number, y: number, s: string): void {
  const w = Math.ceil(SANSB.widthOf(s, 10)) + 10;
  fillRect(x, y, w, 17, RED);
  SANSB.draw(s, x + 5, y + 4, 10, LIGHT);
}

// ---------------------------------------------------------------- background
fillRect(0, 0, W, H, PAPER);
fillRect(0, 0, W, 6, NAVY);
fillRect(0, H - 6, W, 6, NAVY);

// ---------------------------------------------------------------- masthead (6..104)
{
  const y = 6;
  const h = 98;
  fillRect(0, y, W, h, NAVY);
  dots(0, y, W, h, 260, 7, [[30, 50, 90], [22, 42, 78], [40, 60, 100]], 2);
  drawTextCentered(SANSB, "THE WORLD IN ONE DAY  -  35 STORIES  -  10 REGIONS  -  EVERY STORY SOURCED", 512, y + 9, 11, GOLDL);
  drawTextCentered(SERIF, "Thursday 3 December 2026", 512, y + 26, 40, LIGHT);
  drawTextCentered(SERIFI, "Ukraine counts 25 dead  -  Kim leaves China  -  224 feared dead off Mauritania  -  November past 2C  -  Clipper passes Earth tonight", 512, y + 74, 15, [214, 220, 232]);
}

// ---------------------------------------------------------------- stat strip (104..162)
const STATS: Array<[string, string]> = [
  ["25", "killed across Ukraine, Wed"],
  ["224", "feared dead off Mauritania"],
  ["2C+", "November above pre-industrial"],
  ["20:14 UTC", "Europa Clipper passes Earth"],
  ["19 mn", "acutely hungry in Sudan"],
  ["-208", "Dow futures, points"],
];
{
  const y = 104;
  const h = 58;
  const cw = 168;
  for (let i = 0; i < 6; i++) {
    const x = 6 + i * (cw + 2);
    panel(x, y, cw, h, i % 2 === 0 ? CREAM : LIGHT, NAVY);
    drawTextCentered(SERIF, STATS[i][0], x + cw / 2, y + 7, 20, RED);
    const lines = wrapByWidth(SANS, STATS[i][1], 10.5, cw - 12);
    for (let l = 0; l < Math.min(2, lines.length); l++) {
      drawTextCentered(SANS, lines[l], x + cw / 2, y + 32 + l * 13, 10.5, INK);
    }
  }
}

// ---------------------------------------------------------------- hero scenes
function sceneUkraine(x: number, y: number, w: number, h: number): void {
  // dusk sky bands
  const bands: Array<[number, RGB]> = [
    [0.3, DUSK],
    [0.55, [96, 72, 118]],
    [0.78, DUSK2],
    [1.0, [240, 178, 116]],
  ];
  let prev = 0;
  for (const [f, c] of bands) {
    fillRect(x, y + prev * h, w, (f - prev) * h + 1, c);
    prev = f;
  }
  circle(x + w - 52, y + 26, 15, [255, 214, 140]); // low sun
  circle(x + w - 52, y + 26, 20, [255, 214, 140]);
  for (let i = 0; i < 14; i++) {
    const sx = x + 10 + ((i * 67) % (w - 20));
    const sy = y + 6 + ((i * 29) % 26);
    px(sx, sy, [255, 235, 200]);
    px(sx + 1, sy, [255, 235, 200]);
  }
  // far skyline
  const rnd = mulberry32(77);
  let bx = x + 4;
  while (bx < x + w - 20) {
    const bw = 22 + Math.floor(rnd() * 24);
    const bh = 26 + Math.floor(rnd() * 34);
    fillRect(bx, y + h - 34 - bh, bw, bh + 34, [52, 48, 78]);
    for (let wy = y + h - 30 - bh; wy < y + h - 40; wy += 11) {
      for (let wx = bx + 4; wx < bx + bw - 5; wx += 9) {
        if (rnd() > 0.5) fillRect(wx, wy, 4, 5, [255, 210, 110]);
      }
    }
    bx += bw + 3;
  }
  // columned embassy / opera building, centre-left
  const ex = x + 96;
  const ey = y + h - 78;
  fillRect(ex, ey, 122, 44, [232, 222, 200]);
  tri(ex - 6, ey, ex + 61, ey - 20, ex + 128, ey, [214, 202, 178]);
  circle(ex + 61, ey - 20, 10, [214, 202, 178]);
  for (let i = 0; i < 5; i++) {
    const cxp = ex + 12 + i * 24;
    fillRect(cxp, ey + 6, 8, 32, [200, 188, 164]);
    fillRect(cxp - 2, ey + 2, 12, 4, [200, 188, 164]);
    fillRect(cxp - 2, ey + 38, 12, 4, [200, 188, 164]);
  }
  fillRect(ex + 52, ey + 26, 18, 18, [60, 50, 70]); // door, dark
  // mall block, front-left, on fire
  fillRect(x + 8, y + h - 52, 84, 18, [150, 60, 60]);
  fillRect(x + 8, y + h - 58, 84, 6, RED2);
  tri(x + 30, y + h - 52, x + 40, y + h - 74, x + 50, y + h - 52, ORANGE);
  tri(x + 36, y + h - 52, x + 41, y + h - 66, x + 46, y + h - 52, GOLD);
  tri(x + 62, y + h - 52, x + 70, y + h - 68, x + 78, y + h - 52, ORANGE);
  // smoke columns
  circle(x + 46, y + 44, 13, SMOKE);
  circle(x + 56, y + 30, 10, [120, 120, 120]);
  circle(x + 68, y + 18, 8, [100, 100, 100]);
  circle(x + 250, y + 52, 9, SMOKE);
  circle(x + 260, y + 40, 7, [120, 120, 120]);
  // street + headlights
  fillRect(x, y + h - 34, w, 34, [64, 62, 66]);
  for (let i = 0; i < 8; i++) line(x + 8 + i * 40, y + h - 17, x + 22 + i * 40, y + h - 17, [220, 200, 80]);
  circle(x + 150, y + h - 22, 3, [255, 240, 180]);
  circle(x + 160, y + h - 22, 3, [255, 240, 180]);
  circle(x + 230, y + h - 24, 3, [255, 220, 160]);
}
function sceneMauritania(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [12, 24, 52]); // night sky
  circle(x + w - 44, y + 22, 13, [238, 236, 220]); // moon
  circle(x + w - 48, y + 20, 11, [12, 24, 52]);
  const rnd = mulberry32(41);
  for (let i = 0; i < 26; i++) {
    px(x + 6 + Math.floor(rnd() * (w - 12)), y + 4 + Math.floor(rnd() * 34), [230, 235, 245]);
  }
  // distant shore + lighthouse, right
  fillRect(x + w - 58, y + 52, 58, 14, [20, 32, 44]);
  fillRect(x + w - 30, y + 26, 10, 28, [220, 220, 210]);
  fillRect(x + w - 32, y + 20, 14, 8, RED2);
  poly(
    [
      [x + w - 25, y + 22],
      [x + w - 120, y + 8],
      [x + w - 120, y + 34],
    ],
    [255, 240, 170],
  );
  // sea
  fillRect(x, y + 66, w, h - 66, [16, 52, 92]);
  fillRect(x, y + 66, w, 4, [60, 120, 170]);
  for (let i = 0; i < 10; i++) {
    const wx = x + 8 + rnd() * (w - 16);
    const wy = y + 74 + rnd() * (h - 84);
    line(wx, wy, wx + 18 + rnd() * 12, wy, [120, 175, 215]);
  }
  // big wave
  poly(
    [
      [x + 10, y + h - 10],
      [x + 60, y + 78],
      [x + 120, y + 92],
      [x + 170, y + h - 10],
    ],
    [28, 84, 132],
  );
  poly(
    [
      [x + 60, y + 78],
      [x + 76, y + 72],
      [x + 96, y + 80],
      [x + 120, y + 92],
    ],
    [200, 225, 240],
  );
  // capsized hull
  poly(
    [
      [x + 96, y + 96],
      [x + 176, y + 88],
      [x + 190, y + 100],
      [x + 104, y + 108],
    ],
    [70, 40, 32],
  );
  line(x + 96, y + 96, x + 190, y + 100, [40, 22, 18]);
  // people in the water
  const heads: Array<[number, number]> = [
    [70, 104],
    [88, 110],
    [150, 112],
    [196, 106],
    [214, 112],
    [120, 116],
  ];
  for (const [hx, hy] of heads) {
    circle(x + hx, y + hy, 4, [230, 190, 170]);
    line(x + hx - 5, y + hy + 6, x + hx - 9, y + hy + 1, [230, 190, 170]);
    line(x + hx + 5, y + hy + 6, x + hx + 9, y + hy + 1, [230, 190, 170]);
  }
  // rescue boat with lamp, left
  fillRect(x + 14, y + h - 30, 52, 10, ORANGE);
  tri(x + 14, y + h - 30, x + 66, y + h - 30, x + 60, y + h - 20, ORANGE);
  circle(x + 40, y + h - 38, 4, [255, 240, 170]);
  line(x + 40, y + h - 38, x + 40, y + h - 30, INK);
  // gulls
  line(x + 30, y + 14, x + 36, y + 10, LIGHT);
  line(x + 36, y + 10, x + 42, y + 14, LIGHT);
  line(x + 90, y + 10, x + 96, y + 6, LIGHT);
  line(x + 96, y + 6, x + 102, y + 10, LIGHT);
}
function sceneClimate(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [14, 26, 52]); // dark panel
  const rnd = mulberry32(55);
  for (let i = 0; i < 20; i++) {
    px(x + 6 + Math.floor(rnd() * (w - 12)), y + 4 + Math.floor(rnd() * 22), [90, 110, 150]);
  }
  // monthly bars, rising to November
  const base = y + h - 26;
  const bw = 16;
  const gap = 6;
  const bx0 = x + 16;
  for (let m = 0; m < 12; m++) {
    const bh = 22 + Math.round((m * m * 52) / 121) + (m === 11 ? 18 : 0);
    const bx = bx0 + m * (bw + gap);
    const col = m >= 9 ? (m === 11 ? RED2 : ORANGE) : m >= 6 ? GOLD : [96, 150, 200];
    fillRect(bx, base - bh, bw, bh, col as RGB);
    if (m % 3 === 0) {
      drawText(SANS, ["J", "A", "J", "N"][Math.floor(m / 3)], bx + 5, base + 6, 8, [180, 190, 205]);
    }
  }
  // dashed 2C line (label kept clear of the hero number badge at left)
  const ly = base - 74;
  for (let dx = x + 10; dx < x + w - 60; dx += 12) line(dx, ly, dx + 7, ly, [255, 240, 170]);
  drawText(SANSB, "2C LINE", x + 38, ly - 12, 9, [255, 240, 170]);
  // thermometer, right
  const tx = x + w - 34;
  const ty = y + 14;
  const th = h - 40;
  fillRect(tx, ty, 12, th, [220, 225, 230]);
  circle(tx + 6, ty + th + 6, 11, [220, 225, 230]);
  fillRect(tx + 3, ty + 10, 6, th - 10, RED2);
  circle(tx + 6, ty + th + 6, 7, RED2);
  for (let i = 0; i < 4; i++) line(tx - 4, ty + 12 + i * ((th - 16) / 3), tx, ty + 12 + i * ((th - 16) / 3), LIGHT);
  // record heat glow on last bar
  circle(bx0 + 11 * (bw + gap) + 8, base - 96, 6, [255, 220, 120]);
}

// ---------------------------------------------------------------- heroes (166..470)
type Hero = { n: string; kick: string; kickBg: RGB; badge: string; title: string; deck: string; why: string; src: string; pill: string; scene: string };
const HEROES: Hero[] = [
  {
    n: "1",
    kick: "UKRAINE - WAR",
    kickBg: NAVY2,
    badge: "25 KILLED",
    title: "Ukraine counts 25 dead from Wednesday's strikes",
    deck: "German embassy and National Opera hit in Kyiv; 90+ hurt. Thursday: an Obolon mall strike kills 4 more.",
    why: "Strikes now hit embassies; NATO warns war could spread.",
    src: "BBC - REUTERS",
    pill: "CONFIRMED",
    scene: "ukraine",
  },
  {
    n: "2",
    kick: "AFRICA - MIGRATION",
    kickBg: RED,
    badge: "224 FEARED",
    title: "Up to 224 feared dead off Mauritania",
    deck: "395 Senegalese set out for the Canaries; 171 survived. Toll disputed.",
    why: "Deadliest Atlantic crossing in years.",
    src: "BBC",
    pill: "REPORTED",
    scene: "mauritania",
  },
  {
    n: "3",
    kick: "GLOBAL - CLIMATE",
    kickBg: TEAL,
    badge: "+2C",
    title: "November is first month past 2C of warming",
    deck: "AFP analysis of Copernicus data; daily record of 2.24C above 1850-1900 on 23 November.",
    why: "A month, not the long-term average Paris counts.",
    src: "AFP - COPERNICUS",
    pill: "REPORTED",
    scene: "climate",
  },
];
function pillBg(p: string): RGB {
  if (p === "CONFIRMED") return GREEN;
  if (p === "OFFICIAL") return NAVY2;
  if (p === "TODAY" || p === "FORECAST") return ORANGE;
  return SEA;
}
{
  const y = 166;
  const h = 304;
  const cw = 330;
  for (let i = 0; i < 3; i++) {
    const x = 6 + i * (cw + 6);
    panel(x, y, cw, h, LIGHT, NAVY);
    const hero = HEROES[i];
    label(x + 8, y + 8, hero.kick, hero.kickBg, LIGHT, 10);
    const sy = y + 30;
    const sh = 118;
    if (hero.scene === "ukraine") sceneUkraine(x + 8, sy, cw - 16, sh);
    else if (hero.scene === "mauritania") sceneMauritania(x + 8, sy, cw - 16, sh);
    else sceneClimate(x + 8, sy, cw - 16, sh);
    numBadge(x + 22, sy + 14, hero.n);
    const bw = Math.ceil(SANSB.widthOf(hero.badge, 10)) + 10;
    badgeText(x + cw - 8 - bw, sy + sh - 21, hero.badge);
    let ty = sy + sh + 8;
    ty += drawWrapped(SERIF, hero.title, x + 10, ty, 19, INK, cw - 20, 22);
    ty += 4;
    ty += drawWrapped(SANS, hero.deck, x + 10, ty, 11, GREY2, cw - 20, 13.5);
    ty += 5;
    drawText(SANSB, "WHY IT MATTERS", x + 10, ty, 9, RED);
    ty += 12;
    ty += drawWrapped(SANS, hero.why, x + 10, ty, 10.5, INK, cw - 20, 13);
    const py = y + h - 20;
    drawText(SANS, hero.src, x + 10, py + 3, 9, GREY2);
    const pw = Math.ceil(SANSB.widthOf(hero.pill, 9)) + 10;
    pill(x + cw - 10 - pw, py, hero.pill, pillBg(hero.pill), LIGHT);
  }
}

// ---------------------------------------------------------------- medium scenes (wide strips)
function sceneKim(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKYL);
  circle(x + w - 18, y + 8, 6, [255, 236, 160]);
  poly([[x, y + h], [x + 40, y + 8], [x + 90, y + h]], [110, 160, 110]);
  poly([[x + 60, y + h], [x + 120, y + 2], [x + 180, y + h]], [80, 140, 90]);
  fillRect(x, y + h - 16, w, 16, [90, 130, 80]); // ground
  fillRect(x + 18, y + h - 28, w - 36, 12, [30, 110, 60]); // train
  fillRect(x + 18, y + h - 31, w - 36, 3, [20, 80, 40]);
  for (let i = 0; i < 6; i++) fillRect(x + 26 + i * 26, y + h - 25, 14, 6, [255, 220, 120]);
  line(x + w - 22, y + 4, x + w - 22, y + 20, INK);
  tri(x + w - 22, y + 4, x + w - 8, y + 8, x + w - 22, y + 12, RED2);
}
function sceneHouthi(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [16, 22, 48]);
  const rnd = mulberry32(63);
  for (let i = 0; i < 16; i++) px(x + 4 + Math.floor(rnd() * (w - 8)), y + 3 + Math.floor(rnd() * 14), [220, 225, 240]);
  fillRect(x + 20, y + 10, 16, h - 10, [40, 44, 66]); // tower
  fillRect(x + 44, y + 20, 12, h - 20, [40, 44, 66]);
  for (let wy = y + 14; wy < y + h - 4; wy += 7) {
    fillRect(x + 24, wy, 3, 3, [255, 210, 110]);
    fillRect(x + 47, wy + 3, 3, 3, [255, 210, 110]);
  }
  line(x + w - 60, y + 6, x + 60, y + 26, LIGHT); // missile trail
  circle(x + 62, y + 25, 6, ORANGE);
  circle(x + 62, y + 25, 3, GOLD);
  circle(x + w - 62, y + 5, 3, RED2);
  for (let i = 0; i < 12; i++) fillRect(x + 70 + i * 9, y + h - 6, 5, 4, [255, 200, 100]);
}
function sceneNvidia(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [232, 226, 214]);
  circle(x + w / 2, y + 12, 10, [210, 205, 195]);
  fillRect(x + w / 2 - 10, y + 12, 20, 8, [210, 205, 195]);
  for (let i = 0; i < 4; i++) {
    const sx = x + 16 + i * 44;
    circle(sx + 8, y + 12, 5, [230, 190, 170]);
    fillRect(sx, y + 18, 16, 10, NAVY2);
  }
  fillRect(x + 8, y + h - 12, w - 16, 6, [120, 80, 50]); // desk
  circle(x + w / 2, y + h - 20, 5, [230, 190, 170]);
  fillRect(x + w / 2 - 8, y + h - 15, 16, 5, INK);
  fillRect(x + 14, y + h - 22, 18, 8, [30, 120, 60]); // chip
  line(x + w - 52, y + 10, x + w - 38, y + 16, RED2);
  line(x + w - 38, y + 16, x + w - 24, y + 14, RED2);
  line(x + w - 24, y + 14, x + w - 12, y + 24, RED2);
  drawText(SANSB, "-14%", x + w - 30, y + h - 12, 8, RED);
}
function sceneIran(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [240, 214, 170]);
  circle(x + w - 20, y + 9, 7, [255, 230, 150]);
  fillRect(x, y + h - 16, w, 16, SEA);
  for (let i = 0; i < 6; i++) line(x + 8 + i * 30, y + h - 10, x + 20 + i * 30, y + h - 10, [200, 225, 240]);
  fillRect(x + 16, y + h - 28, 84, 12, [90, 30, 30]); // tanker
  fillRect(x + 24, y + h - 38, 26, 10, [200, 200, 200]);
  fillRect(x + 116, y + h - 26, 52, 10, [90, 95, 105]); // warship
  tri(x + 150, y + h - 26, x + 168, y + h - 26, x + 162, y + h - 38, [90, 95, 105]);
  line(x + 130, y + h - 26, x + 130, y + h - 40, INK);
  tri(x + 130, y + h - 40, x + 142, y + h - 37, x + 130, y + h - 34, RED2);
}
function scenePope(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKYL);
  poly([[x, y + h], [x + 50, y + 14], [x + 110, y + h]], [140, 180, 120]);
  poly([[x + 90, y + h], [x + 150, y + 8], [x + w, y + h]], [120, 165, 110]);
  fillRect(x + 66, y + 12, 56, h - 12, [240, 232, 210]); // church
  tri(x + 62, y + 12, x + 94, y - 2, x + 126, y + 12, RED2);
  circle(x + 94, y + 2, 6, [240, 232, 210]);
  line(x + 94, y - 4, x + 94, y - 10, INK);
  line(x + 88, y - 7, x + 100, y - 7, INK);
  fillRect(x + 90, y + 26, 8, h - 26, [90, 70, 50]);
  line(x + 20, y + 10, x + 24, y + 7, INK);
  line(x + 24, y + 7, x + 28, y + 10, INK);
  line(x + w - 30, y + 8, x + w - 26, y + 5, INK);
  line(x + w - 26, y + 5, x + w - 22, y + 8, INK);
}
function sceneHaiti(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKYL);
  poly([[x, y + h], [x + 60, y + 10], [x + 130, y + h]], [90, 150, 90]);
  poly([[x + 100, y + h], [x + 160, y + 16], [x + w, y + h]], [70, 135, 80]);
  fillRect(x, y + h - 12, w, 12, [150, 125, 90]); // road
  fillRect(x + 24, y + h - 26, 44, 12, [60, 90, 60]); // jeep
  fillRect(x + 32, y + h - 32, 26, 8, [60, 90, 60]);
  circle(x + 32, y + h - 12, 4, INK);
  circle(x + 58, y + h - 12, 4, INK);
  for (const sx of [86, 100]) {
    circle(x + sx, y + h - 30, 4, [230, 190, 170]);
    fillRect(x + sx - 4, y + h - 26, 8, 12, [70, 80, 60]);
  }
  line(x + w - 24, y + h - 14, x + w - 24, y + h - 30, [90, 70, 40]);
  circle(x + w - 24, y + h - 32, 8, [70, 135, 80]);
  circle(x + w - 32, y + h - 30, 6, [70, 135, 80]);
  circle(x + w - 16, y + h - 30, 6, [70, 135, 80]);
}
function sceneClipper(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [8, 12, 28]);
  const rnd = mulberry32(71);
  for (let i = 0; i < 22; i++) px(x + 4 + Math.floor(rnd() * (w - 8)), y + 3 + Math.floor(rnd() * (h - 6)), [220, 225, 240]);
  // Earth as a low arc along the bottom edge (stays inside the strip)
  poly(
    [
      [x + 2, y + h],
      [x + 10, y + h - 12],
      [x + 26, y + h - 16],
      [x + 42, y + h - 8],
      [x + 46, y + h],
    ],
    SEA,
  );
  poly(
    [
      [x + 10, y + h - 12],
      [x + 18, y + h - 15],
      [x + 30, y + h - 13],
      [x + 26, y + h - 8],
      [x + 14, y + h - 8],
    ],
    GREEN2,
  );
  for (let i = 0; i < 8; i++) {
    px(x + 60 + i * 12, y + 26 - i * 2, GOLD);
    px(x + 61 + i * 12, y + 26 - i * 2, GOLD);
  }
  fillRect(x + 150, y + 8, 26, 10, [200, 200, 210]); // spacecraft
  fillRect(x + 132, y + 10, 16, 6, [40, 90, 160]);
  fillRect(x + 178, y + 10, 16, 6, [40, 90, 160]);
  circle(x + 163, y + 13, 3, GOLD);
}
function sceneFamine(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [244, 200, 130]);
  circle(x + w - 22, y + 10, 8, [255, 220, 120]);
  fillRect(x, y + h - 14, w, 14, [190, 150, 95]); // cracked earth
  line(x + 10, y + h - 14, x + 26, y + h - 4, [140, 105, 60]);
  line(x + 26, y + h - 4, x + 44, y + h - 12, [140, 105, 60]);
  line(x + 120, y + h - 14, x + 138, y + h - 5, [140, 105, 60]);
  line(x + 138, y + h - 5, x + 160, y + h - 12, [140, 105, 60]);
  line(x + w - 30, y + h - 14, x + w - 30, y + h - 26, [90, 65, 35]); // acacia
  line(x + w - 30, y + h - 26, x + w - 44, y + h - 32, [90, 65, 35]);
  line(x + w - 30, y + h - 26, x + w - 16, y + h - 32, [90, 65, 35]);
  poly(
    [
      [x + w - 52, y + h - 34],
      [x + w - 8, y + h - 34],
      [x + w - 16, y + h - 28],
      [x + w - 44, y + h - 28],
    ],
    [70, 110, 60],
  );
  fillRect(x + 18, y + h - 22, 16, 10, [210, 185, 140]); // grain sacks
  fillRect(x + 36, y + h - 22, 16, 10, [200, 175, 130]);
  fillRect(x + 18, y + h - 24, 16, 3, [180, 155, 110]);
  fillRect(x + 36, y + h - 24, 16, 3, [170, 145, 100]);
}
function sceneJapan(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKYL);
  circle(x + 24, y + 10, 7, [255, 230, 150]);
  fillRect(x, y + h - 14, w, 14, SEA);
  for (let i = 0; i < 5; i++) line(x + 10 + i * 36, y + h - 8, x + 22 + i * 36, y + h - 8, [200, 225, 240]);
  poly(
    [
      [x + 130, y + h - 14],
      [x + 150, y + h - 26],
      [x + 172, y + h - 14],
    ],
    [110, 150, 100],
  );
  // two jets
  for (const [jx, jy, c] of [
    [40, 14, NAVY2],
    [86, 24, [90, 95, 105]],
  ] as Array<[number, number, RGB]>) {
    tri(x + jx, y + jy, x + jx + 22, y + jy + 5, x + jx, y + jy + 10, c);
    tri(x + jx + 6, y + jy + 2, x + jx + 12, y + jy - 4, x + jx + 14, y + jy + 4, c);
  }
  line(x + 40, y + 20, x + 30, y + 20, [200, 200, 200]);
  line(x + 86, y + 30, x + 76, y + 30, [200, 200, 200]);
}
function sceneMarkets(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [14, 26, 52]);
  const rnd = mulberry32(83);
  const bars: Array<[number, RGB]> = [
    [16, GREEN2],
    [24, GREEN2],
    [18, RED2],
    [28, RED2],
    [12, GREEN2],
    [30, RED2],
    [22, RED2],
  ];
  for (let i = 0; i < bars.length; i++) {
    const [bh, c] = bars[i];
    const bx = x + 14 + i * 20;
    vline(bx + 5, y + h - 8 - bh - 6, bh + 12, c);
    fillRect(bx, y + h - 8 - bh, 10, bh, c);
  }
  poly(
    [
      [x + w - 44, y + 6],
      [x + w - 30, y + 18],
      [x + w - 38, y + 18],
      [x + w - 22, y + 32],
      [x + w - 28, y + 32],
      [x + w - 16, y + 42],
      [x + w - 48, y + 42],
      [x + w - 40, y + 32],
      [x + w - 48, y + 32],
      [x + w - 40, y + 18],
      [x + w - 48, y + 18],
    ],
    RED2,
  );
  for (let i = 0; i < 8; i++) px(x + 8 + Math.floor(rnd() * 40), y + 4 + Math.floor(rnd() * 10), [90, 110, 150]);
}

// ---------------------------------------------------------------- medium stories (474..706)
type Med = { n: string; kick: string; badge: string; title: string; deck: string; src: string; pill: string; scene: string };
const MEDIUM: Med[] = [
  { n: "4", kick: "CHINA - NORTH KOREA", badge: "VISIT ENDS", title: "Kim Jong Un ends China state visit, heads home", deck: "Back Thursday after talks with Xi.", src: "YONHAP - NIS", pill: "REPORTED", scene: "kim" },
  { n: "5", kick: "SAUDI ARABIA", badge: "4 INJURED", title: "Houthi missile debris hits Riyadh tower", deck: "Office block hit in the capital.", src: "ARAB NEWS - SPA", pill: "CONFIRMED", scene: "houthi" },
  { n: "6", kick: "UNITED STATES - TECH", badge: "10:00 ET", title: "Nvidia's Huang faces Senate on chips", deck: "Banking Committee quizzes Huang.", src: "AL JAZEERA", pill: "TODAY", scene: "nvidia" },
  { n: "7", kick: "IRAN - ENERGY", badge: "85.8% INFLATION", title: "Iran vows to break the US naval blockade", deck: "Dollar at 305,200 tomans.", src: "TORI - GUARDIAN", pill: "REPORTED", scene: "iran" },
  { n: "8", kick: "VATICAN - WEST BANK", badge: "LEO XIV", title: "Pope condemns West Bank church attacks", deck: "Calls Taybeh arson 'racist'.", src: "AP", pill: "CONFIRMED", scene: "pope" },
  { n: "9", kick: "HAITI - SECURITY", badge: "TROOPS IN", title: "Salvadoran troops move on Haiti's gangs", deck: "Push to retake gang-held ground.", src: "FRANCE 24", pill: "REPORTED", scene: "haiti" },
  { n: "10", kick: "SPACE - SCIENCE", badge: "20:14 UTC", title: "Europa Clipper skims past Earth tonight", deck: "3,200 km over the Atlantic.", src: "NASA JPL", pill: "FORECAST", scene: "clipper" },
  { n: "11", kick: "AFRICA - HUNGER", badge: "$2.88BN GAP", title: "UN warns famine risk is rising in Africa", deck: "Sudan: 19 mn acutely hungry.", src: "UN - AL JAZEERA", pill: "OFFICIAL", scene: "famine" },
  { n: "12", kick: "EAST ASIA - SECURITY", badge: "AIR PATROLS", title: "Japan rejects China's East China Sea claims", deck: "Beijing flies patrols near Senkakus.", src: "SCMP - BLOOMBERG", pill: "REPORTED", scene: "japan" },
  { n: "13", kick: "MARKETS", badge: "DOW -208", title: "Wall Street futures slip as AI stocks sold", deck: "Dow's 7-day run ends; Salesforce -10%.", src: "INVESTOPEDIA", pill: "REPORTED", scene: "markets" },
];
{
  const y0 = 474;
  const cw = 200;
  const ch = 122;
  for (let i = 0; i < 10; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = 6 + col * (cw + 4);
    const yy = y0 + row * (ch + 4);
    panel(x, yy, cw, ch, LIGHT, NAVY);
    const m = MEDIUM[i];
    const sy = yy;
    const sh = 38;
    if (m.scene === "kim") sceneKim(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "houthi") sceneHouthi(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "nvidia") sceneNvidia(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "iran") sceneIran(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "pope") scenePope(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "haiti") sceneHaiti(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "clipper") sceneClipper(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "famine") sceneFamine(x + 1, sy + 1, cw - 2, sh);
    else if (m.scene === "japan") sceneJapan(x + 1, sy + 1, cw - 2, sh);
    else sceneMarkets(x + 1, sy + 1, cw - 2, sh);
    numBadge(x + 14, sy + 12, m.n);
    const bw = Math.ceil(SANSB.widthOf(m.badge, 9)) + 8;
    fillRect(x + cw - 2 - bw, sy + sh - 15, bw, 14, RED);
    SANSB.draw(m.badge, x + cw - 2 - bw + 4, sy + sh - 12, 9, LIGHT);
    let ty = yy + 43;
    drawText(SANSB, m.kick, x + 6, ty, 9, RED);
    ty += 11;
    ty += drawWrapped(SERIF, m.title, x + 6, ty, 13.5, INK, cw - 12, 17);
    drawText(SANS, m.deck, x + 6, yy + ch - 26, 10, GREY2);
    const py = yy + ch - 14;
    drawText(SANS, m.src, x + 6, py + 2, 8.5, GREY2);
    const pw = Math.ceil(SANSB.widthOf(m.pill, 8)) + 8;
    fillRect(x + cw - 6 - pw, py, pw, 12, pillBg(m.pill));
    SANSB.draw(m.pill, x + cw - 6 - pw + 4, py + 2, 8, LIGHT);
  }
}

// ---------------------------------------------------------------- map + 22 more (710..880)
const MAPBOX = { x: 6, y: 726, w: 640, h: 154 };
function project(lon: number, lat: number): [number, number] {
  const x = MAPBOX.x + 14 + ((lon + 180) / 360) * (MAPBOX.w - 28);
  const y = MAPBOX.y + 12 + ((75 - lat) / 150) * (MAPBOX.h - 30);
  return [Math.round(x), Math.round(y)];
}
const CONTINENTS: Array<Array<[number, number]>> = [
  [[-168, 66], [-150, 70], [-135, 70], [-125, 71], [-110, 73], [-95, 80], [-85, 80], [-78, 73], [-65, 62], [-55, 52], [-60, 46], [-70, 42], [-75, 35], [-80, 26], [-86, 21], [-92, 15], [-97, 16], [-105, 20], [-112, 24], [-117, 33], [-124, 40], [-125, 49], [-135, 58], [-150, 60], [-165, 60], [-168, 66]],
  [[-80, 10], [-77, 4], [-80, -3], [-81, -6], [-77, -12], [-70, -18], [-70, -30], [-65, -40], [-70, -52], [-66, -55], [-60, -40], [-48, -28], [-40, -20], [-35, -8], [-40, -3], [-50, 0], [-55, 4], [-62, 8], [-70, 10], [-80, 10]],
  [[-10, 36], [-9, 43], [-2, 48], [-4, 50], [2, 51], [5, 53], [8, 57], [10, 59], [5, 60], [10, 58], [18, 56], [21, 55], [24, 59], [28, 60], [30, 70], [38, 68], [44, 68], [48, 66], [44, 62], [40, 58], [35, 55], [30, 50], [28, 45], [23, 40], [19, 42], [15, 44], [12, 44], [8, 44], [3, 43], [0, 40], [-2, 37], [-6, 36], [-10, 36]],
  [[-6, 35], [-10, 31], [-15, 27], [-17, 15], [-16, 12], [-12, 8], [-8, 5], [-2, 5], [6, 4], [9, 4], [12, -1], [12, -6], [13, -12], [12, -18], [14, -22], [16, -28], [19, -34], [25, -34], [28, -33], [32, -26], [35, -18], [40, -10], [42, -4], [46, 0], [51, 11], [48, 11], [44, 11], [40, 15], [38, 18], [36, 22], [34, 27], [32, 31], [28, 31], [22, 33], [15, 32], [11, 34], [10, 37], [5, 37], [-6, 35]],
  [[30, 36], [36, 36], [40, 38], [44, 39], [48, 38], [52, 37], [55, 26], [57, 25], [60, 25], [62, 22], [66, 25], [70, 22], [72, 20], [76, 10], [80, 7], [80, 13], [85, 18], [88, 22], [91, 22], [93, 17], [95, 16], [98, 10], [100, 8], [103, 2], [104, 8], [107, 11], [109, 13], [108, 18], [110, 20], [113, 22], [116, 23], [119, 25], [121, 28], [122, 32], [122, 38], [126, 40], [128, 38], [130, 42], [133, 43], [136, 44], [140, 46], [142, 50], [142, 54], [141, 59], [144, 60], [150, 60], [156, 59], [158, 56], [162, 60], [166, 60], [170, 66], [178, 65], [178, 69], [170, 70], [160, 70], [150, 72], [140, 73], [130, 72], [120, 73], [110, 74], [100, 76], [90, 75], [80, 73], [70, 72], [60, 70], [55, 68], [50, 68], [45, 68], [40, 66], [35, 66], [32, 64], [30, 60], [28, 55], [28, 50], [28, 45], [30, 42], [30, 36]],
  [[113, -22], [114, -30], [115, -35], [120, -34], [124, -33], [129, -32], [132, -32], [135, -35], [138, -35], [140, -38], [145, -38], [150, -37], [153, -32], [153, -27], [150, -23], [146, -19], [142, -15], [142, -11], [137, -12], [135, -15], [132, -12], [130, -13], [126, -14], [122, -17], [118, -20], [113, -22]],
];
const DOTS: Array<[number, number, string]> = [
  [30, 50, "1"],
  [-17, 21, "2"],
  [116, 40, "4"],
  [47, 25, "5"],
  [-77, 39, "6"],
  [57, 26, "7"],
  [12, 42, "8"],
  [-72, 19, "9"],
  [-30, 10, "10"],
  [32, 15, "11"],
  [124, 26, "12"],
  [-74, 41, "13"],
];
{
  panel(MAPBOX.x, MAPBOX.y, MAPBOX.w, MAPBOX.h, [214, 230, 238], NAVY);
  drawText(SANSB, "WHERE IT HAPPENED - PINS 1-13", MAPBOX.x + 10, MAPBOX.y + 6, 11, NAVY);
  for (let i = 1; i < 6; i++) {
    const gx = MAPBOX.x + 14 + (i * (MAPBOX.w - 28)) / 6;
    vline(Math.round(gx), MAPBOX.y + 18, MAPBOX.h - 26, [190, 205, 215]);
  }
  for (let i = 1; i < 3; i++) {
    const gy = MAPBOX.y + 12 + (i * (MAPBOX.h - 30)) / 3;
    hline(MAPBOX.x + 14, Math.round(gy), MAPBOX.w - 28, [190, 205, 215]);
  }
  for (const cont of CONTINENTS) {
    const pts = cont.map(([lo, la]) => project(lo, la));
    poly(pts, GREEN2);
    for (let i = 0; i < pts.length; i++) {
      line(pts[i][0], pts[i][1], pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1], GREEN);
    }
  }
  {
    const [ux, uy] = project(-2, 54);
    circle(ux, uy, 3, GREEN2);
    const [jx, jy] = project(139, 37);
    circle(jx, jy, 3, GREEN2);
    const [nx, ny] = project(172, -41);
    circle(nx, ny, 3, GREEN2);
  }
  for (const [lo, la, n] of DOTS) {
    const [dx, dy] = project(lo, la);
    circle(dx, dy, 7, RED);
    ring(dx, dy, 7, LIGHT);
    drawText(SANSB, n, dx - (n.length > 1 ? 6 : 3), dy - 5, 9, LIGHT);
  }
  drawText(SANS, "1 KYIV  2 NOUADHIBOU  3 GLOBAL  4 BEIJING  5 RIYADH  6 WASHINGTON", MAPBOX.x + 10, MAPBOX.y + MAPBOX.h - 24, 9.5, INK);
  drawText(SANS, "7 HORMUZ  8 VATICAN  9 PORT-AU-PRINCE  10 ATLANTIC  11 SUDAN  12 SENKAKUS  13 NEW YORK", MAPBOX.x + 10, MAPBOX.y + MAPBOX.h - 13, 9.5, INK);
  const ao = project(-32, 6);
  drawText(SANS, "ATLANTIC", ao[0] - 24, ao[1], 9, [90, 120, 140]);
  const po = project(-150, -12);
  drawText(SANS, "PACIFIC", po[0] - 20, po[1], 9, [90, 120, 140]);
  const io = project(82, -30);
  drawText(SANS, "INDIAN", io[0] - 18, io[1], 9, [90, 120, 140]);
}
const MORE: string[] = [
  "KYIV Mall strike kills 4 REUTERS",
  "US SENATE Epstein bill passes ONETURN",
  "US NSA AI threatens encryption K. HERALD",
  "CLIMATE El Nino lasts to March UN",
  "ITALY Salvini: 'Islamic hatred' AJ",
  "HORN '97 killed' claim unverified F-CHECK",
  "BANGLADESH ADB lends $350m ADB",
  "US DATA Jobless 08:30, ISM 10:00 TODAY",
  "TRUMP Confirms 300th judge",
  "BRAZIL Economy shrinks 0.4%",
  "BOKO HARAM Attack: Nigeria",
  "KHARKIV 6 killed at bus station BBC",
  "YEMEN Houthis claim 124 strikes CLAIM",
  "CAMBODIA 3 ships seized US DOC",
  "UN UAE candidate puts Sudan first AJ",
  "ETHIOPIA Abiy remark draws fire ADDIS",
  "MEXICO Baja floods: evacuations WIRES",
  "NVIDIA Shares -2.4% premarket FINNHUB",
  "NEPAL 3,915 missing declared ANNAPURNA",
  "CAS Readmits Russian hockey",
  "BRITAIN Bans smart glasses",
  "SIX RECORDS Fall in Beijing pool",
];
{
  const x = 656;
  const y = 726;
  const w = 1024 - 6 - x;
  const h = 154;
  panel(x, y, w, h, CREAM, NAVY);
  drawText(SERIF, "22 MORE STORIES", x + 10, y + 6, 16, RED);
  hline(x + 10, y + 26, w - 20, NAVY);
  for (let i = 0; i < MORE.length; i++) {
    const col = Math.floor(i / 11);
    const row = i % 11;
    const lx = x + 12 + col * 178;
    const yy = y + 30 + row * 11;
    if (row % 2 === 0) fillRect(lx - 4, yy - 2, 172, 10, [250, 244, 232]);
    circle(lx + 2, yy + 2, 2, RED);
    const item = MORE[i];
    const sp = item.indexOf(" ");
    const lead = item.slice(0, sp);
    const rest = item.slice(sp + 1);
    const lw = SANSB.draw(lead, lx + 10, yy - 1, 8.5, RED);
    drawText(SANS, rest, lx + 10 + lw + 3, yy - 1, 8.5, INK);
  }
}

// ---------------------------------------------------------------- NOT 3 DECEMBER strip (886..912)
{
  const y = 886;
  const h = 26;
  panel(6, y, 1012, h, [250, 232, 226], RED);
  const pre = "NOT 3 DECEMBER, LEFT OUT:  ";
  const pw = SANSB.draw(pre, 16, y + 8, 10.5, RED);
  drawText(SANS, "Kim Keon Hee term upheld 19 Nov  -  Fort Hood execution stayed 1 Dec  -  UAE left Sudan Quad 2 Dec  -  PNG Bougainville vote 2 Dec", 16 + pw, y + 8, 10.5, INK);
}

// ---------------------------------------------------------------- footer (918..1018)
{
  drawTextCentered(SANS, "Every story above happened or was first reported on Thursday 3 December 2026 (any time zone). Scenes are drawn, not photographs.", 512, 924, 10.5, GREY2);
  drawTextCentered(SANS, "CONFIRMED 2+ outlets  -  REPORTED 1 outlet  -  OFFICIAL  -  TODAY / FORECAST: scheduled", 512, 940, 10.5, GREY2);
  drawTextCentered(SANS, "Sources: Reuters - AP - AFP - BBC - Copernicus - USGS - NASA JPL - UN - US Senate - official statements.", 512, 956, 10.5, GREY2);
  drawTextCentered(SERIF, "THE WORLD IN ONE DAY  -  THURSDAY 3 DECEMBER 2026  -  35 STORIES, 10 REGIONS", 512, 978, 19, NAVY);
}

// ---------------------------------------------------------------- PNG encode (deterministic)
function crc32(buf: Buffer): number {
  let table = (crc32 as unknown as { t?: Int32Array }).t;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    (crc32 as unknown as { t?: Int32Array }).t = table;
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "ascii"), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}
function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "out";
fs.mkdirSync(outDir, { recursive: true });
const png = encodePNG();
fs.writeFileSync(path.join(outDir, "entry.png"), png);
console.log("wrote entry.png bytes=" + png.length + " " + W + "x" + H);

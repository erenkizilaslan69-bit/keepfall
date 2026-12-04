// The desktop game's icon (Keepfall.exe, the window, the taskbar, Alt+Tab, a desktop shortcut): the Tiny Swords castle, as on the Steam icon
// (art/steam/capsule/icon-184x184.png: the blue castle on a dark round-cornered square), made fresh from the pack's Castle.png at every build.
//   256 / 128 / 64 / 48 px  the castle on the dark square, shrunk smoothly from the pack's picture
//   32 / 24 / 16 px         a simpler castle for the small sizes: the same picture averaged down to the icon's own pixel grid, its colours
//                           brought back to the castle's few colours and a dark outline round it — drawn pixel for pixel, never stretched
// The result holds Tiny Swords art: it is written into the package (steam-build, git-ignored), never into the repository.
//   node tools/make-icon.mjs <out.ico> [preview-folder]        (a preview folder gets icon-<size>.png and a sheet, for looking at them)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const CASTLE = join(root, 'client', 'public', 'assets', 'tiny-swords', 'Tiny Swords (Free Pack)', 'Buildings', 'Blue Buildings', 'Castle.png');
export const SIZES = [256, 128, 64, 48, 32, 24, 16];

const PAGE = `async (src, sizes) => {
  const img = new Image(); img.src = src; await img.decode();
  // the castle's own box (the picture has empty space round it)
  const c0 = document.createElement('canvas'); c0.width = img.width; c0.height = img.height; const g0 = c0.getContext('2d'); g0.drawImage(img, 0, 0);
  const d0 = g0.getImageData(0, 0, c0.width, c0.height).data;
  let L = 1e9, T = 1e9, R = -1, B = -1;
  for (let y = 0; y < c0.height; y++) for (let x = 0; x < c0.width; x++) if (d0[(y * c0.width + x) * 4 + 3] > 20) { L = Math.min(L, x); T = Math.min(T, y); R = Math.max(R, x); B = Math.max(B, y); }
  const cw = R - L + 1, ch = B - T + 1;
  // the castle's few colours (for the small sizes): the most used ones, merged when close
  const counts = new Map();
  for (let i = 0; i < d0.length; i += 4) if (d0[i + 3] > 200) { const k = (d0[i] >> 3) << 10 | (d0[i + 1] >> 3) << 5 | (d0[i + 2] >> 3); counts.set(k, (counts.get(k) || 0) + 1); }
  const palette = [];
  for (const [k] of [...counts].sort((a, b) => b[1] - a[1])) {
    const c = [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4];
    if (palette.every((p) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2 > 900)) palette.push(c);
    if (palette.length >= 10) break;
  }
  const nearest = (r, g, b) => palette.reduce((best, p) => { const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2; return d < best[0] ? [d, p] : best; }, [1e9, palette[0]])[1];
  const square = (g, s) => { // the dark round-cornered square of the Steam icon
    const r = Math.max(2, Math.round(s * 0.16)), grad = g.createRadialGradient(s / 2, s * 0.4, 0, s / 2, s * 0.4, s * 0.72);
    grad.addColorStop(0, '#2b4a6b'); grad.addColorStop(1, '#101a28');
    g.fillStyle = grad; g.beginPath(); g.moveTo(r, 0); g.arcTo(s, 0, s, s, r); g.arcTo(s, s, 0, s, r); g.arcTo(0, s, 0, 0, r); g.arcTo(0, 0, s, 0, r); g.closePath(); g.fill();
  };
  const out = {};
  for (const s of sizes) {
    const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
    square(g, s);
    if (s >= 48) {
      const k = (s * 0.88) / cw, w = Math.round(cw * k), h = Math.round(ch * k);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowOffsetY = Math.max(1, Math.round(s / 60));
      g.drawImage(img, L, T, cw, ch, Math.round((s - w) / 2), Math.round((s - h) / 2 + s * 0.02), w, h); g.restore();
    } else {
      // the castle on the icon's own grid: averaged, then back to its colours, an outline round it
      const cut = 0, sw = cw;
      const w = s - 2, h = Math.max(1, Math.round((ch / sw) * w));
      const t = document.createElement('canvas'); t.width = w; t.height = h; const tg = t.getContext('2d');
      tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high'; tg.drawImage(img, L + cut, T, sw, ch, 0, 0, w, h);
      const px = tg.getImageData(0, 0, w, h), d = px.data, solid = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) { if (d[i * 4 + 3] >= 110) { const p = nearest(d[i * 4] / (d[i * 4 + 3] / 255), d[i * 4 + 1] / (d[i * 4 + 3] / 255), d[i * 4 + 2] / (d[i * 4 + 3] / 255)); d[i * 4] = p[0]; d[i * 4 + 1] = p[1]; d[i * 4 + 2] = p[2]; d[i * 4 + 3] = 255; solid[i] = 1; } else d[i * 4 + 3] = 0; }
      const ox = 1, oy = Math.round((s - h) / 2);
      // outline: every empty pixel next to the castle
      g.fillStyle = '#0b0f17';
      for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
        const inside = x >= 0 && y >= 0 && x < w && y < h && solid[y * w + x]; if (inside) continue;
        let near = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && solid[Y * w + X]) near = true; }
        if (near && ox + x >= 0 && oy + y >= 0 && ox + x < s && oy + y < s) g.fillRect(ox + x, oy + y, 1, 1);
      }
      tg.putImageData(px, 0, 0); g.imageSmoothingEnabled = false; g.drawImage(t, ox, oy);
    }
    out[s] = c.toDataURL('image/png');
  }
  return JSON.stringify(out);
}`;

/** Builds the PNGs of every size with headless Chrome. */
export async function iconPngs() {
  const src = 'data:image/png;base64,' + readFileSync(CASTLE).toString('base64');
  const b = await launch({ width: 400, height: 300 });
  try { return Object.fromEntries(Object.entries(JSON.parse(await b.js(`(${PAGE})(${JSON.stringify(src)}, ${JSON.stringify(SIZES)})`))).map(([s, url]) => [Number(s), Buffer.from(url.split(',')[1], 'base64')])); } finally { b.close(); }
}

/** An .ico of PNG images (Windows Vista and later read PNG entries of every size). */
export function icoOf(pngs) {
  const sizes = Object.keys(pngs).map(Number).sort((a, b) => b - a);
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i, data = pngs[s];
    head.writeUInt8(s >= 256 ? 0 : s, e); head.writeUInt8(s >= 256 ? 0 : s, e + 1); head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...sizes.map((s) => pngs[s])]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2]; const preview = process.argv[3];
  if (!out) { console.error('node tools/make-icon.mjs <out.ico> [preview-folder]'); process.exit(1); }
  const pngs = await iconPngs();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, icoOf(pngs));
  if (preview) { mkdirSync(preview, { recursive: true }); for (const [s, data] of Object.entries(pngs)) writeFileSync(join(preview, `icon-${s}.png`), data); }
  console.log(`${out}: ${SIZES.join(', ')} px`);
}

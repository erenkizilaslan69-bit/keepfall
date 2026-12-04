import { assetUrl } from '../scene/assets';
import type { PlayerColor } from '../types';

// The portraits on the deck cards: each unit's own sprite in the player's team colour, idling (the swordsman breathes, the horse paws the
// ground, the catapult's wheels turn). Drawn into small canvases from the Tiny Swords sheets; one timer moves them all and forgets a canvas
// that has left the page.

const FOLDER: Record<PlayerColor, string> = { blue: 'Blue', red: 'Red', yellow: 'Yellow', purple: 'Purple', black: 'Black' };

interface Sheet { path: (folder: string) => string; frame: number; crop: { x: number; y: number; w: number; h: number } }
const wf = (dir: string, file: string) => (f: string) => `@wf/${dir}/${dir} Animations/${dir}_${f}/${file}_${f}.png`;
const SHEETS: Record<string, Sheet> = {
  kilicli: { path: wf('Swordsman', 'Swordsman_Idle'), frame: 320, crop: { x: 98, y: 80, w: 125, h: 135 } },
  kalkanli: { path: (f) => `Units/${f} Units/Warrior/Warrior_Guard.png`, frame: 192, crop: { x: 48, y: 44, w: 96, h: 100 } },
  okcu: { path: (f) => `Units/${f} Units/Archer/Archer_Idle.png`, frame: 192, crop: { x: 48, y: 44, w: 96, h: 100 } },
  kesis: { path: (f) => `Units/${f} Units/Monk/Idle.png`, frame: 192, crop: { x: 48, y: 44, w: 96, h: 100 } },
  mizrakci: { path: (f) => `Units/${f} Units/Lancer/Lancer_Idle.png`, frame: 320, crop: { x: 104, y: 112, w: 112, h: 118 } },
  suvari: { path: wf('Horseman', 'Horseman_Idle'), frame: 320, crop: { x: 100, y: 58, w: 140, h: 170 } },
  mancinik: { path: wf('Catapult', 'Catapult_Move'), frame: 256, crop: { x: 36, y: 52, w: 162, h: 158 } },
};

const images = new Map<string, HTMLImageElement>();
function image(path: string): HTMLImageElement | null {
  let img = images.get(path);
  if (!img) { img = new Image(); img.src = assetUrl(path); images.set(path, img); }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

interface Portrait { canvas: HTMLCanvasElement; unitId: string; color: PlayerColor }
const portraits = new Set<Portrait>();
let timer = 0;
let tick = 0;

/**
 * The pixel art's scale: it GROWS only by whole steps — ×1, ×2, ×3 … never ×1.37 (a source pixel two screen pixels wide next to one three wide: the
 * "broken, blurry" look). When the box is smaller than the picture it shrinks to fit, drawn with smoothing (no row or column is dropped).
 * `fit` is how much would fill the box.
 */
export function pixelStep(fit: number): number {
  if (!(fit > 0)) return 1;
  return fit >= 1 ? Math.floor(fit + 1e-6) : fit;
}

/**
 * The canvas draws in device pixels, as big as it is laid out (no stretching by CSS); false when it is not on screen. Its LAYOUT size (clientWidth/Height),
 * never getBoundingClientRect: on a deck card that is turning over, the bounding box is the 3D projection (narrower, taller), and a canvas sized from
 * it grew the card's art box with every turn (its own pixel size gives an auto height) until the unit was drawn far below the card: an empty card.
 */
function fitCanvas(canvas: HTMLCanvasElement): boolean {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (w < 1 || h < 1 || !canvas.isConnected) return false;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  return true;
}

function paint(p: Portrait): void {
  if (!fitCanvas(p.canvas)) return;
  const g = p.canvas.getContext('2d')!;
  const W = p.canvas.width, H = p.canvas.height;
  g.clearRect(0, 0, W, H);
  const sheet = SHEETS[p.unitId];
  if (sheet) {
    const img = image(sheet.path(FOLDER[p.color]));
    if (!img) return;
    const frames = Math.floor(img.naturalWidth / sheet.frame);
    const f = Math.floor(tick / 1) % frames;
    const { x, y, w, h } = sheet.crop;
    const k = pixelStep(Math.min(W / w, H / h));
    if (p.canvas.dataset.k !== String(k)) p.canvas.dataset.k = String(k); // (the scale, for the tests: a whole number when it grows)
    // growing: hard pixels at a whole step; shrinking: the browser's averaging (nearest-neighbour would drop whole rows)
    g.imageSmoothingEnabled = k < 1;
    if (k < 1) g.imageSmoothingQuality = 'high';
    const dw = Math.round(w * k), dh = Math.round(h * k);
    g.drawImage(img, f * sheet.frame + x, y, w, h, Math.round((W - dw) / 2), Math.round((H - dh) / 2), dw, dh);
    return;
  }
}

function run(): void {
  tick++;
  for (const p of [...portraits]) {
    if (!p.canvas.isConnected) { portraits.delete(p); continue; }
    paint(p);
  }
  if (portraits.size === 0) { window.clearInterval(timer); timer = 0; }
}

// Every <canvas data-face="unitId"> put on the page (the chips in the windows, the unit icons of the scout report and the forest) starts by itself,
// in data-color or blue.
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  const start = (): void => {
    for (const c of document.querySelectorAll<HTMLCanvasElement>('canvas[data-face]:not([data-mounted])')) {
      c.dataset.mounted = '1';
      mountPortrait(c, c.dataset.face!, (c.dataset.color as PlayerColor | undefined) ?? 'blue');
    }
  };
  new MutationObserver(start).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', () => { for (const p of portraits) paint(p); });
}

/** Draws the unit into <paramref name="canvas"/> and keeps it moving while it is on the page. */
export function mountPortrait(canvas: HTMLCanvasElement, unitId: string, color: PlayerColor): void {
  portraits.add({ canvas, unitId, color });
  if (!timer) timer = window.setInterval(run, 150);
  paint({ canvas, unitId, color });
}

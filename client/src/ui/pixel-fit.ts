// Pixel-art pictures in the HTML (<img data-px>): they grow only by whole steps of their own size — ×1, ×2, ×3 … — so a source pixel is always the
// same number of screen pixels (a scale like 1.37 makes some pixels wider than others: the broken, blurry look); smaller than ×1 they shrink to fit,
// smoothed. The CSS still says how big the picture should be (width/height as before); this takes the biggest whole step that is not bigger, in device pixels.
// Used for: the castle of the logo, the end screen's picture, the ranking banners, the progress page's swatches, the banner patterns.
import { pixelStep } from './portraits';

function fit(img: HTMLImageElement): void {
  if (!img.isConnected || !img.naturalWidth) return;
  img.style.width = ''; img.style.height = '';
  const r = img.getBoundingClientRect();
  if (r.width < 1 && r.height < 1) return;
  const dpr = window.devicePixelRatio || 1;
  // the CSS box: width, or height when the width follows it (height set, width auto)
  const want = r.width >= 1 ? (r.width * dpr) / img.naturalWidth : (r.height * dpr) / img.naturalHeight;
  const k = pixelStep(Math.min(want, r.height >= 1 ? (r.height * dpr) / img.naturalHeight : want));
  img.style.width = `${(img.naturalWidth * k) / dpr}px`;
  img.style.height = `${(img.naturalHeight * k) / dpr}px`;
  img.style.imageRendering = k >= 1 ? 'pixelated' : 'auto';
}

function watch(img: HTMLImageElement): void {
  if (img.dataset.pxOn) return;
  img.dataset.pxOn = '1';
  if (img.complete) fit(img); else img.addEventListener('load', () => fit(img), { once: true });
}

export function installPixelFit(): void {
  const scan = (): void => { for (const img of document.querySelectorAll<HTMLImageElement>('img[data-px]')) watch(img); };
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  let pending = 0;
  window.addEventListener('resize', () => { window.clearTimeout(pending); pending = window.setTimeout(() => document.querySelectorAll<HTMLImageElement>('img[data-px]').forEach(fit), 120); });
  scan();
}

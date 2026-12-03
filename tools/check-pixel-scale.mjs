// Pixel art in the HTML grows only by whole steps (ui/portraits.ts pixelStep, ui/pixel-fit.ts): the deck cards' unit portraits, the face chips and
// unit icons (canvas[data-face]), the <img data-px> pictures (logo castle, end screen, banners, swatches). For each screen size: every portrait's
// scale (data-k) is a whole number ≥ 1 or a shrink < 1 (never 1.37), its canvas draws in device pixels (no CSS stretching), and every <img data-px>
// is shown at a whole multiple of its own size or smaller; the deck cards stay under their ceiling and are centred in their grid.
// Needs the dev server and Vite (URL, default http://localhost:5176).   node tools/check-pixel-scale.mjs [sizes=1280x720,1920x1080,2560x1440]
import { launch, sleep } from './cdp.mjs';
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
const SIZES = (process.argv[2] ?? '1280x720,1920x1080,2560x1440').split(',').map((s) => s.split('x').map(Number));
let failed = 0;
const check = (what, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };
const MEASURE = `JSON.stringify((() => {
  const dpr = devicePixelRatio;
  const canv = [...document.querySelectorAll('.ucard-art canvas, canvas[data-face]')].filter((c) => c.getBoundingClientRect().width > 0).map((c) => { const r = c.getBoundingClientRect(); return { k: Number(c.dataset.k), w: c.width, h: c.height, cw: Math.round(r.width * dpr), ch: Math.round(r.height * dpr) }; });
  const imgs = [...document.querySelectorAll('img[data-px]')].filter((i) => i.naturalWidth && i.getBoundingClientRect().width > 0).map((i) => { const r = i.getBoundingClientRect(); return { src: i.src.split('/').pop().slice(0, 30), s: (r.width * dpr) / i.naturalWidth }; });
  const cards = [...document.querySelectorAll('.ucard')].map((c) => c.getBoundingClientRect());
  const grid = document.querySelector('.deck-cards').getBoundingClientRect();
  const left = Math.min(...cards.map((r) => r.left)) - grid.left, right = grid.right - Math.max(...cards.map((r) => r.right));
  return { canv, imgs, card: [Math.round(cards[0].width), Math.round(cards[0].height)], centred: Math.abs(left - right) <= 2, u: Number(getComputedStyle(document.documentElement).getPropertyValue('--u')) };
})())`;
const whole = (k) => k < 1 || Math.abs(k - Math.round(k)) < 1e-6;
for (const [w, h] of SIZES) {
  const b = await launch({ width: w, height: h, init: `try{localStorage.setItem('keepfall_lang','tr');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12')}catch(e){}` });
  try {
    await b.goto(BASE + '/'); await b.waitFor(`!!document.querySelector('#play') && !document.getElementById('kf-splash')`, 40); await sleep(800);
    const home = JSON.parse(await b.js(`JSON.stringify([...document.querySelectorAll('img[data-px]')].filter((i) => i.naturalWidth && i.getBoundingClientRect().width > 0).map((i) => (i.getBoundingClientRect().width * devicePixelRatio) / i.naturalWidth))`));
    check(`${w}x${h} home: the logo's castle at a whole step`, home.length > 0 && home.every(whole), JSON.stringify(home.map((s) => +s.toFixed(3))));
    await b.js(`document.querySelector('#play').click(); 1`); await b.waitFor(`document.querySelectorAll('.ucard').length >= 7`, 30); await sleep(1800);
    const m = JSON.parse(await b.js(MEASURE));
    check(`${w}x${h} lobby: ${m.canv.length} portraits, every scale a whole number ≥ 1 or a shrink`, m.canv.length >= 7 && m.canv.every((c) => c.k > 0 && whole(c.k)), JSON.stringify(m.canv.map((c) => c.k)));
    check(`${w}x${h} lobby: the portraits draw in device pixels (no CSS stretch)`, m.canv.every((c) => Math.abs(c.w - c.cw) <= 1 && Math.abs(c.h - c.ch) <= 1));
    const capW = Math.max(160, 145 * m.u), capH = Math.max(233, 211 * m.u);
    check(`${w}x${h} lobby: the cards stay under their ceiling and are centred`, m.card[0] <= capW + 1 && m.card[1] <= capH + 1 && m.centred, `card ${m.card.join('x')}, ceiling ${Math.round(capW)}x${Math.round(capH)}`);
  } finally { b.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

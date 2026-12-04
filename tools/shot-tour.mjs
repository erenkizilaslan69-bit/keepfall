// A picture of each screen and window with buttons and dialogs, for before/after of the button colour rule and the window proportions:
// home, single-player lobby, then in a match: the forge, the castle, a rival, the kingdom panel, the settings, "About", the leave confirmation, the guide.
// Each picture also gets a balance measure of its window/dialog (how much of the box the content fills, how far the content's middle is from the box's).
// Needs the dev server and Vite.   node tools/shot-tour.mjs <out-prefix> [lang=tr] [size=1280x720]     (URL=http://localhost:5176)
// Pictures: art/shots/<out-prefix>-<step>.png (git-ignored).
import { launch, sleep } from './cdp.mjs';
const PREFIX = process.argv[2] ?? 'tour';
const LANG = process.argv[3] ?? 'tr';
const [W, H] = (process.argv[4] ?? '1280x720').split('x').map(Number);
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
const init = `try{localStorage.setItem('keepfall_lang','${LANG}');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12');localStorage.setItem('keepfall.normalMatches','12');sessionStorage.setItem('keepfall.lowfps-offer','1')}catch(e){}`;
// the balance of the frontmost dialog/window: the union of its visible content against its own box
export const BALANCE = `(sel) => { const box = [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width > 0).pop(); if (!box) return null;
  const b = box.getBoundingClientRect(); const cs = getComputedStyle(box);
  const inner = { l: b.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), t: b.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), r: b.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight), b: b.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom) };
  let l = 1e9, t = 1e9, r = -1e9, bt = -1e9;
  // the content: every visible leaf (text, button, field, picture) in normal flow, clipped to the box's inside; the close × and other absolutely placed
  // things (they sit on the frame by design) are left out
  const walk = (n) => { for (const c of n.children) { const s = getComputedStyle(c); if (s.display === 'none' || s.visibility === 'hidden' || s.position === 'absolute' || s.position === 'fixed') continue; const cr = c.getBoundingClientRect(); if (cr.width < 1 || cr.height < 1) continue;
    const leaf = !c.children.length || /^(BUTTON|INPUT|SELECT|IMG|CANVAS|P|LABEL|H[1-6]|SPAN|B|SMALL|TEXTAREA)$/.test(c.tagName);
    if (leaf) { l = Math.min(l, Math.max(cr.left, inner.l)); t = Math.min(t, Math.max(cr.top, inner.t)); r = Math.max(r, Math.min(cr.right, inner.r)); bt = Math.max(bt, Math.min(cr.bottom, inner.b)); } else walk(c); } };
  walk(box);
  const iw = inner.r - inner.l, ih = inner.b - inner.t;
  return { box: [Math.round(b.width), Math.round(b.height)], fill: +(((r - l) * (bt - t)) / (iw * ih)).toFixed(2), dx: Math.round((l + r) / 2 - (inner.l + inner.r) / 2), dy: Math.round((t + bt) / 2 - (inner.t + inner.b) / 2),
    gapL: Math.round(l - inner.l), gapR: Math.round(inner.r - r), edge: [Math.round(b.left), Math.round(b.top), Math.round(innerWidth - b.right), Math.round(innerHeight - b.bottom)] }; }`;

const b = await launch({ width: W, height: H, init });
const shot = async (step, sel) => {
  await sleep(700);
  await b.shot(`art/shots/${PREFIX}-${step}.png`);
  const m = sel ? await b.js(`JSON.stringify((${BALANCE})(${JSON.stringify(sel)}))`) : '';
  console.log(step.padEnd(14), m);
};
try {
  await b.goto(BASE + '/'); await b.waitFor(`!!document.querySelector('#play') && !document.getElementById('kf-splash')`, 40); await sleep(800);
  await shot('home');
  await b.js(`document.querySelector('#play').click(); 1`); await b.waitFor(`document.querySelectorAll('#players li[data-color]').length >= 4`, 30); await sleep(1200);
  await shot('lobby');
  await b.js(`document.querySelector('#start').click(); 1`); await b.waitFor(`document.documentElement.classList.contains('in-game') && !!window.keepfallUi?.castle`, 60); await sleep(2500);
  await b.js(`document.querySelector('#kingdom-decree [data-close]')?.click(); 1`); await sleep(500);
  await b.js(`keepfallUi.open({ kind: 'building', type: 'forge' }); 1`); await shot('forge', '.ui-root > .win');
  await b.js(`keepfallUi.windows.close(); keepfallUi.open({ kind: 'castle' }); 1`); await shot('castle', '.ui-root > .win');
  const rival = await b.js(`keepfallUi.room.players.find((p) => p.seat !== (keepfallUi.mySeat ?? 0)).seat`);
  await b.js(`keepfallUi.windows.close(); keepfallUi.open({ kind: 'enemy', seat: ${rival} }); 1`); await shot('rival', '.ui-root > .win');
  await b.js(`keepfallUi.windows.close(); document.querySelector('.kingdom-fab')?.click(); 1`); await shot('kingdom', '.kingdom-panel');
  await b.js(`document.querySelector('.kingdom-fab')?.click(); document.querySelector('[data-settings]')?.click(); 1`); await shot('settings', '.settings-overlay .guide');
  await b.js(`document.querySelector('[data-act="about"]')?.click(); 1`); await shot('about', '.info-overlay .guide');
  await b.js(`document.querySelector('.info-overlay [data-act="close-info"]')?.click(); 1`); await sleep(300);
  await b.js(`document.querySelector('.settings-overlay [data-act="leave"]')?.click(); 1`); await shot('leave', '.settings-overlay .guide, .kf-dialog');
  await b.js(`document.querySelector('.settings-overlay [data-act="no"]')?.click(); 1`); await sleep(300);
  await b.js(`document.querySelector('[data-guide]')?.click(); 1`); await shot('guide', '.guide-overlay .guide');
} finally { b.close(); }

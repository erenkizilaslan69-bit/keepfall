// Pictures of the lobby for before/after: the single-player lobby (with 3 bots, a picked deck) and the multiplayer lobby (host + one guest who is
// ready + one bot), plus a few measurements (does the page scroll, do button texts fit, the start button's font size).
// Needs the dev server and Vite:  KEEPFALL_SERVER=http://localhost:5083 KEEPFALL_CLIENT_PORT=5176 npm --prefix client run dev
//   node tools/shot-lobby-wood.mjs <out-prefix> [langs=tr] [sizes=1280x720,1920x1080] [kinds=solo,multi]     (URL=http://localhost:5176)
// Pictures: art/shots/<out-prefix>-<kind>-<w>-<lang>.png (git-ignored: Tiny Swords art).
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const PREFIX = process.argv[2] ?? 'lobby';
const LANGS = (process.argv[3] ?? 'tr').split(',');
const SIZES = (process.argv[4] ?? '1280x720,1920x1080').split(',').map((s) => s.split('x').map(Number));
const KINDS = (process.argv[5] ?? 'solo,multi').split(',');
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
mkdirSync('art/shots', { recursive: true });
const init = (lang, name) => `try{localStorage.setItem('keepfall_lang','${lang}');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12');localStorage.setItem('keepfall.normalMatches','12');localStorage.setItem('keepfall.deck','["kilicli","kalkanli","mancinik","suvari"]');localStorage.setItem('keepfall.name','${name}');sessionStorage.setItem('keepfall.lowfps-offer','1')}catch(e){}`;

const MEASURE = `(() => { const s = document.querySelector('.screen.lobby'); const st = document.querySelector('#start');
  const spill = [...s.querySelectorAll('button, .tag, .ucard-tag, .ribbon, h3')].filter((b) => b.offsetParent && (b.scrollWidth > b.clientWidth + 1)).map((b) => b.textContent.trim().slice(0, 30));
  return JSON.stringify({ scroll: document.scrollingElement.scrollHeight - innerHeight, inner: s.scrollHeight - s.clientHeight, startFont: st && getComputedStyle(st).fontSize, spill }); })()`;

const ready = (b) => b.waitFor(`!!document.querySelector('#play') && !document.getElementById('kf-splash')`, 40);
for (const [w, h] of SIZES) for (const lang of LANGS) {
  if (KINDS.includes('solo')) {
    const b = await launch({ width: w, height: h, init: init(lang, 'Eren') });
    try {
      await b.goto(BASE + '/'); await ready(b); await sleep(600);
      await b.js(`document.querySelector('#play').click(); 1`); await b.waitFor(`document.querySelectorAll('#players li:not(.empty)').length + document.querySelectorAll('#me-row li').length >= 4`, 30); await sleep(1500);
      await b.js(`document.querySelectorAll('.kf-lowfps').forEach((e) => e.remove()); 1`);
      await b.shot(`art/shots/${PREFIX}-solo-${w}-${lang}.png`);
      console.log(`${w}x${h} ${lang} solo`, await b.js(MEASURE));
    } finally { b.close(); }
  }
  if (KINDS.includes('multi')) {
    const host = await launch({ width: w, height: h, init: init(lang, 'Eren') });
    let guest;
    try {
      await host.goto(BASE + '/'); await ready(host); await sleep(600);
      await host.js(`document.querySelector('#friends-toggle')?.click(); 1`); await sleep(300);
      await host.js(`document.querySelector('#create').click(); 1`); await host.waitFor(`!!document.querySelector('.screen.lobby')`, 30); await sleep(1000);
      const code = JSON.parse(await host.js(`JSON.stringify(location.pathname.split('/').pop() || new URLSearchParams(location.search).get('room') || document.querySelector('.code')?.textContent)`));
      guest = await launch({ width: 1280, height: 720, init: init(lang, 'Ayla') });
      await guest.goto(BASE + '/'); await ready(guest); await sleep(600);
      await guest.js(`document.querySelector('#friends-toggle')?.click(); 1`); await sleep(300);
      await guest.js(`(() => { const c = document.querySelector('#code'); c.value = ${JSON.stringify(code)}; c.dispatchEvent(new Event('input')); document.querySelector('#join').click(); return 1; })()`);
      await guest.waitFor(`!!document.querySelector('.screen.lobby')`, 30); await sleep(800);
      await guest.js(`document.querySelector('#ready').click(); 1`); await sleep(600);
      await host.js(`document.querySelector('[data-a="addbot"][data-level="medium"]').click(); 1`); await sleep(1500);
      await host.js(`document.querySelectorAll('.kf-lowfps').forEach((e) => e.remove()); 1`);
      await host.shot(`art/shots/${PREFIX}-multi-${w}-${lang}.png`);
      console.log(`${w}x${h} ${lang} multi (room ${code})`, await host.js(MEASURE));
    } finally { guest?.close(); host.close(); }
  }
}

// Pictures of the in-game interface (HUD) for before/after: the single-player lobby, the preparation overview and the war (an army on the road), plus a few
// measurements (top bar row, right-hand buttons fit, minimap and quest box gaps from the screen edge).
// Needs the dev server (speed control on) and Vite:  KEEPFALL_SERVER=http://localhost:5083 KEEPFALL_CLIENT_PORT=5176 npm --prefix client run dev
//   node tools/shot-hud.mjs <out-prefix> [langs=tr] [sizes=1280x720,1920x1080] [states=lobby,prep,war]     (URL=http://localhost:5176)
// Pictures: art/shots/<out-prefix>-<state>-<w>-<lang>.png (git-ignored: Tiny Swords art).
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const PREFIX = process.argv[2] ?? 'hud';
const LANGS = (process.argv[3] ?? 'tr').split(',');
const SIZES = (process.argv[4] ?? '1280x720,1920x1080').split(',').map((s) => s.split('x').map(Number));
const STATES = (process.argv[5] ?? 'lobby,prep,war').split(',');
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
mkdirSync('art/shots', { recursive: true });
const init = (lang) => `try{localStorage.setItem('keepfall_lang','${lang}');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12');localStorage.setItem('keepfall.normalMatches','12');localStorage.setItem('keepfall.prefs', JSON.stringify({ showHints: false, fullRules: true }));sessionStorage.setItem('keepfall.lowfps-offer','1')}catch(e){}`;

const MEASURE = `(() => { const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(innerWidth - b.right), b: Math.round(innerHeight - b.bottom), w: Math.round(b.width), h: Math.round(b.height) } : null; };
  const cams = [...document.querySelectorAll('.cam-btns [data-cam]')];
  const spill = cams.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim());
  return JSON.stringify({ top: r(document.querySelector('.topbar')), quests: r(document.querySelector('.quests')), mini: r(document.querySelector('.kf-minimap')), cams: r(document.querySelector('.cam-btns')), camSpill: spill }); })()`;

for (const [w, h] of SIZES) for (const lang of LANGS) {
  const b = await launch({ width: w, height: h, init: init(lang) });
  const call = (expr) => b.js(`(async () => JSON.stringify(await ${expr}))()`);
  const net = (m, ...a) => call(`window.keepfallNet.${m}(${a.map((x) => JSON.stringify(x)).join(',')})`);
  const castle = async () => JSON.parse(await b.js(`JSON.stringify(window.keepfallUi?.castle ?? null)`));
  const shot = async (state) => { await b.js(`document.querySelectorAll('.kf-lowfps').forEach((e) => e.remove()); 1`); await sleep(500); await b.shot(`art/shots/${PREFIX}-${state}-${w}-${lang}.png`); };
  try {
    await b.goto(BASE + '/'); await b.waitFor(`!!document.querySelector('#play') && !document.getElementById('kf-splash')`, 40); await sleep(800);
    await b.js(`document.querySelector('#play').click(); 1`); await b.waitFor(`document.querySelectorAll('#players li:not(.empty)').length >= 4`, 30); await sleep(1200);
    if (STATES.includes('lobby')) await shot('lobby');
    if (!STATES.includes('prep') && !STATES.includes('war')) continue;
    await b.js(`document.querySelector('#start').click(); 1`); await b.waitFor(`document.documentElement.classList.contains('in-game') && !!window.keepfallUi?.castle`, 60); await sleep(2500);
    await b.js(`document.querySelector('#kingdom-decree [data-close], #kingdom-decree button')?.click(); 1`); await sleep(800);
    await net('moveWorkers', 'idle', 'farmer', 4); await net('moveWorkers', 'idle', 'lumberjack', 3); await net('moveWorkers', 'idle', 'miner', 3);
    await net('setSpeed', 5); await sleep(5000); await net('setSpeed', 1);
    const c = await castle(); const deck = c.deck ?? c.units.map((u) => u.id);
    await net('moveWorkers', 'idle', 'blacksmith', 1); await net('queueWeapon', deck[0], 3);
    await sleep(1500);
    if (STATES.includes('prep')) { await b.js(`keepfallUi.windows.close(); 1`); await sleep(600); await shot('prep'); console.log(`${w}x${h} ${lang} prep`, await b.js(MEASURE)); }
    if (STATES.includes('war')) {
      await net('setSpeed', 20);
      for (let i = 0; i < 120; i++) { const k = await castle(); for (const u of k.units) if (u.weapons > 0) await net('armWorkers', u.id, u.weapons, 'idle'); if (k.phase === 'war') break; await sleep(1000); }
      await net('setSpeed', 1); await sleep(16000); // (arming takes 15 game seconds)
      const k = await castle(); const rival = await b.js(`keepfallUi.room.players.find((p) => p.seat !== (keepfallUi.mySeat ?? 0)).seat`);
      const army = Object.fromEntries(k.units.filter((u) => u.soldiers > 0).map((u) => [u.id, u.soldiers]));
      const sent = await call(`window.keepfallNet.sendArmy(${rival}, ${JSON.stringify(army)})`).catch((e) => String(e));
      await sleep(5000);
      await b.js(`keepfallUi.windows.close(); 1`); await sleep(500);
      await shot('war'); console.log(`${w}x${h} ${lang} war (army ${JSON.stringify(army)} → ${sent})`, await b.js(MEASURE));
    }
    await b.js(`window.keepfallLeave && window.keepfallLeave(); 1`).catch(() => {}); await sleep(400);
  } finally { b.close(); }
}

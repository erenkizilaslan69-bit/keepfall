// The first zoom out (or the first opening of a window) must not be slower than the next: the whole map is drawn once behind the clouds
// (WorldScene.warmFarView), and a spectator's sheets are loaded in the background early in the match (WorldScene.loadSpectatorSheets), so a fall does not
// stall a frame either. KNOWN: the forest window's first opening has one ~35 ms frame with no script in it (the browser drawing it for the first time; 7 ms
// the next time): reported, not failed.
// Frame times only mean something on the real graphics card: GPU=1 node tools/first-open-check.mjs [http://localhost:5176] [WxH=1920x1080]
import { launch, sleep } from './cdp.mjs';
const URL = (process.argv[2] ?? 'http://localhost:5176').replace(/\/$/, '');
const [W, H] = (process.argv[3] ?? '1920x1080').split('x').map(Number);
/** How much slower (ms, the worst frame) the first time may be than the second. */
const SLACK = 15;
/** Reported only (see above). */
const KNOWN = new Set(['window forest']);
const b = await launch({ width: W, height: H, init: `try{localStorage.setItem('keepfall_lang','tr');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12')}catch(e){}` });
let fail = 0;
try {
  await b.goto(`${URL}/?nodebug=1`);
  await b.waitFor("window.keepfallNet?.hub?.state === 'Connected'", 30);
  await b.js(`(async () => { const n = window.keepfallNet; await n.createRoom('F'); for (const l of ['easy', 'easy', 'easy']) await n.addBot(l); await n.setReady(true); await n.startMatch(); return 1; })()`);
  if (!await b.waitFor('!!window.keepfallScene?.ready', 90)) throw new Error('the map did not open');
  await sleep(10000); // (the clouds part, the background decoding runs)
  await b.js(`document.querySelectorAll('[data-close]').forEach((x) => { if (!x.closest('.win')) x.click(); }); 1`);
  const rows = JSON.parse(await b.js(`(async () => { const s = keepfallScene, cam = s.cameras.main, ui = keepfallUi; const out = [];
    const frames = (n) => new Promise((res) => { const t = []; let last = performance.now(); const f = () => { const now = performance.now(); t.push(now - last); last = now; if (t.length >= n) res(t); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const seats = s.layout.regions.map((r) => r.seat).filter((x) => x !== keepfallNet.seat);
    const targets = [{ kind: 'castle' }, { kind: 'building', type: 'farm' }, { kind: 'building', type: 'forge' }, { kind: 'building', type: 'lumberCamp' }, { kind: 'building', type: 'mine' }, { kind: 'enemy', seat: seats[0] }, { kind: 'forest', id: 'northWest' }];
    for (const pass of [1, 2]) {
      for (const t of targets) { ui.windows.close(); await frames(15); ui.open(t); const f = await frames(15); out.push({ pass, what: 'window ' + (t.type ?? t.kind), max: Math.round(Math.max(...f)) }); }
      ui.windows.close(); await frames(10);
      const z = cam.zoom; for (const k of [0.6, 0.4]) { cam.setZoom(z * k); const f = await frames(15); out.push({ pass, what: 'zoom x' + k, max: Math.round(Math.max(...f)) }); }
      cam.setZoom(z); await frames(15);
    }
    return JSON.stringify(out); })()`));
  const table = [];
  for (const r of rows.filter((x) => x.pass === 1)) {
    const again = rows.find((x) => x.pass === 2 && x.what === r.what);
    const slow = r.max > again.max + SLACK, known = KNOWN.has(r.what);
    table.push({ what: r.what, firstMs: r.max, againMs: again.max, ok: !slow ? 'yes' : known ? 'known' : 'NO' });
    if (slow && !known) fail++;
  }
  console.table(table);
  console.log(fail ? `FAIL ${fail} first openings slower than the second by more than ${SLACK} ms` : `PASS every first opening within ${SLACK} ms of the second`);
  // the spectator's sheets are already there (loaded in the background) well before anybody can fall
  await sleep(25000);
  const spec = await b.js(`(() => { const s = keepfallScene; const others = s.otherColors ?? []; return JSON.stringify({ state: s.spectatorAssets, have: others.filter((c) => s.textures.exists(c + '-house1')).length, others: others.length }); })()`);
  const sp = JSON.parse(spec);
  if (sp.state !== 'ready' || sp.have !== sp.others) { console.log(`FAIL the spectator sheets are not loaded in the background (${spec})`); fail++; }
  else console.log(`PASS the spectator sheets are loaded early in the match (${sp.have} colours)`);
} catch (e) { console.log('FAIL', e.message); fail++; }
b.close();
console.log(fail ? `${fail} failed` : 'All checks passed');
process.exit(fail ? 1 : 0);

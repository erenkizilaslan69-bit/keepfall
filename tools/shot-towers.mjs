// Pictures of the castle wall's corner towers, before/after a change to how they are drawn: our castle whole, a corner close up, and a rival's castle
// standing and fallen (a ruin, its towers with it). Needs the dev server and Vite.
//   node tools/shot-towers.mjs <prefix> [http://localhost:5176/]   → art/shots/towers/<prefix>-*.png (not in git: the pictures hold the Free Pack)
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const PREFIX = process.argv[2] ?? 'shot';
const URL = process.argv[3] ?? 'http://localhost:5176/';
const OUT = `art/shots/towers/${PREFIX}`;
mkdirSync('art/shots/towers', { recursive: true });
const b = await launch({ width: 1920, height: 1080 });
try {
  await b.goto(URL);
  await b.waitFor(`!!document.querySelector('#quick')`);
  await sleep(1500);
  await b.js(`document.querySelector('#quick').click()`);
  await b.waitFor(`!!window.keepfallScene?.layout && !!window.keepfallScene?.movers`, 60);
  await sleep(6000);
  await b.js(`document.querySelector('#kingdom-decree button')?.click(); document.querySelectorAll('.ui-root, #stage > :not(canvas)').forEach((e) => { e.style.display = 'none'; }); 1`);
  // the camera held on a point of a region (fractions of its box), at a zoom
  const look = (who, fx, fy, zoom) => b.js(`(async () => { const s = window.keepfallScene; const { toWorld } = await import('/src/scene/world.ts');
    const r = s.layout.regions.find((q) => ${who === 'me' ? 'q.seat === s.mySeat' : 'q.seat !== null && q.seat !== s.mySeat'});
    const p = toWorld({ x: r.origin.x + ${fx} * r.width, y: r.origin.y + ${fy} * r.height }); const cam = s.cameras.main;
    cancelAnimationFrame(window.__holdId ?? 0); const hold = () => { cam.setZoom(${zoom}); cam.centerOn(p.x, p.y); window.__holdId = requestAnimationFrame(hold); }; hold(); return r.seat; })()`);
  await look('me', 0.5, 0.5, 0.98); await sleep(1500);
  await b.shot(`${OUT}-castle.png`);
  await look('me', 0, 0, 2); await sleep(900);
  await b.shot(`${OUT}-corner-nw.png`);
  await look('me', 1, 1, 2); await sleep(900);
  await b.shot(`${OUT}-corner-se.png`);
  // a rival's castle, no fog: standing, then fallen
  const seat = await look('rival', 0.5, 0.5, 0.98);
  await b.js(`window.keepfallScene.fog?.setVisible(false); 1`);
  await sleep(1200);
  await b.shot(`${OUT}-rival-standing.png`);
  await b.js(`(() => { const s = window.keepfallScene; s.setRoom = () => {}; const c = s.otherCastles.get(${seat}); c.fallen = false; s.markFallen(${seat}, c, true); return 1; })()`);
  await sleep(6500);
  await b.shot(`${OUT}-rival-ruin.png`);
  console.log('ok', seat);
} finally { b.close(); }

// Battle check: are the battles drawn without faults? Every fighter fights while it may, faces whom it hits, hits from within reach, never hits the dead,
// fighters do not stand on top of each other, and the lord swings at the attackers, not with his back to them. A siege is fought at the gate in the
// wall ("kapı bölgesi": the line-up in front of that gate, nobody far from it), and no attacker (in the replay, or its marching column) is inside the
// yard of a castle that has not fallen before the battle is over.
//
//   1. Scenarios: battles simulated by the game's own simulator (`BattleSim kayit`: every unit type defending a gate, attacking a gate and on the road,
//      a three-sided siege, a castle that falls empty, one whose defenders lose, Kalkanlı 4 + Süvari 3 at home, horsemen in the back row) are replayed
//      in the real client, at our own castle (the lord and the courtyard defenders) or on a road.
//   2. Live: a quick match with three bots at ×N speed; every battle we see (our gate, and all of them once we fall and watch) is measured the same way.
//
// The lord counts as facing the wrong way when he does so in three samples running (≥ 450 ms: not the frame or two a new nearest foe takes).
// Needs the dev server (Keepfall__AllowSpeedControl=true) and Vite.   node tools/battle-check.mjs [out.md] [--live-seconds 150] [--shots prefix] [--only name,name]
//   URL=http://localhost:5176
// Prints a table per unit type; exit code 1 when anything is found.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = args.find((a) => a.endsWith('.md'));
const LIVE = Number(flag('--live-seconds', 150));
const SHOTS = flag('--shots', null);
const SPEED = Number(flag('--speed', 1)); // (the server takes 1, 5 or 20)
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
const IDLE_LIMIT = 6; // simulation seconds a fighter that may strike goes without a drawn blow
const REACH = 2.7; // tiles: a melee blow from further off is "out of reach" (the client's reach is 2.6, the lines meet 1.2 apart; further foes are run up to)
const OVERLAP = 0.2; // tiles: two living fighters closer than this stand on each other
const GATE_ZONE = 9; // tiles: every fighter of a siege that stands (not walking) is this close to the gate in the wall; its line-up's middle within 2.5
const IN_YARD = 0.15; // tiles: an attacker further than this inside the wall's line (in a yard's rectangle) is in the yard

// ---- the scenarios, from the simulator
const dir = mkdtempSync(join(tmpdir(), 'kf-battles-'));
const file = join(dir, 'battles.json');
const sim = spawnSync('dotnet', ['run', '--project', 'src/BattleSim', '-c', 'Release', '--', 'kayit', '--cikti', file], { encoding: 'utf8' });
if (sim.status !== 0) { console.error(sim.stdout, sim.stderr); process.exit(2); }
const ONLY = flag('--only', null); // a comma-separated list of scenario names (for pictures of a few)
const scenarios = JSON.parse(readFileSync(file, 'utf8')).filter((x) => !ONLY || ONLY.split(',').includes(x.name));
const balance = JSON.parse(readFileSync('config/balance.json', 'utf8').replace(/^﻿/, '').replace(/^\s*\/\/.*$/gm, ''));
const units = Object.fromEntries(balance.units.map((u) => [u.id, u]));
const approach = balance.combat.approachTime, activeRows = balance.combat.meleeActiveRows;

const b = await launch({ width: 1280, height: 720, init: "try{localStorage.setItem('keepfall_lang','tr');sessionStorage.setItem('keepfall.lowfps-offer','1')}catch(e){}" });
const errors = [];
const totals = {}; // unit → counters
const T = (u) => (totals[u] ??= { blows: 0, idle: 0, back: 0, reach: 0, dead: 0, missing: 0 });
const found = [];
let overlaps = 0, lordBack = 0, lordSamples = 0, overlapSamples = 0, offGate = 0, gateSamples = 0, inYard = 0, yardSamples = 0;

try {
  await b.goto(BASE + '/'); await b.waitFor(`!!document.querySelector('#play') && !document.getElementById('kf-splash')`, 60);
  await b.js(`document.querySelector('#play').click(); 1`); await b.waitFor(`document.querySelectorAll('#players li[data-color]').length >= 4`, 30); await sleep(800);
  // the long mode: its preparation (15 game minutes) outlasts the scenarios at ×SPEED, so our castle is not besieged for real while they play
  await b.js(`document.querySelector('.mode-btn[data-mode="long"]')?.click(); 1`); await sleep(1500);
  await b.js(`document.querySelector('#start').click(); 1`); await b.waitFor(`document.documentElement.classList.contains('in-game') && !!window.keepfallScene?.battles`, 90); await sleep(3000);
  await b.js(`document.querySelector('#kingdom-decree [data-close]')?.click(); 1`);
  await b.js(`keepfallNet.setSpeed(${SPEED}); 1`); await sleep(1500);

  // a sampler in the page: fighters on each other, the lord's facing (every 150 ms)
  await b.js(`(() => { const s = keepfallScene; window.__bc = { lordWrong: {}, pairs: {}, overlaps: new Set(), overlapSamples: 0, lordBack: 0, lordSamples: 0, offGate: 0, gateSamples: 0, inYard: 0, yardSamples: 0, notes: [] };
    const tile = (() => { const o = s.battles.tilePx?.() ?? 64; return o; })();
    window.__bcTimer = setInterval(() => { const st = window.__bc;
      const fs = (s.battles.debugFighters?.() ?? []).filter((f) => !f.dead && !f.tweening);
      for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) { const p = fs[i], q = fs[j];
        if (p.battle !== q.battle) continue; st.overlapSamples++;
        if (Math.hypot(p.x - q.x, p.y - q.y) < ${OVERLAP} * tile) { st.overlaps.add(p.battle + ':' + Math.round(p.x / 4) + ',' + Math.round(p.y / 4)); const k = [p.unit, q.unit].sort().join('+') + (p.side === q.side ? ' aynı taraf' : ' karşı taraf'); st.pairs[k] = (st.pairs[k] ?? 0) + 1; } }
      // the siege at the gate in the wall; no attacker in the yard of a castle that stands
      const walls = s.debugWalls?.() ?? [];
      const note = (m) => { if (st.notes.length < 30 && !st.notes.includes(m)) st.notes.push(m); };
      const yard = (w, p) => p.x > w.inside.left && p.x < w.inside.right && p.y > w.inside.top && p.y < w.inside.bottom && (p.x - w.gate.x) * w.gate.inward > ${IN_YARD} * tile;
      const settled = new Set(fs.map((f) => Math.round(f.x) + ',' + Math.round(f.y)));
      for (const g of s.battles.debugSieges?.() ?? []) {
        const w = walls.find((x) => x.seat === g.seat); st.gateSamples++;
        if (!w || !g.gate || Math.hypot(g.gate.x - w.gate.x, g.gate.y - w.gate.y) > 1) { st.offGate++; note('kuşatma surdaki kapıda değil (' + g.id + ')'); continue; }
        if (Math.hypot(g.centre.x - g.gate.x, g.centre.y - g.gate.y) > 2.5 * tile) { st.offGate++; note('kuşatmanın ortası kapıdan uzak (' + g.id + ')'); }
        const far = [...g.attackers, ...g.defenders].filter((p) => settled.has(Math.round(p.x) + ',' + Math.round(p.y)) && Math.hypot(p.x - g.gate.x, p.y - g.gate.y) > ${GATE_ZONE} * tile);
        if (far.length) { st.offGate++; note('kuşatmada kapıdan ${GATE_ZONE} karodan uzakta duran ' + far.length + ' asker (' + g.id + ')'); }
        if (!w.fallen) { st.yardSamples++; const n = g.attackers.filter((p) => yard(w, p)).length; if (n) { st.inYard++; note('saldıran savaş bitmeden avluda: ' + n + ' asker (' + g.id + ') ' + g.attackers.filter((p) => yard(w, p)).map((p) => Math.round(p.x) + ',' + Math.round(p.y)).join(' ') + ' kapı ' + Math.round(w.gate.x) + ',' + Math.round(w.gate.y)); } }
      }
      for (const a of s.movers.debugArmySoldiers?.() ?? []) for (const w of walls) {
        if (w.fallen || w.color === a.color) continue; st.yardSamples++;
        if (yard(w, a)) { st.inYard++; note('yürüyen ordu (' + a.key + ') ' + w.seat + '. kalenin avlusunda: asker ' + Math.round(a.x) + ',' + Math.round(a.y) + ' lider ' + Math.round(a.leader?.x) + ',' + Math.round(a.leader?.y) + ' yön ' + a.heading?.x?.toFixed(2) + ',' + a.heading?.y?.toFixed(2) + ' kapı ' + Math.round(w.gate.x) + ',' + Math.round(w.gate.y)); }
      }
      for (const lord of [s.lord, ...[...s.regions.values()].map((r) => r.lord)]) { const f = lord?.debugFacing?.(); if (!f?.fighting || !f.foe) continue;
        st.lordSamples++; const wrong = Math.abs(f.foe.x - f.x) > 12 && f.flipX !== (f.foe.x < f.x); const k = lord === s.lord ? 'own' : String(f.x); st.lordWrong[k] = wrong ? (st.lordWrong[k] ?? 0) + 1 : 0; if (st.lordWrong[k] === 3) st.lordBack++; } }, 150); return 1; })()`);

  const me = await b.js(`keepfallScene.mySeat`);
  const regions = await b.js(`JSON.stringify(keepfallScene.layout.regions)`).then(JSON.parse);
  const roads = await b.js(`JSON.stringify(keepfallScene.layout.roads)`).then(JSON.parse);
  const mine = regions.find((r) => r.seat === me), others = regions.filter((r) => r.seat !== null && r.seat !== me);
  const colorOf = (seat) => regions.find((r) => r.seat === seat)?.color ?? 'red';
  const centreOf = (r) => ({ x: r.origin.x + r.width / 2, y: r.origin.y + r.height / 2 });
  const unit = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };

  for (const sc of scenarios) {
    const siege = sc.kind === 'siege';
    // at our own gate (defender side 1 = us), or on a road between two castles
    let at, facing, seats;
    if (siege) { at = mine.gate; const c = centreOf(mine); facing = unit({ x: c.x - at.x, y: c.y - at.y }); seats = sc.sides.map((_, i) => i === 1 ? me : others[(i === 0 ? 0 : 1) % others.length].seat); }
    else { const road = roads.reduce((p, q) => (q.points.length > p.points.length ? q : p)); const k = Math.floor(road.points.length / 2);
      at = road.points[k]; facing = unit({ x: road.points[k + 1].x - road.points[k - 1].x, y: road.points[k + 1].y - road.points[k - 1].y }); seats = [me, others[0].seat]; }
    const sides = sc.sides.map((s, i) => ({ seat: seats[i], color: colorOf(seats[i]), name: 'S' + i, attacker: s.attacker, soldiers: s.soldiers }));
    const start = await b.js(`(async () => { const s = keepfallScene; if (!s?.cameras || s.state?.phase !== 'preparation') throw new Error('the match left the preparation before the scenarios were done'); const id = 'bc-' + ${JSON.stringify(sc.name)} + '-' + Date.now();
      const { now, speed } = s.gameNow(); const v = { id, kind: ${JSON.stringify(sc.kind)}, at: ${JSON.stringify(at)}, facing: ${JSON.stringify(facing)}, startedAt: now,
        playback: ${sc.playback}, tickSeconds: ${sc.tickSeconds}, ticks: ${sc.ticks}, fightSeconds: ${sc.fightSeconds}, sides: ${JSON.stringify(sides)},
        hits: ${JSON.stringify(sc.hits)}, deaths: ${JSON.stringify(sc.deaths)}, advances: ${JSON.stringify(sc.advances)}, heals: ${JSON.stringify(sc.heals)}, winner: ${JSON.stringify(sc.winner)} };
      const p = (await import('/src/scene/world.ts')).toWorld(s.battles.drawnAt?.(v) ?? v.at); s.cameras.main.centerOn(p.x, p.y);
      window.__bcRun = { id, speed, t0: performance.now() }; s.playBattle(v);
      return JSON.stringify(window.__bcRun); })()`).then(JSON.parse);
    // the picture in the thick of it (a little under half way), then to the end
    const wall = (sc.fightSeconds / start.speed) * 1000 + 1200;
    if (SHOTS) { await sleep(wall * 0.45); await b.shot(`art/shots/${SHOTS}-${sc.name}.png`); await sleep(wall * 0.55); } else await sleep(wall);
    const res = { ...start, strikes: await b.js(`JSON.stringify((keepfallScene.battles.strikes ?? []).filter((x) => x.battle === ${JSON.stringify(start.id)}))`).then(JSON.parse) };
    measure(sc, res);
  }

  // ---- live: bots fight for real
  if (LIVE > 0) {
    console.log('live speed', JSON.stringify(await b.js(`keepfallNet.setSpeed(20)`)));
    // the blows are collected as they come (the scene can change under us: a fallen player watches from the spectator's map)
    const t0 = Date.now(); const got = new Map();
    while (Date.now() - t0 < LIVE * 1000) {
      await sleep(4000);
      const part = await b.js(`JSON.stringify(window.keepfallScene?.battles?.strikes.filter((x) => !x.battle.startsWith('bc-')) ?? [])`).then(JSON.parse).catch(() => []);
      for (const x of part) got.set(x.battle + ':' + x.at + ':' + x.ai, x);
      if (await b.js(`!!document.querySelector('.screen.end:not(.hidden)')`).catch(() => false)) break;
    }
    const liveStrikes = [...got.values()];
    for (const x of liveStrikes) { const c = T(x.unit); c.blows++; checkBlow(x, 'canlı', c); }
    console.log(`live: ${liveStrikes.length} blows in ${new Set(liveStrikes.map((x) => x.battle)).size} battles`);
  }
  const st = await b.js(`JSON.stringify({ pairs: window.__bc.pairs, overlaps: window.__bc.overlaps.size, overlapSamples: window.__bc.overlapSamples, lordBack: window.__bc.lordBack, lordSamples: window.__bc.lordSamples,
    offGate: window.__bc.offGate, gateSamples: window.__bc.gateSamples, inYard: window.__bc.inYard, yardSamples: window.__bc.yardSamples, notes: window.__bc.notes, where: [...window.__bc.overlaps].slice(0, 12) })`).then(JSON.parse);
  console.log('overlap pairs', JSON.stringify(st.pairs), st.where.length ? 'at ' + st.where.join(' ') : ''); overlaps = st.overlaps; overlapSamples = st.overlapSamples; lordBack = st.lordBack; lordSamples = st.lordSamples;
  offGate = st.offGate; gateSamples = st.gateSamples; inYard = st.inYard; yardSamples = st.yardSamples; found.push(...st.notes);
  const ex = b.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description?.split('\n')[0]);
  errors.push(...ex);
} finally { b.close(); }

function checkBlow(x, where, c) {
  if (x.bx !== null && Math.abs(x.bx - x.ax) > 3 && x.faceLeft !== (x.bx < x.ax)) { c.back++; found.push(`${where}: ${x.unit} hedefine sırtı dönük vurdu`); }
  if (!x.ranged && x.dist !== null && x.dist > REACH) { c.reach++; found.push(`${where}: ${x.unit} ${x.dist.toFixed(2)} karo öteden vurdu${where === 'canlı' || SPEED > 1 ? ` (${x.battle} taraf ${x.side}, ${Math.round(x.ax)},${Math.round(x.ay)} → ${Math.round(x.bx)},${Math.round(x.by)}${x.moved ? ', koştu' : ''}; hedef ${x.bUnit} ${x.bWalking ? 'yürüyor' : 'duruyor'} önde=${x.bInFront} ön ${Math.round(x.bFront?.x)},${Math.round(x.bFront?.y)} arka ${Math.round(x.bBack?.x)},${Math.round(x.bBack?.y)})` : ''}`); }
  if (x.targetDead) { c.dead++; found.push(`${where}: ${x.unit} ölü hedefe vurdu`); }
}

function measure(sc, res) {
  const { strikes, speed } = res;
  const soldiers = sc.sides.flatMap((s, side) => s.soldiers.map((x) => ({ ...x, side })));
  const died = new Map(); for (let i = 0; i < sc.deaths.length; i += 2) died.set(sc.deaths[i + 1], sc.deaths[i]);
  const drawnBy = new Map(); for (const x of strikes) { (drawnBy.get(x.ai) ?? drawnBy.set(x.ai, []).get(x.ai)).push(x); const c = T(x.unit); c.blows++; checkBlow(x, sc.name, c); }
  // blows the record has that were not drawn (a drawn fighter's blow went missing)
  const recBy = new Map(); for (let i = 0; i < sc.hits.length; i += 3) recBy.set(sc.hits[i + 1], (recBy.get(sc.hits[i + 1]) ?? 0) + 1);
  const order = ['first', 'second', 'third', 'fourth'];
  const alive = (i, tick) => !died.has(i) || died.get(i) >= tick;
  const sideCount = sc.sides.length;
  soldiers.forEach((s, i) => {
    const u = units[s.unitId]; if (!u || !(u.damage > 0)) return;
    const drawn = drawnBy.get(i) ?? [];
    const rec = recBy.get(i) ?? 0;
    if (rec > 0 && drawn.length < rec * 0.9 && i < 40 * sideCount) { T(s.unitId).missing += rec - drawn.length; found.push(`${sc.name}: ${s.unitId} #${i} ${rec} vuruştan ${drawn.length}'i çizildi`); }
    // idle: the longest stretch (simulation seconds) the fighter may strike but no blow is drawn
    const simAt = (x) => ((x.at - res.t0) / 1000) * speed * sc.playback;
    const times = drawn.map(simAt).sort((p, q) => p - q);
    const dt = sc.tickSeconds, start = approach + u.attackInterval, end = (died.has(i) ? died.get(i) : sc.ticks) * dt;
    let last = start, worst = 0;
    for (let t = start; t < end; t += dt) {
      const tick = Math.round(t / dt);
      const rows = [...new Set(soldiers.filter((o, j) => o.side === s.side && alive(j, tick)).map((o) => o.row))].sort((p, q) => order.indexOf(p) - order.indexOf(q));
      const fighting = new Set(soldiers.filter((o, j) => alive(j, tick)).map((o) => o.side)).size > 1;
      const may = fighting && (u.range !== 'melee' || rows.slice(0, activeRows).includes(s.row));
      if (!may || times.some((x) => Math.abs(x - t) < dt * 1.5)) { last = t; continue; }
      worst = Math.max(worst, t - last);
    }
    if (worst > IDLE_LIMIT && i < 40 * sideCount) { T(s.unitId).idle++; found.push(`${sc.name}: ${s.unitId} #${i} ${worst.toFixed(1)} sn boşta`); }
  });
}

// ---- report
const rows = Object.entries(totals).sort();
const table = ['| Birim | Çizilen vuruş | Boşta (>' + IDLE_LIMIT + ' sn) | Sırtı dönük | Menzil dışı | Ölü hedefe | Çizilmeyen vuruş |', '|---|---|---|---|---|---|---|',
  ...rows.map(([u, c]) => `| ${u} | ${c.blows} | ${c.idle} | ${c.back} | ${c.reach} | ${c.dead} | ${c.missing} |`)].join('\n');
const extra = `\nÜst üste binen birim yerleri: ${overlaps} (${overlapSamples} çift örneği)\nKral sırtı dönük: ${lordBack} / ${lordSamples} örnek\nKuşatma kapı bölgesinde değil: ${offGate} / ${gateSamples} örnek\nSaldıran savaş bitmeden avluda: ${inYard} / ${yardSamples} örnek\nSayfa hataları: ${errors.length}`;
console.log(table + extra);
for (const f of [...new Set(found)].slice(0, 40)) console.log('  - ' + f);
for (const e of errors.slice(0, 10)) console.log('  ! ' + e);
if (OUT) writeFileSync(OUT, `# Savaş denetimi (tools/battle-check.mjs)\n\n${scenarios.length} senaryo${LIVE > 0 ? ' + canlı bot maçı' : ''}\n\n${table}\n${extra.replace(/\n/g, '\n\n')}\n\n${[...new Set(found)].slice(0, 60).map((f) => '- ' + f).join('\n')}\n`);
const bad = found.length + overlaps + lordBack + offGate + inYard + errors.length;
if (gateSamples === 0 && scenarios.some((x) => x.kind === 'siege')) { console.log('FAIL no siege was sampled'); process.exit(1); }
process.exit(bad ? 1 : 0);

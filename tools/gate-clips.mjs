// Short videos of sieges at our gate, before/after a change to how they are drawn: battles simulated by the game's own simulator (`BattleSim kayit`)
// are replayed at our own castle (as tools/battle-check.mjs does) and filmed with tools/clip.mjs: a gate defended, a castle that falls, a three-sided siege.
// Needs the dev server (Keepfall__AllowSpeedControl=true) and Vite.
//   GPU=1 node tools/gate-clips.mjs <prefix> [http://localhost:5176/] [--only defence,gate,three]
// Writes art/shots/gate/<prefix>-<name>.mp4 (not in git: Free Pack pictures).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const PREFIX = args[0];
const BASE = args.find((a) => a.startsWith('http')) ?? 'http://localhost:5176/';
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
if (!PREFIX) { console.log('usage: node tools/gate-clips.mjs <prefix> [url] [--only defence,gate,three]'); process.exit(2); }

const dir = mkdtempSync(join(tmpdir(), 'kf-gate-'));
const file = join(dir, 'battles.json');
const sim = spawnSync('dotnet', ['run', '--project', 'src/BattleSim', '-c', 'Release', '--', 'kayit', '--cikti', file], { encoding: 'utf8' });
if (sim.status !== 0) { console.error(sim.stdout, sim.stderr); process.exit(2); }
const all = JSON.parse(readFileSync(file, 'utf8'));

/** A setup for clip.mjs: the scenario played at our gate (we defend: side 1), the camera on where it is drawn. */
const replay = (sc) => `(async () => { const s = keepfallScene; const regions = s.layout.regions, me = s.mySeat;
  const mine = regions.find((r) => r.seat === me), others = regions.filter((r) => r.seat !== null && r.seat !== me);
  const seats = ${JSON.stringify(sc.sides.map((_, i) => i))}.map((i) => i === 1 ? me : others[(i === 0 ? 0 : 1) % others.length].seat);
  const colorOf = (seat) => regions.find((r) => r.seat === seat)?.color ?? 'red';
  const sides = ${JSON.stringify(sc.sides)}.map((x, i) => ({ seat: seats[i], color: colorOf(seats[i]), name: 'S' + i, attacker: x.attacker, soldiers: x.soldiers }));
  document.querySelectorAll('[data-close]').forEach((x) => x.click());
  await keepfallNet.setSpeed(1);
  const { now } = s.gameNow();
  const v = { id: 'clip-' + Date.now(), kind: 'siege', at: mine.gate, facing: { x: 0, y: -1 }, startedAt: now + 0.6, playback: ${sc.playback}, tickSeconds: ${sc.tickSeconds},
    ticks: ${sc.ticks}, fightSeconds: ${sc.fightSeconds}, sides, hits: ${JSON.stringify(sc.hits)}, deaths: ${JSON.stringify(sc.deaths)}, advances: ${JSON.stringify(sc.advances)},
    heals: ${JSON.stringify(sc.heals)}, winner: ${JSON.stringify(sc.winner)} };
  const { toWorld } = await import('/src/scene/world.ts');
  const p = toWorld(s.battles.drawnAt?.(v) ?? v.at), c = toWorld(mine.gate);
  s.cameras.main.setZoom(0.85).centerOn((p.x * 2 + c.x) / 3, (p.y * 2 + c.y) / 3);
  setTimeout(() => s.playBattle(v), 600);
  return 'playing ' + ${JSON.stringify(sc.name)}; })()`;

const want = [
  ['defence', all.find((x) => x.name === 'kapi-savunma-kilicli')],
  ['gate', all.find((x) => x.name === 'kale-dususu-yenilen') ?? all.find((x) => x.name.startsWith('kale-dususu'))],
  ['three', all.find((x) => x.name === 'uclu-kusatma')],
].filter(([name, sc]) => sc && (!ONLY || ONLY.includes(name)));
for (const [name, sc] of want) {
  const setup = join(dir, `${name}.js`);
  writeFileSync(setup, replay(sc));
  const seconds = Math.min(16, Math.ceil(sc.fightSeconds + 3));
  console.log(`${name}: ${sc.name}, ${seconds} s`);
  const r = spawnSync('node', ['tools/clip.mjs', `art/shots/gate/${PREFIX}-${name}.mp4`, setup, BASE], { stdio: 'inherit', env: { ...process.env, SECONDS: String(seconds), FPS: process.env.FPS ?? '10', WARMUP: '200' } });
  if (r.status !== 0) process.exitCode = 1;
}

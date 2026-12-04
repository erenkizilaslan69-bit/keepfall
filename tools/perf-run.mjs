// Performance run: plays one whole match (1 human + N bots) in headless Chrome and records frame times, JS heap, DOM nodes, Phaser object counts,
// SignalR traffic and where the frame goes (per-step timings from error-report.guarded). Needs the dev server and the Vite dev client
// (see docs/steam-oncesi-performans.md). Usage:
//   node tools/perf-run.mjs [label=run] [speed=5] [WxH=1280x720] [low=0|1] [bots=3] [maxRealSeconds=900] [client url]
// Output: art/shots/perf/<label>.json (not in git) and a summary on stdout. Software GL: absolute fps only means something next to another run.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [LABEL = 'run', SPEED = '5', SIZE = '1280x720', LOW = '0', BOTS = '3', MAXREAL = '900', URL = 'http://localhost:5174/'] = process.argv.slice(2);
const [W, H] = SIZE.split('x').map(Number);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 9333 + Math.floor(Math.random() * 500);
const dir = mkdtempSync(join(tmpdir(), 'kf-perf-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${W},${H}`, '--no-first-run',
  ...(process.env.GPU === '1' ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']), '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  '--enable-precise-memory-info', '--js-flags=--expose-gc', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* not up yet */ }
  await sleep(500);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const exceptions = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') exceptions.push((d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text).split('\n').slice(0, 2).join(' | '));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) return 'ERR ' + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
await send('Runtime.enable');
await send('Network.enable');
const byTarget = {}; // SignalR frames by hub method (from the DevTools network events: the payload is read in full here)
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method !== 'Network.webSocketFrameReceived') return; const text = d.params.response.payloadData ?? ''; for (const part of text.split(String.fromCharCode(30))) { const t = /"target":"(\w+)"/.exec(part)?.[1]; if (!t) continue; const e = (byTarget[t] ??= { n: 0, bytes: 0, max: 0 }); e.n++; e.bytes += part.length; e.max = Math.max(e.max, part.length); } });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// In-page sampler: every frame delta, long tasks, WebSocket traffic. Installed before the page's own scripts run.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const P = window.__perf = { by: {}, frames: [], long: [], slow: [], wsIn: 0, wsOut: 0, wsMsgs: 0, wsBig: 0 };
  let last = performance.now();
  // slow: [from, to] of every frame over 25 ms (PLAYPROF=1 finds what the CPU did in them)
  const loop = () => { const n = performance.now(); P.frames.push(n - last); if (n - last > 25) P.slow.push([last, n]); last = n; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push([Math.round(e.duration), Math.round(e.startTime)]); }).observe({ entryTypes: ['longtask'] }); } catch {}
  // Long animation frames (> 25 ms, Chrome's LoAF): what the frame was spent on: each script (function, file:line, how it was called), forced style/layout, rendering.
  P.loaf = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.duration <= 25) continue;
    P.loaf.push({ d: Math.round(e.duration), at: Math.round(e.startTime), block: Math.round(e.blockingDuration ?? 0), render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0),
      style: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0),
      scripts: (e.scripts ?? []).map((x) => ({ d: Math.round(x.duration), fn: x.sourceFunctionName || '', src: (x.sourceURL || '').split('/').slice(-2).join('/').split('?')[0] + ':' + (x.sourceCharPosition ?? -1),
        inv: x.invoker || '', type: x.invokerType || '', forced: Math.round(x.forcedStyleAndLayoutDuration ?? 0) })) }); } }).observe({ type: 'long-animation-frame', buffered: true }); } catch {}
  const NativeWS = window.WebSocket;
  window.WebSocket = function (...a) {
    const s = new NativeWS(...a);
    s.addEventListener('message', (m) => { const len = typeof m.data === 'string' ? m.data.length : (m.data.byteLength ?? m.data.size ?? 0); P.wsIn += len; P.wsMsgs++; if (len > 20000) P.wsBig++; P.kind = P.kind || (typeof m.data) + '/' + (m.data && m.data.constructor && m.data.constructor.name); const count = (text) => { if (!P.sample && text.length > 300) P.sample = text.slice(0, 200); for (const part of text.split(String.fromCharCode(30))) { const t = /"target":"(\w+)"/.exec(part.slice(0, 160) + part.slice(-200))?.[1]; if (t) { const e = (P.by[t] ??= { n: 0, bytes: 0, max: 0 }); e.n++; e.bytes += part.length; e.max = Math.max(e.max, part.length); } } }; if (typeof m.data === 'string') count(m.data); else if (m.data instanceof ArrayBuffer) count(new TextDecoder().decode(m.data)); else if (m.data.text) m.data.text().then(count); });
    const send = s.send.bind(s); s.send = (d) => { P.wsOut += typeof d === 'string' ? d.length : (d.byteLength ?? 0); send(d); };
    return s;
  };
  window.WebSocket.prototype = NativeWS.prototype; Object.assign(window.WebSocket, NativeWS);
  window.__kfProf = {};
})()` });

const q = LOW === '1' ? '?nodebug=1&low=1' : '?nodebug=1';
await send('Page.navigate', { url: URL });
await sleep(3500);
await run(`localStorage.clear(); localStorage.setItem('keepfall_tutorial_seen', 'true'); localStorage.setItem('keepfall_lang', 'tr'); ${LOW === '1' ? "localStorage.setItem('keepfall_low','1');" : ''} 1`);
await send('Page.navigate', { url: URL + q });
await sleep(3500);
if (process.env.CPUPROF === '1') { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 500 }); await send('Profiler.start'); }
const t0 = Date.now();
await run(`(async () => { const n = window.keepfallNet; await n.createRoom('Perf'); const lv = ['medium', 'hard', 'medium', 'easy']; for (let i = 0; i < ${BOTS}; i++) await n.addBot(lv[i]); await n.setReady(true); await n.startMatch(); return 1; })()`);
await run(`(async () => { for (let i = 0; i < 200; i++) { if (window.keepfallScene?.ready) return 1; await new Promise(r => setTimeout(r, 300)); } return 0; })()`);
const loadMs = Date.now() - t0;
if (process.env.CPUPROF === '1') { // where the lobby -> map transition spends its time (self time per function, ms)
  const { result } = await send('Profiler.stop'); const prof = result.profile; const self = new Map();
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  prof.samples.forEach((sid, i) => { const n = byId.get(sid); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + (prof.timeDeltas[i] ?? 0) / 1000); });
  console.log('CPU self time during start (ms):'); console.table([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => ({ fn: k, ms: Math.round(v) })));
}
await run(`window.keepfallNet.setSpeed(${SPEED}); 1`);
// PLAYPROF=1: a CPU profile of the whole match; at the end, the self time of each function inside the slow frames (> 25 ms)
let profAt = 0;
if (process.env.PLAYPROF === '1') { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 1000 }); await send('Profiler.start'); profAt = await run('performance.now()'); }
const slowFrames = [];

const quant = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
// 1% low: the frame rate of the slowest 1% of frames (1000 / the mean of their times); over25: frames longer than 25 ms (under 40 fps)
const low1 = (s) => { const k = Math.max(1, Math.floor(s.length / 100)); const worst = s.slice(-k); return worst.length ? +(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)).toFixed(1) : 0; };
const stat = (frames) => { const s = [...frames].sort((a, b) => a - b); return { n: s.length, p50: +quant(s, .5).toFixed(1), p95: +quant(s, .95).toFixed(1), p99: +quant(s, .99).toFixed(1), max: Math.round(s.at(-1) ?? 0), over25: s.filter((x) => x > 25).length, over50: s.filter((x) => x > 50).length, over100: s.filter((x) => x > 100).length, low1fps: low1(s), avgFps: s.length ? +(1000 / (s.reduce((a, b) => a + b, 0) / s.length)).toFixed(1) : 0 }; };

const phases = { preparation: [], war: [] }, samples = [], loafs = [];
let dbg = '', lastBy = '{}', lastProf = '{}', ended = false, tick = 0, prevWs = { in: 0, msgs: 0 };
const start = Date.now();
while (!ended && Date.now() - start < Number(MAXREAL) * 1000) {
  const out = await run(`(async () => {
    const s = window.keepfallScene, n = window.keepfallNet, P = window.__perf; const c = s?.state;
    const frames = P.frames.splice(0), long = P.long.splice(0), loaf = P.loaf.splice(0), slow = P.slow.splice(0); ${process.env.GC === '1' ? 'if (window.gc) window.gc();' : ''}
    const o = { frames, long, loaf, slow, wsIn: P.wsIn, wsMsgs: P.wsMsgs, wsBig: P.wsBig, wsOut: P.wsOut, dom: document.getElementsByTagName('*').length,
      prof: JSON.stringify(window.__kfProf), by: JSON.stringify(P.by), dbg: P.kind + ' ' + P.sample, heap: performance.memory ? performance.memory.usedJSHeapSize : 0, ended: !!document.querySelector('.screen.end') };
    if (s) {
      o.hasScene = true; o.children = s.children.length; o.tweens = s.tweens.getTweens().length; o.textures = s.sys.game.textures.getTextureKeys().length; o.anims = s.anims.anims.size;
      o.timers = s.time._active?.length ?? 0; o.listeners = s.events.eventNames().length;
    }
    if (c) {
      o.phase = c.phase; o.t = Math.round(c.elapsedSeconds); o.elim = c.eliminated; o.armies = c.war?.armies?.length ?? 0;
      o.soldiers = c.units.reduce((a, u) => a + u.soldiers, 0);
      if (c.phase === 'ended') o.ended = true;
      if (!c.eliminated && c.phase !== 'ended') {
        const unit = (id) => c.units.find((x) => x.id === id); const idle = c.jobs.find((j) => j.job === 'idle')?.count ?? 0;
        if (!window.__init) { window.__init = 1; for (const j of ['blacksmith', 'miner', 'lumberjack', 'farmer']) await n.moveWorkers('idle', j, j === 'farmer' ? 3 : 2); }
        for (const id of ['kilicli', 'okcu', 'mizrakci', 'kalkanli']) { const u = unit(id); if (u && c.queue.length < 3 && c.resources.iron >= u.iron && c.resources.wood >= u.wood) { await n.queueWeapon(id, 1); break; } }
        for (const id of ['kilicli', 'okcu', 'mizrakci', 'kalkanli']) { const u = unit(id); if (u && u.weapons > 0 && c.elapsedSeconds > 100) { await n.armWorkers(id, Math.min(u.weapons, idle > 0 ? idle : 2), idle > 0 ? 'idle' : 'lumberjack'); } }
        if (c.phase === 'war') {
          const home = Object.fromEntries(c.units.filter((u) => u.soldiers > 0).map((u) => [u.id, u.soldiers])); const total = Object.values(home).reduce((a, b) => a + b, 0);
          const seats = s.layout.regions.map((r) => r.seat).filter((x) => x && x !== n.seat);
          if (total >= 6 && c.war.armies.length < 3 && Math.random() < 0.5) await n.sendArmy(seats[Math.floor(Math.random() * seats.length)], home, {}, null, 'attack');
        }
      }
    }
    return JSON.stringify(o); })()`);
  let o; try { o = JSON.parse(out); } catch { console.log('bad sample', String(out).slice(0, 200)); await sleep(2000); continue; }
  if (!o.hasScene) { if (samples.length) { ended = true; break; } await sleep(1000); continue; }
  lastProf = o.prof; lastBy = o.by; dbg = o.dbg;
  const ph = o.phase === 'war' ? 'war' : 'preparation';
  phases[ph].push(...o.frames);
  for (const l of o.loaf ?? []) loafs.push({ ...l, phase: o.phase, t: o.t });
  for (const f of o.slow ?? []) slowFrames.push([...f, o.t, o.phase]);
  const wsDelta = { bytes: o.wsIn - prevWs.in, msgs: o.wsMsgs - prevWs.msgs }; prevWs = { in: o.wsIn, msgs: o.wsMsgs };
  samples.push({ real: Math.round((Date.now() - start) / 1000), phase: o.phase, t: o.t, heapMB: +(o.heap / 1048576).toFixed(1), dom: o.dom, children: o.children, tweens: o.tweens, textures: o.textures, anims: o.anims,
    armies: o.armies, soldiers: o.soldiers, frame: stat(o.frames), longTasks: o.long.length, longMax: Math.max(0, ...o.long.map((l) => l[0])), longList: o.long.filter((l) => l[0] >= 100).map((l) => `${l[0]}ms@${Math.round(l[1] / 1000)}s`), ws: wsDelta });
  ended = o.ended;
  if (++tick % 6 === 0) console.log(`[${LABEL}] real ${samples.at(-1).real}s ${o.phase} t=${o.t} heap ${samples.at(-1).heapMB}MB dom ${o.dom} children ${o.children} fps p50 ${samples.at(-1).frame.p50}ms p95 ${samples.at(-1).frame.p95}ms`);
  // INTERACT=1: like a player at the map: drags the view about with the mouse (real input events), zooms with the wheel now and then and
  // opens and shuts a window (otherwise the idle map is all that is measured)
  if (process.env.INTERACT === '1' && o.phase !== 'ended') {
    const cx = W / 2, cy = H / 2, ang = Math.random() * Math.PI * 2, len = 150 + Math.random() * 350;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
    for (let k = 1; k <= 24; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + Math.cos(ang) * len * k / 24, y: cy + Math.sin(ang) * len * k / 24, button: 'left', buttons: 1 }); await sleep(16); }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + Math.cos(ang) * len, y: cy + Math.sin(ang) * len, button: 'left', clickCount: 1 });
    if (tick % 4 === 0) for (let k = 0; k < 4; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: tick % 8 === 0 ? 120 : -120 }); await sleep(60); }
    if (tick % 6 === 0) await run(`(() => { const u = window.keepfallUi; if (!u) return 0; if (u.windows?.isOpen) u.windows.close(); else u.open({ kind: 'castle' }); return 1; })()`);
  }
  await sleep(process.env.INTERACT === '1' ? 600 : 1800);
}
// PLAYPROF: CPU samples that fall inside a slow frame, by function (self time) and by the game's own function that led there (first src/ frame up the stack)
let slowProf = null;
if (process.env.PLAYPROF === '1') {
  const { result: pr } = await send('Profiler.stop'); const prof = pr.profile;
  const byId = new Map(prof.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of prof.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
  const ours = (id) => { for (let n = byId.get(id); n; n = byId.get(parent.get(n.id))) if (/\/src\//.test(n.callFrame.url)) return name(n); return '(no game frame)'; };
  const slow = slowFrames.slice().sort((x, y) => x[0] - y[0]); let k = 0, ts = prof.startTime;
  const self = new Map(), game = new Map(), per = new Map();
  prof.samples.forEach((sid, i) => {
    ts += prof.timeDeltas[i] ?? 0; const at = (ts - prof.startTime) / 1000 + profAt;
    while (k < slow.length && slow[k][1] < at) k++;
    if (k >= slow.length || at < slow[k][0]) return;
    const n = byId.get(sid); if (n.callFrame.functionName === '(idle)') return;
    const ms = 1; // 1 ms sampling interval
    const a = name(n), g = ours(sid);
    self.set(a, (self.get(a) ?? 0) + ms); game.set(g, (game.get(g) ?? 0) + ms);
    const f = per.get(k) ?? new Map(); f.set(g, (f.get(g) ?? 0) + ms); per.set(k, f);
  });
  const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([fn, ms]) => ({ fn, ms }));
  slowProf = { frames: slow.length, self: top(self, 25), game: top(game, 25),
    worst: slow.map((f, i) => ({ ms: Math.round(f[1] - f[0]), t: f[2], phase: f[3], top: top(per.get(i) ?? new Map(), 3).map((x) => `${x.ms} ${x.fn}`).join(' | ') })).sort((x, y) => y.ms - x.ms).slice(0, 40) };
  console.log('slow frames (>25 ms):', slow.length, '- CPU self time inside them:'); console.table(slowProf.self);
  console.log('by game function up the stack:'); console.table(slowProf.game);
  console.log('worst frames:'); console.table(slowProf.worst);
}
const prof = JSON.parse(lastProf || '{}');
const profRows = Object.entries(prof).map(([k, v]) => ({ step: k, totalMs: Math.round(v.ms), n: v.n, avgMs: +(v.ms / Math.max(1, v.n)).toFixed(3), maxMs: +v.max.toFixed(1) })).sort((a, b) => b.totalMs - a.totalMs).slice(0, 14);
const heap = samples.map((s) => s.heapMB);
const total = samples.at(-1);
const result = {
  label: LABEL, speed: SPEED, size: SIZE, low: LOW, bots: BOTS, loadMs, endedNaturally: ended, realSeconds: samples.at(-1)?.real,
  prep: stat(phases.preparation), war: stat(phases.war), all: stat([...phases.preparation, ...phases.war]),
  heapMB: { first: heap[2], max: Math.max(...heap), last: heap.at(-1) }, domMax: Math.max(...samples.map((s) => s.dom)), childrenMax: Math.max(...samples.map((s) => s.children ?? 0)),
  tweensMax: Math.max(...samples.map((s) => s.tweens ?? 0)), texturesLast: total?.textures, longTasks: samples.reduce((a, s) => a + s.longTasks, 0), longMax: Math.max(...samples.map((s) => s.longMax)),
  slowProf, wsMB: +((prevWs.in) / 1048576).toFixed(2), wsMsgs: prevWs.msgs, profile: profRows, exceptions: [...new Set(exceptions)].slice(0, 10), messages: Object.entries(byTarget).map(([k, v]) => ({ target: k, n: v.n, avgBytes: Math.round(v.bytes / v.n), maxBytes: v.max, totalKB: Math.round(v.bytes / 1024) })), samples,
};
mkdirSync(join(root, 'art', 'shots', 'perf'), { recursive: true });
writeFileSync(join(root, 'art', 'shots', 'perf', `${LABEL}.json`), JSON.stringify(result, null, 1));
// what the long frames were spent on: script time by function (file:position, invoker), forced layout, rendering
const bySrc = new Map(); let styleMs = 0, renderMs = 0, scriptMs = 0;
for (const l of loafs) { styleMs += l.style; renderMs += l.render; for (const x of l.scripts) { scriptMs += x.d; const k = `${x.fn || '(anon)'} ${x.src} [${x.type}${x.inv ? ' ' + x.inv.slice(0, 40) : ''}]`; const e = bySrc.get(k) ?? { ms: 0, n: 0, max: 0, forced: 0 }; e.ms += x.d; e.n++; e.max = Math.max(e.max, x.d); e.forced += x.forced; bySrc.set(k, e); } }
result.loaf = { frames: loafs.length, scriptMs: Math.round(scriptMs), styleLayoutMs: Math.round(styleMs), renderMs: Math.round(renderMs),
  top: [...bySrc].sort((a, b) => b[1].ms - a[1].ms).slice(0, 20).map(([k, v]) => ({ where: k, ms: v.ms, n: v.n, max: v.max, forced: v.forced })), list: loafs.slice(0, 400) };
writeFileSync(join(root, 'art', 'shots', 'perf', `${LABEL}.json`), JSON.stringify(result, null, 1));
const { samples: _s, profile, messages, loaf: _l, ...brief } = result;
console.log('long frames > 25 ms:', loafs.length, 'script', Math.round(scriptMs), 'ms, style/layout', Math.round(styleMs), 'ms, render', Math.round(renderMs), 'ms');
console.table(result.loaf.top);
console.log(JSON.stringify(brief, null, 1));
console.table(profile);
console.table(messages);
console.log('long tasks >=100ms:', samples.flatMap((s) => s.longList.map((l) => `${l}(${s.phase} t${s.t})`)).join(' '));
console.log('GL:', await run(`(() => { const c = document.createElement('canvas').getContext('webgl'); const e = c?.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`));
ws.close(); chrome.kill(); process.exit(0);

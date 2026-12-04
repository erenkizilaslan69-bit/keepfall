// A window open over the map must not make every frame measure the page: while the camera moves, the map's per-frame callback (signs + window placement)
// may read the layout (offsetHeight, getBoundingClientRect, scrollHeight...) only now and then, not on each frame. A read after the signs were moved forces the
// browser to lay out the whole interface again: on a fast PC that was the drop from ~200 to ~40 FPS while a window was open and the view was dragged.
// Usage: node tools/window-frame-check.mjs [http://localhost:5176] [WxH=1920x1080]
import { launch, sleep } from './cdp.mjs';
const URL = (process.argv[2] ?? 'http://localhost:5176').replace(/\/$/, '');
const [W, H] = (process.argv[3] ?? '1920x1080').split('x').map(Number);
const b = await launch({ width: W, height: H, init: `try{localStorage.setItem('keepfall_lang','tr');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12')}catch(e){}` });
let fail = 0;
try {
  await b.goto(`${URL}/?nodebug=1`);
  await b.waitFor("window.keepfallNet?.hub?.state === 'Connected'", 30);
  await b.js(`(async () => { const n = window.keepfallNet; await n.createRoom('W'); await n.addBot('easy'); await n.setReady(true); await n.startMatch(); return 1; })()`);
  if (!await b.waitFor('!!window.keepfallScene?.ready', 90)) throw new Error('the map did not open');
  await sleep(4000);
  await b.js(`document.querySelectorAll('[data-close]').forEach((x) => { if (!x.closest('.win')) x.click(); }); 1`);
  // Over N frames the camera slides a little each frame (as when the view is dragged); the layout reads made inside the map's frame callback are counted.
  const measure = (label, open) => b.js(`(async () => {
    const s = window.keepfallScene, ui = window.keepfallUi;
    if (${open}) { if (!ui.windows.isOpen) ui.open({ kind: 'castle' }); } else ui.windows.close();
    await new Promise((r) => setTimeout(r, 600));
    let reads = 0, inFrame = false, readFrames = 0;
    const P = HTMLElement.prototype, E = Element.prototype, saved = [];
    const hook = (proto, name, getter) => { const d = Object.getOwnPropertyDescriptor(proto, name); if (!d) return; saved.push([proto, name, d]);
      Object.defineProperty(proto, name, getter ? { ...d, get() { if (inFrame) reads++; return d.get.call(this); } } : { ...d, value(...a) { if (inFrame) reads++; return d.value.apply(this, a); } }); };
    for (const n of ['offsetHeight', 'offsetWidth', 'offsetParent', 'offsetTop', 'offsetLeft']) hook(P, n, true);
    for (const n of ['scrollHeight', 'clientHeight', 'clientWidth', 'scrollTop', 'clientTop', 'clientLeft']) hook(E, n, true);
    hook(E, 'getBoundingClientRect', false);
    const orig = s.onFrame; const times = [];
    s.onFrame = () => { const t = performance.now(), r0 = reads; inFrame = true; try { orig?.(); } finally { inFrame = false; times.push(performance.now() - t); if (reads > r0) readFrames++; } };
    const cam = s.cameras.main, x0 = cam.scrollX; let frames = 0; const t0 = performance.now();
    await new Promise((res) => { const step = () => { cam.scrollX = x0 + Math.sin(frames / 20) * 120; if (++frames >= 240) res(); else requestAnimationFrame(step); }; requestAnimationFrame(step); });
    const secs = (performance.now() - t0) / 1000; s.onFrame = orig; for (const [proto, name, d] of saved) Object.defineProperty(proto, name, d);
    times.sort((a, b) => a - b);
    return { label: '${label}', frames: times.length, readsPerFrame: +(reads / Math.max(1, times.length)).toFixed(2), readFrames, secs: +secs.toFixed(1), fps: Math.round(times.length / secs), avgMs: +(times.reduce((a, b) => a + b, 0) / Math.max(1, times.length)).toFixed(3), p95Ms: +(times[Math.floor(times.length * 0.95)] ?? 0).toFixed(3), open: ui.windows.isOpen };
  })()`);
  const closed = await measure('window closed', false);
  const opened = await measure('castle window open', true);
  console.table([closed, opened]);
  if (!opened.open) { console.log('FAIL the window did not open'); fail++; }
  // a fallback re-measure now and then is fine (one frame in every half second); a measure on every frame is not
  const allowed = Math.ceil(opened.secs / 0.5) + 2;
  if (opened.readFrames > allowed) { console.log(`FAIL ${opened.readFrames} of ${opened.frames} frames read the layout in ${opened.secs} s with a window open (at most ${allowed}: the page is laid out again on every frame)`); fail++; }
  else console.log(`PASS ${opened.readFrames} of ${opened.frames} frames read the layout in ${opened.secs} s with a window open (at most ${allowed})`);
  // the window still follows its target: after the camera moved it has moved too, to where a full measure puts it (checked after the half-second re-measure:
  // something that appeared meanwhile, a report tag, is avoided from then on)
  const follow = await b.js(`(async () => { const s = window.keepfallScene, ui = window.keepfallUi; const el = ui.windows.element; if (!el) return 'no window';
    const cam = s.cameras.main, wait = () => new Promise((r) => setTimeout(r, 300));
    const a = s.anchorOf({ kind: 'castle' }); cam.scrollX += (a.x - innerWidth * 0.25) / cam.zoom; cam.scrollY += (a.y - innerHeight * 0.55) / cam.zoom; await wait();
    const x1 = el.getBoundingClientRect().left; cam.scrollX -= 100 / cam.zoom; await wait(); await wait(); await wait(); const x2 = el.getBoundingClientRect().left;
    const m0 = JSON.stringify(ui.windows.m); ui.windows.reposition(true); const x3 = el.getBoundingClientRect().left; return JSON.stringify({ moved: Math.round(x2 - x1), off: Math.round(x3 - x2), m0, m1: JSON.stringify(ui.windows.m) }); })()`);
  const f = JSON.parse(follow.startsWith('{') ? follow : '{}');
  if (!(Math.abs(f.moved) >= 50 && Math.abs(f.off) <= 1)) { console.log(`FAIL the window does not follow the map (${follow})`); fail++; }
  else console.log(`PASS the window follows the map (moved ${f.moved} px, ${f.off} px from a full measure)`);
} catch (e) { console.log('FAIL', e.message); fail++; }
b.close();
console.log(fail ? `${fail} failed` : 'All checks passed');
process.exit(fail ? 1 : 0);

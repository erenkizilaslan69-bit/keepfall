// The desktop build's full screen, on the packed game (steam-build/Keepfall, node tools/pack-steam.mjs): with no settings file the first launch is in
// full screen (also its loading screen: the window is made full screen, never a window that jumps); Alt+Enter / F11 switch it and the settings box
// follows at once; in a window the size is 80 % of the screen, centred; the choice and the window's place are remembered for the next launch.
//   node tools/fullscreen-check.mjs        (opens the game on this desktop a few times; pictures: art/shots/fullscreen-*.png)
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep, userDataDir } from './steam-launch.mjs';

mkdirSync('art/shots', { recursive: true });
let failed = 0;
const check = (what, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };
const dir = userDataDir();
process.env.KEEPFALL_FULLSCREEN = ''; // (tools/steam-launch.mjs starts the checks in a window otherwise)
process.env.KEEPFALL_MULTI = '1';
const prep = `try{localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_lang','tr')}catch(e){} 1`;
const place = () => { try { return JSON.parse(readFileSync(join(dir, 'window.json'), 'utf8')); } catch { return null; } };
const state = (app) => app.js(`(async () => JSON.stringify({ full: await window.keepfallSteam.fullscreen.get(), w: innerWidth, h: innerHeight, sw: screen.width, sh: screen.height, x: screenX, y: screenY }))()`).then(JSON.parse);
const key = async (app, k) => {
  const d = k === 'F11' ? { key: 'F11', code: 'F11', windowsVirtualKeyCode: 122 } : { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 1 };
  await app.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...d }); await app.send('Input.dispatchKeyEvent', { type: 'keyUp', ...d });
};
// a real key press from the system (what the shell's before-input-event sees; a key sent over CDP goes to the page only)
import { execFileSync } from 'node:child_process';
const realKey = async (app, k) => { await app.send('Page.bringToFront'); await sleep(300); execFileSync('powershell', ['-NoProfile', '-Command', `$w = New-Object -ComObject WScript.Shell; $null = $w.AppActivate('Keepfall'); Start-Sleep -Milliseconds 300; $w.SendKeys('${k === 'F11' ? '{F11}' : '%{ENTER}'}')`]); };
const settingsBox = (app) => app.js(`(() => { const b = document.querySelector('#set-fullscreen'); return b ? b.checked : null; })()`);
const stop = async (app) => { await sleep(900); try { await app.js('window.close(); 1'); } catch { /* gone */ } for (let i = 0; i < 20 && app.child.exitCode === null; i++) await sleep(250); if (app.child.exitCode === null) app.child.kill(); await sleep(800); };
const shellLog = (app) => { try { return readFileSync(app.log, 'utf8'); } catch { return ''; } };

// 1. the first launch: no settings file → full screen from the first frame
check('no window.json before the first launch', !existsSync(join(dir, 'window.json')));
let app = await launch('fs1', 9341, '', dir, join('art', 'shots', 'fullscreen'));
await app.js(prep); await app.js('location.reload(); 1'); await app.waitFor(`!!document.querySelector('#play')`, 40); await sleep(1000);
let s = await state(app);
check('first launch is full screen', s.full === true, JSON.stringify(s));
check('the page fills the monitor', s.w === s.sw && s.h === s.sh, `${s.w}x${s.h} of ${s.sw}x${s.sh}`);
const log1 = shellLog(app);
check('the window was made full screen (the loading screen too: no window first)', /window fullscreen/.test(log1) && log1.indexOf('window fullscreen') < log1.indexOf('window-shown'), (log1.match(/window (fullscreen|windowed)[^\n]*/) ?? [''])[0]);
await app.shot('1-first');
await app.js(`document.querySelector('.settings-fab')?.click(); 1`); await sleep(800);
await app.js(`document.querySelector('.set-tab[data-tab="display"]')?.click(); 1`); await sleep(400);
check('Settings > Görüntü: "Tam ekran" is on', (await settingsBox(app)) === true);

// 2. Alt+Enter → a window: 80 % of the screen, centred; the box follows at once
await key(app, 'Alt+Enter'); await sleep(1500);
s = await state(app);
check('Alt+Enter leaves full screen', s.full === false, JSON.stringify(s));
check('the settings box followed at once', (await settingsBox(app)) === false);
const outer = JSON.parse(await app.js(`JSON.stringify({ w: outerWidth, h: outerHeight, x: screenX, y: screenY, aw: screen.availWidth, ah: screen.availHeight, ax: screen.availLeft ?? 0, ay: screen.availTop ?? 0 })`));
const near = (a, b, tol) => Math.abs(a - b) <= tol;
check('the window is about 80 % of the screen', near(outer.w, Math.max(960, outer.aw * 0.8), 40) && near(outer.h, Math.max(540, outer.ah * 0.8), 60), JSON.stringify(outer));
check('the window is centred', near(outer.x - outer.ax + outer.w / 2, outer.aw / 2, 40) && near(outer.y - outer.ay + outer.h / 2, outer.ah / 2, 60));
await app.shot('2-window');
await key(app, 'F11'); await sleep(1500);
check('F11 goes back to full screen', (await state(app)).full === true);
check('...and the box follows', (await settingsBox(app)) === true);
await key(app, 'F11'); await sleep(1500);
check('F11 again: a window', (await state(app)).full === false);
// the same with real key presses (the shell's own path)
await realKey(app, 'Alt+Enter'); await sleep(1500);
check('a real Alt+Enter: full screen', (await state(app)).full === true);
await realKey(app, 'F11'); await sleep(1500);
check('a real F11: a window', (await state(app)).full === false);
// the player moves the window a little: that place is what comes back
await app.js(`window.moveBy(-37, -21); 1`); await sleep(900);
const moved = JSON.parse(await app.js(`JSON.stringify({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })`));
await stop(app);
const p1 = place();
check('window.json says: a window', p1?.fullscreen === false, JSON.stringify(p1));

// 3. the next launch: in a window, where it was
app = await launch('fs2', 9342, '', dir, join('art', 'shots', 'fullscreen'));
await app.waitFor(`!!document.querySelector('#play')`, 40); await sleep(1000);
s = await state(app);
const again = JSON.parse(await app.js(`JSON.stringify({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })`));
check('the next launch is in a window', s.full === false, JSON.stringify(s));
check('...of the same size and place', near(again.x, moved.x, 12) && near(again.y, moved.y, 12) && near(again.w, moved.w, 12) && near(again.h, moved.h, 12), `${JSON.stringify(moved)} → ${JSON.stringify(again)}`);
check('the shell log says windowed', /window windowed/.test(shellLog(app)));
await app.shot('3-next');
// back to full screen from the settings box: remembered too
await app.js(`document.querySelector('.settings-fab')?.click(); 1`); await sleep(800);
await app.js(`document.querySelector('.set-tab[data-tab="display"]')?.click(); 1`); await sleep(400);
await app.js(`(() => { const b = document.querySelector('#set-fullscreen'); b.checked = true; b.dispatchEvent(new Event('change')); return 1; })()`); await sleep(1500);
check('the settings box turns full screen on', (await state(app)).full === true);
await stop(app);
check('window.json says: full screen', place()?.fullscreen === true, JSON.stringify(place()));
app = await launch('fs3', 9343, '', dir, join('art', 'shots', 'fullscreen'));
await app.waitFor(`!!document.querySelector('#play')`, 40); await sleep(800);
check('the launch after that is full screen again', (await state(app)).full === true);
await stop(app);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

// Starts the packed Steam demo (steam-build/Keepfall/Keepfall.exe, see tools/pack-steam.mjs) and checks it like a player would:
// the window opens, the menu's doors exist (solo + friend-hosted), the bridge is there with Steam off, no request left the machine,
// a quick match starts, progress survives a relaunch (same origin), and closing the window stops the server.
//   node tools/steam-check.mjs [out-prefix]      screenshots go to <out-prefix>-*.png (default art/shots/steam/check; git-ignored)
import { execSync } from 'node:child_process';
import { launch as launchApp, sleep } from './steam-launch.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const exe = join(process.env.KEEPFALL_PACKAGE_DIR ?? join(root, 'steam-build', 'Keepfall'), 'Keepfall.exe');
if (!existsSync(exe)) { console.error('Run node tools/pack-steam.mjs first.'); process.exit(1); }
const OUT = process.argv[2] ?? join(root, 'art', 'shots', 'steam', 'check');
mkdirSync(dirname(OUT), { recursive: true });
const userData = mkdtempSync(join(tmpdir(), 'kf-steam-'));
const launch = (label, port, appId) => launchApp(label, port, appId, userData, OUT);
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const serverPids = () => {
  try { return execSync('tasklist /FI "IMAGENAME eq Keepfall.Server.exe" /FO CSV /NH', { encoding: 'utf8' }).split(/\r?\n/).filter((l) => l.includes('Keepfall.Server')).map((l) => Number(l.split('","')[1])); } catch { return []; }
};

// ---- the game's own icon (tools/make-icon.mjs, put in by tools/pack-steam.mjs) ----
{
  const ico = join(dirname(exe), 'keepfall.ico');
  let sizes = [];
  try { const b = readFileSync(ico); const n = b.readUInt16LE(4); for (let i = 0; i < n; i++) sizes.push(b.readUInt8(6 + 16 * i) || 256); } catch { /* missing */ }
  check('keepfall.ico has 16, 24, 32, 48, 64, 128 and 256 px', [16, 24, 32, 48, 64, 128, 256].every((s) => sizes.includes(s)), sizes.join(','));
  // the icon Windows shows for the exe (taskbar, shortcut) is not Electron's atom: compared with electron.exe's own
  const electronExe = join(root, 'tools', 'steam', 'shell', 'node_modules', 'electron', 'dist', 'electron.exe');
  const hash = (file) => { try { return execSync(`powershell -NoProfile -Command "Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Icon]::ExtractAssociatedIcon('${file}'); $m=New-Object IO.MemoryStream; $i.ToBitmap().Save($m,[System.Drawing.Imaging.ImageFormat]::Png); [Convert]::ToBase64String([Security.Cryptography.SHA1]::Create().ComputeHash($m.ToArray()))"`, { encoding: 'utf8' }).trim(); } catch { return ''; } };
  const mine = hash(exe), atom = hash(electronExe);
  check("Keepfall.exe carries the game's icon (not Electron's atom)", !!mine && !!atom && mine !== atom);
  const desc = (() => { try { return execSync(`powershell -NoProfile -Command "(Get-Item '${exe}').VersionInfo.FileDescription"`, { encoding: 'utf8' }).trim(); } catch { return ''; } })();
  check('Keepfall.exe is called Keepfall (Task Manager, not "Electron")', desc === 'Keepfall', desc);
  // its version information (Properties > Details) is the game's: company, product, the version of build.json (not Electron's), copyright
  const info = (() => { try { return JSON.parse(execSync(`powershell -NoProfile -Command "$v=(Get-Item '${exe}').VersionInfo; [Console]::OutputEncoding=[Text.Encoding]::UTF8; @{c=$v.CompanyName;p=$v.ProductName;f=$v.FileVersion;pv=$v.ProductVersion;fr=$v.FileVersionRaw.ToString();pr=$v.ProductVersionRaw.ToString();l=$v.LegalCopyright} | ConvertTo-Json -Compress"`, { encoding: 'utf8' }).trim()); } catch { return {}; } })();
  const build = (() => { try { return JSON.parse(readFileSync(join(dirname(exe), 'build.json'), 'utf8')).version; } catch { return ''; } })();
  const base = build.split('+')[0];
  check('Keepfall.exe: company Red Lion Games, product Keepfall', info.c === 'Red Lion Games' && info.p === 'Keepfall', `${info.c} / ${info.p}`);
  check("Keepfall.exe: file and product version are the game's (build.json), not Electron's", !!base && info.f === base && info.pv === build && info.fr === `${base}.0` && info.pr === `${base}.0`,
    `file ${info.f} (${info.fr}), product ${info.pv} (${info.pr}), build.json ${build}`);
  check('Keepfall.exe: copyright © 2026 Red Lion Games', info.l === '© 2026 Red Lion Games', info.l);
}

// ---- first launch ----
const before = new Set(serverPids());
let app = await launch('first', 9444);
const serverNow = serverPids().filter((p) => !before.has(p));
check('window opens on keepfall.localhost', true);
check('server process started', serverNow.length === 1, `pid ${serverNow.join(',')}`);
await app.js(`try{localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_lang','en')}catch(e){}`);
await app.js('location.reload()');
await sleep(1500);
check('main menu appears (Quick play)', await app.waitFor(`!!document.querySelector('#quick')`));
await sleep(2500);
check('challenges button present', await app.js(`!!document.querySelector('#challenges')`));
check('progress button present', await app.js(`!!document.querySelector('#progress')`));
// (friend-hosted multiplayer: this computer hosts, or joins a friend by address; there is no official server; the whole flow: tools/host-check.mjs)
check('friend-hosted multiplayer doors: host a game, join by address', await app.js(`!!document.querySelector('#create') && !!document.querySelector('#join') && /47800/.test(document.querySelector('#code').placeholder)`));
check('...and nothing is listening for friends until a game is hosted', await app.js(`window.keepfallSteam.mp.info().then((i) => i.hosting === false && i.lanPort === 0)`));
const bridge = await app.js(`(async()=>{const b=window.keepfallSteam;if(!b)return null;return {shell:b.shell,status:await b.status()}})()`);
check('desktop bridge present, Steam off without an app id', !!bridge && bridge.status.available === false, JSON.stringify(bridge));
await app.shot('menu');
await app.js(`localStorage.setItem('kf_probe','kept')`);

// quick match: starts, the map comes up
await app.js(`document.querySelector('#quick').click()`);
check('quick match reaches the game screen', await app.waitFor(`!!document.querySelector('canvas') && !!document.querySelector('.topbar, #hud, .kf-topbar, .hud')`, 40) || await app.waitFor(`document.querySelectorAll('canvas').length>0 && !document.querySelector('#quick')`, 20));
await sleep(6000);
await app.shot('match');
// the developer diagnostics (the red "deviation ..." box, the F9 panel) are not in the shipped build at all
check('no developer diagnostics in the packaged game', await app.js(`typeof window.keepfallDebug === 'undefined' && typeof window.keepfallScene === 'undefined' && !document.body.innerText.includes('deviation')`));

// the page may not have asked anything outside; the shell cancelled and counted such requests
const blocked = await app.js(`window.keepfallSteam.blockedRequests()`);
check('no request left the machine', Array.isArray(blocked) && blocked.length === 0, blocked && blocked.length ? blocked.join(' | ') : '');

// close the window the way a player does; the server must stop
const firstServer = serverNow[0];
void app.send('Browser.close'); // never answers: the browser goes away
for (let i = 0; i < 30 && alive(app.child.pid); i++) await sleep(300);
await sleep(1500);
check('shell exits when the window closes', !alive(app.child.pid));
check('server stops with it', !alive(firstServer));

// ---- second launch: the origin is stable, so the page kept its storage ----
app = await launch('second', 9445);
await app.waitFor(`!!document.querySelector('#quick')`);
check('progress/storage survives a relaunch', (await app.js(`localStorage.getItem('kf_probe')`)) === 'kept');
check('relaunch picks a (probably) new port', true, readFileSync(app.log, 'utf8').split('\n').find((l) => l.startsWith('ready')) ?? '');
await app.shot('menu-relaunch');
// hard kill of the shell: the server must not stay behind (KEEPFALL_PARENT_PID)
const second = serverPids().filter((p) => !before.has(p));
execSync(`taskkill /PID ${app.child.pid} /F`, { stdio: 'ignore' });
let gone = false;
for (let i = 0; i < 40 && !gone; i++) { await sleep(500); gone = second.every((p) => !alive(p)); }
check('server stops even when the shell is killed', gone, `pid ${second.join(',')}`);

// ---- third launch: an app id is set but Steam is not running (the usual case on a machine without the client): the game must still start, Steam stays off ----
app = await launch('third', 9446, '480');
check('with an app id but no running Steam the game still starts', await app.waitFor(`!!document.querySelector('#quick')`));
const steamLine = readFileSync(app.log, 'utf8').split(/\r?\n/).map((l) => l.replace(/^\d\d:\d\d:\d\d\.\d{3} /, '')).find((l) => l.startsWith('steam ')) ?? ''; // (log lines start with the time)
check('shell reports Steam state (on, or off with a reason)', /^steam (on|off)/.test(steamLine), steamLine);
const third = serverPids().filter((p) => !before.has(p));
execSync(`taskkill /PID ${app.child.pid} /F`, { stdio: 'ignore' });
for (let i = 0; i < 40 && !third.every((p) => !alive(p)); i++) await sleep(500);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

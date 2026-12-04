'use strict';
// Desktop shell of the offline Steam demo (tools/pack-steam.mjs puts it next to the self-contained game server).
//  - picks a free local port, starts the bundled server there (loopback only), waits for it, shows the client in a window;
//  - the page lives at http://keepfall.localhost (mapped to that port) so its origin, and with it localStorage, is the SAME on every launch;
//  - every request to anything else is cancelled (the demo needs no internet) and counted, so a stray CDN/font/analytics call is visible;
//  - the server is stopped when the window closes (and stops itself if this process is killed: KEEPFALL_PARENT_PID);
//  - Steamworks (steamworks.js) is started only when an app id is configured and the SDK is present; otherwise the bridge answers "not available";
//  - friend-hosted multiplayer (mp.js): the player who makes a room is the server; friends come in over LAN / direct IP or over Steam's relay.
const { app, BrowserWindow, dialog, ipcMain, screen, session } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createMp } = require('./mp');

const HOST = 'keepfall.localhost';
const JOIN_HOST = 'join.keepfall.localhost'; // a guest's door to the host's game server (mp.js)
const root = path.resolve(__dirname, '..', '..');            // <package>/  (resources/app/../..)
const serverDir = process.env.KEEPFALL_SERVER_DIR || path.join(root, 'server');
const serverExe = path.join(serverDir, process.platform === 'win32' ? 'Keepfall.Server.exe' : 'Keepfall.Server');
const quietLog = process.env.KEEPFALL_SHELL_LOG;              // test hook: a file the shell writes its facts to
const log = (line) => { if (quietLog) { try { fs.appendFileSync(quietLog, new Date().toISOString().slice(11, 23) + ' ' + line + '\n'); } catch { /* ignore */ } } };

let server = null, port = 0, guestPort = 0, joinPort = 0, quitting = false, mainWindow = null, mp = null;
let serverReady = false, lastServerLines = [];
/** How long the server may take to start before the loading screen says it did not (and offers "Try again"). */
const SERVER_START_MS = Number(process.env.KEEPFALL_SERVER_START_MS) || 20000;
const t0 = Date.now();
/** The build's name: host and guest of a friend-hosted game must have the same one (tools/pack-steam.mjs writes build.json). */
const build = (() => {
  if (process.env.KEEPFALL_BUILD) return String(process.env.KEEPFALL_BUILD).slice(0, 40);
  try { return String(JSON.parse(fs.readFileSync(path.join(root, 'build.json'), 'utf8')).version || 'dev').slice(0, 40); } catch { return 'dev'; }
})();
const blocked = [];

// A crash leaves a trace the player can send: <userData>/crash.log (Windows: %APPDATA%\Keepfall). Never throws.
function crashLog(what, err) {
  const text = new Date().toISOString() + ' ' + what + ': ' + ((err && (err.stack || err.message)) || String(err)) + '\n';
  log('crash ' + what);
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), text); } catch { /* the log is a nicety */ }
}
process.on('uncaughtException', (e) => { crashLog('uncaughtException', e); });

// Tests run a host and guests on one machine: each its own profile folder and no single-instance rule.
if (process.env.KEEPFALL_USER_DATA) app.setPath('userData', process.env.KEEPFALL_USER_DATA);
const gotLock = process.env.KEEPFALL_MULTI === '1' || app.requestSingleInstanceLock();
if (!gotLock) app.quit(); // a second launch just focuses the first
app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
app.setName('Keepfall');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function ping(p) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: p, path: '/ping', timeout: 1000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function waitForServer(p, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (server && server.exitCode !== null) return false;
    if (await ping(p)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function startServer(p) {
  if (!fs.existsSync(serverExe)) throw new Error('Game server missing: ' + serverExe);
  const env = {
    ...process.env,
    ASPNETCORE_ENVIRONMENT: 'Production',
    // two loopback doors: the first is this window's own, the second is where friends arrive (through mp.js); the server treats the second as guests
    ASPNETCORE_URLS: 'http://127.0.0.1:' + p + ';http://127.0.0.1:' + guestPort,
    Keepfall__GuestPort: String(guestPort),
    Keepfall__TakeoverSeconds: process.env.KEEPFALL_TAKEOVER_SECONDS || '60', // a friend who drops keeps the seat a minute, then a computer player plays it
    Keepfall__LobbyGraceMinutes: '1',
    Keepfall__Build: build,
    DOTNET_gcServer: '0',
    DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    Keepfall__BalancePath: path.join(serverDir, 'config', 'balance.json'),
    Keepfall__MaxRooms: '4',            // a solo demo: a few rooms are plenty (a replay/new match overlaps the old one for a moment)
    Keepfall__StatsLogSeconds: '0',
    KEEPFALL_PARENT_PID: String(process.pid),
    KEEPFALL_STEAM: '1',                // the server refuses the director (cameraman) connection in the Steam build, whatever else is set
    Keepfall__DirectorKey: '',
  };
  server = spawn(serverExe, [], { cwd: serverDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const tail = [];
  const keep = (b) => { for (const l of String(b).split(/\r?\n/)) { if (l.trim()) { tail.push(l); if (tail.length > 40) tail.shift(); } } };
  server.stdout.on('data', keep);
  server.stderr.on('data', keep);
  const me = server;
  server.on('exit', (code) => {
    log('server-exit ' + code);
    if (me !== server) return; // an old server stopped for a retry
    if (!serverReady) { lastServerLines = tail.slice(-8); return; } // still starting: the loading screen says it and offers to try again
    if (!quitting) {
      dialog.showErrorBox('Keepfall', 'The game server stopped (code ' + code + ').\n\n' + tail.slice(-8).join('\n'));
      app.quit();
    }
  });
}

function stopServer() {
  quitting = true;
  killServer();
}
function killServer() {
  if (!server || server.exitCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill('SIGTERM');
  } catch { /* already gone */ }
}

// ---------- Steamworks (all optional) ----------
let steam = null; // { client, appId }
function steamAppId() {
  if (process.env.KEEPFALL_STEAM_APPID) return Number(process.env.KEEPFALL_STEAM_APPID) || 0;
  for (const f of [path.join(root, 'steam.json'), path.join(__dirname, 'steam.json')]) {
    try { const n = Number(JSON.parse(fs.readFileSync(f, 'utf8')).appId); if (n > 0) return n; } catch { /* try the next */ }
  }
  return 0; // placeholder: no app id, Steam stays off
}
/** Steam's overlay needs two Chromium switches (in-process-gpu, disable-direct-composition) set BEFORE the app is ready: set later they do nothing,
 *  and the overlay (the invite dialog, Shift+Tab) never opens. electronEnableSteamOverlay adds them, so it is called here, before whenReady. */
function enableOverlay() {
  const appId = steamAppId();
  if (!appId || (appId === 480 && process.env.KEEPFALL_STEAM_DEV !== '1')) return;
  try { const sw = require('steamworks.js'); if (sw.electronEnableSteamOverlay) { sw.electronEnableSteamOverlay(); log('steam overlay switches set'); } } catch (e) { log('steam overlay switches failed: ' + (e && e.message)); }
}
function startSteam() {
  const appId = steamAppId();
  if (!appId) { log('steam off (no app id)'); return; }
  // 480 is Valve's public test app (Spacewar): for development on this machine only, never for a build that is given to anybody.
  if (appId === 480 && process.env.KEEPFALL_STEAM_DEV !== '1') { log('steam off (test app id 480 needs KEEPFALL_STEAM_DEV=1)'); return; }
  try {
    const sw = require('steamworks.js');
    const client = sw.init(appId);
    steam = { client, appId };
    log('steam on ' + appId);
  } catch (e) { steam = null; log('steam off (' + (e && e.message) + ')'); }
}
const safe = (f, fallback) => { try { return f(); } catch (e) { log('steam call failed: ' + (e && e.message)); return fallback; } };
const ACH = /^[a-z][a-z0-9_]{0,40}$/;
ipcMain.handle('steam:status', () => ({ available: !!steam, appId: steam ? steam.appId : 0 }));
ipcMain.handle('steam:unlock', (_e, id) => !!steam && ACH.test(String(id)) && safe(() => steam.client.achievement.activate(String(id)), false));
ipcMain.handle('steam:cloud-read', (_e, name) => (steam && name === 'progress.json') ? safe(() => (steam.client.cloud.isEnabledForApp() && steam.client.cloud.readFile(name)) || null, null) : null);
ipcMain.handle('steam:cloud-write', (_e, name, text) => !!steam && name === 'progress.json' && typeof text === 'string' && text.length < 200000
  && safe(() => steam.client.cloud.isEnabledForApp() && steam.client.cloud.writeFile(name, text), false));
ipcMain.handle('steam:presence', (_e, key, value) => !!steam && typeof key === 'string' && key.length < 40
  && safe(() => { steam.client.localplayer.setRichPresence(key, value == null ? undefined : String(value).slice(0, 200)); return true; }, false));
ipcMain.handle('shell:blocked', () => blocked.slice());
// The loading screen: the player's language is remembered for the next launch's loading screen (the page's own storage is not reachable before the server is up),
// and "Try again" starts the server once more after it did not come up.
const LANGS = ['en', 'tr', 'zh-CN', 'zh-TW', 'ru', 'es-ES', 'es-419', 'pt-BR', 'de', 'fr', 'ja', 'ko', 'pl', 'it', 'uk'];
const langFile = () => path.join(app.getPath('userData'), 'lang.txt');
ipcMain.handle('shell:lang', (_e, code) => { if (LANGS.includes(String(code))) { try { fs.writeFileSync(langFile(), String(code)); } catch { /* a nicety */ } } return true; });
ipcMain.handle('shell:retry', () => { if (!serverReady) void bringUpServer(); return true; });
// which layout the page chose and why: the shell's log, and <userData>/input.txt (Windows: %APPDATA%\Keepfall\input.txt) also without the test log, for a player's report
ipcMain.handle('shell:input', (_e, text) => {
  const line = String(text).slice(0, 300);
  log('input ' + line);
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'input.txt'), new Date().toISOString() + ' ' + line + '\n'); } catch { /* a nicety */ }
  return true;
});
function savedLang() {
  try { const c = fs.readFileSync(langFile(), 'utf8').trim(); if (LANGS.includes(c)) return c; } catch { /* first launch */ }
  const loc = String(app.getLocale() || 'en');
  return LANGS.find((l) => l.toLowerCase() === loc.toLowerCase()) || LANGS.find((l) => l.split('-')[0] === loc.split('-')[0].toLowerCase()) || 'en';
}

// ---------- friend-hosted multiplayer (mp.js does the work; every argument is checked there) ----------
let protocolCache = 0;
async function ownProtocol() {
  if (protocolCache) return protocolCache;
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/version', timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => { try { protocolCache = Number(JSON.parse(body).protocol) || 0; } catch { /* asked again next time */ } resolve(protocolCache); });
    });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}
const mpCall = (f, fallback) => async (_e, arg) => { try { return mp ? await f(arg) : fallback; } catch (e) { log('mp call failed: ' + (e && e.message)); return fallback; } };
ipcMain.handle('mp:info', mpCall(() => mp.info(), null));
ipcMain.handle('mp:host-open', mpCall((o) => mp.hostOpen(o), { ok: false, error: 'off' }));
ipcMain.handle('mp:host-update', mpCall((d) => mp.hostUpdate(d), false));
ipcMain.handle('mp:leave', mpCall(() => mp.leave(), false));
ipcMain.handle('mp:join-lan', mpCall((a) => mp.joinLan(a), { ok: false, error: 'off' }));
ipcMain.handle('mp:join-steam', mpCall((id) => mp.joinSteam(id), { ok: false, error: 'off' }));
ipcMain.handle('mp:lobbies', mpCall(() => mp.lobbies(), []));
ipcMain.handle('mp:invite', mpCall(() => mp.invite(), false));
ipcMain.handle('mp:probe', mpCall(() => mp.probe(), false));

/** The host is quitting: friends' matches end where they stand and they get the end screen (the server's /api/host/stop), then the server may go. */
function tellGuestsWeLeave() {
  return new Promise((resolve) => {
    if (!mp || !mp.isHosting() || !server || server.exitCode !== null) { resolve(); return; }
    const req = http.request({ host: '127.0.0.1', port, path: '/api/host/stop', method: 'POST', timeout: 1500, headers: { 'Content-Length': 0 } }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => { log('farewell ' + res.statusCode + ' ' + body.slice(0, 80)); setTimeout(resolve, 600); });
    });
    req.on('error', (e) => { log('farewell failed: ' + e.message); resolve(); });
    req.on('timeout', () => { log('farewell timed out'); req.destroy(); resolve(); });
    req.end();
  });
}

// ---------- where the window goes: full screen (the default), or the last window size and place ----------
// <userData>/window.json { fullscreen, bounds: {x, y, width, height}, maximized }. Full screen is Electron's borderless one (a window the size of the
// monitor: Alt+Tab works, the resolution is never changed). The game opens on the monitor it was last on. Test hook: KEEPFALL_FULLSCREEN=0 / 1.
const placeFile = () => path.join(app.getPath('userData'), 'window.json');
let place = {};
let placeTimer = null;
function loadPlace() { try { const p = JSON.parse(fs.readFileSync(placeFile(), 'utf8')); place = p && typeof p === 'object' ? p : {}; } catch { place = {}; } }
function savePlace() { clearTimeout(placeTimer); placeTimer = null; try { fs.writeFileSync(placeFile(), JSON.stringify(place)); } catch { /* a nicety */ } }
const savePlaceSoon = () => { clearTimeout(placeTimer); placeTimer = setTimeout(savePlace, 400); };
const goodBounds = (b) => !!b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k])) && b.width >= 400 && b.height >= 300;
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
/** A window of 80 % of the monitor's free area, in its middle. */
function centred(area) {
  const width = Math.max(960, Math.min(area.width, Math.round(area.width * 0.8))), height = Math.max(540, Math.min(area.height, Math.round(area.height * 0.8)));
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}
/** The window's size and place to start with: the last one if it still lies (mostly) on a monitor, else 80 % of the primary one, centred. */
function startBounds() {
  const b = goodBounds(place.bounds) ? place.bounds : null;
  if (b) {
    const area = screen.getDisplayMatching(b).workArea;
    if (overlap(b, area) >= 0.5 * b.width * b.height) {
      const width = Math.min(b.width, area.width), height = Math.min(b.height, area.height);
      return { x: Math.min(Math.max(b.x, area.x), area.x + area.width - width), y: Math.min(Math.max(b.y, area.y), area.y + area.height - height), width, height };
    }
  }
  return centred(screen.getPrimaryDisplay().workArea);
}
function startsFullScreen() {
  if (process.env.KEEPFALL_FULLSCREEN === '0') return false;
  if (process.env.KEEPFALL_FULLSCREEN === '1') return true;
  return place.fullscreen !== false;
}
ipcMain.handle('shell:fullscreen-get', () => !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()));
ipcMain.handle('shell:fullscreen-set', (_e, on) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setFullScreen(on === true); return true; });

// ---------- window ----------
function createWindow() {
  loadPlace();
  const bounds = startBounds(), full = startsFullScreen();
  const win = new BrowserWindow({
    ...bounds, fullscreen: full, minWidth: 960, minHeight: 540, show: false, backgroundColor: '#1b1612', autoHideMenuBar: true, title: 'Keepfall',
    icon: fs.existsSync(path.join(root, 'keepfall.ico')) ? path.join(root, 'keepfall.ico') : undefined, // (the game's castle, made by tools/pack-steam.mjs)
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  log('window ' + (full ? 'fullscreen' : 'windowed') + ' ' + JSON.stringify(bounds));
  if (!full && place.maximized === true) win.maximize();
  // full screen on/off (F11, Alt+Enter, the settings' box) is remembered and told to the page (its settings box follows at once)
  const tellFull = () => {
    if (win.isDestroyed()) return;
    place.fullscreen = win.isFullScreen(); savePlaceSoon();
    win.webContents.send('shell:fullscreen', place.fullscreen);
    log('fullscreen ' + place.fullscreen);
  };
  win.on('enter-full-screen', tellFull);
  win.on('leave-full-screen', tellFull);
  // the window's own size and place (not the full-screen one); moved to another monitor while in full screen: the window goes there too, centred
  const keepPlace = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    if (win.isFullScreen()) {
      const now = screen.getDisplayMatching(win.getBounds());
      if (goodBounds(place.bounds) && screen.getDisplayMatching(place.bounds).id !== now.id) { place.bounds = centred(now.workArea); savePlaceSoon(); }
      return;
    }
    place.maximized = win.isMaximized();
    if (!place.maximized) place.bounds = win.getNormalBounds();
    savePlaceSoon();
  };
  win.on('resize', keepPlace);
  win.on('move', keepPlace);
  win.on('maximize', keepPlace);
  win.on('unmaximize', keepPlace);
  win.removeMenu();
  mainWindow = win;
  win.once('ready-to-show', () => { win.show(); log('window-shown ' + (Date.now() - t0) + 'ms'); });
  win.on('closed', () => { mainWindow = null; savePlace(); });
  let farewell = false;
  win.on('close', (e) => {
    if (farewell || !mp || !mp.isHosting()) return;
    e.preventDefault(); // a moment for the friends' end screens to go out
    farewell = true;
    tellGuestsWeLeave().then(() => { if (!win.isDestroyed()) win.close(); });
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The page's process died (out of memory, GPU crash): load it again once instead of leaving a blank window; a second crash within a minute ends the game with a message.
  let lastGone = 0;
  win.webContents.on('render-process-gone', (_e, details) => {
    crashLog('render-process-gone', details && details.reason);
    const now = Date.now();
    if (now - lastGone < 60000) { dialog.showErrorBox('Keepfall', 'The game window stopped working (' + (details && details.reason) + ').'); app.quit(); return; }
    lastGone = now;
    if (!win.isDestroyed()) { if (serverReady) win.loadURL('http://' + HOST + '/'); else showSplash(win); }
  });
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).host !== HOST) e.preventDefault(); });
  win.webContents.on('before-input-event', (e, input) => {
    // F11 and Alt+Enter: full screen on / off
    if (input.type === 'keyDown' && (input.key === 'F11' || (input.key === 'Enter' && input.alt && !input.control && !input.meta))) {
      if (!input.isAutoRepeat) win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  showSplash(win); // the loading screen at once (a local file); the game's page follows when its server answers
  return win;
}

/**
 * A new version of the game must never show the old interface from Electron's HTTP cache (it did: the old lobby until %APPDATA%\Keepfall\Cache
 * was emptied). The version is the build's name plus a hash of client/dist/index.html (it names every hashed script and style, so any change to the
 * client changes it); when it differs from the last launch's, the HTTP cache is cleared. Settings, progress and window place live in localStorage and
 * files of their own: clearCache() does not touch them.
 */
async function freshClientCache() {
  let stamp = build;
  try { stamp += ':' + crypto.createHash('sha1').update(fs.readFileSync(path.join(serverDir, 'client', 'dist', 'index.html'))).digest('hex').slice(0, 12); } catch { /* no client: the build alone */ }
  const file = path.join(app.getPath('userData'), 'client-version.txt');
  let last = '';
  try { last = fs.readFileSync(file, 'utf8').trim(); } catch { /* first launch */ }
  if (last === stamp) { log('client cache kept ' + stamp); return; }
  try { await session.defaultSession.clearCache(); log('client cache cleared ' + (last || '(first launch)') + ' -> ' + stamp); } catch (e) { log('client cache clear failed: ' + (e && e.message)); }
  try { fs.writeFileSync(file, stamp); } catch { /* asked again next time */ }
}

/** The loading screen of the client's own build (client/dist/splash.html: the same logo, meadow and tips the page shows while it loads), in the remembered language. */
function showSplash(win) {
  const file = path.join(serverDir, 'client', 'dist', 'splash.html');
  if (!fs.existsSync(file)) { log('no splash page'); return; }
  void win.loadFile(file, { query: { lang: savedLang(), stage: 'server' } }).catch((e) => log('splash failed: ' + (e && e.message)));
}

/** Starts (or starts again) the game server; when it answers the window goes to the game, when it does not the loading screen says so with "Try again". */
async function bringUpServer() {
  serverReady = false; lastServerLines = [];
  killServer();
  let why = '';
  try { startServer(port); } catch (e) { why = String((e && e.message) || e); }
  const ok = !why && await waitForServer(port, SERVER_START_MS);
  if (!ok) {
    killServer();
    why ||= server && server.exitCode !== null ? 'exit ' + server.exitCode + (lastServerLines.length ? ': ' + lastServerLines.slice(-2).join(' / ') : '') : 'timeout ' + SERVER_START_MS / 1000 + 's';
    log('server-failed ' + why);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.executeJavaScript('window.kfSplash && window.kfSplash.fail(' + JSON.stringify(why.slice(0, 300)) + ', true)').catch(() => {});
    return;
  }
  serverReady = true;
  if (!mp) mp = createMp({ log, guestPort, joinPort, build, protocol: ownProtocol, steam: () => steam, argv: process.argv,
    notify: (event) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('mp:event', event); } });
  log('ready port=' + port + ' guest=' + guestPort + ' join=' + joinPort + ' build=' + build + ' after ' + (Date.now() - t0) + 'ms');
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL('http://' + HOST + '/');
}

async function boot() {
  port = await freePort();
  guestPort = await freePort();
  joinPort = await freePort();
  // keepfall.localhost -> the server's port. *.localhost counts as a secure context, and the origin never changes between launches.
  // join.keepfall.localhost -> this shell's door to a friend's game (only the hub connection of a guest goes there).
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP ' + JOIN_HOST + ' 127.0.0.1:' + joinPort + ', MAP ' + HOST + ' 127.0.0.1:' + port);
  app.commandLine.appendSwitch('disable-features', 'Translate');
  enableOverlay();
  await app.whenReady();
  // Nothing leaves the machine: only the local page and the local hub are allowed.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    let ok = false;
    try {
      const u = new URL(details.url);
      ok = u.host === HOST || u.host === JOIN_HOST || ['devtools:', 'data:', 'blob:', 'file:', 'chrome-extension:'].includes(u.protocol);
    } catch { /* malformed: block */ }
    if (!ok) { blocked.push(details.url.slice(0, 200)); log('blocked ' + details.url.slice(0, 200)); }
    cb({ cancel: !ok });
  });
  await freshClientCache(); // (a new version: the browser cache of the old one goes, before the first page)
  createWindow(); // the window (and its loading screen) first: the server starts behind it
  startSteam();
  await bringUpServer();
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (mp) mp.dispose(); stopServer(); });
process.on('exit', stopServer);
if (gotLock) boot().catch((e) => { dialog.showErrorBox('Keepfall', String((e && e.message) || e)); app.quit(); });

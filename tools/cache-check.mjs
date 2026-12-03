// After an update the desktop game must show the NEW interface, without the player emptying %APPDATA%\Keepfall\Cache (the old lobby stayed there).
// On the packed game (node tools/pack-steam.mjs): one user-data folder, like a player's —
//   1. the "old" version opens and closes (its files are now in Electron's HTTP cache)
//   2. a "new" version: the package's index.html gets a marker (a new client build changes index.html the same way: new hashed file names)
//   3. the new version opens: the marker is there, the shell cleared the cache once ("client cache cleared"), settings/progress are still there
//   4. the same version again: the cache is kept ("client cache kept")
// Also checked: index.html and the loading screen are sent "no-cache", Vite's hashed /assets/name-HASH.js "immutable", the plain art not immutable.
//   node tools/cache-check.mjs        (the package's index.html is put back at the end)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep, userDataDir, root } from './steam-launch.mjs';

const INDEX = join(process.env.KEEPFALL_PACKAGE_DIR ?? join(root, 'steam-build', 'Keepfall'), 'server', 'client', 'dist', 'index.html');
let failed = 0;
const check = (what, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };
process.env.KEEPFALL_MULTI = '1';
const dir = userDataDir();
const original = readFileSync(INDEX, 'utf8');
const stop = async (app) => { await sleep(600); try { await app.js('window.close(); 1'); } catch { /* gone */ } for (let i = 0; i < 20 && app.child.exitCode === null; i++) await sleep(250); if (app.child.exitCode === null) app.child.kill(); await sleep(800); };
const open = async (label, port) => { const app = await launch(label, port, '', dir); await app.waitFor(`!!document.querySelector('#play')`, 40); await sleep(1200); return app; };
const marker = (app) => app.js(`document.querySelector('meta[name="kf-version-check"]')?.content ?? null`);
const shellLog = (app) => { try { return readFileSync(app.log, 'utf8'); } catch { return ''; } };

try {
  // 1. the old version
  let app = await open('old', 9361);
  check('old version: no marker', (await marker(app)) === null);
  const heads = JSON.parse(await app.js(`(async () => {
    const h = async (u) => (await fetch(u, { cache: 'no-store' })).headers.get('cache-control');
    const hashed = [...document.querySelectorAll('script[src*="/assets/"], link[href*="/assets/"]')].map((e) => e.src || e.href).find((u) => /\\/assets\\/[^/]+-[A-Za-z0-9_-]{8}\\.[a-z0-9]+$/.test(new URL(u).pathname));
    return JSON.stringify({ index: await h('/'), route: await h('/oda/TEST'), splash: await h('/splash/splash.js'), hashed: hashed ? await h(hashed) : 'none', art: await h('/assets/tiny-swords/Tiny%20Swords%20(Free%20Pack)/UI%20Elements/UI%20Elements/Wood%20Table/WoodTable.png') });
  })()`));
  check('index.html is sent no-cache', heads.index === 'no-cache' && heads.route === 'no-cache', JSON.stringify(heads));
  check('the loading screen script is sent no-cache', heads.splash === 'no-cache');
  check("Vite's hashed files are kept (immutable)", /immutable/.test(heads.hashed ?? ''), heads.hashed);
  check('the plain art under /assets is not immutable', heads.art === 'no-cache', heads.art);
  await app.js(`localStorage.setItem('keepfall.cache-check', 'kept'); 1`);
  check('first launch: the shell cleared (an empty) cache once', /client cache cleared/.test(shellLog(app)));
  await stop(app);

  // 2. a new version of the client
  writeFileSync(INDEX, original.replace('<head>', '<head>\n    <meta name="kf-version-check" content="v2">'));

  // 3. the new version, same user data, nothing deleted by hand
  app = await open('new', 9362);
  check('new version: the new index.html is shown (not the cached old one)', (await marker(app)) === 'v2');
  check('the shell cleared the HTTP cache for the new version', /client cache cleared .* -> /.test(shellLog(app)), (shellLog(app).match(/client cache [^\n]*/) ?? [''])[0]);
  check('settings / progress (localStorage) survived', (await app.js(`localStorage.getItem('keepfall.cache-check')`)) === 'kept');
  await stop(app);

  // 4. the same version again: nothing to clear
  app = await open('same', 9363);
  check('same version again: the cache is kept', /client cache kept/.test(shellLog(app)));
  check('...and still the new interface', (await marker(app)) === 'v2');
  await stop(app);
} finally {
  writeFileSync(INDEX, original);
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

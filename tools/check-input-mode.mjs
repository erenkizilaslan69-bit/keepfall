// Mouse or touch layout (client/src/ui/input-mode.ts): a mouse anywhere → the desktop layout, the touch layout only when there is no mouse at all.
// Cases (Playwright Chromium):
//   laptop   a touch screen (hasTouch: maxTouchPoints > 0, primary pointer coarse) AND a mouse — Chromium's emulation cannot say "both", so the
//            mouse's media features (any-pointer: fine, any-hover: hover) are added by an init script; the clicks are real mouse clicks
//   desktop  a plain mouse screen
//   phone    touch only (hasTouch + isMobile): the touch layout stays
//   forced   ?ui=touch on a mouse screen
// Checked: the html class, the new wooden lobby (path "← Lobi", board, ◀ ▶ picker, green start) or the touch lobby, a mouse click on ▶ changes the bot.
// Needs the dev server and Vite (URL, default http://localhost:5176) and Playwright (PW_DIR).   PW_DIR=<folder> node tools/check-input-mode.mjs [out-prefix]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(`${process.env.PW_DIR}/package.json`);
const { chromium } = require('playwright');
const BASE = (process.env.URL ?? 'http://localhost:5176').replace(/\/$/, '');
const PREFIX = process.argv[2] ?? 'input';
mkdirSync('art/shots', { recursive: true });
let failed = 0;
const check = (what, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };
const prep = `try{localStorage.setItem('keepfall_lang','tr');localStorage.setItem('keepfall_tutorial_done','true');localStorage.setItem('keepfall_tutorial_seen','true');localStorage.setItem('keepfall.matches','12');sessionStorage.setItem('keepfall.lowfps-offer','1')}catch(e){}`;
// the laptop's mouse, next to its touch screen: what Windows + Chrome report there (the primary pointer may be the touch screen)
const laptopMouse = `(() => { const real = window.matchMedia.bind(window); const extra = { '(any-pointer: fine)': true, '(any-hover: hover)': true };
  window.matchMedia = (q) => { const k = String(q).trim(); if (k in extra) return { matches: extra[k], media: k, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }; return real(q); }; })();`;

const browser = await chromium.launch();
async function run(name, ctxOpts, { mouse = false, query = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...ctxOpts });
  await ctx.addInitScript(prep + (mouse ? laptopMouse : ''));
  const page = await ctx.newPage();
  await page.goto(`${BASE}/${query}`);
  await page.waitForFunction(() => !!document.querySelector('#play') && !document.getElementById('kf-splash'), null, { timeout: 40000 });
  const env = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('kf-touch-ui'), mtp: navigator.maxTouchPoints, coarse: matchMedia('(pointer: coarse)').matches, anyFine: matchMedia('(any-pointer: fine)').matches }));
  await page.locator('#play').click();
  await page.waitForFunction(() => document.querySelectorAll('#players li[data-color]').length >= 4, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  const look = await page.evaluate(() => {
    const vis = (s) => { const e = document.querySelector(s); if (!e || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const st = document.querySelector('#start');
    return { crumb: vis('.lob-crumb'), board: getComputedStyle(document.querySelector('.lob-grid')).display === 'grid' && getComputedStyle(document.querySelector('.lob-grid'), '::before').content !== 'none',
      logo: vis('.screen.lobby .kf-logo'), picker: vis('.bot-pick'), startFont: st ? parseFloat(getComputedStyle(st).fontSize) : 0, startGreen: st ? !st.classList.contains('btn-red') : false };
  });
  await page.screenshot({ path: `art/shots/${PREFIX}-${name}.png` });
  return { ctx, page, env, look };
}

// 1. the laptop: touch screen + mouse → the wooden lobby
{
  const { ctx, page, env, look } = await run('laptop', { hasTouch: true }, { mouse: true });
  check('laptop (touch screen + mouse): reports touch', env.mtp > 0 && env.coarse, JSON.stringify(env));
  check('laptop: desktop layout (no kf-touch-ui)', env.cls === false);
  check('laptop: the new wooden lobby (path, board, ◀ ▶, no logo, green start ≥ 22 px)', look.crumb && look.board && look.picker && !look.logo && look.startGreen && look.startFont >= 22, JSON.stringify(look));
  const before = await page.evaluate(() => document.querySelector('#players .bot-pick')?.dataset.level);
  const box = await page.locator('#players .bot-step[data-dir="1"]').first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => document.querySelector('#players .bot-pick')?.dataset.level);
  check('laptop: a mouse click on ▶ makes the bot harder', before !== after && ['easy', 'medium', 'hard'].indexOf(after) > ['easy', 'medium', 'hard'].indexOf(before), `${before} → ${after}`);
  const diag = await page.evaluate(async () => (await import('/src/ui/input-mode.ts')).inputSummary());
  check('the summary for the logs / ?debug=1 names the layout', /→ desktop/.test(diag) && /maxTouchPoints [1-9]/.test(diag), diag);
  await ctx.close();
}
// 2. a plain mouse screen
{
  const { ctx, env, look } = await run('desktop', {});
  check('desktop: desktop layout', env.cls === false && look.crumb && look.board && look.picker, JSON.stringify({ env, look }));
  await ctx.close();
}
// 3. a phone-like touch-only screen: the touch layout stays
{
  const { ctx, env, look } = await run('phone', { hasTouch: true, isMobile: true });
  check('touch only: touch layout (kf-touch-ui, no wooden board)', env.cls === true && !look.crumb && !look.board, JSON.stringify({ env, look }));
  await ctx.close();
}
// 4. forced
{
  const { ctx, env } = await run('forced-touch', {}, { query: '?ui=touch' });
  check('?ui=touch forces the touch layout on a mouse screen', env.cls === true);
  await ctx.close();
}
// 5. ?debug=1 shows the input line
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await ctx.addInitScript(prep + laptopMouse);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?debug=1`);
  await page.waitForFunction(() => !!document.querySelector('#play') && !document.getElementById('kf-splash'), null, { timeout: 40000 });
  await page.evaluate(() => { const c = document.querySelector('.kf-diag-chip'); if (c) c.click(); });
  await page.waitForTimeout(2500);
  const text = await page.evaluate(() => document.querySelector('.kf-diag')?.textContent ?? '');
  check('?debug=1 panel shows the input line', /input: .*→ desktop/.test(text), (text.match(/input: [^\n]*/) ?? ['(none)'])[0]);
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

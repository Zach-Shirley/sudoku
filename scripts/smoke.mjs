// Plays the built game in a muted headless browser. Usage: node scripts/smoke.mjs <folder-with-playwright> [url]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const req = createRequire(path.resolve(process.argv[2] || '.', 'package.json'));
const { chromium } = req('playwright');
const url = process.argv[3] || 'http://127.0.0.1:5432/';
fs.mkdirSync('test-shots', { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b = await chromium.launch({ args: ['--mute-audio'] });

const sizes = [
  ['phone', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }],
  ['desktop', { viewport: { width: 1280, height: 720 } }],
  ['small', { viewport: { width: 360, height: 560 }, hasTouch: true, isMobile: true }],
];
for (const [name, opts] of sizes) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  p.setDefaultTimeout(30000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const press = sel => (opts.hasTouch ? p.tap(sel) : p.click(sel));
  const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('sudoku.game')));
  const fits = () => p.evaluate(() => {
    const vis = [...document.querySelectorAll('button')].filter(e => e.offsetParent);
    return document.documentElement.scrollWidth <= innerWidth && vis.every(e => {
      if (e.closest('.overlay')) return true;
      const r = e.getBoundingClientRect();
      return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1;
    });
  });

  await p.goto(url);
  await p.waitForSelector('#menu:not([hidden])');
  await p.waitForTimeout(500);
  await p.screenshot({ path: `test-shots/${name}-menu.png` });

  // Easy: one tap to start, then solve it all by tapping.
  await press('.level[data-level="0"]');
  check(await p.isHidden('#menu'), `${name}: one tap starts a game`);
  check(await fits(), `${name}: board and controls fit on screen`);
  await p.screenshot({ path: `test-shots/${name}-start.png` });
  let g = await saved();
  const empty = g.values.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
  const [first, second] = empty;

  // Notes, undo, wrong number, erase.
  await press(`.cell[data-i="${first}"]`);
  await press('#notes-btn');
  await press('#pad .num:nth-child(1)');
  await press('#pad .num:nth-child(2)');
  check((await saved()).notes[first] === 3, `${name}: notes are recorded`);
  await press('#undo-btn');
  check((await saved()).notes[first] === 1, `${name}: undo removes the last note`);
  await press('#notes-btn');
  const wrong = (g.solution[second] % 9) + 1;
  await press(`.cell[data-i="${second}"]`);
  await press(`#pad .num:nth-child(${wrong})`);
  await press('#hint-btn');
  check((await p.textContent('#tip')).includes('wrong'), `${name}: hint points out a wrong number`);
  await press('#erase-btn');
  check((await saved()).values[second] === 0, `${name}: erase clears it`);

  // Pause and reload keep the game.
  await press(`.cell[data-i="${first}"]`);
  await press(`#pad .num:nth-child(${g.solution[first]})`);
  await press('#pause-btn');
  check(await p.isVisible('#paused'), `${name}: pause`);
  await press('#unpause-btn');
  await p.reload();
  await p.waitForSelector('.cell .v');
  check((await saved()).values[first] === g.solution[first] && await p.isHidden('#menu'), `${name}: reload resumes the game`);

  for (const i of empty.slice(1)) {
    await press(`.cell[data-i="${i}"]`);
    await press(`#pad .num:nth-child(${g.solution[i]})`);
  }
  await p.waitForSelector('#won:not([hidden])');
  await p.waitForTimeout(500);
  check(true, `${name}: Easy solved to the win screen (${await p.textContent('#won-text')})`);
  await p.screenshot({ path: `test-shots/${name}-won.png` });

  // Expert: finish the whole puzzle using only hints.
  await press('#change-btn');
  await press('.level[data-level="3"]');
  const names = new Set();
  let shot = false, steps = 0;
  while (steps++ < 600 && !(await saved()).done) {
    if (await p.isHidden('#hint')) await press('#hint-btn');
    const title = await p.textContent('#hint-name');
    names.add(title);
    if (!shot && /Wing|Swordfish/.test(title)) {
      shot = true;
      check(await fits(), `${name}: hint panel fits (${title})`);
      await p.screenshot({ path: `test-shots/${name}-hint.png` });
    }
    await press('#hint-next');
  }
  g = await saved();
  check(g.done && g.values.join() === g.solution.join(), `${name}: Expert solved by hints alone [${[...names].join(', ')}]`);
  await p.waitForSelector('#won:not([hidden])');

  // Mistake check: off by default, turns a wrong number red when switched on.
  await press('#change-btn');
  await press('.level[data-level="0"]');
  g = await saved();
  const at = g.values.indexOf(0);
  // A wrong number that does not clash with anything visible, so only the check can catch it.
  const lie = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(d => d !== g.solution[at] && g.values.every((v, i) =>
    v !== d || (Math.floor(i / 9) !== Math.floor(at / 9) && i % 9 !== at % 9 &&
      (Math.floor(i / 27) !== Math.floor(at / 27) || Math.floor((i % 9) / 3) !== Math.floor((at % 9) / 3)))));
  await press(`.cell[data-i="${at}"]`);
  const red = () => p.$eval(`.cell[data-i="${at}"]`, e => e.classList.contains('bad'));
  if (lie) {
    await press(`#pad .num:nth-child(${lie})`);
    check(!(await red()), `${name}: mistake check is off by default`);
    await press('#pause-btn');
    await press('#paused .check-toggle');
    await p.screenshot({ path: `test-shots/${name}-paused.png` });
    await press('#unpause-btn');
    check(await red() && (await saved()).checked === true, `${name}: switched on, the wrong number turns red`);
    await p.reload();
    await p.waitForSelector('.cell .v');
    check(await red(), `${name}: mistake check survives reload`);
    await press('#menu-btn');
    await p.screenshot({ path: `test-shots/${name}-menu-on.png` });
    await press('#menu .check-toggle');
    await press('#resume-btn');
    check(!(await red()), `${name}: switched off, back to normal`);
  }
  await press('#menu-btn');
  await press('.level[data-level="3"]');

  // Daily and the other levels start.
  await press('#menu-btn');
  await press('#daily-btn');
  check((await saved()).daily !== null, `${name}: daily starts`);
  for (const level of [1, 2]) {
    await press('#menu-btn');
    await press(`.level[data-level="${level}"]`);
    check((await saved()).level === level, `${name}: level ${level} starts`);
  }
  await press('#mute-btn');
  await p.reload();
  check(await p.getAttribute('#mute-btn', 'aria-pressed') === 'true', `${name}: mute survives reload`);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll`);

  if (name === 'phone') {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForTimeout(1500);
    await ctx.setOffline(true);
    await p.reload();
    check(await p.isVisible('#board'), `${name}: works offline`);
    await ctx.setOffline(false);
  }
  check(errors.length === 0, `${name}: no console errors ${errors.join(' | ')}`);
  await ctx.close();
}
await b.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

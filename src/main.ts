import './style.css';
import * as E from './engine';
import { dailyLevel, dailyPuzzle, newPuzzle } from './puzzles';
import { isMuted, setMuted, sounds } from './audio';

interface Snapshot { values: number[]; notes: number[] }
interface Game {
  level: E.Level;
  daily: string | null;
  puzzle: number[];
  solution: number[];
  values: number[];
  notes: number[];
  history: Snapshot[];
  elapsed: number;
  hints: number;
  done: boolean;
  /** Mistake check was on at some point, so the time does not count as a best. */
  checked?: boolean;
}
interface Stats { solved: number[]; best: (number | null)[]; dailies: string[] }

const GAME_KEY = 'sudoku.game';
const STATS_KEY = 'sudoku.stats';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function load<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null') as T | null; } catch { return null; }
}
function store(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

const stats: Stats = { solved: [0, 0, 0, 0], best: [null, null, null, null], dailies: [], ...load<Stats>(STATS_KEY) };
let game: Game | null = null;
let selected = -1;
let noteMode = false;
let paused = false;
let showMistakes = localStorage.getItem('sudoku.mistakes') === '1';
let hint: { chain: E.Step[]; at: number } | null = null;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const time = (s: number) => {
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- board and pad ----------
const board = $('board');
const cells = Array.from({ length: 81 }, (_, i) => {
  const b = document.createElement('button');
  b.className = 'cell';
  b.dataset.i = String(i);
  if (E.colOf(i) % 3 === 2 && E.colOf(i) < 8) b.classList.add('edge-r');
  if (E.rowOf(i) % 3 === 2 && E.rowOf(i) < 8) b.classList.add('edge-b');
  b.addEventListener('click', () => { selected = i; render(); });
  board.append(b);
  return b;
});
const pad = $('pad');
const keys = Array.from({ length: 9 }, (_, k) => {
  const b = document.createElement('button');
  b.className = 'num';
  b.innerHTML = `<b>${k + 1}</b><small></small>`;
  b.addEventListener('click', () => enter(k + 1));
  pad.append(b);
  return b;
});

function render() {
  const g = game;
  if (!g) return;
  const bad = E.conflicts(g.values);
  const sel = selected >= 0 ? g.values[selected] : 0;
  const step = hint ? hint.chain[hint.at] : null;
  // Candidates shown during a hint: replay the earlier steps so the picture matches the text.
  let hintCands: number[] | null = null;
  if (hint && step) {
    const v = g.values.slice();
    hintCands = E.candidates(v);
    for (let k = 0; k < hint.at; k++) E.applyStep(v, hintCands, hint.chain[k]);
  }
  cells.forEach((el, i) => {
    const v = g.values[i];
    const cls = el.classList;
    cls.toggle('given', !!g.puzzle[i]);
    cls.toggle('bad', !g.puzzle[i] && (bad.has(i) || (showMistakes && !!v && v !== g.solution[i])));
    cls.toggle('clash', bad.has(i) && !!g.puzzle[i]);
    cls.toggle('sel', i === selected && !step);
    cls.toggle('peer', !step && selected >= 0 && i !== selected && E.PEERS[selected].includes(i));
    cls.toggle('same', !step && !!sel && v === sel && i !== selected);
    cls.toggle('area', !!step && step.area.includes(i));
    cls.toggle('key', !!step && step.cells.includes(i));
    cls.toggle('target', !!step && step.remove.some(r => r.cell === i));
    const inPattern = !!step && !v && (step.cells.includes(i) || step.remove.some(r => r.cell === i));
    const notes = inPattern && hintCands ? hintCands[i] : g.notes[i];
    let html = '';
    if (v) html = `<span class="v">${v}</span>`;
    else if (notes) {
      html = '<span class="notes">' + Array.from({ length: 9 }, (_, k) => {
        const d = k + 1;
        if (!(notes & E.bit(d))) return '<i></i>';
        const gone = inPattern && step!.remove.some(r => r.cell === i && r.digit === d);
        return `<i class="${gone ? 'gone' : sel === d ? 'hot' : ''}">${d}</i>`;
      }).join('') + '</span>';
    }
    if (el.innerHTML !== html) el.innerHTML = html;
    el.setAttribute('aria-label', `Row ${E.rowOf(i) + 1} column ${E.colOf(i) + 1}, ${v || 'empty'}`);
  });
  keys.forEach((k, n) => {
    const left = 9 - g.values.filter(v => v === n + 1).length;
    k.querySelector('small')!.textContent = left > 0 ? String(left) : '✓';
    k.classList.toggle('full', left <= 0);
    k.classList.toggle('hot', sel === n + 1);
  });
  $('level').textContent = g.daily ? `Daily · ${E.LEVELS[g.level]}` : E.LEVELS[g.level];
  $('clock').textContent = time(g.elapsed);
  $('notes-btn').setAttribute('aria-pressed', String(noteMode));
  ($('undo-btn') as HTMLButtonElement).disabled = !g.history.length || g.done;

  $('hint').hidden = !hint;
  $('tools').hidden = !!hint;
  pad.hidden = !!hint;
  if (hint && step) {
    $('hint-name').textContent = step.name;
    $('hint-count').textContent = hint.chain.length > 1 ? `Step ${hint.at + 1} of ${hint.chain.length}` : '';
    $('hint-text').textContent = step.text;
    $('hint-next').textContent = step.place ? `Put in ${step.place.digit}` : 'Next step';
  }
}

function say(text: string) { $('tip').textContent = text; }

function persist() { if (game) store(GAME_KEY, game); }

function remember(g: Game) {
  g.history.push({ values: g.values.slice(), notes: g.notes.slice() });
  if (g.history.length > 200) g.history.shift();
}

function enter(d: number) {
  const g = game;
  if (!g || g.done || paused || hint) return;
  if (selected < 0) { say('Tap an empty cell first, then a number.'); return; }
  if (g.puzzle[selected]) { say('That number is part of the puzzle. Pick an empty cell.'); return; }
  if (noteMode) {
    if (g.values[selected]) { say('Erase this cell before adding notes.'); return; }
    remember(g);
    g.notes[selected] ^= E.bit(d);
    sounds.note();
  } else if (g.values[selected] === d) {
    remember(g);
    g.values[selected] = 0;
  } else {
    place(selected, d);
    return;
  }
  say('');
  persist();
  render();
}

function place(i: number, d: number) {
  const g = game!;
  remember(g);
  g.values[i] = d;
  g.notes[i] = 0;
  const clash = E.PEERS[i].some(p => g.values[p] === d);
  if (clash) {
    sounds.wrong();
    say(`There is already a ${d} in that row, column or box.`);
  } else if (showMistakes && d !== g.solution[i]) {
    sounds.wrong();
    say(`That ${d} is not right.`);
  } else {
    for (const p of E.PEERS[i]) g.notes[p] &= ~E.bit(d);
    sounds.place(d);
    say('');
    const finished = [E.ROWS[E.rowOf(i)], E.COLS[E.colOf(i)], E.BOXES[E.boxOf(i)]]
      .filter(u => u.every(c => g.values[c] === g.solution[c]));
    if (finished.length) {
      sounds.unit();
      for (const c of new Set(finished.flat())) flash(cells[c]);
    }
  }
  if (g.values.every((v, c) => v === g.solution[c])) win();
  else if (g.values.every(Boolean) && !clash) say('The grid is full but something is off. Tap Hint to find it.');
  persist();
  render();
}

function flash(el: HTMLElement) {
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

function erase() {
  const g = game;
  if (!g || g.done || paused || selected < 0 || g.puzzle[selected]) return;
  if (!g.values[selected] && !g.notes[selected]) return;
  remember(g);
  g.values[selected] = 0;
  g.notes[selected] = 0;
  say('');
  persist();
  render();
}

function undo() {
  const g = game;
  if (!g || g.done || paused) return;
  const s = g.history.pop();
  if (!s) return;
  g.values = s.values;
  g.notes = s.notes;
  hint = null;
  say('');
  persist();
  render();
}

function askHint() {
  const g = game;
  if (!g || g.done || paused) return;
  const wrong = g.values.findIndex((v, i) => v && v !== g.solution[i]);
  if (wrong >= 0) {
    g.hints++;
    selected = wrong;
    say(`The ${g.values[wrong]} highlighted here is wrong. Erase it, then carry on.`);
    persist();
    render();
    return;
  }
  const chain = E.hintChain(g.values);
  if (!chain.length) { say('No hint available for this position.'); return; }
  g.hints++;
  hint = { chain, at: 0 };
  say('');
  persist();
  render();
}

function hintNext() {
  if (!hint) return;
  const step = hint.chain[hint.at];
  if (step.place) {
    const { cell, digit } = step.place;
    hint = null;
    selected = cell;
    place(cell, digit);
  } else {
    hint.at++;
    render();
  }
}

function win() {
  const g = game!;
  g.done = true;
  const best = stats.best[g.level];
  // Times only count as a best without hints or the mistake check.
  const record = !g.hints && !g.checked && (best === null || g.elapsed < best);
  if (record) stats.best[g.level] = g.elapsed;
  stats.solved[g.level]++;
  if (g.daily && !stats.dailies.includes(g.daily)) stats.dailies.push(g.daily);
  store(STATS_KEY, stats);
  sounds.win();
  cells.forEach((el, i) => setTimeout(() => flash(el), (E.rowOf(i) + E.colOf(i)) * 45));
  const parts = [`${g.daily ? 'Daily puzzle' : E.LEVELS[g.level]} in ${time(g.elapsed)}.`];
  if (g.hints) parts.push(`${g.hints} hint${g.hints > 1 ? 's' : ''} used.`);
  else if (g.checked) parts.push('Mistake check was on.');
  else if (record && best !== null) parts.push('New best time.');
  else if (best !== null) parts.push(`Best: ${time(best)}.`);
  $('won-text').textContent = parts.join(' ');
  $('again-btn').textContent = `New ${E.LEVELS[g.level]} puzzle`;
  setTimeout(() => { if (game === g) $('won').hidden = false; }, 1100);
}

// ---------- screens ----------
function closeOverlays() { for (const id of ['menu', 'paused', 'won']) $(id).hidden = true; }

function begin(level: E.Level, daily: string | null = null) {
  const p = daily ? dailyPuzzle(daily) : newPuzzle(level);
  game = {
    level: p.level, daily, puzzle: p.puzzle, solution: p.solution, values: p.puzzle.slice(),
    notes: new Array(81).fill(0), history: [], elapsed: 0, hints: 0, done: false, checked: showMistakes,
  };
  selected = game.values.indexOf(0);
  noteMode = false;
  hint = null;
  paused = false;
  closeOverlays();
  say(stats.solved.some(Boolean) ? '' : 'Tap a cell, then a number. Each row, column and box needs 1 to 9 once. Stuck? Tap Hint.');
  persist();
  render();
}

function showMenu() {
  closeOverlays();
  const g = game;
  const running = !!g && !g.done;
  paused = true;
  const resume = $('resume-btn');
  resume.hidden = !running;
  if (running) resume.textContent = `Continue ${g!.daily ? 'daily' : E.LEVELS[g!.level]} · ${time(g!.elapsed)}`;
  const names = ['Singles only', 'Needs pointing pairs', 'Needs pairs and triples', 'Needs X-Wing or harder'];
  $('levels').replaceChildren(...E.LEVELS.map((name, i) => {
    const b = document.createElement('button');
    b.className = 'btn level';
    b.dataset.level = String(i);
    const best = stats.best[i];
    b.innerHTML = `<b>${name}</b><small>${names[i]}</small><em>${best === null ? '' : `Best ${time(best)}`}</em>`;
    b.addEventListener('click', () => begin(i as E.Level));
    return b;
  }));
  const d = today();
  $('daily-sub').textContent = stats.dailies.includes(d)
    ? `Solved today ✓ · ${stats.dailies.length} solved in all`
    : `${E.LEVELS[dailyLevel(d)]} today`;
  $('menu').hidden = false;
}

function resume() {
  paused = false;
  closeOverlays();
  render();
}

function pause() {
  if (!game || game.done || paused) return;
  paused = true;
  persist();
  $('paused').hidden = false;
}

$('menu-btn').addEventListener('click', showMenu);
$('resume-btn').addEventListener('click', resume);
$('daily-btn').addEventListener('click', () => {
  const d = today();
  if (game && game.daily === d && !game.done) resume();
  else begin(dailyLevel(d), d);
});
$('pause-btn').addEventListener('click', pause);
$('unpause-btn').addEventListener('click', resume);
$('newgame-btn').addEventListener('click', showMenu);
$('restart-btn').addEventListener('click', () => {
  const g = game!;
  g.values = g.puzzle.slice();
  g.notes.fill(0);
  g.history = [];
  g.elapsed = 0;
  g.hints = 0;
  g.checked = showMistakes;
  hint = null;
  say('');
  persist();
  resume();
});
$('again-btn').addEventListener('click', () => begin(game!.level));
$('change-btn').addEventListener('click', showMenu);
$('undo-btn').addEventListener('click', undo);
$('erase-btn').addEventListener('click', erase);
$('notes-btn').addEventListener('click', () => {
  noteMode = !noteMode;
  say(noteMode ? 'Notes on: numbers are pencilled in as possibilities.' : '');
  render();
});
$('hint-btn').addEventListener('click', askHint);
$('hint-next').addEventListener('click', hintNext);
$('hint-close').addEventListener('click', () => { hint = null; render(); });

const checkToggles = [...document.querySelectorAll<HTMLButtonElement>('.check-toggle')];
const showCheck = () => { for (const t of checkToggles) t.setAttribute('aria-checked', String(showMistakes)); };
for (const toggle of checkToggles) {
  toggle.addEventListener('click', () => {
    showMistakes = !showMistakes;
    try { localStorage.setItem('sudoku.mistakes', showMistakes ? '1' : '0'); } catch { /* storage blocked */ }
    if (showMistakes && game && !game.done) { game.checked = true; persist(); }
    showCheck();
    render();
  });
}
showCheck();

const muteButton = $('mute-btn');
const showMute = () => {
  muteButton.setAttribute('aria-pressed', String(isMuted()));
  muteButton.setAttribute('aria-label', isMuted() ? 'Unmute' : 'Mute');
};
muteButton.addEventListener('click', () => { setMuted(!isMuted()); showMute(); });
showMute();

document.addEventListener('keydown', e => {
  if (e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === 'm') { muteButton.click(); return; }
  if (!$('menu').hidden || !$('won').hidden) return;
  if (k === 'p' || k === 'escape') {
    if (hint) { hint = null; render(); } else if (paused) resume(); else pause();
    return;
  }
  if (paused) return;
  if ((e.ctrlKey && k === 'z') || k === 'u') { e.preventDefault(); undo(); return; }
  if (e.ctrlKey) return;
  if (k >= '1' && k <= '9') enter(Number(k));
  else if (k === 'backspace' || k === 'delete' || k === '0') erase();
  else if (k === 'n') $('notes-btn').click();
  else if (k === 'h') askHint();
  else if (k.startsWith('arrow') && !hint) {
    e.preventDefault();
    const from = selected < 0 ? 40 : selected;
    let r = E.rowOf(from), c = E.colOf(from);
    if (k === 'arrowup') r = (r + 8) % 9;
    if (k === 'arrowdown') r = (r + 1) % 9;
    if (k === 'arrowleft') c = (c + 8) % 9;
    if (k === 'arrowright') c = (c + 1) % 9;
    selected = r * 9 + c;
    render();
  }
});

setInterval(() => {
  if (!game || game.done || paused || document.hidden) return;
  game.elapsed++;
  $('clock').textContent = time(game.elapsed);
  if (game.elapsed % 5 === 0) persist();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); persist(); } });
window.addEventListener('pagehide', persist);

// ---------- start ----------
const saved = load<Game>(GAME_KEY);
if (saved && saved.values?.length === 81 && saved.solution?.length === 81 && !saved.done) {
  game = saved;
  selected = saved.values.indexOf(0);
  render();
} else {
  // A board behind the menu, so the screen is never empty.
  const p = newPuzzle(0);
  game = {
    level: 0, daily: null, puzzle: p.puzzle, solution: p.solution, values: p.puzzle.slice(),
    notes: new Array(81).fill(0), history: [], elapsed: 0, hints: 0, done: true,
  };
  render();
  showMenu();
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}

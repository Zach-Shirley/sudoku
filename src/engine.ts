// Pure Sudoku rules: solving, generating, grading by technique, and explaining one step.
// Cells are numbered 0..80, row by row. Candidates are bit masks: bit (d-1) means digit d.

export type Grid = number[]; // 81 values, 0 = empty
export type Level = 0 | 1 | 2 | 3;
export const LEVELS = ['Easy', 'Medium', 'Hard', 'Expert'] as const;

export const rowOf = (i: number) => Math.floor(i / 9);
export const colOf = (i: number) => i % 9;
export const boxOf = (i: number) => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const ALL = range(81);
export const ROWS = range(9).map(r => ALL.filter(i => rowOf(i) === r));
export const COLS = range(9).map(c => ALL.filter(i => colOf(i) === c));
export const BOXES = range(9).map(b => ALL.filter(i => boxOf(i) === b));
export const UNITS = [...ROWS, ...COLS, ...BOXES];
export const unitName = (u: number) => u < 9 ? `row ${u + 1}` : u < 18 ? `column ${u - 8}` : `box ${u - 17}`;
export const PEERS = ALL.map(i =>
  ALL.filter(j => j !== i && (rowOf(i) === rowOf(j) || colOf(i) === colOf(j) || boxOf(i) === boxOf(j))));
const sees = (a: number, b: number) => a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));

export const bit = (d: number) => 1 << (d - 1);
// Lookup tables for the 9-bit masks: how many bits, and which positions are set.
const BITS = range(512).map(m => range(9).filter(i => m & (1 << i)));
const SIZE = BITS.map(b => b.length);
export const digits = (m: number) => BITS[m].map(i => i + 1);
const count = (m: number) => SIZE[m];
export const cellName = (i: number) => `R${rowOf(i) + 1}C${colOf(i) + 1}`;
const list = (a: (string | number)[]) => a.length < 2 ? String(a[0]) : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function candidates(v: Grid): number[] {
  return v.map((x, i) => {
    if (x) return 0;
    let m = 511;
    for (const p of PEERS[i]) if (v[p]) m &= ~bit(v[p]);
    return m;
  });
}

/** Cells whose value repeats in a row, column or box. */
export function conflicts(v: Grid): Set<number> {
  const out = new Set<number>();
  v.forEach((x, i) => { if (x && PEERS[i].some(p => v[p] === x)) out.add(i); });
  return out;
}

/** Brute-force search. Returns up to `limit` solutions. With rng, tries digits in random order. */
export function solve(puzzle: Grid, limit = 2, rng?: Rng): Grid[] {
  const v = puzzle.slice();
  const out: Grid[] = [];
  if (conflicts(v).size) return out;
  const c = candidates(v);
  const go = (c: number[]) => {
    let best = -1, n = 10;
    for (let i = 0; i < 81; i++) {
      if (v[i]) continue;
      const k = count(c[i]);
      if (k < n) { best = i; n = k; if (k < 2) break; }
    }
    if (best < 0) { out.push(v.slice()); return; }
    const ds = digits(c[best]);
    if (rng) shuffle(ds, rng);
    for (const d of ds) {
      v[best] = d;
      const next = c.slice();
      next[best] = 0;
      for (const p of PEERS[best]) next[p] &= ~bit(d);
      go(next);
      v[best] = 0;
      if (out.length >= limit) return;
    }
  };
  go(c);
  return out;
}

export interface Mark { cell: number; digit: number }
export interface Step {
  name: string;
  tier: Level;
  text: string;
  /** Cells that form the pattern. */
  cells: number[];
  /** Rows/columns/boxes worth looking at. */
  area: number[];
  place?: Mark;
  remove: Mark[];
  /** Candidates that must already be ruled out for this step to be true. */
  needs: Mark[];
}

const absent = (cells: number[], mask: number): Mark[] =>
  cells.flatMap(cell => digits(mask).map(digit => ({ cell, digit })));

function removals(c: number[], cells: number[], mask: number): Mark[] {
  const out: Mark[] = [];
  for (const cell of cells) for (const digit of digits(c[cell] & mask)) out.push({ cell, digit });
  return out;
}

function placement(name: string, cell: number, digit: number, area: number[], text: string, needs: Mark[]): Step {
  return { name, tier: 0, text, cells: [cell], area, place: { cell, digit }, remove: [], needs };
}

function findSingle(v: Grid, c: number[]): Step | null {
  for (let u = 0; u < 27; u++) {
    let empty = 0, cell = -1;
    for (const i of UNITS[u]) if (!v[i]) { empty++; cell = i; }
    if (empty === 1 && count(c[cell]) === 1) {
      const d = digits(c[cell])[0];
      return placement('Last empty cell', cell, d, UNITS[u],
        `${cap(unitName(u))} has just one empty cell, and the only number missing from it is ${d}.`,
        absent([cell], 511 & ~bit(d)));
    }
  }
  // Boxes first: they are the easiest place to spot a hidden single.
  for (let n = 0; n < 27; n++) {
    const u = (n + 18) % 27;
    let once = 0, twice = 0;
    for (const i of UNITS[u]) { twice |= once & c[i]; once |= c[i]; }
    const only = once & ~twice;
    if (only) {
      const d = digits(only)[0];
      const at = UNITS[u].find(i => c[i] & bit(d))!;
      return placement('Hidden single', at, d, UNITS[u],
        `${cap(unitName(u))} needs a ${d}, and this is the only cell in it that can still take one.`,
        absent(UNITS[u].filter(i => i !== at), bit(d)));
    }
  }
  for (let i = 0; i < 81; i++) {
    if (!v[i] && count(c[i]) === 1) {
      const d = digits(c[i])[0];
      return placement('Naked single', i, d, [...PEERS[i], i],
        `Look at this cell's row, column and box. Every number except ${d} is ruled out, so it must be ${d}.`,
        absent([i], 511 & ~bit(d)));
    }
  }
  return null;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** For each unit and digit: a mask of the positions (0..8) in that unit where the digit still fits. */
function positions(c: number[]): number[] {
  const out = new Array<number>(27 * 9).fill(0);
  for (let u = 0; u < 27; u++) {
    const unit = UNITS[u];
    for (let k = 0; k < 9; k++) {
      for (const d of BITS[c[unit[k]]]) out[u * 9 + d] |= 1 << k;
    }
  }
  return out;
}
const cellsAt = (u: number, mask: number) => BITS[mask].map(k => UNITS[u][k]);

function findLocked(c: number[], pos: number[]): Step | null {
  // Pointing: in a box, a digit only fits on one line.
  for (let b = 0; b < 9; b++) {
    for (let d = 1; d <= 9; d++) {
      const m = pos[(b + 18) * 9 + d - 1];
      if (count(m) < 2 || count(m) > 3) continue;
      const first = BOXES[b][BITS[m][0]];
      let line = -1;
      // Box positions 0-2, 3-5, 6-8 are rows; every third position is a column.
      if (!(m & ~7) || !(m & ~56) || !(m & ~448)) line = rowOf(first);
      else if (!(m & ~73) || !(m & ~146) || !(m & ~292)) line = colOf(first) + 9;
      if (line < 0) continue;
      const remove = removals(c, UNITS[line].filter(i => boxOf(i) !== b), bit(d));
      if (remove.length) {
        const name = unitName(line);
        const at = cellsAt(b + 18, m);
        return {
          name: 'Pointing', tier: 1, cells: at, area: [...BOXES[b], ...UNITS[line]], remove,
          needs: absent(BOXES[b].filter(i => !at.includes(i)), bit(d)),
          text: `In box ${b + 1}, ${d} can only go in ${name}. So ${name} gets its ${d} inside this box, and ${d} can be ruled out in the rest of ${name}.`,
        };
      }
    }
  }
  // Claiming: on a line, a digit only fits inside one box.
  for (let u = 0; u < 18; u++) {
    for (let d = 1; d <= 9; d++) {
      const m = pos[u * 9 + d - 1];
      if (count(m) < 2 || count(m) > 3) continue;
      if ((m & ~7) && (m & ~56) && (m & ~448)) continue;
      const at = cellsAt(u, m);
      const b = boxOf(at[0]);
      const remove = removals(c, BOXES[b].filter(i => !UNITS[u].includes(i)), bit(d));
      if (remove.length) {
        return {
          name: 'Box line reduction', tier: 1, cells: at, area: [...UNITS[u], ...BOXES[b]], remove,
          needs: absent(UNITS[u].filter(i => !at.includes(i)), bit(d)),
          text: `In ${unitName(u)}, ${d} can only go inside box ${b + 1}. So that box gets its ${d} there, and ${d} can be ruled out in the rest of the box.`,
        };
      }
    }
  }
  return null;
}

function combos<T>(a: T[], k: number): T[][] {
  if (k === 0) return [[]];
  return a.flatMap((x, i) => combos(a.slice(i + 1), k - 1).map(rest => [x, ...rest]));
}

/** Calls `hit` for each way of choosing k items whose masks together have exactly k bits. */
function search<T>(items: number[], masks: number[], k: number, hit: (chosen: number[], union: number) => T | null): T | null {
  const chosen: number[] = [];
  const go = (from: number, union: number): T | null => {
    if (chosen.length === k) return count(union) === k ? hit(chosen, union) : null;
    for (let i = from; i < items.length; i++) {
      const next = union | masks[i];
      if (count(next) > k) continue;
      chosen.push(items[i]);
      const r = go(i + 1, next);
      chosen.pop();
      if (r) return r;
    }
    return null;
  };
  return go(0, 0);
}

function findSubset(c: number[], pos: number[]): Step | null {
  const items: number[] = [], masks: number[] = [];
  for (const k of [2, 3]) {
    const word = k === 2 ? 'pair' : 'triple';
    const num = k === 2 ? 'two' : 'three';
    for (let u = 0; u < 27; u++) {
      const empty = UNITS[u].filter(i => c[i]);
      if (empty.length <= k) continue;
      // Naked: k cells holding only k digits between them.
      items.length = masks.length = 0;
      for (const i of empty) if (count(c[i]) <= k) { items.push(i); masks.push(c[i]); }
      const naked = search<Step>(items, masks, k, (chosen, mask) => {
        const group = chosen.slice();
        const remove = removals(c, empty.filter(i => !group.includes(i)), mask);
        return remove.length ? {
          name: `Naked ${word}`, tier: 2, cells: group, area: UNITS[u], remove,
          needs: absent(group, 511 & ~mask),
          text: `${list(group.map(cellName))} can only hold ${list(digits(mask))}. Those ${num} cells will use up those ${num} numbers, so rule them out elsewhere in ${unitName(u)}.`,
        } : null;
      });
      if (naked) return naked;
      // Hidden: k digits that only fit in k cells.
      items.length = masks.length = 0;
      for (let d = 1; d <= 9; d++) {
        const m = pos[u * 9 + d - 1];
        if (m && count(m) <= k) { items.push(d); masks.push(m); }
      }
      const hidden = search<Step>(items, masks, k, (ds, where) => {
        const cells = cellsAt(u, where);
        const mask = ds.reduce((m, d) => m | bit(d), 0);
        const remove = removals(c, cells, 511 & ~mask);
        return remove.length ? {
          name: `Hidden ${word}`, tier: 2, cells, area: UNITS[u], remove,
          needs: absent(UNITS[u].filter(i => !cells.includes(i)), mask),
          text: `In ${unitName(u)}, the numbers ${list(ds)} only fit in ${list(cells.map(cellName))}. Those cells must hold them, so rule out everything else there.`,
        } : null;
      });
      if (hidden) return hidden;
    }
  }
  return null;
}

function findFish(c: number[], pos: number[], size: 2 | 3): Step | null {
  const items: number[] = [], masks: number[] = [];
  for (let d = 1; d <= 9; d++) {
    for (const [offset, coverOffset, baseWord, coverWord] of [
      [0, 9, 'rows', 'columns'], [9, 0, 'columns', 'rows'],
    ] as const) {
      items.length = masks.length = 0;
      for (let l = 0; l < 9; l++) {
        const m = pos[(l + offset) * 9 + d - 1];
        if (count(m) >= 2 && count(m) <= size) { items.push(l); masks.push(m); }
      }
      if (items.length < size) continue;
      const found = search<Step>(items, masks, size, (lines, union) => {
        const cells = lines.flatMap(l => cellsAt(l + offset, pos[(l + offset) * 9 + d - 1]));
        const covers = BITS[union];
        const coverCells = covers.flatMap(k => UNITS[k + coverOffset]);
        const remove = removals(c, coverCells.filter(i => !cells.includes(i)), bit(d));
        if (!remove.length) return null;
        const bs = list(lines.map(x => x + 1));
        const cs = list(covers.map(x => x + 1));
        return {
          name: size === 2 ? 'X-Wing' : 'Swordfish', tier: 3, cells, remove,
          needs: absent(lines.flatMap(l => UNITS[l + offset]).filter(i => !cells.includes(i)), bit(d)),
          area: [...lines.flatMap(l => UNITS[l + offset]), ...coverCells],
          text: `In ${baseWord} ${bs}, ${d} only fits in ${coverWord} ${cs}. Those ${baseWord} will take one ${d} in each of those ${coverWord}, so rule out ${d} everywhere else in ${coverWord} ${cs}.`,
        };
      });
      if (found) return found;
    }
  }
  return null;
}

function findXYWing(c: number[]): Step | null {
  const two = ALL.filter(i => count(c[i]) === 2);
  for (const p of two) {
    const wings = two.filter(i => sees(p, i) && count(c[i] & c[p]) === 1);
    for (const [a, b] of combos(wings, 2)) {
      const z = c[a] & c[b] & ~c[p];
      if (count(z) !== 1) continue;
      if ((c[a] & c[p]) === (c[b] & c[p])) continue;
      const remove = removals(c, ALL.filter(i => i !== p && i !== a && i !== b && sees(i, a) && sees(i, b)), z);
      if (!remove.length) continue;
      const d = digits(z)[0];
      const [x, y] = digits(c[p]);
      return {
        name: 'XY-Wing', tier: 3, cells: [p, a, b], remove, area: [p, a, b],
        needs: [p, a, b].flatMap(i => absent([i], 511 & ~c[i])),
        text: `${cellName(p)} is ${x} or ${y}. Whichever it is, one of ${cellName(a)} and ${cellName(b)} is forced to be ${d}. So any cell that sees both of those cannot be ${d}.`,
      };
    }
  }
  return null;
}

/** The easiest step available, using techniques up to `max`. */
export function findStep(v: Grid, c: number[], max: Level = 3): Step | null {
  const single = findSingle(v, c);
  if (single || max < 1) return single;
  const pos = positions(c);
  return findLocked(c, pos)
    ?? (max >= 2 ? findSubset(c, pos) : null)
    ?? (max >= 3 ? findFish(c, pos, 2) ?? findXYWing(c) ?? findFish(c, pos, 3) : null);
}

export function applyStep(v: Grid, c: number[], s: Step): void {
  if (s.place) {
    const { cell, digit } = s.place;
    v[cell] = digit;
    c[cell] = 0;
    for (const p of PEERS[cell]) c[p] &= ~bit(digit);
  }
  for (const r of s.remove) c[r.cell] &= ~bit(r.digit);
}

/**
 * Solves the way a person would. Returns the hardest technique tier needed,
 * or null if techniques up to `max` are not enough.
 */
export function grade(puzzle: Grid, max: Level = 3): Level | null {
  const v = puzzle.slice();
  const c = candidates(v);
  let tier: Level = 0;
  let left = v.filter(x => !x).length;
  while (left) {
    const s = findStep(v, c, max);
    if (!s) return null;
    if (s.tier > tier) tier = s.tier;
    if (s.place) left--;
    applyStep(v, c, s);
  }
  return tier;
}

/** Drops the earlier steps that the last one does not depend on, directly or indirectly. */
function relevant(chain: Step[]): Step[] {
  const key = (m: Mark) => m.cell * 10 + m.digit;
  const last = chain[chain.length - 1];
  const wanted = new Set(last.needs.map(key));
  const kept = [last];
  for (let i = chain.length - 2; i >= 0; i--) {
    if (!chain[i].remove.some(r => wanted.has(key(r)))) continue;
    kept.unshift(chain[i]);
    for (const n of chain[i].needs) wanted.add(key(n));
  }
  return kept;
}

/** The steps needed from this position to place the next number. */
export function hintChain(values: Grid): Step[] {
  const v = values.slice();
  const c = candidates(v);
  const out: Step[] = [];
  for (let n = 0; n < 60; n++) {
    const s = findStep(v, c);
    if (!s) return [];
    out.push(s);
    if (s.place) return relevant(out);
    applyStep(v, c, s);
  }
  return [];
}

export interface Puzzle { puzzle: Grid; solution: Grid; level: Level }

const EASY_CLUES = 40;

/** Removes numbers in symmetric pairs while a person can still solve it with techniques up to `level`. */
function dig(solution: Grid, level: Level, rng: Rng): Grid {
  const puzzle = solution.slice();
  let clues = 81;
  for (const i of shuffle(range(41), rng)) {
    if (level === 0 && clues <= EASY_CLUES) break;
    const pair = i === 40 ? [40] : [i, 80 - i];
    for (const j of pair) puzzle[j] = 0;
    if (grade(puzzle, level) === null) for (const j of pair) puzzle[j] = solution[j];
    else clues -= pair.length;
  }
  return puzzle;
}

/** A puzzle with one solution whose hardest needed technique is exactly `level`. */
export function generate(level: Level, rng: Rng = Math.random): Puzzle {
  for (;;) {
    const solution = solve(new Array(81).fill(0), 1, rng)[0];
    const puzzle = dig(solution, level, rng);
    if (grade(puzzle, level) === level) return { puzzle, solution, level };
  }
}

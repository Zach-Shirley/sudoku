// Gives out puzzles: Easy is made on the spot, the rest come from the graded bank,
// shuffled with symmetry moves that keep the single solution and the techniques needed.
import { BANK } from './bank';
import { generate, hashString, mulberry32, solve, type Grid, type Level, type Puzzle, type Rng } from './engine';

const order = (n: number, rng: Rng) => {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
/** A new order of 0..8 that keeps each group of three together. */
const lines = (rng: Rng) => order(3, rng).flatMap(band => order(3, rng).map(i => band * 3 + i));

export function transform(g: Grid, rng: Rng): Grid {
  const rows = lines(rng), cols = lines(rng), swap = rng() < 0.5, digit = order(9, rng);
  return g.map((_, i) => {
    const r = rows[Math.floor(i / 9)], c = cols[i % 9];
    const v = g[swap ? c * 9 + r : r * 9 + c];
    return v ? digit[v - 1] + 1 : 0;
  });
}

export const parse = (s: string): Grid => [...s].map(ch => (ch === '.' ? 0 : Number(ch)));

export function newPuzzle(level: Level, rng: Rng = Math.random): Puzzle {
  const bank = BANK[level];
  if (!bank.length) return generate(level, rng);
  const puzzle = transform(parse(bank[Math.floor(rng() * bank.length)]), rng);
  return { puzzle, solution: solve(puzzle, 1)[0], level };
}

/** The daily puzzle's level rotates through the week, Monday easiest. */
export function dailyLevel(date: string): Level {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return ([2, 0, 1, 1, 2, 2, 3] as Level[])[day];
}
export const dailyPuzzle = (date: string): Puzzle =>
  newPuzzle(dailyLevel(date), mulberry32(hashString(`sudoku-daily-${date}`)));

import { describe, expect, it } from 'vitest';
import * as E from '../src/engine';
import { BANK } from '../src/bank';
import { dailyPuzzle, newPuzzle, parse as parseBank } from '../src/puzzles';

const parse = (s: string) => [...s].map(ch => (ch === '.' ? 0 : Number(ch)));
const CLASSIC = parse(
  '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79');

const complete = (g: E.Grid) => E.UNITS.every(u => new Set(u.map(i => g[i])).size === 9 && u.every(i => g[i] > 0));

describe('solver', () => {
  it('solves a known puzzle with exactly one solution', () => {
    const s = E.solve(CLASSIC, 2);
    expect(s).toHaveLength(1);
    expect(complete(s[0])).toBe(true);
    expect(s[0].slice(0, 9).join('')).toBe('534678912');
  });
  it('finds several solutions when clues are missing', () => {
    expect(E.solve(new Array(81).fill(0), 2)).toHaveLength(2);
  });
  it('rejects a grid that breaks the rules', () => {
    const g = new Array(81).fill(0);
    g[0] = 5; g[1] = 5;
    expect(E.solve(g)).toHaveLength(0);
    expect([...E.conflicts(g)]).toEqual([0, 1]);
  });
});

describe('generator', () => {
  for (const level of [0, 1, 2, 3] as E.Level[]) {
    it(`${E.LEVELS[level]}: one solution, needs exactly that technique tier`, () => {
      const rng = E.mulberry32(100 + level);
      for (let n = 0; n < 3; n++) {
        const p = E.generate(level, rng);
        const sols = E.solve(p.puzzle, 2);
        expect(sols).toHaveLength(1);
        expect(sols[0]).toEqual(p.solution);
        expect(E.grade(p.puzzle)).toBe(level);
        if (level > 0) expect(E.grade(p.puzzle, (level - 1) as E.Level)).toBeNull();
        else expect(p.puzzle.filter(Boolean).length).toBeGreaterThanOrEqual(39);
      }
    }, 60000);
  }
});

describe('puzzle bank', () => {
  it('every stored puzzle has one solution and needs exactly its level', () => {
    for (const level of [1, 2, 3] as E.Level[]) {
      expect(BANK[level].length).toBeGreaterThanOrEqual(20);
      for (const s of BANK[level]) {
        expect(E.solve(parseBank(s), 2)).toHaveLength(1);
        expect(E.grade(parseBank(s))).toBe(level);
      }
    }
  }, 120000);
  it('shuffled copies keep one solution and the same level', () => {
    const rng = E.mulberry32(3);
    for (let n = 0; n < 24; n++) {
      const level = (n % 3) + 1 as E.Level;
      const p = newPuzzle(level, rng);
      expect(E.solve(p.puzzle, 2)).toEqual([p.solution]);
      expect(E.grade(p.puzzle)).toBe(level);
    }
  }, 60000);
  it('daily puzzle is the same every time for a date', () => {
    expect(dailyPuzzle('2026-12-11').puzzle).toEqual(dailyPuzzle('2026-12-11').puzzle);
    expect(dailyPuzzle('2026-12-12').puzzle).not.toEqual(dailyPuzzle('2026-12-11').puzzle);
  });
});

describe('techniques are sound', () => {
  it('no step ever places a wrong number or removes the right one', () => {
    const rng = E.mulberry32(7);
    const seen = new Set<string>();
    for (let n = 0; n < 60; n++) {
      const p = newPuzzle((n % 4) as E.Level, rng);
      const v = p.puzzle.slice();
      const c = E.candidates(v);
      while (v.includes(0)) {
        const s = E.findStep(v, c)!;
        expect(s).toBeTruthy();
        seen.add(s.name);
        if (s.place) expect(s.place.digit).toBe(p.solution[s.place.cell]);
        for (const r of s.remove) expect(r.digit).not.toBe(p.solution[r.cell]);
        E.applyStep(v, c, s);
      }
      expect(v).toEqual(p.solution);
    }
    expect(seen.size).toBeGreaterThan(6);
  }, 120000);
});

describe('hints', () => {
  it('shows only steps that the number depends on, and they hold up on their own', () => {
    const rng = E.mulberry32(17);
    let chains = 0, longest = 0;
    for (let n = 0; n < 45; n++) {
      const p = newPuzzle(((n % 3) + 1) as E.Level, rng);
      const v = p.puzzle.slice();
      while (v.includes(0)) {
        const chain = E.hintChain(v);
        const last = chain[chain.length - 1];
        const c = E.candidates(v);
        chain.forEach((s, k) => {
          // Everything the step relies on is really ruled out using only the steps shown.
          for (const m of s.needs) expect(c[m.cell] & E.bit(m.digit)).toBe(0);
          // And every earlier step feeds a later one.
          if (k < chain.length - 1) {
            expect(chain.slice(k + 1).some(later =>
              later.needs.some(m => s.remove.some(r => r.cell === m.cell && r.digit === m.digit)))).toBe(true);
          }
          E.applyStep(v.slice(), c, s);
        });
        expect(last.place!.digit).toBe(p.solution[last.place!.cell]);
        v[last.place!.cell] = last.place!.digit;
        chains++;
        longest = Math.max(longest, chain.length);
      }
    }
    expect(chains).toBeGreaterThan(500);
    expect(longest).toBeGreaterThan(2);
  }, 120000);

  it('always ends in a correct placement', () => {
    const p = newPuzzle(3, E.mulberry32(5));
    const v = p.puzzle.slice();
    while (v.includes(0)) {
      const chain = E.hintChain(v);
      const last = chain[chain.length - 1];
      expect(last.place!.digit).toBe(p.solution[last.place!.cell]);
      expect(chain.every(s => s.text.length > 20)).toBe(true);
      v[last.place!.cell] = last.place!.digit;
    }
  }, 60000);
});

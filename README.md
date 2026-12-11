# Sudoku

Play: https://zach-shirley.github.io/sudoku/

![A hint explaining an X-Wing](docs/screenshot.png)

- **Four levels, graded by technique.** Easy needs only singles. Medium needs pointing or box-line moves. Hard needs pairs or triples. Expert needs an X-Wing, XY-Wing or Swordfish.
- **One solution every time.** Easy puzzles are generated as you play; the other levels are shuffled from a bank of graded puzzles.
- **Hints that teach.** A hint names the technique, highlights the cells and explains each step up to the next number.
- An optional mistake check that turns wrong numbers red (off by default; times with it on don't count as a best).
- Notes, undo, pause, mute, best times, and a daily puzzle that is the same for everyone on the same date.
- Works offline and saves your game.

Keys: arrows move, 1-9 enter, N notes, Backspace erase, U undo, H hint, P pause, M mute.

## Development

```
npm install
npm run dev
npm test
npm run build
node scripts/smoke.mjs <folder-with-playwright>   # against `npm run preview`
npx vite-node scripts/bank.ts                     # rebuild the puzzle bank
```

All rights reserved; source is public to read.

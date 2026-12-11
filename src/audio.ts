// Small synthesised sounds. Nothing is created until the first sound after a tap.
let ctx: AudioContext | null = null;
let muted = localStorage.getItem('sudoku.muted') === '1';

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('sudoku.muted', m ? '1' : '0');
}

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine') {
  if (muted) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + length + 0.02);
  } catch { /* no audio available */ }
}

export const sounds = {
  place: (d: number) => tone(330 * 2 ** ((d - 1) / 12), 0, 0.16, 0.12, 'triangle'),
  note: () => tone(880, 0, 0.06, 0.05),
  wrong: () => { tone(160, 0, 0.2, 0.12, 'sawtooth'); },
  unit: () => [523, 659, 784].forEach((f, i) => tone(f, 0.08 + i * 0.06, 0.25, 0.08)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.11, 0.55, 0.11)),
};

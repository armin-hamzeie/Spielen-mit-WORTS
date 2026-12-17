// Short synthesized sounds (no audio files) and vibration, with a user setting.
const KEY = 'worts_sound';
let ctx: AudioContext | null = null;

export const soundOn = () => typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== 'off';
export const setSoundOn = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off');

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.12) {
  if (!ctx) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

type Cue = 'correct' | 'wrong' | 'tick' | 'go' | 'win' | 'tap';
const VIBRATE: Record<Cue, number | number[]> = { correct: 18, wrong: [40, 50, 40], tick: 8, go: 30, win: [30, 60, 30, 60, 60], tap: 8 };

/** Vibrates only after the user has touched the page (Chrome blocks it before and logs an error). */
export function buzz(pattern: number | number[]) {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  navigator.vibrate(pattern);
}

export function cue(c: Cue) {
  buzz(VIBRATE[c]);
  if (!soundOn()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    return;
  }
  switch (c) {
    case 'correct':
      tone(660, 0, 0.12, 'triangle');
      tone(990, 0.08, 0.18, 'triangle');
      break;
    case 'wrong':
      tone(220, 0, 0.22, 'sawtooth', 0.06);
      tone(165, 0.1, 0.25, 'sawtooth', 0.05);
      break;
    case 'tick':
      tone(520, 0, 0.08, 'square', 0.04);
      break;
    case 'go':
      tone(880, 0, 0.25, 'triangle');
      break;
    case 'win':
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.25, 'triangle'));
      break;
    case 'tap':
      tone(400, 0, 0.04, 'sine', 0.05);
      break;
  }
}

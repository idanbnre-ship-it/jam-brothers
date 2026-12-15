// ▶ on a mashup loop: plays its chords as a soft strummed guitar-ish sound (Web Audio, no files),
// one bar per chord, the loop twice. onChord(i) lights the chord that's sounding; stop() ends it at once.
let ctx = null, cur = null;

const MIDI = (pc, oct) => 12 * (oct + 1) + pc;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
// a guitar-like voicing: the root low, then the triad (and the octave) in the middle
function voicing({ root, quality }) {
  const third = quality === 'min' || quality === 'dim' ? 3 : 4, fifth = quality === 'dim' ? 6 : 7;
  const bass = MIDI(root, root >= 4 ? 2 : 3);
  return [bass, bass + fifth, bass + 12, bass + 12 + third, bass + 12 + fifth, bass + 24].map(hz);
}
function pluck(t, f, gain, dur) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle'; o2.type = 'sawtooth'; o.frequency.value = f; o2.frequency.value = f * 1.003;
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(4200, f * 8), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + dur);
  const g2 = ctx.createGain(); g2.gain.value = .25;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
  o.connect(g); o2.connect(g2).connect(g); g.connect(lp).connect(ctx.destination);
  o.start(t); o2.start(t); o.stop(t + dur + .05); o2.stop(t + dur + .05);
  return [o, o2];
}
function strum(t, freqs, gain, down = true, dur = 1.6) {
  const fs = down ? freqs : [...freqs].reverse();
  return fs.flatMap((f, i) => pluck(t + i * .018, f, gain * (i === 0 && down ? 1 : .75), dur));
}

export function stopChords() { cur?.stop(); }
export function playChords(loop, { bpm = 92, times = 2, onChord = () => {}, onEnd = () => {} } = {}) {
  stopChords();
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume?.();
  const beat = 60 / bpm, bar = beat * 4, t0 = ctx.currentTime + .08, nodes = [], timers = [];
  const seq = Array.from({ length: times }, () => loop).flat();
  seq.forEach((c, i) => {
    const t = t0 + i * bar, v = voicing(c);
    // down on 1, a lighter up on the "and" of 2, down on 3, up on 4
    nodes.push(...strum(t, v, .16, true, bar), ...strum(t + beat * 1.5, v, .07, false, .6), ...strum(t + beat * 2, v, .12, true, bar * .6), ...strum(t + beat * 3, v, .06, false, .6));
    timers.push(setTimeout(() => onChord(i % loop.length), (t - ctx.currentTime) * 1000));
  });
  timers.push(setTimeout(() => { if (cur === me) { cur = null; onChord(-1); onEnd(); } }, (seq.length * bar + .1) * 1000));
  const me = {
    stop() { timers.forEach(clearTimeout); nodes.forEach((n) => { try { n.stop(); } catch (e) { /* already stopped */ } }); if (cur === me) cur = null; onChord(-1); onEnd(); },
  };
  cur = me;
  return me;
}

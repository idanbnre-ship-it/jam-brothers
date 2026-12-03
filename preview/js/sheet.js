// Lyrics + chords sheet: detection of chord lines, rendering and transposition.
import { parseChord, parseProgression, dedupe, reduceRepeat, progName, NOTES } from './music.js';

// how guitarists usually name black keys: C# Eb F# Ab Bb
const COMMON = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const CHORD_RE = /^[A-G][#b]?(m|maj|min|dim|aug|sus|add|M)?[0-9]*(sus[24]?|add[0-9]+|maj[0-9]*|b5|#5|b9|#9|[0-9])*(\/[A-G][#b]?)?$/;
const FILLER_RE = /^(\||\/|-|–|\(|\)|x\d+|\d+x|×\d+|\.+|:\|?|\|:)$/i;
const TOKEN_RE = /([A-G][#b]?)([^\s/|()]*)(\/([A-G][#b]?))?/g;

export const isChordToken = (t) => CHORD_RE.test(t);

/** A line is a chord line if it has at least one chord and nothing but chords/fillers. */
export function isChordLine(line) {
  const toks = line.trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return false;
  let chords = 0;
  for (const t of toks) {
    if (isChordToken(t)) chords++;
    else if (!FILLER_RE.test(t)) return false;
  }
  return chords > 0;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function shiftNote(n, t, flats, bass = false) {
  const c = parseChord(n);
  if (!c) return n;
  const pc = (c.root + t + 120) % 12;
  return flats ? FLATS[pc] : bass ? NOTES[pc] : COMMON[pc]; // bass notes read better as sharps (E/G#)
}

/** Transpose one chord-line, keeping columns aligned as well as possible. */
export function transposeLine(line, t, flats) {
  if (!t) return line;
  let out = '', last = 0, debt = 0;
  line.replace(TOKEN_RE, (m, root, rest, _s, bass, idx) => {
    let gap = line.slice(last, idx);
    if (debt > 0) { const cut = Math.min(debt, Math.max(0, gap.length - 1)); gap = gap.slice(cut); debt -= cut; }
    const nm = shiftNote(root, t, flats) + rest + (bass ? '/' + shiftNote(bass, t, flats, true) : '');
    out += gap + nm;
    if (nm.length < m.length) out += ' '.repeat(m.length - nm.length);
    else debt += nm.length - m.length;
    last = idx + m.length;
    return m;
  });
  return out + line.slice(last);
}

/** Inline ChordPro style: "[Am]שלום [F]עולם" */
const inlineChords = (html, t, flats) => html.replace(/\[([^\]\s]{1,10})\]/g, (m, c) => isChordToken(c) ? `<span class="ichord">${esc(transposeLine(c, t, flats))}</span>` : m);

export function renderSheet(text, { transpose = 0 } = {}) {
  const flats = /[A-G]b/.test(text);
  return (text || '').split('\n').map((line) => {
    if (!line.trim()) return '<div class="sl gap"></div>';
    if (isChordLine(line)) {
      // each chord is isolated, so in a Hebrew (RTL) sheet the line flows right-to-left: first chord on the right
      const t = transposeLine(line.replace(/\s+$/, ''), transpose, flats);
      return `<div class="sl ch">${t.split(/(\s+)/).map((x) => (/\S/.test(x) ? `<bdi>${esc(x)}</bdi>` : x)).join('')}</div>`;
    }
    const hdr = /^\s*(\[?[^\[\]]{1,20}\]?:|\[[^\]]+\])\s*$/.test(line) && !/\[[A-G]/.test(line);
    return `<div class="sl ${hdr ? 'hd' : 'ly'}">${inlineChords(esc(line), transpose, flats)}</div>`;
  }).join('');
}

/** All chords in order (for key detection / mashup). */
export function sheetChords(text) {
  const out = [];
  for (const line of (text || '').split('\n')) {
    if (isChordLine(line)) out.push(...parseProgression(line.replace(/\/[A-G][#b]?/g, '')));
    for (const m of line.matchAll(/\[([^\]\s]{1,10})\]/g)) { const c = parseChord(m[1]); if (c && isChordToken(m[1])) out.push(c); }
  }
  return out;
}

/** Guess the main loop of a sheet: the most frequent 4-chord window (rotation-aware), fallback to opening chords. */
export function guessLoop(text) {
  const seq = dedupe(sheetChords(text));
  if (seq.length < 2) return null;
  if (seq.length < 4) return progName(seq);
  const counts = new Map();
  for (let i = 0; i + 4 <= seq.length; i++) {
    const w = seq.slice(i, i + 4);
    const k = progName(w);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return progName(reduceRepeat(parseProgression(best)));
}

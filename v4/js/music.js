// Music theory helpers: chord parsing, transposition, progression matching.
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const ENHARMONIC = { DB: 'C#', EB: 'D#', GB: 'F#', AB: 'G#', BB: 'A#', CB: 'B', FB: 'E', 'E#': 'F', 'B#': 'C' };

/** "F#m7" -> {root: 6, quality: 'min'} ; qualities: maj | min | dim */
export function parseChord(str) {
  const m = String(str).trim().match(/^([A-Ga-g])([#b♯♭]?)(.*)$/);
  if (!m) return null;
  let name = m[1].toUpperCase() + m[2].replace('♯', '#').replace('♭', 'b');
  name = ENHARMONIC[name.toUpperCase()] || name;
  const root = NOTES.indexOf(name);
  if (root < 0) return null;
  const rest = m[3].split('/')[0];
  let quality = 'maj';
  if (/^(dim|°|o(?!\w))/.test(rest) || /^m7b5/.test(rest)) quality = 'dim';
  else if (/^(m(?!aj)|min|-)/.test(rest)) quality = 'min';
  return { root, quality };
}

export function parseProgression(str) {
  return String(str || '')
    .split(/[\s,|–\-]+/)
    .map(parseChord)
    .filter(Boolean);
}

export const noteName = (pc, flats = false) => (flats ? NOTES_FLAT : NOTES)[((pc % 12) + 12) % 12];
export const chordName = (c, flats = false) => c ? noteName(c.root, flats) + (c.quality === 'min' ? 'm' : c.quality === 'dim' ? 'dim' : '') : '–';
export const progName = (seq, flats) => seq.map((c) => chordName(c, flats)).join(' ');
export const transpose = (c, t) => ({ root: (c.root + t + 120) % 12, quality: c.quality });
export const same = (a, b) => a && b && a.root === b.root && a.quality === b.quality;
const rotate = (arr, r) => arr.slice(r).concat(arr.slice(0, r));

/** Collapse "C G Am F C G Am F" -> "C G Am F" */
export function reduceRepeat(seq) {
  const n = seq.length;
  for (let p = 1; p < n; p++) {
    if (n % p) continue;
    if (seq.every((c, i) => same(c, seq[i % p]))) return seq.slice(0, p);
  }
  return seq;
}

/** Remove consecutive duplicates (also the wrap-around one for loops). */
export function dedupe(seq) {
  const out = [];
  for (const c of seq) if (!out.length || !same(out[out.length - 1], c)) out.push(c);
  return out;
}

function lcs(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = same(a[i - 1], b[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length];
}

/**
 * How well does `section` (a song's loop) fit the detected loop `det`?
 * Transposition- and rotation-invariant. Returns {score 0..1, t} where t transposes the section INTO the detected key.
 */
export function matchScore(det, section) {
  const d = reduceRepeat(dedupe(det)), s = reduceRepeat(dedupe(section));
  if (!d.length || !s.length) return { score: 0, t: 0 };
  let best = { score: 0, t: 0 };
  for (let t = 0; t < 12; t++) {
    const st = s.map((c) => transpose(c, t));
    for (let r = 0; r < st.length; r++) {
      const l = lcs(d, rotate(st, r));
      const score = (2 * l) / (d.length + s.length);
      if (score > best.score + 1e-9) best = { score, t };
    }
  }
  return best;
}

/** songs: [{title, artist, sections:[{name, chords}]}] */
export function findMatches(det, songs, minScore = 0.6) {
  const out = [];
  for (const song of songs) {
    let best = null;
    for (const sec of song.sections || []) {
      const seq = parseProgression(sec.chords);
      if (seq.length < 2) continue;
      const m = matchScore(det, seq);
      if (!best || m.score > best.score) best = { ...m, section: sec, seq };
    }
    if (best && best.score >= minScore) {
      out.push({ song, score: best.score, section: best.section, inKey: best.seq.map((c) => transpose(c, best.t)) });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Find a repeating loop in a stream of chord changes. */
export function detectLoop(history) {
  const seq = dedupe(history).slice(-16);
  if (seq.length < 3) return null;
  for (let p = 2; p <= 8; p++) {
    if (seq.length < p * 2 - 1) break;
    let ok = 0, n = 0;
    for (let i = p; i < seq.length; i++) { n++; if (same(seq[i], seq[i - p])) ok++; }
    if (n >= p - 1 && ok / n >= 0.75) return seq.slice(-p);
  }
  return seq.slice(-Math.min(4, seq.length));
}

// Krumhansl-Schmuckler key profiles
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) {
  const ma = a.reduce((x, y) => x + y) / 12, mb = b.reduce((x, y) => x + y) / 12;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return n / Math.sqrt(da * db || 1);
}
export function estimateKey(chroma) {
  let best = { root: 0, mode: 'maj', r: -2 };
  for (let k = 0; k < 12; k++) {
    const rot = Array.from({ length: 12 }, (_, i) => chroma[(i + k) % 12]);
    const rM = corr(rot, MAJ), rm = corr(rot, MIN);
    if (rM > best.r) best = { root: k, mode: 'maj', r: rM };
    if (rm > best.r) best = { root: k, mode: 'min', r: rm };
  }
  return best;
}
/** Key from a chord list (weights root+third+fifth). */
export function keyFromChords(seq) {
  const ch = new Array(12).fill(0);
  for (const c of seq) {
    ch[c.root] += 1.5; ch[(c.root + (c.quality === 'min' ? 3 : 4)) % 12] += 1; ch[(c.root + 7) % 12] += 1;
  }
  return estimateKey(ch);
}
export const keyName = (k) => k ? noteName(k.root, [5, 10, 3, 8, 1].includes(k.root)) + (k.mode === 'min' ? ' מינור' : ' מז׳ור') : '';

const ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
export function romanize(seq, key) {
  const tonic = key.mode === 'min' ? (key.root + 3) % 12 : key.root; // express relative to the major tonic
  return seq.map((c) => {
    const r = ROMAN[(c.root - tonic + 12) % 12];
    return c.quality === 'maj' ? r : r.toLowerCase().replace('b', 'b') + (c.quality === 'dim' ? '°' : '');
  });
}

export const NAMED = [
  { chords: 'C G Am F', name: 'ארבעת האקורדים (I–V–vi–IV)', desc: 'הפרוגרסיה הנפוצה בפופ – מאות שירים יושבים עליה' },
  { chords: 'C Am F G', name: 'פרוגרסיית שנות ה-50 (I–vi–IV–V)', desc: 'דו-וופ, Stand By Me ודומיו' },
  { chords: 'Am G F E', name: 'הקדנצה האנדלוסית', desc: 'מינור דרמטי – פלמנקו, Hit the Road Jack' },
  { chords: 'C F G', name: 'I–IV–V', desc: 'רוק, בלוז ופולק קלאסי' },
  { chords: 'Em G D A', name: 'vi–I–V–II', desc: 'Wonderwall / Boulevard of Broken Dreams' },
  { chords: 'C G Am Em F C F G', name: 'הקאנון של פכלבל', desc: 'אחת הפרוגרסיות המצוטטות בהיסטוריה' },
  { chords: 'Dm G C', name: 'ii–V–I', desc: 'הלב של הג׳אז' },
  { chords: 'D C G', name: 'I–bVII–IV', desc: 'רוק דרומי, Sweet Home Alabama' },
];
export function nameProgression(seq) {
  let best = null;
  for (const n of NAMED) {
    const m = matchScore(seq, parseProgression(n.chords));
    if (m.score >= 0.99 && (!best || m.score > best.score)) best = { ...n, score: m.score };
  }
  return best;
}

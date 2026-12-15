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

/** Hebrew saved as Windows-1255 and read as Latin-1 ("îé àîø" for "מי אמר"), as some lyrics arrive from LRCLIB:
 * bytes E0–FA are א–ת in order. Only text with no real Hebrew, where those accented letters are most of the letters,
 * is converted, so French or Spanish words stay as they are. */
export function fixHebrewMojibake(text) {
  const s = String(text || '');
  if (!s || /[\u0590-\u05FF]/.test(s)) return s;
  const moj = (s.match(/[\u00E0-\u00FA]/g) || []).length;
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (moj < 8 || moj < letters * 0.5) return s;
  return s.replace(/[\u00E0-\u00FA]/g, (c) => String.fromCharCode(0x05D0 + c.charCodeAt(0) - 0xE0));
}

export function renderSheet(text, { transpose = 0 } = {}) {
  text = fixHebrewMojibake(text);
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

/** the first pass through a chord sequence, up to where its first chord comes back
 *  (Bb Gm Eb F Bb Gm … → "Bb Gm Eb F"); with no return, the first 8. null if there are fewer than 2 chords. */
function firstPass(seq) {
  seq = dedupe(seq);
  if (seq.length < 2) return null;
  let end = seq.length;
  for (let i = 3; i < seq.length; i++) if (progName([seq[i]]) === progName([seq[0]])) { end = i; break; }
  return progName(seq.slice(0, Math.min(end, 8)));
}
export const writtenLoop = (text) => firstPass(sheetChords(text || ''));

const HEAD_RE = /^\s*\[?([^\[\]:\n]{1,20}?)\]?\s*:?\s*$/;
const labelOf = (line) => {
  const t = line.trim(); if (!t || isChordLine(t) || !(/^\[[^\]]+\]$/.test(t) || /:$/.test(t))) return null;
  const w = (HEAD_RE.exec(t) || [])[1]; if (!w) return null;
  return /פזמון|chorus|refrain|רפרין/i.test(w) ? 'פזמון' : /בית|verse/i.test(w) ? 'בית' : /גשר|bridge/i.test(w) ? 'גשר' : null;
};

/** Up to 3 chord sequences as they are written: the verse, the chorus (a labeled "פזמון", or an unlabeled stanza whose
 *  chords come back later and differ from the verse), and a bridge when labeled. [{ name, chords }] – [] if none. */
export function writtenLoops(text) {
  const blocks = [{ name: null, lines: [] }];
  for (const line of String(text || '').split('\n')) {
    const lb = labelOf(line);
    if (lb) { blocks.push({ name: lb, lines: [] }); continue; }
    if (!line.trim()) { if (blocks[blocks.length - 1].lines.length) blocks.push({ name: null, lines: [] }); continue; }
    blocks[blocks.length - 1].lines.push(line);
  }
  const bl = blocks.map((b) => ({ name: b.name, loop: firstPass(sheetChords(b.lines.join('\n'))) })).filter((b) => b.loop);
  if (!bl.length) return [];
  const count = new Map(); bl.forEach((b) => count.set(b.loop, (count.get(b.loop) || 0) + 1));
  const out = []; const add = (name, loop) => { if (loop && !out.some((x) => x.chords === loop) && out.length < 3) out.push({ name, chords: loop }); };
  const verse = bl.find((b) => b.name === 'בית') || bl[0];
  add('בית', verse.loop);
  const chorus = bl.find((b) => b.name === 'פזמון') || bl.find((b) => !b.name && b.loop !== verse.loop && count.get(b.loop) > 1);
  if (chorus) add('פזמון', chorus.loop);
  const bridge = bl.find((b) => b.name === 'גשר'); if (bridge) add('גשר', bridge.loop);
  if (out.length === 1) { const whole = writtenLoop(text); out[0].name = whole === out[0].chords || !whole ? 'מהשיר' : 'בית'; }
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

// ---- cleaning a page copied from a chords site (Tab4u, Ultimate Guitar…)
// Rule #1: a line that has ANY chord in it is never touched. Only short lines with no chords that look like
// site UI (print / share / views / copyright …) are dropped. If the chord count changes, the original is kept.
const JUNK_RE = [
  /^(הדפס(ה)?|שתף|שיתוף|שתפו|העתק|מועדפים|הוסף למועדפים|הוספה למועדפים|דווח(ו)? על טעות|דיווח על טעות|תגובות|הוסף תגובה|כניסה|התחברות|הרשמה|חזרה|לכל השירים|לכל השירים של.*|שירים נוספים.*|עוד שירים.*|גלילה( אוטומטית)?|מהירות גלילה|גודל (גופן|טקסט)|הגדל|הקטן|שנה טון|שינוי טון|טרנספוזיציה|הורד טון|העלה טון|אקורדים בלבד|מילים בלבד|הצג אקורדים|הסתר אקורדים|פרסומת|מודעה|tab4u(\.com)?|טאב4יו|tab 4 u)[\s:.!]*$/i,
  /^(print|share|favorites?|add to favorites|report( bad tab)?|comments?|log ?in|sign ?up|autoscroll|font size|transpose|show chords|hide chords|ultimate[- ]guitar(\.com)?|advertisement|ad)[\s:.!]*$/i,
  /^\d[\d,.]*\s*(צפיות|views|כניסות)?$/i,                    // view counters / stray numbers
  /^(https?:\/\/|www\.)\S+$/i,                                  // links
  /(©|כל הזכויות|all rights reserved|copyright)/i,
  /^(מילים( ולחן)?|לחן|ביצוע|עיבוד|tabbed by|author|difficulty|tuning)\s*:.{0,40}$/i,
];
const chordCount = (text) => text.split('\n').reduce((n, l) => n + (l.match(/\[[^\]\n]+\]/g) || []).length + l.trim().split(/\s+/).filter(isChordToken).length, 0);
const hasChord = (line) => /\[[^\]\n]+\]/.test(line) || line.trim().split(/\s+/).some(isChordToken);

/** Returns { text, removed } – removed = how many junk lines were dropped. */
export function cleanPastedSheet(raw, { title = '', artist = '' } = {}) {
  const src = (raw || '').replace(/\r/g, '').replace(/ /g, ' ').replace(/[‎‏‪-‮]/g, '');
  const norm = (s) => s.trim().toLowerCase().replace(/[\s\-–—|·•:]+/g, ' ');
  const tops = new Set([title, artist, `${title} ${artist}`, `${artist} ${title}`].filter(Boolean).map(norm));
  let removed = 0;
  const out = src.split('\n').filter((line, i) => {
    const t = line.trim();
    if (!t || hasChord(line)) return true;                     // keep blank lines (spacing) and anything with chords
    if (t.length > 60) return true;                            // long lines are lyrics
    if (i < 8 && tops.has(norm(t))) { removed++; return false; } // the song's name / artist repeated at the top
    if (JUNK_RE.some((re) => re.test(t))) { removed++; return false; }
    if (!/[\p{L}\p{N}]/u.test(t)) { removed++; return false; } // icons / separators only
    return true;
  });
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (chordCount(text) !== chordCount(src)) return { text: src.trim(), removed: 0 }; // safety net: never lose a chord
  return { text, removed };
}

// ---- words vs chords: song.sheet holds the words, song.chords a sheet with chords (from a chords site)
/** enough chords in a text to call it a chords sheet */
export const hasChordsIn = (text) => sheetChords(text || '').length >= 4;
/** the words of a chords sheet: chord lines and [Am] marks taken out */
export function lyricsFrom(text) {
  return String(text || '').split('\n').filter((l) => !isChordLine(l))
    .map((l) => l.replace(/\[([^\]\s]{1,10})\]/g, (m, c) => (isChordToken(c) ? '' : m)).replace(/\s+$/, ''))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** what to show / play: the chords when there are, else the words */
export const playText = (s) => s.chords || s.sheet || (s.sections || []).map((x) => `${x.name ? x.name + ':' : ''}\n${x.chords}`).join('\n\n');
export const hasText = (s) => !!(String(s.sheet || '').trim() || String(s.chords || '').trim());
/** a pasted text goes where it belongs: with chords → chords, without → words. Returns 'ch' or 'ly'. */
export function putSheet(s, text) {
  if (hasChordsIn(text)) { s.chords = text; return 'ch'; }
  s.sheet = text; delete s.lyricsOnly; return 'ly';
}

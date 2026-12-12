// Hebrew ↔ Latin spelling of names: a consonant skeleton of the letters and their usual transliterations,
// plus the vowels Hebrew writes (י as i/y, ו as o/u; a and e are left out on both sides),
// so "אביב גפן" and "Aviv Geffen" (or "החלונות הגבוהים" and "Hachalonot Hagvohim") come out alike.
export const hebrew = (s) => /[֐-׿]/.test(s || ''), latin = (s) => /[a-z]/i.test(s || '');
const HE_SK = { 'ה': 'K', 'ח': 'K', 'כ': 'K', 'ך': 'K', 'ק': 'K', 'ב': 'B', 'פ': 'P', 'ף': 'P', 'ס': 'S', 'ש': 'S', 'צ': 'S', 'ץ': 'S', 'ז': 'Z', 'ט': 'T', 'ת': 'T', 'ג': 'G', 'ד': 'D', 'ל': 'L', 'מ': 'M', 'ם': 'M', 'נ': 'N', 'ן': 'N', 'ר': 'R', 'י': 'I', 'ו': 'U' };
const LA_SK = [[/tsh|ts|tz|sh|s|x/g, 'S'], [/ch|kh|ck|h|k|q|c/g, 'K'], [/ph|f|p/g, 'P'], [/th|t/g, 'T'], [/j|g/g, 'G'], [/b|v|w/g, 'B'], [/z/g, 'Z'], [/d/g, 'D'], [/l/g, 'L'], [/m/g, 'M'], [/n/g, 'N'], [/r/g, 'R'], [/i|y/g, 'I'], [/o|u/g, 'U']];
export function skeleton(s) {
  s = String(s || '').toLowerCase();
  if (hebrew(s)) s = [...s.replace(/ה(?=[\s,-]|$)/g, '')].map((c) => HE_SK[c] || '').join(''); // a final ה is silent (שלמה, Shlomo)
  else for (const [re, to] of LA_SK) s = s.replace(re, to);
  return s.replace(/[^A-Z]/g, '').replace(/(.)\1+/g, '$1'); // doubled sounds count once ("Geffen", "הח")
}
// Hebrew skeleton h against Latin skeleton l: a vowel the Latin spelling has and Hebrew didn't write ("שלמה",
// "Shlomo") is free; anything else costs 1. prefix: the best match against any start of the other string.
function wdist(h, l, prefix) {
  const free = (c) => c === 'I' || c === 'U';
  const m = [Array.from({ length: l.length + 1 }, (_, j) => 0)];
  for (let j = 1; j <= l.length; j++) m[0][j] = m[0][j - 1] + (free(l[j - 1]) ? 0 : 1);
  for (let i = 1; i <= h.length; i++) {
    m[i] = [m[i - 1][0] + 1];
    for (let j = 1; j <= l.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + (free(l[j - 1]) ? 0 : 1), m[i - 1][j - 1] + (h[i - 1] === l[j - 1] ? 0 : 1));
  }
  if (!prefix) return m[h.length][l.length];
  return prefix === 'l' ? Math.min(...m[h.length]) : Math.min(...m.map((r) => r[l.length]));
}
// א and ע at the start of a word stand for a vowel, which the skeleton drops: "אריק" (Arik) would read like
// "ריק" and match "Richie". So a name in one script starts with a vowel exactly when it does in the other.
const vowelStart = (w) => (hebrew(w) ? /^[אע]/.test(w) : /^[aeiou]/i.test(w));
const startsAlike = (a, b) => vowelStart(String(a).trim()) === vowelStart(String(b).trim());
const split = (a, b) => (hebrew(a) ? [skeleton(a), skeleton(b), 'l'] : [skeleton(b), skeleton(a), 'h']);
/** the same name written in Hebrew and in Latin letters (short names must match exactly) */
export function spelledAlike(a, b) {
  if (!a || !b || hebrew(a) === hebrew(b) || !startsAlike(a, b)) return false;
  const [h, l] = split(a, b);
  return h.length >= 3 && l.length >= 3 && wdist(h, l) <= Math.floor(h.length / 8);
}
/** search: what was typed so far is the start of the name, or of one of its later words, in the other script
 *  ("אביב ג", "גפן" or "שלמה" → Aviv Geffen / Shlomo Artzi) */
export function nameStartsLike(q, name) {
  if (!q || !name || hebrew(q) === hebrew(name)) return false;
  // typed in Latin letters: vowels are free against Hebrew (which mostly doesn't write them), so a short word is
  // almost only consonants and matches too much ("queen" = K·N = "כנען"). Ask for 3 consonants first.
  const sk = skeleton(q);
  if (sk.length < 3 || (!hebrew(q) && sk.replace(/[IU]/g, '').length < 3)) return false;
  const words = String(name).split(/\s+/);
  return words.some((w, i) => { if (!startsAlike(q, w)) return false; const [h, l, side] = split(q, words.slice(i).join(' ')); return wdist(h, l, side) === 0; }) || spelledAlike(q, name);
}

// 🧩 Verse / chorus: split plain lyrics into stanzas and label them ("בית 1:", "פזמון:").
// Stanzas come from blank lines; when there are none, from the pauses in LRCLIB's timed lyrics;
// when there are neither, from runs of lines that come back. A stanza heard twice or more is the chorus.
// Returns the labeled text, or '' when there's nothing sensible to add (one stanza, or already labeled).

const HEAD = /^\s*(\[?[^\[\]]{1,20}\]?:|\[[^\]]+\])\s*$/;
const key = (l) => String(l).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "[01:23.45] words" → [{ t: seconds, text }] */
function parseLrc(lrc) {
  const out = [];
  for (const raw of String(lrc || '').split('\n')) {
    const m = raw.match(/^\s*\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (m) out.push({ t: +m[1] * 60 + +m[2], text: m[3].trim() });
  }
  return out;
}

const byBlank = (lines) => {
  const blocks = [[]];
  for (const l of lines) { if (l.trim()) blocks[blocks.length - 1].push(l); else if (blocks[blocks.length - 1].length) blocks.push([]); }
  return blocks.filter((b) => b.length);
};

// a pause much longer than the usual line-to-line time starts a new stanza; an empty timed line does too
function bySync(lines, synced) {
  const ts = parseLrc(synced);
  const words = ts.filter((x) => x.text);
  if (words.length < 4 || words.length !== lines.length) return null;
  const gaps = words.slice(1).map((x, i) => x.t - words[i].t).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)] || 3;
  const limit = Math.max(4, med * 1.8, med + 2.5);
  const blocks = [[lines[0]]];
  let k = ts.indexOf(words[0]);
  for (let i = 1; i < words.length; i++) {
    const j = ts.indexOf(words[i], k + 1);
    const emptyBetween = ts.slice(k + 1, j).some((x) => !x.text);
    if (emptyBetween || words[i].t - words[i - 1].t > limit) blocks.push([]);
    blocks[blocks.length - 1].push(lines[i]);
    k = j;
  }
  return blocks;
}

// no breaks at all: the longest run of 2+ lines that comes back is the chorus; split around its copies
function byRepeat(lines) {
  const ks = lines.map(key), n = lines.length;
  for (let len = Math.min(8, Math.floor(n / 2)); len >= 2; len--) {
    for (let i = 0; i + len <= n; i++) {
      const run = ks.slice(i, i + len).join('\n');
      const at = [];
      for (let j = 0; j + len <= n; j++) if (ks.slice(j, j + len).join('\n') === run && (!at.length || j >= at[at.length - 1] + len)) at.push(j);
      if (at.length < 2) continue;
      const blocks = []; let p = 0;
      for (const j of at) { if (j > p) blocks.push(lines.slice(p, j)); blocks.push(lines.slice(j, j + len)); p = j + len; }
      if (p < n) blocks.push(lines.slice(p));
      return blocks;
    }
  }
  return null;
}

// how much of block a is inside block b (by lines)
const overlap = (a, b) => { const s = new Set(b.map(key)); return a.filter((l) => s.has(key(l))).length / a.length; };

export function structureLyrics(plain, synced) {
  const lines = String(plain || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  if (lines.some((l) => l && HEAD.test(l))) return '';              // already has its own labels
  const words = lines.filter(Boolean);
  if (words.length < 4) return '';
  let blocks = byBlank(lines);
  if (blocks.length < 2) blocks = bySync(words, synced) || byRepeat(words) || blocks;
  if (blocks.length < 2) return '';
  // the chorus: a stanza whose lines come back in another stanza (allowing a changed line or two)
  const isChorus = blocks.map((b, i) => b.length >= 2 && blocks.some((c, j) => j !== i && c.length >= 2 && overlap(b, c) >= 0.6 && overlap(c, b) >= 0.6));
  // labels in the song's own language, so they read the right way inside its sheet
  const [verse, chorus] = /[\u0590-\u05FF]/.test(plain) ? ['בית', 'פזמון'] : ['Verse', 'Chorus'];
  let v = 0;
  const label = blocks.map((b, i) => (isChorus[i] ? `${chorus}:` : `${verse} ${++v}:`));
  if (v === 1) label[label.indexOf(`${verse} 1:`)] = `${verse}:`;
  return blocks.map((b, i) => `${label[i]}\n${b.join('\n')}`).join('\n\n');
}

// verse headers the user typed: "בית 2:", "[Verse 3]", "בית:" …
const VERSE = /^(\s*\[?\s*)(בית|verse)(\s*)(\d+)?(\s*\]?\s*:?\s*)$/i;
/** after a hand edit: when verse numbers repeat or skip ("בית 1", "בית 1", "בית 3"), number them all in order of appearance */
export function renumberVerses(text) {
  const lines = String(text || '').split('\n');
  const at = lines.map((l, i) => (VERSE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (at.length < 2) return text;
  const nums = at.map((i) => +(lines[i].match(VERSE)[4] || 0));
  if (nums.every((n, k) => n === k + 1)) return text;
  at.forEach((i, k) => { lines[i] = lines[i].replace(VERSE, (m, a, w, sp, n, b) => `${a}${w}${sp || ' '}${k + 1}${b}`); });
  return lines.join('\n');
}

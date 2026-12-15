// Higher-level data helpers on top of db.js
import * as db from './db.js';
import { LIBRARY } from './library.js';
import * as spotify from './spotify.js';

export const isHebrew = (s) => /[֐-׿]/.test(s || '');
const norm = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const songKey = (t, a) => norm(t) + '|' + norm(a);
export const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/** songs in the repertoire (a deleted song is only marked `removed`, so past jams still show it) */
export const allSongs = async () => (await db.getAll('songs')).filter((s) => !s.removed);

// redraw the page for a change made in the background, unless a full-screen search is open over it
const refreshSoon = () => { if (!document.querySelector('.search.full')) import('./ui.js').then((m) => m.refresh()).catch(() => {}); };

/** a song title without its bracketed extras: "Song (Remastered 2003)" → "Song" */
export const cleanTitle = (t) => String(t || '').replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ').replace(/\s+/g, ' ').trim() || String(t || '').trim();

/** once per start: songs saved before titles were cleaned lose their brackets too */
export async function cleanStoredTitles() {
  let n = 0;
  for (const x of await db.getAll('songs')) {
    const t = cleanTitle(x.title);
    if (x.title && t !== x.title) { x.title = t; await db.put('songs', x); n++; }
  }
  if (n) refreshSoon();
}

export async function ensureSong(s) {
  s = { ...s, title: cleanTitle(s.title) };
  const songs = await db.getAll('songs');
  const ex = songs.find((x) => (s.id && x.id === s.id) || (s.spotifyId && x.spotifyId === s.spotifyId) || songKey(x.title, x.artist) === songKey(s.title, s.artist) || (x.artistAlt && songKey(x.title, x.artistAlt) === songKey(s.title, s.artist)) || (x.titleAlt && songKey(x.titleAlt, x.artistAlt || x.artist) === songKey(s.title, s.artist)));
  if (ex) {
    let changed = false;
    for (const k of ['spotifyId', 'spotifyUri', 'artwork', 'preview']) if (!ex[k] && s[k]) { ex[k] = s[k]; changed = true; }
    if (!ex.sections?.length && s.sections?.length) { ex.sections = s.sections; changed = true; }
    if (ex.removed) { delete ex.removed; delete ex.removedAt; delete ex.tryOut; changed = true; }
    if (changed) await db.put('songs', ex);
    return ex;
  }
  const song = {
    id: db.uid(), title: s.title, artist: (s.artist || '').trim(),
    spotifyId: s.spotifyId || null, spotifyUri: s.spotifyUri || null, artwork: s.artwork || null, preview: s.preview || null,
    sections: s.sections || [], favorite: false,
    lang: isHebrew(s.title + ' ' + (s.artist || '')) ? 'he' : 'en',
    addedAt: new Date().toISOString(),
  };
  await db.put('songs', song);
  // look its words up right away (a strip shows the search; the song sheet and the jam queue show it too)
  // first the artist's Hebrew name when it came in Latin letters (the words are then searched with it too)
  if (navigator.onLine) import('./autolyrics.js').then(async (m) => {
    if (await m.fixArtist(song).catch(() => false)) { const f = await db.get('songs', song.id); if (f) song.artist = f.artist; refreshSoon(); }
    m.startLyricsJob([song], 1);
  }).catch(() => {});
  return song;
}

// ── search by lyrics: a few words someone remembers from the song find it (chord lines are skipped).
// Returns the line that matched (to show under the title), or ''. Needs at least 3 letters.
const lnorm = (s) => String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const CHORDY = /^\s*([A-G][#b]?(m|maj|min|dim|aug|sus|add)?\d*(\/[A-G][#b]?)?\s*|[|:\-x\d()]+\s*)+$/;
// A word counts only as a whole word, or with Hebrew prefix letters stuck to it (ו/ה/ש/כ/ל/ב/מ: "כשהיא" has "היא");
// the last word may still be half typed. Returns the matching line (two lines joined with " / " when the words
// run across a line break), so the quote always shows what was searched for.
const PRE = /^[והשכלבמ]{0,3}$/;
const wordIs = (tok, w, last) => {
  const k = tok.indexOf(w);
  if (k < 0 || !PRE.test(tok.slice(0, k)) || (k > 0 && !/[א-ת]/.test(w))) return false;
  return last ? true : tok.length === k + w.length;
};
export function lyricHit(song, q) {
  const words = lnorm(q).split(' ').filter(Boolean);
  const words0 = song.sheet || song.chords; // the words, or the words inside the chords sheet
  if (words.join('').length < 3 || !words0) return '';
  const lines = String(words0).split('\n').filter((l) => l.trim() && !CHORDY.test(l) && !/^\s*[^:]{0,24}:\s*$/.test(l));
  const toks = lines.map((l) => lnorm(l).split(' ').filter(Boolean));
  const n = words.length;
  // 1. the words in the order typed, one after another (also running into the next line)
  for (let i = 0; i < toks.length; i++) {
    const run = [...toks[i], ...(toks[i + 1] || [])];
    for (let k = 0; k < toks[i].length; k++) {
      if (words.every((w, m) => run[k + m] && wordIs(run[k + m], w, m === n - 1))) {
        return k + n > toks[i].length ? `${lines[i].trim()} / ${lines[i + 1].trim()}` : lines[i].trim();
      }
    }
  }
  // 2. all the words in one line, in any order ("נושבת הרוח" finds "והרוח נושבת"); only for real words (3+ letters)
  const real = words.filter((w) => w.length >= 3);
  if (n < 2 || real.length < n) return '';
  for (let i = 0; i < toks.length; i++) if (words.every((w, m) => toks[i].some((t) => wordIs(t, w, m === n - 1)))) return lines[i].trim();
  return '';
}

export async function searchLocal(q) {
  const nq = norm(q);
  if (!nq) return [];
  const mine = (await allSongs()).map((s) => ({ ...s, source: 'mine' }));
  const keys = new Set(mine.map((s) => songKey(s.title, s.artist)));
  const lib = LIBRARY.filter((s) => !keys.has(songKey(s.title, s.artist))).map((s) => ({ ...s, source: 'library' }));
  const byName = [...mine, ...lib].filter((s) => norm(s.title + ' ' + s.artist).includes(nq));
  // our songs whose lyrics have these words (after the name matches)
  const byWords = mine.filter((s) => !byName.includes(s)).map((s) => ({ ...s, hit: lyricHit(s, q) })).filter((s) => s.hit);
  // an artist's name brings all their songs we have (not just the first few)
  const artistQ = byName.some((x) => norm(x.artist) === nq || norm(x.artist).includes(nq));
  return [...byName.slice(0, artistQ ? 40 : 6), ...byWords.slice(0, 6)];
}

// iTunes Search API via JSONP (works without CORS, no key needed) – the default autocomplete before Spotify is connected.
export function itunes(q, limit = 8) {
  return new Promise((resolve, reject) => {
    const cb = 'itunes_cb_' + Math.random().toString(36).slice(2);
    const script = document.createElement('script');
    const done = () => { delete window[cb]; script.remove(); clearTimeout(timer); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, 6000);
    window[cb] = (j) => {
      done();
      resolve((j.results || []).map((t) => ({ title: t.trackName, artist: t.artistName, artwork: t.artworkUrl100?.replace('100x100', '120x120'), preview: t.previewUrl || null, genre: t.primaryGenreName || '', source: 'itunes' })));
    };
    script.onerror = () => { done(); reject(new Error('network')); };
    script.src = `https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: String(limit), country: 'IL', callback: cb })}`;
    document.head.appendChild(script);
  });
}

// asks for many results: an artist's name ("ניר כנען") should bring a good part of their songs, not 8.
// The same song appears several times (album, single, live): keep one of each.
export async function searchOnline(q, max = 30) {
  let list = null;
  if (spotify.isConnected()) { try { list = await spotify.search(q, 50); } catch (e) { console.warn(e); } }
  if (!list) list = await itunes(q, 50);
  const seen = new Set();
  return list.filter((s) => { const k = songKey(s.title, s.artist); if (!s.title || seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}

/** Album cover for a song that has none: one iTunes lookup per song, remembered (misses too), saved onto our copy of the song. */
const artMemo = new Map();
export function artworkFor(s) {
  if (s?.artwork) return Promise.resolve(s.artwork);
  if (!s?.title) return Promise.resolve(null);
  const k = songKey(s.title, s.artist);
  if (!artMemo.has(k)) artMemo.set(k, (async () => {
    const c = await db.kvGet('art:' + k);
    if (c !== undefined) return c;
    let r;
    try { r = await itunes(`${s.title} ${s.artist || ''}`.trim()); } catch { artMemo.delete(k); return null; } // offline: try again next time
    const t = norm(s.title), a = norm(s.artist);
    const okA = (x) => !a || norm(x.artist).includes(a) || a.includes(norm(x.artist));
    const hit = r.find((x) => norm(x.title).startsWith(t) && okA(x)) || (a && r.find(okA)) || null;
    const url = hit?.artwork?.replace('120x120', '300x300') || null;
    await db.kvSet('art:' + k, url);
    if (url) {
      const mine = (await db.getAll('songs')).find((x) => songKey(x.title, x.artist) === k);
      if (mine && !mine.artwork) { mine.artwork = url; await db.put('songs', mine); }
    }
    return url;
  })());
  return artMemo.get(k);
}

/** Music style (iTunes primaryGenreName) for a song that has none: one lookup, saved on our copy of the song (a miss is remembered for 30 days). */
export async function genreFor(s) {
  if (s?.genre) return s.genre;
  if (!s?.title || (s.genreTry && Date.now() - s.genreTry < 30 * 864e5)) return null;
  let r;
  try { r = await itunes(`${s.title} ${s.artist || ''}`.trim()); } catch { return null; } // offline: try again next time
  const t = norm(s.title), a = norm(s.artist);
  const okA = (x) => !a || norm(x.artist).includes(a) || a.includes(norm(x.artist));
  const hit = r.find((x) => norm(x.title).startsWith(t) && okA(x) && x.genre) || (a && r.find((x) => okA(x) && x.genre)) || null;
  const mine = (await db.get('songs', s.id)) || s;
  mine.genreTry = Date.now(); if (hit) mine.genre = hit.genre;
  await db.put('songs', mine);
  return hit?.genre || null;
}

/** All songs usable for mashup: seed library + our songs with chords. */
export async function mashupPool() {
  const mine = (await allSongs()).filter((s) => s.sections?.length);
  const keys = new Set(mine.map((s) => songKey(s.title, s.artist)));
  return [...mine, ...LIBRARY.filter((s) => !keys.has(songKey(s.title, s.artist)))];
}

export async function computeStats() {
  const [sessions, everySong, playlists, media] = await Promise.all([db.getAll('sessions'), db.getAll('songs'), db.getAll('playlists'), db.getAll('media')]);
  const songs = everySong.filter((s) => !s.removed);
  sessions.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const per = new Map(everySong.map((s) => [s.id, { song: s, plays: 0, last: null, recs: 0 }]));
  for (const ses of sessions) {
    for (const e of ses.entries || []) {
      const p = per.get(e.songId);
      if (!p) continue;
      p.plays++;
      if (!p.last || ses.date > p.last) p.last = ses.date;
    }
  }
  const recordings = media.filter((m) => m.type === 'audio').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  for (const m of recordings) { const p = per.get(m.songId); if (p) p.recs++; }
  const played = [...per.values()].filter((r) => r.plays);
  const rows = [...per.values()].filter((r) => !r.song.removed);
  return {
    sessions, songs, playlists, per, rows, recordings,
    totals: {
      sessions: sessions.length,
      unique: played.length,
      plays: played.reduce((a, r) => a + r.plays, 0),
      recordings: recordings.length,
      he: played.filter((r) => r.song.lang === 'he').length,
      en: played.filter((r) => r.song.lang !== 'he').length,
    },
  };
}

export async function getTodaySession(create = true) {
  const today = todayISO();
  const s = (await db.getAll('sessions')).find((x) => x.date === today);
  if (s || !create) return s;
  return db.put('sessions', { id: db.uid(), date: today, location: '', notes: '', entries: [], createdAt: new Date().toISOString() });
}

export async function addSongToSession(sessionId, songId) {
  const s = await db.get('sessions', sessionId);
  s.entries = s.entries || [];
  s.entries.push({ songId, at: new Date().toISOString() });
  await db.put('sessions', s);
  return s;
}

export async function toggleFavorite(songId) {
  const s = await db.get('songs', songId);
  s.favorite = !s.favorite;
  await db.put('songs', s);
  return s.favorite;
}

/**
 * Weight for the smart random pick (agreed rules):
 *  ★ rating = how much I love the song (unrated counts as 3) – the main factor
 *  + not played for a while · + never played yet (a little surprise) · ❤️ favourite · 📜 has lyrics & chords
 * Songs already played tonight / already in the queue are excluded by the caller.
 */
const RATING_W = { 1: 0.35, 2: 0.65, 3: 1, 4: 1.6, 5: 2.4 };
export function songWeight(r) {
  let w = RATING_W[r.song.rating || 3];
  if (!r.plays) w *= 1.3;
  else if (r.last) w *= 1 + Math.min((Date.now() - new Date(r.last + 'T12:00:00')) / 86400000 / 21, 2);
  if (r.song.favorite) w *= 1.4;
  if (r.song.sheet || r.song.chords) w *= 1.3;
  return w;
}
export function weightedPick(rows) {
  if (!rows.length) return null;
  const ws = rows.map((r) => songWeight(r));
  let x = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < rows.length; i++) { x -= ws[i]; if (x <= 0) return rows[i]; }
  return rows[rows.length - 1];
}

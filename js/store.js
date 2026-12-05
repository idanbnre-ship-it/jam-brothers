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

export async function ensureSong(s) {
  const songs = await db.getAll('songs');
  const ex = songs.find((x) => (s.id && x.id === s.id) || (s.spotifyId && x.spotifyId === s.spotifyId) || songKey(x.title, x.artist) === songKey(s.title, s.artist));
  if (ex) {
    let changed = false;
    for (const k of ['spotifyId', 'spotifyUri', 'artwork']) if (!ex[k] && s[k]) { ex[k] = s[k]; changed = true; }
    if (!ex.sections?.length && s.sections?.length) { ex.sections = s.sections; changed = true; }
    if (ex.removed) { delete ex.removed; delete ex.removedAt; changed = true; }
    if (changed) await db.put('songs', ex);
    return ex;
  }
  const song = {
    id: db.uid(), title: s.title.trim(), artist: (s.artist || '').trim(),
    spotifyId: s.spotifyId || null, spotifyUri: s.spotifyUri || null, artwork: s.artwork || null,
    sections: s.sections || [], favorite: false,
    lang: isHebrew(s.title + ' ' + (s.artist || '')) ? 'he' : 'en',
    addedAt: new Date().toISOString(),
  };
  await db.put('songs', song);
  return song;
}

export async function searchLocal(q) {
  const nq = norm(q);
  if (!nq) return [];
  const mine = (await allSongs()).map((s) => ({ ...s, source: 'mine' }));
  const keys = new Set(mine.map((s) => songKey(s.title, s.artist)));
  const lib = LIBRARY.filter((s) => !keys.has(songKey(s.title, s.artist))).map((s) => ({ ...s, source: 'library' }));
  return [...mine, ...lib].filter((s) => norm(s.title + ' ' + s.artist).includes(nq)).slice(0, 6);
}

// iTunes Search API via JSONP (works without CORS, no key needed) – the default autocomplete before Spotify is connected.
function itunes(q) {
  return new Promise((resolve, reject) => {
    const cb = 'itunes_cb_' + Math.random().toString(36).slice(2);
    const script = document.createElement('script');
    const done = () => { delete window[cb]; script.remove(); clearTimeout(timer); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, 6000);
    window[cb] = (j) => {
      done();
      resolve((j.results || []).map((t) => ({ title: t.trackName, artist: t.artistName, artwork: t.artworkUrl100?.replace('100x100', '120x120'), source: 'itunes' })));
    };
    script.onerror = () => { done(); reject(new Error('network')); };
    script.src = `https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: '8', country: 'IL', callback: cb })}`;
    document.head.appendChild(script);
  });
}

export async function searchOnline(q) {
  if (spotify.isConnected()) { try { return await spotify.search(q); } catch (e) { console.warn(e); } }
  return itunes(q);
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
  if (r.song.sheet) w *= 1.3;
  return w;
}
export function weightedPick(rows) {
  if (!rows.length) return null;
  const ws = rows.map((r) => songWeight(r));
  let x = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < rows.length; i++) { x -= ws[i]; if (x <= 0) return rows[i]; }
  return rows[rows.length - 1];
}

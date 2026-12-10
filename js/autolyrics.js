// ✨ Lyrics by themselves: songs that have nothing get their words from LRCLIB (a free, open lyrics database
// that lets apps read it). Words only, no chords: the song is marked lyricsOnly until chords are pasted.
// Runs quietly when the app opens (and again when you come back to it, at most every 10 minutes).
import * as db from './db.js';
import { allSongs } from './store.js';
import { refresh, toast } from './ui.js';
import { toastUndo } from './recplayer.js';

const API = 'https://lrclib.net/api/search';
const RETRY = 7 * 24 * 3600e3; // a song that wasn't found is tried again after a week
const MAX = 40;                 // songs per run

const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const same = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };

async function search(params) {
  const r = await fetch(`${API}?${new URLSearchParams(params)}`);
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
}

/** the best lyrics for a song, or '' */
export async function findLyrics(song) {
  const pick = (list) => {
    const ok = list.filter((x) => x.plainLyrics && !x.instrumental && same(x.trackName, song.title));
    return (ok.find((x) => song.artist && same(x.artistName, song.artist)) || (song.artist ? null : ok[0]) || null)?.plainLyrics || '';
  };
  let txt = '';
  if (song.artist) txt = pick(await search({ track_name: song.title, artist_name: song.artist }));
  if (!txt) txt = pick(await search({ q: `${song.title} ${song.artist || ''}`.trim() }));
  return txt.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

let busy = false, last = 0;
export async function fillLyrics(force = false) {
  if (busy || !navigator.onLine || (!force && Date.now() - last < 10 * 60e3)) return 0;
  busy = true; last = Date.now();
  const done = [];
  try {
    const todo = (await allSongs()).filter((s) => !String(s.sheet || '').trim() && s.title && (!s.lyrTry || Date.now() - s.lyrTry > RETRY)).slice(0, MAX);
    for (const s of todo) {
      let txt = '';
      try { txt = await findLyrics(s); } catch (e) { console.warn('lyrics', e); break; } // offline / blocked: stop for now
      const fresh = await db.get('songs', s.id);
      if (!fresh || String(fresh.sheet || '').trim()) continue; // filled meanwhile
      if (txt) { fresh.sheet = txt; fresh.lyricsOnly = true; delete fresh.lyrTry; done.push(fresh); }
      else fresh.lyrTry = Date.now();
      await db.put('songs', fresh);
    }
    if (done.length) {
      refresh();
      toastUndo(done.length === 1 ? `✨ נמצאו מילים ל"${done[0].title}"` : `✨ נמצאו מילים ל-${done.length} שירים`, async () => {
        for (const s of done) { const f = await db.get('songs', s.id); if (f?.lyricsOnly) { f.sheet = ''; delete f.lyricsOnly; f.lyrTry = Date.now(); await db.put('songs', f); } }
        refresh(); toast('בוטל');
      }, 7000);
    }
  } finally { busy = false; }
  return done.length;
}

export function setupAutoLyrics() {
  setTimeout(() => fillLyrics(true), 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fillLyrics(); });
}

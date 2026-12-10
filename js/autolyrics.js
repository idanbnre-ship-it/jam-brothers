// ✨ Lyrics by themselves: songs that have nothing get their words from LRCLIB (a free, open lyrics database
// that lets apps read it). Words only, no chords: the song is marked lyricsOnly until chords are pasted.
// Runs quietly when the app opens (and again when you come back to it, at most every 10 minutes).
import * as db from './db.js';
import { allSongs } from './store.js';
import { refresh, toast, modal, esc, songArt } from './ui.js';
import { K } from './config.js';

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

// the songs that got their words this way lately, newest first: [{ id, at }]
const FOUND = K('lyrFound'), KEEP = 14 * 24 * 3600e3;
const readFound = () => { try { return JSON.parse(localStorage.getItem(FOUND) || '[]'); } catch { return []; } };
const writeFound = (a) => { try { localStorage.setItem(FOUND, JSON.stringify(a.slice(0, 60))); } catch { /* */ } };
export async function recentFound() {
  const ids = readFound().filter((x) => Date.now() - x.at < KEEP);
  const songs = await Promise.all(ids.map((x) => db.get('songs', x.id)));
  return ids.map((x, k) => ({ ...x, song: songs[k] })).filter((x) => x.song && String(x.song.sheet || '').trim());
}
const ago = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : `לפני ${Math.round(m / 1440)} ימים`; };

/** a sheet listing the songs whose lyrics were found lately; tapping one opens it (and you can browse them) */
export async function showFound() {
  const rows = await recentFound();
  if (!rows.length) { toast('אין שירים שנוספו להם מילים לאחרונה'); return; }
  const undoable = rows.filter((r) => r.song.lyricsOnly);
  modal(`<h2>✨ מילים שנוספו לאחרונה</h2><p class="muted small" style="margin:-4px 0 10px">נמצאו לבד, בלי אקורדים. הקישו על שיר כדי לראות.</p>
    <div class="list lf-list">${rows.map((r) => `<div class="item" data-song="${r.song.id}">${songArt(r.song, 'sm')}<span class="grow"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')}${r.song.artist ? ' · ' : ''}${ago(r.at)}</small></span><span class="muted">‹</span></div>`).join('')}</div>
    <div class="row" style="margin-top:12px;justify-content:space-between">${undoable.length ? `<button class="btn ghost small sm-red" data-lfundo>הסר את המילים שנוספו (${undoable.length})</button>` : '<span></span>'}<button class="btn" data-close>סגור</button></div>`, (m, close) => {
    m.querySelector('[data-close]').onclick = close;
    const ids = rows.map((r) => r.song.id);
    m.querySelector('.lf-list').onclick = async (e) => {
      const it = e.target.closest('[data-song]'); if (!it) return;
      const { openSong } = await import('./views/song.js');
      openSong(it.dataset.song, { list: ids });
    };
    const u = m.querySelector('[data-lfundo]');
    if (u) u.onclick = async () => {
      for (const r of undoable) { const f = await db.get('songs', r.song.id); if (f?.lyricsOnly) { f.sheet = ''; delete f.lyricsOnly; f.lyrTry = Date.now(); await db.put('songs', f); } }
      writeFound(readFound().filter((x) => !undoable.some((r) => r.song.id === x.id)));
      close(); refresh(); toast('המילים הוסרו');
    };
  });
}

/** toast with one action button (like the undo toast) */
function toastAct(msg, label, fn, ms) {
  const t = document.querySelector('#toast');
  t.classList.remove('ok', 'show'); void t.offsetWidth;
  t.innerHTML = `<span>${esc(msg)}</span><button class="toast-undo" type="button">${esc(label)}</button>`;
  t.classList.add('show', 'has-act');
  clearTimeout(t._h);
  const hide = () => t.classList.remove('show', 'has-act');
  t._h = setTimeout(hide, ms);
  t.querySelector('.toast-undo').onclick = () => { clearTimeout(t._h); hide(); fn(); };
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
      const at = Date.now();
      writeFound([...done.map((d) => ({ id: d.id, at })), ...readFound().filter((x) => !done.some((d) => d.id === x.id))]);
      toastAct(done.length === 1 ? `✨ נמצאו מילים ל"${done[0].title}"` : `✨ נמצאו מילים ל-${done.length} שירים`, 'הצג', showFound, 8000);
    }
  } finally { busy = false; }
  return done.length;
}

export function setupAutoLyrics() {
  setTimeout(() => fillLyrics(true), 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fillLyrics(); });
}

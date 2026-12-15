// ✨ Lyrics by themselves: songs that have nothing get their words from LRCLIB (a free, open lyrics database
// that lets apps read it). Words only, no chords: the song is marked lyricsOnly until chords are pasted.
// Runs quietly when the app opens (and again when you come back to it, at most every 10 minutes).
import * as db from './db.js';
import { allSongs } from './store.js';
import { refresh, toast, modal, esc, songArt, liftToast } from './ui.js';
import { K } from './config.js';
import { structureLyrics } from './structure.js';
import { hebrew, latin, spelledAlike } from './translit.js';
import { hasChordsIn, fixHebrewMojibake } from './sheet.js';

const API = 'https://lrclib.net/api/search';
const MAX = 40;                 // songs per run
// a song that wasn't found is tried again later, with growing gaps (1, 3, 7, then every 14 days);
// LYRV marks the search version: a better search tries every song again once
export const LYRV = 2;
const GAPS = [1, 3, 7, 14].map((d) => d * 24 * 3600e3);
const due = (s) => !s.lyrNo && (s.lyrV !== LYRV || !s.lyrTry || Date.now() - s.lyrTry > GAPS[Math.min((s.lyrN || 1) - 1, GAPS.length - 1)]);
const markMiss = (s) => { s.lyrN = s.lyrV === LYRV ? (s.lyrN || 0) + 1 : 1; s.lyrV = LYRV; s.lyrTry = Date.now(); };
const markFound = (s, txt) => { s.sheet = fixHebrewMojibake(txt); s.lyricsOnly = true; s.lyrS = 1; delete s.lyrTry; delete s.lyrN; delete s.lyrV; };
/** we only ask the user to paste lyrics for a song the search already tried (with the current search) and missed */
export const askUser = (s) => !String(s.sheet || '').trim() && !String(s.chords || '').trim() && (s.lyrNo || (s.lyrV === LYRV && !!s.lyrTry));
/** the user took the found words off: never look this song up by itself again */
export const noAuto = (s) => { s.lyrNo = true; delete s.lyrTry; delete s.lyrN; delete s.lyrV; };

const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const same = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
// the song's own name, without "live", "acoustic", "remastered", "(feat. …)", " - Live at …" and the like
const EXTRA = /\b(live|acoustic|unplugged|remaster(ed)?|version|edit|radio|demo|mono|stereo|remix|mix|session|feat|ft|with)\b|הופעה חיה|בהופעה|לייב|הקלטה חיה|אקוסטי(ת)?|גרסה|גרסת|רמיקס|מתוך/i;
export function cleanTitle(t) {
  let x = String(t || '').replace(/\s*[([{][^)\]}]*[)\]}]/g, (m) => (EXTRA.test(m) || /\d{4}/.test(m) ? ' ' : m));
  x = x.replace(/\s+[-–—|:]\s+.*$/, (m) => (EXTRA.test(m) || /\d{4}/.test(m) ? '' : m));
  x = x.replace(/\s+(feat\.?|ft\.?)\s.*$/i, '');
  return x.replace(/\s+/g, ' ').trim() || String(t || '').trim();
}
// the main artist: "A & B", "A feat. B", "A, B", "A ו-B" → A
const mainArtist = (a) => String(a || '').split(/\s*(?:&|,|\+|\/|\bfeat\.?|\bft\.?|\bwith\b|\bx\b|\sו-?)\s*/i)[0].trim();


async function search(params) {
  const r = await fetch(`${API}?${new URLSearchParams(params)}`);
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
}

// ── the artist's Hebrew name. Apple's Israeli store often gives Israeli artists in Latin letters
// ("Hachalonot Hagvohim") and Spotify in English ("The High Windows"). LRCLIB keeps the same song under the
// Hebrew name too ("החלונות הגבוהים"); we take it only when it is surely the same artist:
//  1. its letters match the Latin spelling (a consonant skeleton: Hebrew letters and their usual transliterations), or
//  2. it shares an album with the entry under our (English) name.
// Exactly one Hebrew name has to pass (the same song by another artist never does).
const albumKey = (a) => norm(String(a || '').replace(/\((reissue|remaster(ed)?|deluxe|expanded)[^)]*\)/gi, ''));
/** the Hebrew name of a Hebrew song's artist written in Latin letters, or '' when not sure */
export async function hebrewArtistFor(song) {
  const title = song.title || '', artist = (song.artist || '').trim();
  if (!hebrew(title) || !artist || hebrew(artist) || mainArtist(artist) !== artist) return '';
  const clean = cleanTitle(title);
  const list = (await search({ track_name: clean })).filter((x) => x.trackName && norm(cleanTitle(x.trackName)) === norm(clean));
  const ours = list.filter((x) => !hebrew(x.artistName) && same(x.artistName, artist));
  const albums = new Set(ours.map((x) => albumKey(x.albumName)).filter(Boolean));
  const names = new Map();
  for (const x of list) {
    const nm = mainArtist(String(x.artistName || '').trim()); // "אריק איינשטיין, יצחק קלפטר" → the main artist
    if (!hebrew(nm) || latin(nm)) continue;
    if (spelledAlike(nm, artist) || albums.has(albumKey(x.albumName))) names.set(norm(nm), nm);
  }
  return names.size === 1 ? [...names.values()][0] : '';
}
const ART_GAP = 30 * 24 * 3600e3;
const needsHeArtist = (s) => s.title && hebrew(s.title) && s.artist && latin(s.artist) && !hebrew(s.artist) && !s.artistAlt && !s.artNo && (!s.artTry || Date.now() - s.artTry > ART_GAP);
/** give one song its artist's Hebrew name (the old one stays as artistAlt, for search); true when it changed */
export async function fixArtist(song) {
  const cur = await db.get('songs', song.id);
  if (!cur || !needsHeArtist(cur)) return false;
  const he = await hebrewArtistFor(cur);
  const f = await db.get('songs', song.id);
  if (!f || f.artist !== cur.artist) return false;
  if (he) { f.artistAlt = f.artist; f.artist = he; delete f.artTry; } else f.artTry = Date.now();
  await db.put('songs', f);
  if (he) { logArtist({ id: f.id, title: f.title, from: f.artistAlt, to: he, at: Date.now() }); await renameArtist(f.artistAlt, he); }
  return !!he;
}
/** every song by `from` (as written in Latin letters) gets the Hebrew name `to`; the old one stays as artistAlt. Returns how many. */
export async function renameArtist(from, to) {
  const key = norm(from); let n = 0;
  if (!key || !to.trim()) return 0;
  for (const s of await allSongs()) {
    if (norm(s.artist) !== key || s.artist === to) continue;
    const f = await db.get('songs', s.id);
    f.artistAlt = f.artist; f.artist = to.trim(); delete f.artTry; delete f.artNo;
    await db.put('songs', f);
    logArtist({ id: f.id, title: f.title, from: f.artistAlt, to: f.artist, at: Date.now() });
    n++;
  }
  if (n) artEmit();
  return n;
}
/** Hebrew songs whose artist is still in Latin letters, one entry per artist: [{ artist, n }], most songs first */
/** words mostly in Hebrew letters (chord lines and English words don't count against it) */
const heWords = (t) => { const he = (t.match(/[\u0590-\u05FF]/g) || []).length, la = (t.match(/[A-Za-z]/g) || []).length; return he > 40 && he > la; };
/** Hebrew songs whose name came in Latin letters (the words tell they're Hebrew); each can get a Hebrew name */
export function namesLeft(songs) {
  return songs.filter((s) => !s.removed && s.title && !hebrew(s.title) && !hebrew(s.artist || '') && !s.nameNo && heWords(s.sheet || ''));
}
/** give one song a new name: the old one stays as titleAlt (search still finds it); a new artist name goes to all
 *  the artist's songs. The song becomes Hebrew when its new name is. */
export async function renameSong(id, title, artist) {
  const f = await db.get('songs', id); if (!f) return;
  title = title.trim(); artist = artist.trim();
  const oldArtist = f.artist;
  if (title && title !== f.title) { f.titleAlt = f.title; f.title = title; }
  if (hebrew(f.title + ' ' + (artist || f.artist || ''))) f.lang = 'he';
  await db.put('songs', f);
  if (artist && artist !== oldArtist) await renameArtist(oldArtist, artist);
  artEmit();
}
/** a small sheet: the song's name and artist, with the old ones under the fields */
export function editSongName(song, done) {
  modal(`<h2>שם השיר</h2>
    <label class="ls-f"><span>שם השיר</span><input class="input" data-nt dir="auto" value="${esc(song.title)}"></label>
    <label class="ls-f"><span>אמן</span><input class="input" data-na dir="auto" value="${esc(song.artist || '')}"></label>
    <p class="muted small" style="margin:6px 0 0">שם אמן חדש מתעדכן בכל השירים שלו. החיפוש ימצא את השיר גם בשם הקודם.</p>
    <div class="row" style="margin-top:14px;justify-content:flex-end;gap:8px"><button class="btn" data-close>ביטול</button><button class="btn primary" data-save>שמור</button></div>`, (m, close) => {
    m.querySelector('[data-close]').onclick = close;
    const t = m.querySelector('[data-nt]'), a = m.querySelector('[data-na]');
    m.querySelector('[data-save]').onclick = async () => {
      if (!t.value.trim()) { t.focus(); return; }
      await renameSong(song.id, t.value, a.value); close(); toast('השם עודכן'); refresh(); done?.();
    };
  });
}
export function artistsLeft(songs) {
  const g = new Map();
  for (const s of songs) {
    if (s.removed || !s.title || !hebrew(s.title) || !s.artist || hebrew(s.artist) || !latin(s.artist) || s.artNo) continue;
    const k = norm(s.artist);
    if (!g.has(k)) g.set(k, { artist: s.artist.trim(), n: 0 });
    g.get(k).n++;
  }
  return [...g.values()].sort((a, b) => b.n - a.n || a.artist.localeCompare(b.artist));
}
/** a name that came out wrong: back to the old one, and never changed by itself again */
export async function undoArtist(id) {
  const f = await db.get('songs', id);
  if (!f?.artistAlt) return false;
  f.artist = f.artistAlt; delete f.artistAlt; f.artNo = true;
  await db.put('songs', f);
  writeArtLog(readArtLog().filter((x) => x.id !== id));
  return true;
}
// the names changed lately (for the songs page row and its sheet), newest first
const ART_LOG = K('artFixed');
const readArtLog = () => { try { return JSON.parse(localStorage.getItem(ART_LOG) || '[]').filter((x) => Date.now() - x.at < 14 * 24 * 3600e3); } catch { return []; } };
const writeArtLog = (a) => { try { localStorage.setItem(ART_LOG, JSON.stringify(a.slice(0, 200))); } catch { /* */ } };
const logArtist = (x) => writeArtLog([x, ...readArtLog().filter((y) => y.id !== x.id)]);
export const artistLog = readArtLog;
// the run over the songs already in the app, followed live by the songs page: { total, done, changed, running, at }
let art = null;
const artSubs = new Set();
const artEmit = () => artSubs.forEach((f) => { try { f(art); } catch (e) { console.warn(e); } });
export const artistJob = () => art;
export const onArtistJob = (f) => { artSubs.add(f); return () => artSubs.delete(f); };
// songs already in the app: the same, a batch at a time, when the app opens
async function fixArtists() {
  // names already known from another song of the same artist: no search needed
  const known = new Map();
  for (const s of await allSongs()) if (s.artistAlt && hebrew(s.artist)) known.set(norm(s.artistAlt), s.artist);
  for (const [from, to] of known) await renameArtist(from, to);
  const todo = (await allSongs()).filter(needsHeArtist).slice(0, 80);
  if (!todo.length) return;
  art = { total: todo.length, done: 0, changed: 0, running: true, at: Date.now() }; artEmit();
  for (const s of todo) {
    try { if (await fixArtist(s)) art.changed++; } catch { break; }
    art.done++; artEmit();
  }
  art.running = false; art.at = Date.now(); artEmit();
  const n = art.changed;
  if (n && !document.querySelector('.search.full')) refresh();
  if (n && !ownBanner()) toast(n === 1 ? 'שם אמן אחד עודכן לעברית' : `שמות אמנים עודכנו לעברית ב-${n} שירים`);
}
/** a sheet: the artists still in Latin letters (fix one → all its songs), then the names changed lately (with "בטל") */
export function showArtists() {
  const leftRows = (left) => left.map((x) => `<div class="item lj-row ar-left" data-artist="${esc(x.artist)}"><span class="grow"><b dir="auto">${esc(x.artist)}</b><small>${x.n === 1 ? 'שיר אחד' : `${x.n} שירים`}</small></span><button class="btn small" data-fixart>תקן</button></div>`).join('');
  const doneRows = (log) => log.map((x) => `<div class="item lj-row" data-song="${x.id}"><span class="grow"><b>${esc(x.title)}</b><small><bdi dir="ltr">${esc(x.from)}</bdi> ← <bdi>${esc(x.to)}</bdi></small></span><button class="btn small" data-undo="${x.id}">בטל</button></div>`).join('');
  modal(`<div class="lf-head"><h2>שמות בעברית</h2><p class="muted small ar-sum" style="margin:-4px 0 0"></p></div><div class="ar-body"></div>
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-close>סגור</button></div>`, (m, close) => {
    m.querySelector('[data-close]').onclick = close;
    const hd = m.querySelector('.lf-head'); if (hd) hd.prepend(m.querySelector(':scope > .modal-close')); // the ✕ stays with the pinned head
    let editing = '';
    const draw = async () => {
      if (!m.isConnected) return off();
      const left = artistsLeft(await allSongs()), log = readArtLog();
      const nn = namesLeft(await allSongs()).length + left.reduce((t, x) => t + x.n, 0);
      m.querySelector('.ar-sum').textContent = art?.running ? artistLine() : nn ? `${nn === 1 ? 'שיר אחד' : `${nn} שירים`} בעברית עדיין עם שם באנגלית` : 'כל השירים העבריים כתובים בעברית';
      const names = namesLeft(await allSongs());
      m.querySelector('.ar-body').innerHTML = (names.length ? `<h3 class="ar-h">שירים בעברית עם שם באנגלית</h3><div class="list lf-list">${names.map((x) => `<div class="item lj-row" data-nameof="${x.id}"><span class="grow"><b dir="auto">${esc(x.title)}</b><small dir="auto">${esc(x.artist || '')}</small></span><button class="btn small" data-fixname>תקן</button></div>`).join('')}</div>` : '')
        + (left.length ? `<h3 class="ar-h">עדיין באנגלית</h3><p class="muted small ar-hint">"תקן" משנה את השם בכל השירים של האמן.</p><div class="list lf-list">${leftRows(left)}</div>` : '')
        + (log.length ? `<h3 class="ar-h">עודכנו לאחרונה</h3><div class="list lf-list">${doneRows(log)}</div>` : '');
      if (editing) openEdit(editing);
    };
    const openEdit = (artist) => {
      const row = [...m.querySelectorAll('.ar-left')].find((x) => x.dataset.artist === artist); if (!row) { editing = ''; return; }
      editing = artist;
      row.innerHTML = `<span class="grow ar-edit"><small dir="auto">${esc(artist)} ←</small><input class="input" data-arname placeholder="השם בעברית" dir="rtl"></span><button class="btn primary small" data-arsave>שמור</button><button class="btn small" data-arcancel>ביטול</button>`;
      const inp = row.querySelector('[data-arname]'); inp.focus();
      const save = async () => {
        const to = inp.value.trim(); if (!to) { inp.focus(); return; }
        const n = await renameArtist(artist, to); editing = '';
        toast(n === 1 ? `עודכן שיר אחד ל"${to}"` : `עודכנו ${n} שירים ל"${to}"`); refresh(); draw();
      };
      row.querySelector('[data-arsave]').onclick = save;
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
      row.querySelector('[data-arcancel]').onclick = () => { editing = ''; draw(); };
    };
    const off = onArtistJob(() => { if (!editing) draw(); }); draw();
    m.querySelector('.ar-body').onclick = async (e) => {
      const fn = e.target.closest('[data-fixname]');
      if (fn) { e.stopPropagation(); const so = await db.get('songs', fn.closest('[data-nameof]').dataset.nameof); if (so) editSongName(so, draw); return; }
      const fx = e.target.closest('[data-fixart]');
      if (fx) { e.stopPropagation(); openEdit(fx.closest('[data-artist]').dataset.artist); return; }
      const u = e.target.closest('[data-undo]');
      if (u) { e.stopPropagation(); await undoArtist(u.dataset.undo); artEmit(); refresh(); toast('השם הוחזר'); return; }
      const it = e.target.closest('[data-song]'); if (!it) return;
      const { openSong } = await import('./views/song.js'); openSong(it.dataset.song);
    };
  });
}
/** the row's text */
export function artistLine(j = art) {
  if (!j) return '';
  if (j.running) return `מעדכן שמות אמנים לעברית (${j.done}/${j.total})…`;
  return j.changed ? `עודכנו שמות אמנים ב-${j.changed} מתוך ${j.total} שירים` : `נבדקו ${j.total} שירים · לא נמצאו שמות בעברית`;
}

/** the best lyrics for a song, or ''. Tries the title as is, then its clean name, with and without the artist. */
/** found words come split into verses and chorus ("בית 1:", "פזמון:") when the split is clear */
export async function findLyrics(song) { const r = await findLyricsFull(song); return r.text && (structureLyrics(r.text, r.synced) || r.text); }

/** the same search, with LRCLIB's timed lines too: { text, synced } (both '' when not found) */
export async function findLyricsFull(song, o = {}) {
  const title = song.title || '', clean = cleanTitle(title), artist = song.artist || '', main = mainArtist(artist);
  const titleOk = (x) => same(x.trackName, title) || same(cleanTitle(x.trackName), clean);
  const artistOk = (x) => !artist || same(x.artistName, artist) || (main && same(x.artistName, main)) || same(mainArtist(x.artistName), main);
  const usable = (list) => list.filter((x) => x.plainLyrics && !x.instrumental && titleOk(x));
  const pick = (list) => usable(list).find(artistOk);
  // by the name alone: take it when the artist matches, or when the artist is written in another script
  // (דני רובס / Danny Robas) and every match is by the same one artist
  const pickByName = (list) => {
    // a short name matches inside others ("די" in "ידידי"), so here the clean names must be equal
    const ok = usable(list).filter((x) => norm(cleanTitle(x.trackName)) === norm(clean)), byArtist = ok.find(artistOk);
    if (byArtist) return byArtist;
    const artists = new Set(ok.map((x) => norm(mainArtist(x.artistName))));
    const otherScript = !artist || ok.every((x) => (hebrew(artist) && !hebrew(x.artistName)) || (latin(artist) && !hebrew(artist) && hebrew(x.artistName)));
    return ok.length && artists.size === 1 && otherScript ? ok[0] : null;
  };
  const tries = [];
  if (artist) tries.push([{ track_name: title, artist_name: artist }, pick]);
  if (artist && (clean !== title || main !== artist)) tries.push([{ track_name: clean, artist_name: main || artist }, pick]);
  tries.push([{ q: `${clean} ${main}`.trim() }, pick]);
  tries.push([{ track_name: clean }, pickByName]);
  const seen = new Set(), list = tries.filter(([params]) => { const key = JSON.stringify(params); if (seen.has(key)) return false; seen.add(key); return true; });
  for (const [k, [params, how]] of list.entries()) {
    o.onStep?.(k, list.length);
    const hit = how(await search(params));
    o.onStep?.(k + 1, list.length);
    if (hit) return { text: hit.plainLyrics.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(), synced: hit.syncedLyrics || '' };
  }
  return { text: '', synced: '' };
}

/** the search the user started from a song's page, with the name and artist they may have corrected.
 *  onStep(done, total) follows it; the song gets the words (or another miss) as in the quiet search. Returns the words or ''. */
export async function searchSongLyrics(id, q, onStep) {
  const cur = await db.get('songs', id);
  if (!cur) return '';
  const r = await findLyricsFull({ ...cur, title: q.title, artist: q.artist }, { onStep });
  const txt = r.text ? structureLyrics(r.text, r.synced) || r.text : '';
  const f = await db.get('songs', id);
  if (f && !String(f.sheet || '').trim()) {
    if (txt) { markFound(f, txt); const at = Date.now(); writeFound([{ id, at }, ...readFound().filter((x) => x.id !== id)]); } else markMiss(f);
    await db.put('songs', f);
  }
  return txt;
}

// the songs that got their words this way lately, newest first: [{ id, at }]
const FOUND = K('lyrFound'), KEEP = 14 * 24 * 3600e3;
const readFound = () => { try { return JSON.parse(localStorage.getItem(FOUND) || '[]'); } catch { return []; } };
const writeFound = (a) => { try { localStorage.setItem(FOUND, JSON.stringify(a.slice(0, 60))); } catch { /* */ } };
// ✕ on the songs screen's "lyrics were added" banner: it comes back only for lyrics found after this moment
const SEEN = K('lyrFoundSeen');
export function foundSeen() { try { return +localStorage.getItem(SEEN) || 0; } catch (e) { return 0; } }
export function hideFound() { try { localStorage.setItem(SEEN, String(Date.now())); } catch (e) { /* this time only */ } }
export async function recentFound() {
  const ids = readFound().filter((x) => Date.now() - x.at < KEEP);
  const songs = await Promise.all(ids.map((x) => db.get('songs', x.id)));
  return ids.map((x, k) => ({ ...x, song: songs[k] })).filter((x) => x.song && String(x.song.sheet || '').trim());
}
const ago = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : `לפני ${Math.round(m / 1440)} ימים`; };

/** a sheet with two tabs: songs whose lyrics were found lately, and songs that still have no lyrics.
 *  Tapping a song opens it (and you can browse that tab's songs). */
export async function showFound(tab) {
  const all = await recentFound(), seen = foundSeen();
  const rows = all.filter((r) => r.at > seen), prev = all.filter((r) => r.at <= seen); // new since the banner's ✕ · earlier ones
  const missing = (await allSongs()).filter((s) => !String(s.sheet || '').trim() && !String(s.chords || '').trim()).sort((a, b) => !!askUser(b) - !!askUser(a) || String(a.title).localeCompare(String(b.title), 'he'));
  if (!all.length && !missing.length) { toast('לכל השירים יש מילים ✅'); return; }
  if (!tab) tab = rows.length ? 'found' : prev.length ? 'prev' : 'miss';
  const item = (song, sub) => `<div class="item" data-song="${song.id}">${songArt(song, 'sm')}<span class="grow"><b>${esc(song.title)}</b><small>${esc(song.artist || '')}${song.artist && sub ? ' · ' : ''}${sub}</small></span><span class="lf-go" aria-hidden="true">←</span></div>`;
  const nAsk = missing.filter(askUser).length;
  modal(`<div class="lf-head"><h2>✨ מילים לשירים</h2>
    <div class="seg lf-seg" data-lfseg role="tablist"><button data-t="found" role="tab" ${rows.length ? '' : 'disabled'}>חדשות (${rows.length})</button><button data-t="prev" role="tab" ${prev.length ? '' : 'disabled'}>הוספות קודמות (${prev.length})</button><button data-t="miss" role="tab" ${missing.length ? '' : 'disabled'}>חסרות (${missing.length})</button></div></div>
    <div data-pane="found">
      <p class="muted small" style="margin:8px 0 10px">נמצאו לבד, בלי אקורדים. הקישו על שיר כדי לראות.</p>
      ${rows.length ? `<div class="list lf-list">${rows.map((r) => item(r.song, ago(r.at))).join('')}</div>` : '<p class="muted">עוד לא נוספו מילים לאחרונה.</p>'}
    </div>
    <div data-pane="prev">
      <p class="muted small" style="margin:8px 0 10px">מילים שנמצאו לפני כן (בשבועיים האחרונים).</p>
      ${prev.length ? `<div class="list lf-list">${prev.map((r) => item(r.song, ago(r.at))).join('')}</div>` : ''}
    </div>
    <div data-pane="miss">
      <p class="muted small" style="margin:8px 0 10px">${missing.length ? 'האפליקציה ממשיכה לחפש להם לבד. שירים שהחיפוש לא מצא אפשר להשלים בהדבקה.' : 'לכל השירים יש מילים ✅'}</p>
      ${missing.length ? `<div class="list lf-list">${missing.map((s) => item(s, askUser(s) ? 'לא נמצאו, צריך להדביק' : 'עוד מחפשים לבד')).join('')}</div>` : ''}
    </div>
    <div class="row" style="margin-top:12px;justify-content:space-between">
      <span data-act="found"></span><span data-act="prev"></span>
      <span data-act="miss">${nAsk ? `<button class="btn primary small" data-lfqf>📋 השלמה מהירה (${nAsk})</button>` : ''}</span>
      <button class="btn" data-close>סגור</button></div>`, (m, close) => {
    m.querySelector('[data-close]').onclick = close;
    const hd = m.querySelector('.lf-head'); if (hd) hd.prepend(m.querySelector(':scope > .modal-close')); // the ✕ stays with the pinned head
    const show = (t) => {
      tab = t;
      m.querySelectorAll('[data-lfseg] button').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); });
      m.querySelectorAll('[data-pane], [data-act]').forEach((x) => { x.hidden = (x.dataset.pane || x.dataset.act) !== t; });
    };
    m.querySelector('[data-lfseg]').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b && !b.disabled) show(b.dataset.t); };
    show(tab);
    m.querySelectorAll('.lf-list').forEach((l) => { l.onclick = async (e) => {
      const it = e.target.closest('[data-song]'); if (!it) return;
      const ids = [...l.querySelectorAll('[data-song]')].map((x) => x.dataset.song);
      const { openSong } = await import('./views/song.js');
      openSong(it.dataset.song, { list: ids });
    }; });
    const q = m.querySelector('[data-lfqf]');
    if (q) q.onclick = async () => { close(); const { quickFill } = await import('./views/quickfill.js'); quickFill(missing.filter(askUser), (n) => { if (n) refresh(); }); };
  });
}

/** toast with one action button (like the undo toast) */
function toastAct(msg, label, fn, ms) {
  const t = document.querySelector('#toast');
  t.classList.remove('ok', 'show'); void t.offsetWidth;
  t.innerHTML = `<span>${esc(msg)}</span><button class="toast-undo" type="button">${esc(label)}</button>`;
  liftToast(t);
  t.classList.add('show', 'has-act');
  clearTimeout(t._h);
  const hide = () => t.classList.remove('show', 'has-act');
  t._h = setTimeout(hide, ms);
  t.querySelector('.toast-undo').onclick = () => { clearTimeout(t._h); hide(); fn(); };
}

// ── songs just added: look up their words one by one, with a live status per song
// job = { items: [{ id, title, artist, st: 'wait'|'look'|'found'|'none' }], added, running, at }
let job = null;
const subs = new Set();
const emit = () => subs.forEach((f) => { try { f(job); } catch (e) { console.warn(e); } });
export const lyricsJob = () => job;
/** a magnifier that circles while it looks (the "searching for lyrics" sign, used on the strip, the queue and the song) */
export const LS_ICON = '<svg class="lsearch" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="M15 15l4.5 4.5"/></svg>';
/** this song is waiting for, or in, a lyrics search right now */
export const searching = (id) => !!job?.running && job.items.some((it) => it.id === id && (it.st === 'wait' || it.st === 'look'));
// the songs page shows its own live banner; everywhere else a strip (the app's toast) follows the search
const ownBanner = () => location.hash.startsWith('#/songs');
function stripLooking() {
  if (ownBanner() || !job?.running) return;
  const it = job.items.find((x) => x.st === 'look') || job.items.find((x) => x.st === 'wait'); if (!it) return;
  const n = job.items.length, k = job.items.indexOf(it) + 1;
  const t = document.querySelector('#toast');
  t.classList.remove('ok', 'has-act');
  t.innerHTML = `<i class="toast-ls">${LS_ICON}</i><span>מחפש מילים ל"${esc(it.title)}"…${n > 1 ? ` (${k}/${n})` : ''}</span>`;
  liftToast(t); t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 20000);
}
export const onLyricsJob = (f) => { subs.add(f); return () => subs.delete(f); };
export async function startLyricsJob(songs, added = songs.length) {
  const fresh = (await Promise.all(songs.map((x) => db.get('songs', x.id)))).filter((x) => x && !String(x.sheet || '').trim() && x.title);
  if (!fresh.length) return false;
  if (job?.running) { // still busy with an earlier batch: queue these behind it (each song once)
    const more = fresh.filter((x) => !job.items.some((it) => it.id === x.id));
    if (!more.length) return true;
    for (const x of more) job.items.push({ id: x.id, title: x.title, artist: x.artist || '', st: 'wait' });
    job.added += Math.min(added, more.length); emit(); stripLooking(); return true;
  }
  job = { items: fresh.map((x) => ({ id: x.id, title: x.title, artist: x.artist || '', st: 'wait' })), added, running: true, at: Date.now() };
  emit();
  const found = [];
  for (let k = 0; k < job.items.length; k++) {
    const it = job.items[k]; it.st = 'look'; emit(); stripLooking();
    let txt = '';
    try { const cur = await db.get('songs', it.id); txt = cur ? await findLyrics(cur) : ''; } catch (e) { console.warn('lyrics', e); }
    const f = await db.get('songs', it.id);
    if (f && !String(f.sheet || '').trim()) {
      if (txt) { markFound(f, txt); found.push(f); } else markMiss(f);
      await db.put('songs', f);
    }
    it.st = txt ? 'found' : 'none'; emit();
  }
  job.running = false; job.at = Date.now();
  if (found.length) { const at = Date.now(); writeFound([...found.map((d) => ({ id: d.id, at })), ...readFound().filter((x) => !found.some((d) => d.id === x.id))]); }
  emit();
  // redraw the page: the found songs get their 📜 and the "נוספו מילים לאחרונה" count grows
  if (found.length) refresh();
  window.dispatchEvent(new Event('lyrics:checked'));
  // away from the songs page (its banner says it): the strip turns into the result
  if (!ownBanner()) {
    const miss = job.items.filter((x) => x.st === 'none'), openOne = async (sid) => { const { openSong } = await import('./views/song.js'); openSong(sid, { focus: 'lyrics' }); };
    // found words need no toast: the quiet "נוספו מילים לאחרונה" line on the songs page says it
    if (!found.length && miss.length) toastAct(miss.length === 1 ? `לא נמצאו מילים ל"${miss[0].title}"` : `לא נמצאו מילים ל-${miss.length} שירים`, 'הדבקה', () => (miss.length === 1 ? openOne(miss[0].id) : showFound('miss')), 8000);
  }
  return true;
}
const ST = { wait: ['ממתין', 'lj-wait'], look: ['מחפש מילים…', 'lj-look'], found: ['✓ נמצאו מילים', 'lj-ok'], none: ['לא נמצאו · אפשר להדביק', 'lj-no'] };
/** the banner's text for the current job */
export function jobLine(j = job) {
  if (!j) return '';
  const n = j.items.length, ok = j.items.filter((x) => x.st === 'found').length, done = j.items.filter((x) => x.st === 'found' || x.st === 'none').length;
  const add = j.added === 1 ? 'נוסף שיר' : `נוספו ${j.added} שירים`;
  return j.running ? `${add} · מחפש מילים (${done}/${n})…` : ok ? `נמצאו מילים ל-${ok} מתוך ${n} ${n === 1 ? 'השיר' : 'השירים'} שנוספו` : `${add} · לא נמצאו מילים אוטומטית`;
}
/** a sheet that follows the search live, song by song; tapping a song opens it */
export function showJob() {
  if (!job) return;
  const rows = () => job.items.map((it) => `<div class="item lj-row ${ST[it.st][1]}" data-song="${it.id}"><span class="grow"><b>${esc(it.title)}</b><small>${esc(it.artist)}</small></span><span class="lj-st">${ST[it.st][0]}</span></div>`).join('');
  modal(`<div class="lf-head"><h2>✨ מילים לשירים שנוספו</h2><p class="muted small lj-sum" style="margin:-4px 0 0"></p></div><div class="list lf-list lj-list">${rows()}</div>
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-close>סגור</button></div>`, (m, close) => {
    m.querySelector('[data-close]').onclick = close;
    const hd = m.querySelector('.lf-head'); if (hd) hd.prepend(m.querySelector(':scope > .modal-close')); // the ✕ stays with the pinned head
    const draw = () => { if (!m.isConnected) return off(); m.querySelector('.lj-list').innerHTML = rows(); m.querySelector('.lj-sum').textContent = jobLine(); };
    const off = onLyricsJob(draw); draw();
    m.querySelector('.lj-list').onclick = async (e) => {
      const it = e.target.closest('[data-song]'); if (!it) return;
      const { openSong } = await import('./views/song.js');
      openSong(it.dataset.song, { list: job.items.map((x) => x.id) });
    };
  });
}

let busy = false, last = 0;
export async function fillLyrics(force = false) {
  if (busy || !navigator.onLine || (!force && Date.now() - last < 10 * 60e3)) return 0;
  busy = true; last = Date.now();
  const done = [];
  try {
    await fixArtists().catch((e) => console.warn('artists', e)); // first: the words are then searched with the Hebrew names too
    const todo = (await allSongs()).filter((s) => !(job?.running && job.items.some((it) => it.id === s.id)) && !String(s.sheet || '').trim() && s.title && due(s)).slice(0, MAX);
    for (const s of todo) {
      let txt = '';
      try { txt = await findLyrics(s); } catch (e) { console.warn('lyrics', e); break; } // offline / blocked: stop for now
      const fresh = await db.get('songs', s.id);
      if (!fresh || String(fresh.sheet || '').trim()) continue; // filled meanwhile
      if (txt) { markFound(fresh, txt); done.push(fresh); }
      else markMiss(fresh);
      await db.put('songs', fresh);
    }
    if (todo.length) window.dispatchEvent(new Event('lyrics:checked'));
    await structureOld();
    if (done.length) {
      refresh();
      const at = Date.now();
      writeFound([...done.map((d) => ({ id: d.id, at })), ...readFound().filter((x) => !done.some((d) => d.id === x.id))]);
    }
  } finally { busy = false; }
  return done.length;
}

// words found before the split existed: split them too, once per song (lyrS marks it done).
// Words with blank lines split right here; the others ask LRCLIB again for its timed lines.
const HAS_HEAD = /^\s*(\[?[^\[\]\n]{1,20}\]?:|\[[^\]\n]+\])\s*$/m;
async function structureOld() {
  const todo = (await allSongs()).filter((s) => s.lyricsOnly && !s.lyrS && String(s.sheet || '').trim());
  let asked = 0, n = 0;
  for (const s of todo) {
    let out = '';
    if (!HAS_HEAD.test(s.sheet)) {
      let synced = '';
      if (!/\n\s*\n/.test(s.sheet)) {
        if (asked >= MAX) continue;                       // the rest next time
        asked++;
        try {
          const r = await findLyricsFull(s), flat = (t) => t.replace(/\s+/g, ' ').trim();
          if (r.synced && flat(r.text) === flat(s.sheet)) synced = r.synced;
        } catch { break; }                                 // offline: try again next run
      }
      out = structureLyrics(s.sheet, synced);
    }
    const fresh = await db.get('songs', s.id);
    if (!fresh || !fresh.lyricsOnly || fresh.sheet !== s.sheet) continue; // changed meanwhile
    if (out) { fresh.sheet = out; n++; }
    fresh.lyrS = 1;
    await db.put('songs', fresh);
  }
  if (n) { refresh(); toast(n === 1 ? '🧩 שיר אחד חולק לבית ופזמון' : `🧩 ${n} שירים חולקו לבית ופזמון`); }
}

// words and chords live apart now: a sheet with chords in it moves to song.chords, and the song's words are then
// looked up like any song without words (until they're found, the words view shows the ones inside the chords)
async function splitChords() {
  let n = 0;
  for (const s of await allSongs()) {
    if (s.chords || !hasChordsIn(s.sheet)) continue;
    const f = await db.get('songs', s.id); if (!f || f.chords || !hasChordsIn(f.sheet)) continue;
    f.chords = f.sheet; f.sheet = '';
    for (const k of ['lyricsOnly', 'lyrS', 'lyrNo', 'lyrTry', 'lyrN', 'lyrV']) delete f[k];
    await db.put('songs', f); n++;
  }
  if (n) { refresh(); toast(n === 1 ? '🎸 גיליון אקורדים אחד עבר ללשונית אקורדים' : `🎸 ${n} גיליונות אקורדים עברו ללשונית אקורדים`); }
  return n;
}

export function setupAutoLyrics() {
  splitChords().catch((e) => console.warn('split', e));
  setTimeout(() => fillLyrics(true), 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fillLyrics(); });
}

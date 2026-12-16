// 🎯 Songs we might like to play: other songs by the artists we play most, that aren't in our list yet.
// Our taste = the artists that come back in the list, weighted by favourites, stars and how often we play them.
// The songs come from iTunes (the same search the app adds songs with), one search per artist, kept for a day.
// "לא בשבילנו" (✕ in the gallery) is remembered: that song isn't offered again.
import * as db from './db.js';
import { computeStats, itunes, songKey, cleanTitle, isHebrew } from './store.js';

const CACHE = 'sug:list', NO = 'sug:no', DAY = 864e5, ARTISTS = 8, MAX = 40, BATCH = 15;
const norm = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Song - Remastered 2009", "Song (Live)" → the song itself
const baseTitle = (t) => cleanTitle(t).replace(/\s+-\s+.*$/, '').trim();
const JUNK = /karaoke|instrumental|backing track|קריוקי|commentary|interview/i;
const keyOf = (s) => songKey(baseTitle(s.title), s.artist);

/** the artists we play, most loved first: { artist, alt, n, score } */
async function tasteArtists() {
  const st = await computeStats();
  const m = new Map();
  for (const r of st.rows) {
    const a = (r.song.artist || '').trim(); if (!a) continue;
    const k = norm(a), e = m.get(k) || { artist: a, alt: r.song.artistAlt || '', n: 0, score: 0 };
    e.n++;
    e.score += 1 + (r.song.favorite ? 1 : 0) + (r.song.rating || 0) / 5 + Math.min(r.plays || 0, 5) * 0.4;
    if (!e.alt && r.song.artistAlt) e.alt = r.song.artistAlt;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.score - a.score);
}

const why = (a) => (a.n > 1 ? `יש לכם ${a.n} שירים של ${a.artist}` : `עוד מ-${a.artist}`);

async function build(max = MAX) {
  const artists = (await tasteArtists()).slice(0, ARTISTS);
  if (!artists.length) return [];
  const have = new Set((await db.getAll('songs')).map(keyOf));
  const no = new Set(await db.kvGet(NO, []));
  const per = await Promise.all(artists.map(async (a) => {
    let res = [];
    try { res = await itunes(a.artist, 60); } catch { return []; }
    const names = [norm(a.artist), norm(a.alt)].filter(Boolean);
    const seen = new Set();
    return res.filter((x) => {
      if (!x.title || JUNK.test(x.title) || !names.includes(norm(x.artist))) return false;
      const k = songKey(baseTitle(x.title), a.artist);
      if (have.has(k) || no.has(k) || seen.has(k)) return false;
      seen.add(k); return true;
    }).map((x, i) => ({ id: 'sug:' + songKey(baseTitle(x.title), a.artist), title: baseTitle(x.title), artist: a.artist, artwork: x.artwork || null, preview: x.preview || null, why: why(a), lang: isHebrew(x.title + a.artist) ? 'he' : 'en', score: a.score * (1 - Math.min(i, 40) / 60) }));
  }));
  // take turns between the artists (most loved first), so it isn't all one band
  const out = [];
  for (let i = 0; out.length < max && per.some((l) => l[i]); i++) for (const l of per) if (l[i] && out.length < max) out.push(l[i]);
  return out;
}

let running = null;
const DAY_KEY = 'sug:day';
export let dayInfo = { n: 0, finished: false }; // today's quota: how many were offered, and whether all were gone through
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** exploration, a little each day: a batch of 15 suggestions is offered per day; when all were gone through
 *  (added or ✕) nothing is offered until "עוד הצעות" or tomorrow, and `dayInfo.finished` says so */
async function daily(full) {
  const have = new Set((await db.getAll('songs')).filter((x) => !x.removed).map(keyOf));
  const no = new Set(await db.kvGet(NO, []));
  const open = (id) => { const k = String(id).slice(4); return !have.has(k) && !no.has(k); };
  let rec = await db.kvGet(DAY_KEY, null);
  if (!rec || rec.day !== today()) { // a new day: a new random number
    if (!full.length) { dayInfo = { n: 0, finished: false }; return []; }
    const n = Math.min(BATCH, full.length);
    rec = { day: today(), n, ids: full.slice(0, n).map((x) => x.id) };
    await db.kvSet(DAY_KEY, rec);
  }
  let out = full.filter((x) => rec.ids.includes(x.id));
  if (!out.length && rec.ids.some(open) && full.length) { // the list was rebuilt meanwhile: fill the rest of today's quota
    const left = rec.ids.filter(open).length;
    rec = { ...rec, ids: [...rec.ids.filter((id) => !open(id)), ...full.slice(0, left).map((x) => x.id)] };
    await db.kvSet(DAY_KEY, rec);
    out = full.filter((x) => rec.ids.includes(x.id));
  }
  dayInfo = { n: rec.n, finished: !out.length && rec.ids.length > 0 };
  return out;
}

/** the suggestions to show now (today's quota): kept for a day; songs already in the list or turned down drop out */
export async function suggestions() {
  const c = await db.kvGet(CACHE);
  if ((!c || Date.now() - c.at > DAY) && navigator.onLine) {
    running ||= build().then(async (list) => { if (list.length) await db.kvSet(CACHE, { at: Date.now(), list }); return list; }).finally(() => { running = null; });
    const list = await running.catch(() => null);
    if (list?.length) return daily(list);
  }
  if (!c?.list?.length) { dayInfo = { n: 0, finished: false }; return []; }
  const have = new Set((await db.getAll('songs')).filter((s) => !s.removed).map(keyOf));
  const no = new Set(await db.kvGet(NO, []));
  return daily(c.list.filter((s) => !have.has(keyOf(s)) && !no.has(keyOf(s))));
}

/** "עוד הצעות": 15 more for today, from the rest of the list (searched again when it runs low). Returns today's offer. */
export async function moreSuggestions() {
  const have = new Set((await db.getAll('songs')).filter((x) => !x.removed).map(keyOf));
  const no = new Set(await db.kvGet(NO, []));
  const free = (list) => list.filter((x) => !have.has(keyOf(x)) && !no.has(keyOf(x)));
  const rec = (await db.kvGet(DAY_KEY, null)) || { day: today(), n: 0, ids: [] };
  const c = await db.kvGet(CACHE);
  let fresh = free(c?.list || []).filter((x) => !rec.ids.includes(x.id));
  if (fresh.length < BATCH && navigator.onLine) { // the cached list ran low: a wider search over the same taste
    const list = await build(MAX * 3).catch(() => []);
    if (list.length) { await db.kvSet(CACHE, { at: Date.now(), list }); fresh = free(list).filter((x) => !rec.ids.includes(x.id)); }
  }
  const add = fresh.slice(0, BATCH);
  if (add.length) await db.kvSet(DAY_KEY, { day: today(), n: rec.n + add.length, ids: [...rec.ids, ...add.map((x) => x.id)] });
  return suggestions();
}

/** ✕ "לא בשבילנו": not offered again (and back, on undo) */
export async function turnDown(s, on = true) {
  const no = new Set(await db.kvGet(NO, []));
  if (on) no.add(keyOf(s)); else no.delete(keyOf(s));
  await db.kvSet(NO, [...no]);
}

// The jam in progress: a draft kept in kv until "סיום ושמירת הג׳אם".
//   ses.now     – the song playing right now  { songId, by, at } | null
//   ses.queue   – next songs, in order        [{ songId, by }]
//   ses.entries – songs already played        [{ songId, by, at }]
// Planned (future) jams live in kv 'plannedJams': [{ id, name, date, songIds, createdAt }].
import * as db from './db.js';
import { todayISO } from './store.js';

const DRAFT_KEY = 'sessionDraft';
const PLANNED_KEY = 'plannedJams';

export const hasContent = (d) => !!d && (!!d.ses.startedAt || d.ses.entries.length > 0 || d.ses.queue.length > 0 || !!d.ses.now || d.media.length > 0);
const fresh = () => ({ ses: { id: db.uid(), date: todayISO(), location: '', notes: '', entries: [], queue: [], now: null, createdAt: new Date().toISOString() }, media: [] });

export async function loadDraft() {
  const d = await db.kvGet(DRAFT_KEY, null);
  if (d && d.ses) {
    d.media = d.media || [];
    d.ses.queue = d.ses.queue || [];
    d.ses.now = d.ses.now || null;
    return d;
  }
  return fresh();
}
export async function saveDraft(d) {
  window.dispatchEvent(new CustomEvent('jam:saved', { detail: { count: hasContent(d) ? d.ses.queue.length : 0 } }));
  const r = await (hasContent(d) ? db.kvSet(DRAFT_KEY, d) : db.del('kv', DRAFT_KEY));
  window.dispatchEvent(new CustomEvent('jam:stored'));
  return r;
}
export const discardDraft = async () => { window.dispatchEvent(new CustomEvent('jam:saved', { detail: { count: 0 } })); await db.del('kv', DRAFT_KEY); window.dispatchEvent(new CustomEvent('jam:stored')); };

export function startJam(d) { if (!d.ses.startedAt) d.ses.startedAt = new Date().toISOString(); d.ses.date = todayISO(); }

/** "✅ סיים ועבור לשיר הבא": now → played, first in queue → now. */
export function finishCurrent(d) {
  const s = d.ses;
  if (s.now) s.entries.push({ songId: s.now.songId, by: s.now.by || '', at: s.now.at || new Date().toISOString() });
  const nx = s.queue.shift();
  s.now = nx ? { ...nx, at: new Date().toISOString() } : null;
}
/** Play a specific song right now (current one, if any, counts as played). */
export function playNow(d, songId, by = '') {
  const s = d.ses;
  startJam(d);
  if (s.now?.songId === songId) return;
  if (s.now) s.entries.push({ songId: s.now.songId, by: s.now.by || '', at: s.now.at });
  s.queue = s.queue.filter((q) => q.songId !== songId);
  s.now = { songId, by, at: new Date().toISOString() };
}
/** Add to the end of the queue. Returns false if it's already queued / playing. */
export function enqueue(d, songId, by = '', quiet = false) {
  const s = d.ses;
  if (s.now?.songId === songId || s.queue.some((q) => q.songId === songId)) return false;
  s.queue.push({ songId, by });
  if (!quiet) window.dispatchEvent(new CustomEvent('jam:queued', { detail: { songId, count: s.queue.length } }));
  return true;
}
/** From anywhere in the app: add a song to the current jam's queue (starts the jam if needed). */
export async function addToCurrentJam(songId) {
  const d = await loadDraft();
  startJam(d);
  const ok = enqueue(d, songId, 'me');
  await saveDraft(d);
  return ok;
}

/** From the song card's 🎸: this song becomes the one playing now in the current jam (starts the jam if needed). */
export async function playInCurrentJam(songId) {
  const d = await loadDraft();
  playNow(d, songId, 'me');
  await saveDraft(d);
}

// A song that wasn't in the collection, started from the jam search ("אסף התחיל לנגן"): it stays out of the
// songs list (hidden, tryOut) until it has been played for a minute; then it joins the collection.
export const TRY_MS = 60e3;
export async function settleTryOuts(d = null) {
  const songs = (await db.getAll('songs')).filter((x) => x.tryOut);
  if (!songs.length) return;
  d = d || await loadDraft();
  const s = d.ses, t = Date.now();
  const line = [...(s.entries || []), ...(s.now ? [s.now] : [])];
  for (const song of songs) {
    let played = 0;
    line.forEach((e, i) => {
      if (e.songId !== song.id || !e.at) return;
      const end = line[i + 1]?.at ? +new Date(line[i + 1].at) : e === s.now ? t : 0;
      if (end) played = Math.max(played, end - new Date(e.at));
    });
    if (played >= TRY_MS) { delete song.tryOut; delete song.removed; delete song.removedAt; await db.put('songs', song); }
    else if (t - song.tryOut > 12 * 3600e3) { delete song.tryOut; await db.put('songs', song); } // played briefly: stays out of the list
  }
}

/** Writes the draft as a real session (+ its media), verifies it, and only then drops the draft.
 *  Doesn't mutate the draft, so a failed attempt can simply be retried. Returns the session id. */
export async function commitDraft(d) {
  const s = d.ses;
  const entries = [...s.entries, ...(s.now ? [{ songId: s.now.songId, by: s.now.by || '', at: s.now.at }] : [])];
  const { queue, now, ...rest } = s;
  const ses = { ...rest, entries, endedAt: new Date().toISOString(), ...(queue?.length ? { queueLeft: queue.map((x) => x.songId) } : {}) };
  await db.put('sessions', ses);
  for (const m of d.media) await db.put('media', { ...m, sessionId: s.id });
  const back = await db.get('sessions', s.id);
  if (!back || (back.entries || []).length !== entries.length) throw new Error('session not saved');
  await db.del('kv', DRAFT_KEY);
  window.dispatchEvent(new CustomEvent('jam:saved', { detail: { count: 0 } }));
  window.dispatchEvent(new CustomEvent('jam:stored'));
  return s.id;
}

// ---- planned (future) jams
export const listPlanned = () => db.kvGet(PLANNED_KEY, []);
export const savePlanned = (list) => db.kvSet(PLANNED_KEY, list);
export async function createPlanned(name, date = '') {
  const list = await listPlanned();
  const p = { id: db.uid(), name: name || 'ג׳אם הבא', date, songIds: [], createdAt: new Date().toISOString() };
  list.push(p); await savePlanned(list);
  return p;
}
export async function addToPlanned(planId, songId) {
  const list = await listPlanned();
  const p = list.find((x) => x.id === planId);
  if (!p) return false;
  if (p.songIds.includes(songId)) return false;
  p.songIds.push(songId); await savePlanned(list);
  return true;
}
/** Turn a planned jam into the live jam (its songs become the queue). */
export async function startFromPlanned(planId) {
  const list = await listPlanned();
  const p = list.find((x) => x.id === planId);
  if (!p) return;
  const d = await loadDraft();
  startJam(d);
  for (const id of p.songIds) enqueue(d, id, '', true);
  if (p.name && !d.ses.notes) d.ses.notes = p.name;
  await saveDraft(d);
  await savePlanned(list.filter((x) => x.id !== planId));
}

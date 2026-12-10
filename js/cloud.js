// Quiet automatic backup to a private GitHub Gist.
// After every change (a short pause to bunch edits together), and when the app goes to the background,
// the data – songs, chords, jams, playlists, names, planned jams – is written to one secret gist
// in the user's own GitHub account. Photos, videos and recordings are too heavy and stay in the backup file.
// Setup is once per phone: a personal token with only the "gist" permission, kept on this device.
import { collect, restoreData } from './backup.js';
import { K, ENV } from './config.js';

const API = 'https://api.github.com';
const FILE = 'jam-brothers-backup.json';
const LS = K('cloud'), AT = K('cloudAt'), ERR = K('cloudErr');
const DELAY = 15000;

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* */ } },
};
const conf = () => { try { return JSON.parse(ls.get(LS)) || null; } catch { return null; } };
const setConf = (c) => ls.set(LS, c ? JSON.stringify(c) : null);

export const isOn = () => !!conf()?.token;
export const lastAt = () => +ls.get(AT) || 0;
export const lastError = () => ls.get(ERR) || '';
export const login = () => conf()?.login || '';
/** github.com page that makes a token with only the gist permission, already filled in */
export const tokenUrl = () => 'https://github.com/settings/tokens/new?scopes=gist&description=' + encodeURIComponent('Jam Brothers backup');

const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let state = 'idle'; // idle | saving | error
export const status = () => state;
const emit = (s) => { state = s; listeners.forEach((f) => { try { f(s); } catch { /* */ } }); };

async function gh(path, opts = {}, token = conf()?.token) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (r.status === 401) throw Object.assign(new Error('המפתח לא תקין או שפג תוקפו'), { auth: true });
  if (r.status === 403 || r.status === 404) {
    const t = await r.text().catch(() => '');
    throw Object.assign(new Error(/rate limit/i.test(t) ? 'גיטהאב ביקשה להאט, ננסה שוב בעוד כמה דקות' : 'למפתח אין הרשאת gist'), { notFound: r.status === 404 });
  }
  if (!r.ok) throw new Error('גיטהאב לא זמינה כרגע (' + r.status + ')');
  return r.status === 204 ? null : r.json();
}

/** Looks for our gist in the account (newest first). */
async function findGist(token) {
  for (let page = 1; page <= 5; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`, {}, token);
    const g = list.find((x) => x.files && x.files[FILE]);
    if (g) return g;
    if (list.length < 100) return null;
  }
  return null;
}

async function readGist(id, token) {
  const g = await gh('/gists/' + id, {}, token);
  const f = g.files?.[FILE];
  if (!f) return null;
  const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
  return JSON.parse(text);
}

/** Step 1 of setup: check the token and see whether this account already has a backup.
 *  Returns { login, found: null | { id, at, songs, sessions } }. Nothing is saved yet. */
export async function probe(token) {
  token = token.trim();
  const me = await gh('/user', {}, token);
  const g = await findGist(token);
  let found = null;
  if (g) {
    try { const d = await readGist(g.id, token); found = { id: g.id, at: d?.exportedAt || g.updated_at, songs: d?.songs?.length || 0, sessions: d?.sessions?.length || 0 }; }
    catch { found = { id: g.id, at: g.updated_at, songs: 0, sessions: 0 }; }
  }
  return { login: me.login, found };
}

/** Step 2: turn it on. restoreFirst merges the backup that's already in the account before the first save. */
export async function connect(token, { login: who, gistId = null, restoreFirst = false } = {}) {
  token = token.trim();
  let restored = null;
  if (gistId && restoreFirst) { const d = await readGist(gistId, token); if (d?.app === 'jam-brothers') restored = await restoreData(d); }
  setConf({ token, login: who, gistId });
  ls.set(ERR, null);
  await saveNow();
  return restored;
}

export function disconnect() { setConf(null); ls.set(AT, null); ls.set(ERR, null); emit('idle'); }

/** Pull the cloud copy into this phone (merge). */
export async function restoreNow() {
  const c = conf(); if (!c?.gistId) throw new Error('אין עדיין גיבוי בענן');
  const d = await readGist(c.gistId, c.token);
  if (d?.app !== 'jam-brothers') throw new Error('הגיבוי בענן לא נקרא');
  return restoreData(d);
}

let timer = 0, running = null, again = false;
const dirty = () => (+ls.get(K('lastChange')) || 0) > lastAt();

export async function saveNow() {
  const c = conf(); if (!c?.token) return false;
  if (running) { again = true; return running; }
  clearTimeout(timer);
  running = (async () => {
    emit('saving');
    const startedAt = Date.now();
    try {
      const data = await collect();
      // never let an empty phone overwrite a full backup (a fresh install, or storage that was cleared)
      if (!data.songs.length && !data.sessions.length && c.gistId) { emit('idle'); return false; }
      const gist = { description: `Jam Brothers – גיבוי אוטומטי (${ENV || 'app'})`, files: { [FILE]: { content: JSON.stringify(data) } } };
      const body = JSON.stringify(gist);
      if (c.gistId) {
        try { await gh('/gists/' + c.gistId, { method: 'PATCH', body }); }
        catch (e) { if (!e.notFound) throw e; c.gistId = null; } // the gist was deleted: make a new one
      }
      if (!c.gistId) { const g = await gh('/gists', { method: 'POST', body: JSON.stringify({ ...gist, public: false }) }); c.gistId = g.id; setConf(c); }
      ls.set(AT, String(startedAt)); ls.set(ERR, null);
      emit('idle');
      return true;
    } catch (e) {
      ls.set(ERR, e.message || 'שגיאה');
      emit('error');
      return false;
    } finally {
      running = null;
      if (again) { again = false; schedule(); }
    }
  })();
  return running;
}

function schedule(ms = DELAY) {
  if (!isOn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { if (navigator.onLine !== false) saveNow(); }, ms);
}

export function setupCloud() {
  window.addEventListener('data:changed', () => schedule());
  // going to the background (or closing): save right away, the app may not come back for a while
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && isOn() && dirty()) saveNow(); });
  window.addEventListener('online', () => { if (isOn() && dirty()) schedule(2000); });
  if (isOn() && dirty()) schedule(5000);
}

// ── "שלח לג׳אם" inbox: the Safari bookmark adds small files named jam-inbox-*.json to the same gist;
// the app picks them up when it opens and removes them.
export const INBOX = 'jam-inbox-';
/** token + gist id for the bookmark (null when the cloud backup isn't on yet) */
export const inboxKeys = () => { const c = conf(); return c?.token && c?.gistId ? { token: c.token, gistId: c.gistId } : null; };
/** reads every waiting item and removes them from the gist; returns the parsed items (oldest first) */
export async function takeInbox() {
  const c = inboxKeys(); if (!c) return [];
  const g = await gh('/gists/' + c.gistId, {}, c.token);
  const names = Object.keys(g.files || {}).filter((n) => n.startsWith(INBOX)).sort();
  if (!names.length) return [];
  const items = [];
  for (const n of names) {
    const f = g.files[n];
    try { items.push(JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content)); } catch { /* a broken item is dropped */ }
  }
  await gh('/gists/' + c.gistId, { method: 'PATCH', body: JSON.stringify({ files: Object.fromEntries(names.map((n) => [n, null])) }) }, c.token);
  return items;
}

// Tiny IndexedDB wrapper. Everything is stored locally on the device.
import { DB_NAME, K, SEED_FROM, MERGE_FROM } from './config.js';
const VERSION = 1;
const STORES = ['songs', 'sessions', 'playlists', 'media', 'kv'];
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    let fresh = false;
    r.onupgradeneeded = (e) => {
      const db = r.result;
      fresh = e.oldVersion === 0;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
      }
      const media = r.transaction.objectStore('media');
      if (!media.indexNames.contains('sessionId')) media.createIndex('sessionId', 'sessionId');
    };
    r.onsuccess = () => (fresh && SEED_FROM ? seed(r.result).catch(() => {}) : Promise.resolve())
      .then(() => (MERGE_FROM && !mergedOnce() ? mergeFrom(r.result, MERGE_FROM).then((x) => { if (x) { markMerged(x); setTimeout(() => window.dispatchEvent(new CustomEvent('data:merged', { detail: x })), 1500); } }).catch(() => {}) : null))
      .then(() => resolve(r.result));
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

// A brand-new test version starts with a copy of the previous version's data, once.
// The source database is opened read-only and never created: if it doesn't exist, nothing happens.
// keepExisting: used by the manual "import" button later on: only adds what's missing, never overwrites v4 edits.
async function seed(target, keepExisting = false) {
  const names = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
  if (!names.includes(SEED_FROM.db)) return null;
  const src = await new Promise((res, rej) => {
    const o = indexedDB.open(SEED_FROM.db);
    o.onupgradeneeded = () => o.transaction.abort(); // would create it: don't
    o.onsuccess = () => res(o.result);
    o.onerror = () => rej(o.error);
  });
  try {
    const stores = STORES.filter((n) => src.objectStoreNames.contains(n));
    const data = {};
    await new Promise((res, rej) => {
      const t = src.transaction(stores, 'readonly');
      for (const n of stores) t.objectStore(n).getAll().onsuccess = (e) => { data[n] = e.target.result; };
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    const added = {};
    await new Promise((res, rej) => {
      const t = target.transaction(stores, 'readwrite');
      for (const n of stores) {
        added[n] = 0;
        const os = t.objectStore(n);
        for (const row of data[n]) {
          if (!keepExisting) { os.put(row); added[n]++; continue; }
          os.getKey(n === 'kv' ? row.key : row.id).onsuccess = (e) => { if (e.target.result === undefined) { os.put(row); added[n]++; } };
        }
      }
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    var result = added;
  } finally { src.close(); }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(SEED_FROM.keys)) { const nk = K(k.slice(SEED_FROM.keys.length)); if (!keepExisting || localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k)); }
    }
  } catch { /* storage blocked */ }
  return result;
}

// ---- merge an older version's data into this one (v5 → v6) ----
// Songs present in both (same id, or same title + artist) keep everything here and only gain the fields that are
// empty here (lyrics, chords, art, notes…). Jams, playlists and media that are missing are added; a playlist present
// in both gains the songs it lacks. Ids of songs matched by name are remapped in the added jams and playlists.
const MERGE_FLAG = K('mergedFrom');
const mergedOnce = () => { try { return !!localStorage.getItem(MERGE_FLAG); } catch { return true; } };
const markMerged = (r) => { try { localStorage.setItem(MERGE_FLAG, JSON.stringify({ at: Date.now(), ...r })); } catch { /* */ } };
const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function remap(v, map) {
  if (typeof v === 'string') return map.get(v) || v;
  if (Array.isArray(v)) return v.map((x) => remap(x, map));
  if (v && typeof v === 'object' && !(v instanceof Blob)) { const o = {}; for (const k in v) o[k] = remap(v[k], map); return o; }
  return v;
}
async function readAll(dbh, stores) {
  const data = {};
  await new Promise((res, rej) => {
    const t = dbh.transaction(stores, 'readonly');
    for (const n of stores) t.objectStore(n).getAll().onsuccess = (e) => { data[n] = e.target.result; };
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
  return data;
}
async function mergeFrom(target, from) {
  const names = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
  if (!names.includes(from.db)) return null;
  const src = await new Promise((res, rej) => {
    const o = indexedDB.open(from.db);
    o.onupgradeneeded = () => o.transaction.abort();
    o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error);
  });
  let them;
  try { them = await readAll(src, STORES.filter((n) => src.objectStoreNames.contains(n))); } finally { src.close(); }
  const us = await readAll(target, STORES);
  const r = { songs: 0, filled: 0, sessions: 0, playlists: 0, media: 0 };
  const out = Object.fromEntries(STORES.map((n) => [n, []]));
  // songs
  const byId = new Map(us.songs.map((s) => [s.id, s]));
  const byName = new Map(us.songs.map((s) => [norm(s.title) + '|' + norm(s.artist), s]));
  const map = new Map();
  for (const s of them.songs || []) {
    const mine = byId.get(s.id) || byName.get(norm(s.title) + '|' + norm(s.artist));
    if (!mine) { out.songs.push(s); byId.set(s.id, s); r.songs++; continue; }
    if (mine.id !== s.id) map.set(s.id, mine.id);
    let changed = false;
    for (const k in s) if (k !== 'id' && blank(mine[k]) && !blank(s[k])) { mine[k] = s[k]; changed = true; }
    if (changed) { out.songs.push(mine); r.filled++; }
  }
  const has = (n) => new Set(us[n].map((x) => x.id));
  // jams and media: add the missing ones
  for (const n of ['sessions', 'media']) {
    const ids = has(n);
    for (const x of them[n] || []) if (!ids.has(x.id)) { out[n].push(map.size ? remap(x, map) : x); r[n]++; }
  }
  // playlists: add missing; one in both gains the songs it lacks
  const pls = new Map(us.playlists.map((p) => [p.id, p]));
  for (const p0 of them.playlists || []) {
    const p = map.size ? remap(p0, map) : p0, mine = pls.get(p.id);
    if (!mine) { out.playlists.push(p); r.playlists++; continue; }
    const add = (p.songIds || []).filter((id) => !mine.songIds.includes(id));
    if (add.length) { mine.songIds = [...mine.songIds, ...add]; out.playlists.push(mine); r.playlists++; }
  }
  // kv: missing keys; lists with ids are joined
  const kv = new Map(us.kv.map((x) => [x.key, x]));
  for (const x of them.kv || []) {
    const mine = kv.get(x.key);
    if (!mine) { out.kv.push(map.size ? remap(x, map) : x); continue; }
    if (Array.isArray(mine.value) && Array.isArray(x.value) && x.value.every((v) => v && v.id)) {
      const ids = new Set(mine.value.map((v) => v?.id));
      const add = x.value.filter((v) => !ids.has(v.id));
      if (add.length) out.kv.push({ key: x.key, value: [...mine.value, ...remap(add, map)] });
    } else if (x.key === 'names' && mine.value && typeof mine.value === 'object') {
      const v = { ...mine.value }; let ch = false;
      for (const k in x.value || {}) if (blank(v[k])) { v[k] = x.value[k]; ch = true; }
      if (ch) out.kv.push({ key: 'names', value: v });
    }
  }
  await new Promise((res, rej) => {
    const t = target.transaction(STORES, 'readwrite');
    for (const n of STORES) for (const row of out[n]) t.objectStore(n).put(row);
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(from.keys)) { const nk = K(k.slice(from.keys.length)); if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k)); }
    }
  } catch { /* */ }
  if (r.songs + r.filled + r.sessions + r.playlists + r.media) window.dispatchEvent(new CustomEvent('data:changed', { detail: { store: 'songs' } }));
  return r;
}
/** Manual merge from the older version (settings button). null = nothing of it on this device/app. */
export async function mergeFromOlder() { if (!MERGE_FROM) return null; const r = await mergeFrom(await open(), MERGE_FROM); if (r) markMerged(r); return r; }

/** Manual "bring my data from the previous version": adds what's missing. null = no previous data on this device/app. */
export async function importFromPrevious() { return SEED_FROM ? seed(await open(), true) : null; }

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function store(name, mode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

export async function getAll(name) { return req((await store(name)).getAll()); }
export async function get(name, id) { return req((await store(name)).get(id)); }
// remember when real data changed, so the app can remind you to back up (see backup.js)
// what the backups care about: every store but kv, plus a few kv keys that are real data
const KV_DATA = new Set(['names', 'plannedJams', 'mashupHistory', 'homePicks']);
const touched = (name, key) => {
  if (name === 'kv' && !KV_DATA.has(key)) return;
  try {
    localStorage.setItem(K('lastChange'), String(Date.now()));
    if (name === 'media') localStorage.setItem(K('lastMediaChange'), String(Date.now()));
  } catch { /* */ }
  window.dispatchEvent(new CustomEvent('data:changed', { detail: { store: name } }));
};
export async function put(name, obj) { await req((await store(name, 'readwrite')).put(obj)); touched(name, obj?.key); return obj; }
export async function del(name, id) { const r = await req((await store(name, 'readwrite')).delete(id)); touched(name, id); return r; }
export async function clear(name) { return req((await store(name, 'readwrite')).clear()); }
export async function byIndex(name, index, value) { return req((await store(name)).index(index).getAll(value)); }

export async function kvGet(key, def) { const r = await get('kv', key); return r ? r.value : def; }
export async function kvSet(key, value) { return put('kv', { key, value }); }

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

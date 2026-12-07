// Tiny IndexedDB wrapper. Everything is stored locally on the device.
import { DB_NAME, K, SEED_FROM } from './config.js';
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
    r.onsuccess = () => (fresh && SEED_FROM ? seed(r.result).catch(() => {}) : Promise.resolve()).then(() => resolve(r.result));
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

/** Manual "bring my data from the previous version": adds what's missing. null = no previous data on this device/app. */
export async function importFromPrevious() { return SEED_FROM ? seed(await open(), true) : null; }

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function store(name, mode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

export async function getAll(name) { return req((await store(name)).getAll()); }
export async function get(name, id) { return req((await store(name)).get(id)); }
// remember when real data changed, so the app can remind you to back up (see backup.js)
// what the backups care about: every store but kv, plus a few kv keys that are real data
const KV_DATA = new Set(['names', 'plannedJams', 'mashupHistory']);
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

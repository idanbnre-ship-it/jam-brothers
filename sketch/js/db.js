// Tiny IndexedDB wrapper. Everything is stored locally on the device.
import { DB_NAME, K } from './config.js';

const VERSION = 1;
const STORES = ['songs', 'sessions', 'playlists', 'media', 'kv'];
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
      }
      const media = r.transaction.objectStore('media');
      if (!media.indexNames.contains('sessionId')) media.createIndex('sessionId', 'sessionId');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function store(name, mode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

export async function getAll(name) { return req((await store(name)).getAll()); }
export async function get(name, id) { return req((await store(name)).get(id)); }
// remember when real data changed, so the app can remind you to back up (see backup.js)
const touched = (name) => { if (name !== 'kv') { try { localStorage.setItem(K('lastChange'), String(Date.now())); } catch { /* */ } } };
export async function put(name, obj) { await req((await store(name, 'readwrite')).put(obj)); touched(name); return obj; }
export async function del(name, id) { const r = await req((await store(name, 'readwrite')).delete(id)); touched(name); return r; }
export async function clear(name) { return req((await store(name, 'readwrite')).clear()); }
export async function byIndex(name, index, value) { return req((await store(name)).index(index).getAll(value)); }

export async function kvGet(key, def) { const r = await get('kv', key); return r ? r.value : def; }
export async function kvSet(key, value) { return put('kv', { key, value }); }

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

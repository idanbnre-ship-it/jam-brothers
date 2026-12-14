// Small artist photos for the "group by artist" view.
// Source: Wikipedia (free, no account, CORS-enabled). Results – including "not found" – are cached on the phone,
// so each artist is looked up once (misses are retried after a week).
import * as db from './db.js';
import { isHebrew } from './store.js';

const KEY = 'artistPics';
const WEEK = 7 * 864e5;
let cache = null;
const inflight = new Map();

async function load() { if (!cache) cache = await db.kvGet(KEY, {}); return cache; }
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => db.kvSet(KEY, cache), 400); };

async function lookup(name) {
  const he = isHebrew(name);
  const host = he ? 'he.wikipedia.org' : 'en.wikipedia.org';
  const q = he ? `"${name}" זמר OR זמרת OR להקה OR מוזיקאי` : `"${name}" band OR singer OR musician OR rapper`;
  const url = `https://${host}/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}&prop=pageimages&piprop=thumbnail&pithumbsize=120`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    const pages = Object.values((await r.json())?.query?.pages || {});
    return pages[0]?.thumbnail?.source || '';
  } catch { return null; } // offline / blocked: don't cache, try again next time
  finally { clearTimeout(t); }
}

/** Cached photo URL for an artist ('' = none found), or undefined if not looked up yet. */
export async function cachedArtistPic(name) {
  const c = await load(); const e = c[name];
  if (!e) return undefined;
  if (!e.url && Date.now() - e.at > WEEK) return undefined;
  return e.url;
}

/** Look up (once) and return a photo URL, or '' if none. */
export async function artistPic(name) {
  const hit = await cachedArtistPic(name);
  if (hit !== undefined) return hit;
  if (!inflight.has(name)) inflight.set(name, lookup(name).then((url) => {
    inflight.delete(name);
    if (url !== null) { cache[name] = { url, at: Date.now() }; save(); }
    return url || '';
  }));
  return inflight.get(name);
}

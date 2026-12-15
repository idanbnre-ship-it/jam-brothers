// Full backup / restore.
// On iPhone, a home-screen web app keeps its data inside the app itself – deleting the icon deletes the data.
// So we keep a backup FILE outside the app (Files → iCloud Drive), including photos, videos and recordings.
import * as db from './db.js';
import { K } from './config.js';

const CHANGE_KEY = K('lastChange');
const BACKUP_KEY = K('lastBackup');
const ls = { get: (k) => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* */ } } };

export const markChanged = () => ls.set(CHANGE_KEY, Date.now());
export const lastBackupAt = () => ls.get(BACKUP_KEY);
/** true if something isn't safe yet. With the GitHub cloud backup on, the data itself is taken care of,
 *  so only new photos/videos/recordings (not in the cloud copy) call for a backup file –
 *  or a cloud copy that has been failing for more than a day. */
export const needsBackup = () => {
  const change = ls.get(CHANGE_KEY), file = ls.get(BACKUP_KEY);
  let on = false; try { on = !!localStorage.getItem(K('cloud')); } catch { /* */ }
  if (!on) return change > file;
  const cloudAt = ls.get(K('cloudAt'));
  return ls.get(K('lastMediaChange')) > file || (change > cloudAt && Date.now() - change > 864e5);
};

// ---------- minimal ZIP (store, no compression – media is already compressed) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

async function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, f.blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('קובץ הגיבוי פגום');
  const count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder(), out = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    const method = cd.getUint16(p + 10, true), size = cd.getUint32(p + 20, true);
    const nLen = cd.getUint16(p + 28, true), xLen = cd.getUint16(p + 30, true), cLen = cd.getUint16(p + 32, true), lho = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nLen));
    if (method !== 0) throw new Error('פורמט גיבוי לא נתמך');
    const lh = new DataView(await blob.slice(lho, lho + 30).arrayBuffer());
    const start = lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.set(name, blob.slice(start, start + size));
    p += 46 + nLen + xLen + cLen;
  }
  return out;
}

// ---------- backup / restore ----------
export async function collect() {
  const [songs, sessions, playlists] = await Promise.all([db.getAll('songs'), db.getAll('sessions'), db.getAll('playlists')]);
  return {
    app: 'jam-brothers', version: 2, exportedAt: new Date().toISOString(),
    songs, sessions, playlists,
    names: await db.kvGet('names', null),
    mashupHistory: await db.kvGet('mashupHistory', []),
    plannedJams: await db.kvGet('plannedJams', []),
    homePicks: await db.kvGet('homePicks', []),
  };
}

const extOf = (m) => (m.name?.match(/\.(\w{2,5})$/)?.[1] || (m.mime || '').split('/')[1]?.split(';')[0] || 'bin');

/** full = include photos/videos/recordings (zip). Returns a File. */
export async function createBackup(full = true) {
  const data = await collect();
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
  if (!full) return new File([JSON.stringify(data)], `jam-brothers-${stamp}.json`, { type: 'application/json' });
  const media = await db.getAll('media');
  const files = [];
  const meta = media.map((m) => {
    const file = `media/${m.id}.${extOf(m)}`;
    files.push({ name: file, blob: m.blob });
    const { blob, ...rest } = m;
    return { ...rest, file };
  });
  files.unshift({ name: 'data.json', blob: new Blob([JSON.stringify({ ...data, media: meta })], { type: 'application/json' }) });
  return new File([await makeZip(files)], `jam-brothers-${stamp}.zip`, { type: 'application/zip' });
}

/** Share sheet on the phone (→ "Save to Files" → iCloud Drive); download elsewhere. */
export async function backupNow(full = true) {
  const file = await createBackup(full);
  let done = false;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'גיבוי ג׳אם אחים' }); done = true; }
    catch (e) { if (e.name === 'AbortError') return { file, done: false }; }
  }
  if (!done) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  if (full) ls.set(BACKUP_KEY, Date.now());
  return { file, done: true };
}

/** Restore (merge) from a .zip (full) or .json (data only) backup. */
export async function restoreBackup(file) {
  let data, zip = null;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  // any file can be picked (Google Drive on iPhone hides .zip files behind a type filter), so check the contents
  try {
    if (head[0] === 0x50 && head[1] === 0x4b) { // "PK" = zip
      zip = await readZip(file);
      data = JSON.parse(await zip.get('data.json').text());
    } else data = JSON.parse(await file.text());
  } catch { throw new Error('זה לא קובץ גיבוי של האפליקציה. בחרו את הקובץ jam-brothers-….zip'); }
  if (data?.app !== 'jam-brothers') throw new Error('זה לא קובץ גיבוי של האפליקציה');
  const r = await restoreData(data);
  let media = 0;
  if (zip) for (const m of data.media || []) {
    const blob = zip.get(m.file);
    if (!blob) continue;
    const { file: _f, ...rest } = m;
    await db.put('media', { ...rest, blob: new Blob([blob], { type: m.mime || '' }) });
    media++;
  }
  ls.set(BACKUP_KEY, Date.now()); // what we have now equals a backup
  return { ...r, media };
}

/** Merges backup data (songs, jams, playlists, names, planned jams, mashup history) into what's here. Deletes nothing. */
export async function restoreData(data) {
  let n = 0;
  // a song that's already here keeps its edits and only gains the fields it lacks (lyrics, chords, art…)
  const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  for (const s of data.songs || []) {
    const mine = await db.get('songs', s.id);
    if (mine) { let ch = false; for (const k in s) if (blank(mine[k]) && !blank(s[k])) { mine[k] = s[k]; ch = true; } if (ch) await db.put('songs', mine); }
    else await db.put('songs', s);
    n++;
  }
  for (const s of data.sessions || []) { await db.put('sessions', s); n++; }
  for (const p of data.playlists || []) { await db.put('playlists', p); n++; }
  if (data.names) await db.kvSet('names', data.names);
  if (data.homePicks?.length) { // the home picks (up to 10): ours stay first, the backup's fill the free places
    const cur = await db.kvGet('homePicks', []);
    await db.kvSet('homePicks', [...new Set([...cur, ...data.homePicks])].slice(0, 10));
  }
  if (data.plannedJams?.length) {
    const cur = await db.kvGet('plannedJams', []);
    const ids = new Set(cur.map((x) => x.id));
    await db.kvSet('plannedJams', [...cur, ...data.plannedJams.filter((x) => !ids.has(x.id))]);
  }
  if (data.mashupHistory?.length) {
    const cur = await db.kvGet('mashupHistory', []);
    const ids = new Set(cur.map((x) => x.id));
    await db.kvSet('mashupHistory', [...cur, ...data.mashupHistory.filter((x) => !ids.has(x.id))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100));
  }
  return { items: n, songs: data.songs?.length || 0, sessions: data.sessions?.length || 0, playlists: data.playlists?.length || 0 };
}

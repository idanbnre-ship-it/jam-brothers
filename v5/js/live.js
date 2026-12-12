// "מילים לכולם": a live link for everyone at the jam.
// The host's phone sends the song being played (title, lyrics & chords, the key it's played in, what's next)
// to a free public relay (ntfy.sh) under a random code; anyone who opened the link sees it and follows along.
// No accounts and no server of ours. The code is long and random, so only people with the link can see it;
// the relay keeps the last message for a few hours so late arrivals get the current song right away.
import * as db from './db.js';
import { loadDraft, saveDraft } from './jamdraft.js';
import qrcode from './vendor/qrcode.js';

const RELAY = 'https://ntfy.sh/';
const MAX = 3900; // the relay takes up to 4096 bytes per message
const topic = (code) => 'jambro-' + code;
export const linkFor = (code) => `${location.origin}${location.pathname}#/live?c=${code}`;

const newCode = () => {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(14));
  return [...b].map((x) => abc[x % abc.length]).join('');
};

// ---------- packing: JSON → deflate → base64url (lyrics fit easily in one message) ----------
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
export async function pack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') { try { return 'z1:' + b64(await pipe(raw, new CompressionStream('deflate-raw'))); } catch { /* fall through */ } }
  return 'j1:' + b64(raw);
}
export async function unpack(s) {
  const [kind, body] = [s.slice(0, 3), s.slice(3)];
  if (kind === 'z1:') return JSON.parse(new TextDecoder().decode(await pipe(unb64(body), new DecompressionStream('deflate-raw'))));
  if (kind === 'j1:') return JSON.parse(new TextDecoder().decode(unb64(body)));
  throw new Error('unknown message');
}

// ---------- host ----------
const sheetOf = (s) => s.chords || s.sheet || (s.sections || []).map((x) => `${x.name ? x.name + ':' : ''}\n${x.chords}`).join('\n\n');
async function payload(d) {
  const ses = d.ses, now = ses.now && await db.get('songs', ses.now.songId);
  const next = ses.queue[0] && await db.get('songs', ses.queue[0].songId);
  // the whole queue too (titles and artists), so guests can see what's coming
  const q = [];
  for (const x of ses.queue.slice(0, 15)) { const s = await db.get('songs', x.songId); if (s) q.push([s.title, s.artist || '', s.id]); }
  return {
    v: 1, at: Date.now(),
    ...(now ? { id: now.id, t: now.title, a: now.artist || '', he: now.lang === 'he', s: sheetOf(now), tr: now.transpose || 0 } : { idle: 1 }),
    ...(next ? { n: next.title } : {}),
    q, ql: ses.queue.length,
  };
}
async function publish(code, obj) {
  let msg = await pack(obj);
  if (msg.length > MAX && obj.s) msg = await pack({ ...obj, s: '', long: 1 });
  if (msg.length > MAX && obj.q?.length > 5) msg = await pack({ ...obj, s: '', long: obj.s ? 1 : undefined, q: obj.q.slice(0, 5) });
  // a plain text POST (no custom headers) so the browser doesn't need a preflight
  const r = await fetch(RELAY + topic(code), { method: 'POST', body: msg });
  if (!r.ok) throw new Error('relay ' + r.status);
}

// every song in the queue also gets its own message (its own topic), so guests can browse ahead and read it
const songTopic = (code, id) => topic(code) + '-' + id;
const songMsg = (s) => ({ v: 1, at: Date.now(), id: s.id, t: s.title, a: s.artist || '', he: s.lang === 'he', s: sheetOf(s), tr: s.transpose || 0 });
const sent = new Map(); // song id → what was sent (so each song goes out once, and again only if it changed)
async function publishSongs(code, ses) {
  for (const x of ses.queue.slice(0, 15)) {
    const s = await db.get('songs', x.songId); if (!s) continue;
    const m = songMsg(s), sig = JSON.stringify([m.s, m.tr, m.t, m.a]);
    if (sent.get(s.id) === sig) continue;
    sent.set(s.id, sig);
    let msg = await pack(m);
    if (msg.length > MAX) msg = await pack({ ...m, s: '', long: 1 });
    try { const r = await fetch(RELAY + songTopic(code, s.id), { method: 'POST', body: msg }); if (!r.ok) throw 0; } catch { sent.delete(s.id); }
  }
}
/** Guest: the song's own message (the last one sent for it), or null. */
export async function fetchSong(code, id) {
  try {
    const r = await fetch(`${RELAY}${songTopic(code, id)}/json?poll=1&since=12h`);
    const lines = (await r.text()).trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x?.event === 'message');
    return lines.length ? await unpack(lines[lines.length - 1].message) : null;
  } catch { return null; }
}

let lastSig = '', lastCode = '';
/** Called after every save of the jam draft: send when the song (or its lyrics / key) changed. */
async function onStored(force = false) {
  const d = await loadDraft();
  const code = d.ses?.startedAt && d.ses.liveCode;
  if (!code) {
    if (lastCode) { const c = lastCode; lastCode = ''; lastSig = ''; publish(c, { v: 1, end: 1, at: Date.now() }).catch(() => {}); }
    return;
  }
  if (code !== lastCode) sent.clear();
  lastCode = code;
  const p = await payload(d);
  const sig = JSON.stringify([p.id, p.s, p.tr, p.n, p.idle, p.q, p.ql]);
  if (!force && sig === lastSig) { publishSongs(code, d.ses); return; } // a queued song's lyrics may have changed
  lastSig = sig;
  try { await publish(code, p); } catch { lastSig = ''; /* offline: the next save tries again */ }
  publishSongs(code, d.ses);
}
export const resend = () => onStored(true);

/** Turns the live link on for the current jam (once per jam) and sends the current song. Returns the link. */
export async function startLive(d = null, save = null) {
  d = d || await loadDraft();
  if (!d.ses.liveCode) { d.ses.liveCode = newCode(); await (save ? save() : saveDraft(d)); }
  await onStored(true);
  return linkFor(d.ses.liveCode);
}
export async function liveCode() { return (await loadDraft()).ses?.liveCode || ''; }

export function setupLive() {
  window.addEventListener('jam:stored', () => onStored());
  // a song edited (lyrics, key) while it's the one being played
  window.addEventListener('data:changed', (e) => { if (e.detail?.store === 'songs' && lastCode) onStored(); });
  loadDraft().then((d) => { if (d.ses?.startedAt && d.ses.liveCode) lastCode = d.ses.liveCode; });
}

export function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 2;
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) path += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + m * 2} ${n + m * 2}" shape-rendering="crispEdges" role="img" aria-label="קוד QR לקישור"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#111"/></svg>`;
}

// ---------- guest ----------
/** Follows a live jam: calls onMsg(obj) with the latest message now and with every new one. Returns stop(). */
export function follow(code, onMsg, onState = () => {}) {
  let es = null, stopped = false, lastId = '';
  const handle = async (m) => {
    if (!m || m.event !== 'message' || !m.message) return;
    if (m.id) lastId = m.id;
    try { onMsg(await unpack(m.message)); onState('on'); } catch { /* not ours */ }
  };
  const catchUp = async () => {
    try {
      const r = await fetch(`${RELAY}${topic(code)}/json?poll=1&since=${lastId || '12h'}`);
      const lines = (await r.text()).trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x?.event === 'message');
      if (lines.length) await handle(lines[lines.length - 1]);
      return true;
    } catch { return false; }
  };
  const open = () => {
    if (stopped) return;
    es?.close();
    es = new EventSource(`${RELAY}${topic(code)}/sse${lastId ? `?since=${lastId}` : ''}`);
    es.onopen = () => onState('on');
    es.onerror = () => onState('off');
    es.onmessage = (e) => { try { handle(JSON.parse(e.data)); } catch { /* */ } };
  };
  const onVis = async () => { if (document.visibilityState === 'visible' && !stopped) { await catchUp(); open(); } };
  (async () => { const ok = await catchUp(); onState(ok ? 'on' : 'off'); open(); })();
  document.addEventListener('visibilitychange', onVis);
  return () => { stopped = true; es?.close(); document.removeEventListener('visibilitychange', onVis); };
}

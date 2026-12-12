// 30-second song previews from iTunes (free, no account, no Spotify needed).
// One shared audio element: only one preview plays at a time anywhere in the app, it stops when anything else
// starts playing (a recording), when the screen changes, and when the sheet or search it lives in closes.
import * as db from './db.js';
import { itunes, songKey } from './store.js';

const au = new Audio();
au.preload = 'none';
let ui = null; // the control that's playing: { paint(on, frac, left) }

const paint = () => {
  if (!ui) return;
  const d = au.duration, t = au.currentTime;
  const frac = Number.isFinite(d) && d > 0 ? Math.min(1, t / d) : 0;
  ui.paint(!au.paused && !au.ended, frac, Number.isFinite(d) ? Math.max(0, d - t) : 30);
};
['timeupdate', 'play', 'pause', 'loadedmetadata'].forEach((e) => au.addEventListener(e, paint));
au.addEventListener('ended', () => { const u = ui; ui = null; u?.paint(false, 0, 30); });
au.addEventListener('error', () => { const u = ui; ui = null; u?.paint(false, 0, 30); u?.fail?.(); });
// anything else that starts playing (media events don't bubble, but they do pass through the capture phase)
document.addEventListener('play', (e) => { if (e.target !== au) stopPreview(); }, true);
addEventListener('hashchange', () => stopPreview());
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); });

export function stopPreview() {
  if (!au.paused) au.pause();
  const u = ui; ui = null; u?.paint(false, 0, 30);
}

/** play url for this control, or stop it when it's the one playing. control: { paint(on, frac, secondsLeft), fail?() } */
export async function togglePreview(url, control) {
  if (ui === control && !au.paused) { stopPreview(); return; }
  stopPreview();
  document.querySelectorAll('audio, video').forEach((x) => x.pause());
  ui = control;
  if (au.src !== url) au.src = url;
  else au.currentTime = 0;
  control.paint(true, 0, 30);
  try { await au.play(); } catch (e) { if (e?.name !== 'AbortError' && ui === control) { ui = null; control.paint(false, 0, 30); control.fail?.(); } }
}

/** is this control the one playing right now (after a redraw, to paint it again) */
export const playingUrl = () => (ui && !au.paused ? au.src : null);
export const reattach = (control) => { ui = control; paint(); };

const norm = (s) => songKey(s, '');
const memo = new Map();
const DAY = 864e5;
/** the preview url for one of our songs: saved on the song, or one iTunes lookup (remembered, misses for a week) */
export function previewFor(s) {
  if (s?.preview) return Promise.resolve(s.preview);
  if (!s?.title) return Promise.resolve(null);
  const k = songKey(s.title, s.artist);
  if (!memo.has(k)) memo.set(k, (async () => {
    const c = await db.kvGet('pv:' + k);
    if (c && (c.url || Date.now() - c.at < 7 * DAY)) return c.url || null;
    if (!navigator.onLine) return null;
    let url = null;
    try {
      const t = norm(s.title);
      const pick = (list) => list.find((x) => x.preview && norm(x.title) === t && [s.artist, s.artistAlt].some((a) => a && songKey('', x.artist) === songKey('', a)))
        || list.find((x) => x.preview && norm(x.title) === t);
      url = pick(await itunes(`${s.title} ${s.artistAlt || s.artist || ''}`.trim(), 10))?.preview
        || pick(await itunes(s.title, 15))?.preview || null;
    } catch { return null; } // offline / timeout: try again next time
    await db.kvSet('pv:' + k, { url, at: Date.now() });
    if (url && s.id) { const f = await db.get('songs', s.id); if (f && !f.preview) { f.preview = url; await db.put('songs', f); } }
    return url;
  })());
  return memo.get(k);
}

// 📸 The jams' photos, videos and recordings: loading them all, a grid tile, and a full-screen viewer
// (swipe sideways for the next one, share, download, delete with "בטל"). Recordings inside the viewer
// use the app's recording player (recplayer.js).
import * as db from './db.js';
import { loadDraft } from './jamdraft.js';
import { esc, toast, fmtDate } from './ui.js';
import { removeRec, restoreRec, toastUndo, safeFile, baseName, extOf, recRow, mountRecs } from './recplayer.js';

export const isVisual = (m) => m.type === 'image' || m.type === 'video';

/** everything with a file: saved media plus the running jam's (inDraft), newest first */
export async function loadAllMedia(filter = () => true) {
  return [...(await db.getAll('media')), ...((await loadDraft())?.media || []).map((x) => ({ ...x, inDraft: true }))]
    .filter((m) => m.blob && ['image', 'video', 'audio'].includes(m.type) && filter(m))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** a label for each jam: "📍 place · date" (the running jam: "הג׳אם של עכשיו") */
export async function jamLabels() {
  const map = new Map();
  for (const s of await db.getAll('sessions')) map.set(s.id, [s.location, s.date ? fmtDate(s.date, false) : ''].filter(Boolean).join(' · ') || 'ג׳אם');
  const d = await loadDraft();
  if (d?.ses?.id) map.set(d.ses.id, 'הג׳אם של עכשיו');
  return map;
}

const ext = (m) => { const e = (m.name || '').match(/\.(\w{2,4})$/)?.[1]; return e || (m.type === 'image' ? 'jpg' : m.type === 'video' ? 'mp4' : extOf(m)); };

/** one square tile. url: an object URL for m.blob */
export function tile(m, url, attrs = '') {
  if (m.type === 'image') return `<button class="mt" ${attrs}><img src="${url}" alt="" loading="lazy" decoding="async"></button>`;
  if (m.type === 'video') return `<button class="mt vid" ${attrs}><video src="${url}#t=0.1" muted playsinline preload="metadata"></video><span class="mt-pl" aria-hidden="true">▶</span><span class="mt-dur" data-dur></span></button>`;
  return `<button class="mt aud" ${attrs}><span aria-hidden="true">🎙️</span><small>${esc(baseName(m))}</small></button>`;
}
/** fill in the length on video tiles once the browser knows it */
export function wireTiles(root) {
  root.querySelectorAll('.mt.vid video').forEach((v) => v.addEventListener('loadedmetadata', () => {
    const s = v.duration; if (!Number.isFinite(s)) return;
    const el = v.parentElement.querySelector('[data-dur]'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }, { once: true }));
}

/**
 * Full screen over everything. items: media rows; start: index.
 * o.labels: Map sessionId → label; o.changed(): after a delete or an undo.
 */
export function openViewer(items, start = 0, o = {}) {
  let i = Math.max(0, Math.min(start, items.length - 1)), url = '', unRec = () => {};
  const ov = document.createElement('div');
  ov.className = 'mv';
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = `<div class="mv-top"><button class="mv-x" data-x aria-label="סגור">✕</button><span class="mv-t"><b data-lbl></b><small data-n></small></span></div>
    <div class="mv-stage" data-stage></div>
    <div class="mv-acts"><button data-share>📤<small>שיתוף</small></button><button data-dl>📥<small>הורדה</small></button><button data-del>🗑️<small>מחיקה</small></button></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const stage = ov.querySelector('[data-stage]');
  const cur = () => items[i];

  const paint = (dir = 0) => {
    unRec(); unRec = () => {};
    if (url) URL.revokeObjectURL(url);
    const m = cur(); url = URL.createObjectURL(m.blob);
    ov.querySelector('[data-lbl]').textContent = o.labels?.get(m.sessionId) || fmtDate((m.createdAt || '').slice(0, 10), false);
    ov.querySelector('[data-n]').textContent = items.length > 1 ? `${i + 1} מתוך ${items.length}` : '';
    stage.innerHTML = m.type === 'image' ? `<img class="mv-media" src="${url}" alt="">`
      : m.type === 'video' ? `<video class="mv-media" src="${url}" controls playsinline autoplay></video>`
      : `<div class="mv-aud">${recRow(m, 0, { url, big: true, sub: fmtDate((m.createdAt || '').slice(0, 10), false) })}</div>`;
    ov.querySelector('[data-share]').hidden = ov.querySelector('[data-dl]').hidden = ov.querySelector('[data-del]').hidden = m.type === 'audio';
    if (m.type === 'audio') unRec = mountRecs(stage.querySelector('.mv-aud'), { recs: () => [m], changed: async () => { close(); await o.changed?.(); } });
    if (dir) stage.firstElementChild?.animate?.([{ transform: `translateX(${dir * 40}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' });
  };
  // RTL: the next item waits on the left, so it comes in from the left
  const go = (k) => { const n = i + k; if (n < 0 || n >= items.length) { stage.firstElementChild?.animate?.([{ transform: `translateX(${k * -6}%)` }, { transform: 'none' }], { duration: 220 }); return; } i = n; paint(-k); };

  const close = () => {
    unRec(); if (url) URL.revokeObjectURL(url);
    document.removeEventListener('keydown', onKey);
    document.body.style.overflow = '';
    ov.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(1);
    else if (e.key === 'ArrowRight') go(-1);
  };
  document.addEventListener('keydown', onKey);

  // sideways swipe on the picture
  let x0 = null, y0 = 0;
  stage.addEventListener('pointerdown', (e) => { if (cur().type === 'audio' || e.target.closest('video')) return; x0 = e.clientX; y0 = e.clientY; });
  stage.addEventListener('pointermove', (e) => { if (x0 === null) return; const el = stage.firstElementChild; if (el) el.style.transform = `translateX(${e.clientX - x0}px)`; });
  const up = (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    const el = stage.firstElementChild; if (el) el.style.transform = '';
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) go(dx > 0 ? 1 : -1);
    else if (dy > 110) close(); // pull down to close
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', () => { x0 = null; const el = stage.firstElementChild; if (el) el.style.transform = ''; });

  ov.onclick = async (e) => {
    const m = cur();
    if (e.target.closest('[data-x]')) return close();
    if (e.target.closest('[data-dl]')) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(m.blob); a.download = `${safeFile(baseName(m))}.${ext(m)}`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast('ירד למכשיר 📥'); return;
    }
    if (e.target.closest('[data-share]')) {
      const file = new File([m.blob], `${safeFile(baseName(m))}.${ext(m)}`, { type: m.mime || m.blob.type });
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
        else toast('השיתוף לא נתמך כאן – אפשר להוריד');
      } catch (err) { if (err?.name !== 'AbortError') toast('השיתוף לא הצליח'); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      ov.querySelector('video')?.pause();
      const at = i, snap = await removeRec(m);
      items.splice(at, 1);
      if (!items.length) close(); else { i = Math.min(at, items.length - 1); paint(); }
      await o.changed?.();
      toastUndo(m.type === 'video' ? 'הסרטון נמחק' : 'התמונה נמחקה', async () => {
        if (!(await restoreRec(snap))) return;
        if (ov.isConnected) { items.splice(at, 0, snap); i = at; paint(); }
        await o.changed?.(); toast('חזר ✅');
      });
    }
  };
  paint();
  return close;
}

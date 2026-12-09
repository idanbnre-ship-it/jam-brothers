// 🖼 Build from the gallery: a stack of song cards on the Jam screen, the other way to fill the queue (next to the search).
// Swipe toward the start side (right, in Hebrew) = into the queue, toward the end (left) = skip; ✓ / ✕ / ↶ do the same.
import { computeStats, artworkFor } from '../store.js';
import { esc, daysAgo, agoText, artSize } from '../ui.js';

const FILTERS = [['old', 'לא נוגנו מזמן'], ['all', 'הכול'], ['fav', '❤️ מועדפים'], ['r5', '★5']];
const EMOJI = ['🎸', '🎤', '🎹', '🥁', '🎺', '🎻', '🪕', '🎷'];
const HUES = [['#7c3aed', '#db2777'], ['#0ea5e9', '#1e3a8a'], ['#f59e0b', '#b45309'], ['#10b981', '#064e3b'], ['#3b82f6', '#9333ea'], ['#f43f5e', '#7c2d12']];
const hash = (t) => [...String(t || 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const cover = (s, cls = '') => {
  const h = hash(s.title + s.artist);
  if (s.artwork) return `<span class="gc-cov ${cls}"><img src="${esc(cls === 'mini' ? s.artwork : artSize(s.artwork, 600))}" alt="" draggable="false"></span>`;
  const [a, b] = HUES[h % HUES.length];
  return `<span class="gc-cov ${cls}" style="background:linear-gradient(140deg,${a},${b})"><b>${EMOJI[h % EMOJI.length]}</b></span>`;
};
const lastText = (r) => (r.last ? `נוגן ${agoText(daysAgo(r.last))}` : 'עוד לא נוגן');

/** exclude: song ids already playing / queued. onAdd(song) → Promise<boolean>, onUndo(song), onDone(addedCount) */
export async function openGallery({ exclude = new Set(), onAdd, onUndo, onDone }) {
  const st = await computeStats();
  let filter = 'old', list = [], top = 0, added = [];
  const hist = []; // [index, added?]
  const pool = () => st.rows.filter((r) => !exclude.has(r.song.id) && !added.some((s) => s.id === r.song.id));
  const build = () => {
    let rows = pool();
    if (filter === 'fav') rows = rows.filter((r) => r.song.favorite);
    if (filter === 'r5') rows = rows.filter((r) => r.song.rating === 5);
    // the ones not played for the longest time first (never played = first of all); otherwise most played first
    if (filter === 'old') rows.sort((a, b) => (a.last || '').localeCompare(b.last || '') || b.plays - a.plays);
    else rows.sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0));
    list = rows; top = 0; hist.length = 0;
  };

  const ov = document.createElement('div');
  ov.className = 'gal-ov';
  ov.innerHTML = `<div class="gal-top"><button class="pm-btn" data-x aria-label="סגור">✕</button><b class="grow">בנה מגלריה</b><span class="gal-qc" data-qc>בתור · 0</span></div>
    <div class="gal-chips" data-chips>${FILTERS.map(([k, l]) => `<button class="fchip${k === filter ? ' on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="gal-stage"><div class="gal-stack" data-stack></div>
      <div class="gal-btns"><button class="gal-b no" data-no aria-label="דלג">✕</button><button class="gal-b" data-undo aria-label="בטל את האחרון">↩</button><button class="gal-b yes" data-yes aria-label="הוסף לתור">✓</button></div></div>
    <div class="gal-tray"><small>התור:</small><span class="gal-mini" data-mini></span><button class="btn primary gal-done" data-x>סיום ✓</button></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);
  const stack = $('[data-stack]');

  const cardHtml = (r, i) => `<div class="gal-card" data-i="${i}">${cover(r.song)}
      <div class="gal-meta"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')}</small>
      <span class="gal-sub"><span class="gal-st">${r.song.rating ? '★'.repeat(r.song.rating) : ''}</span><span>${lastText(r)}</span>${r.plays ? `<span>· ${r.plays} פעמים</span>` : ''}</span></div>
      <span class="gal-stamp yes">לתור ✓</span><span class="gal-stamp no">דלג</span></div>`;
  const draw = () => {
    if (!list.length) {
      stack.innerHTML = `<div class="gal-empty"><span aria-hidden="true">🎶</span><b>${filter === 'all' ? 'כל השירים כבר בתור' : 'אין כאן שירים'}</b>${filter !== 'all' ? '<small>נסו את "הכול"</small>' : ''}</div>`;
      return;
    }
    stack.innerHTML = list.map(cardHtml).reverse().join('') + `<div class="gal-empty end"><span aria-hidden="true">🎉</span><b>עברתם על כל השירים</b><small>↩ מחזיר את האחרון</small></div>`;
    lay(); fetchArt();
  };
  const cards = () => [...stack.querySelectorAll('.gal-card')];
  const lay = () => {
    for (const c of cards()) {
      const k = c.dataset.i - top;
      c.style.transition = '';
      if (k < 0) continue;
      c.style.zIndex = 100 - k;
      c.style.opacity = k > 2 ? 0 : 1;
      c.style.pointerEvents = k === 0 ? '' : 'none';
      c.style.transform = `translateY(${k * 12}px) scale(${1 - k * 0.05})`;
      c.querySelectorAll('.gal-stamp').forEach((s) => { s.style.opacity = 0; });
    }
    $('[data-undo]').disabled = !hist.length;
    $('[data-yes]').disabled = $('[data-no]').disabled = top >= list.length;
  };
  // covers that are missing: look up the next few
  const fetchArt = () => {
    for (let i = top; i < Math.min(list.length, top + 3); i++) {
      const s = list[i].song;
      if (s.artwork || s._galTried) continue;
      s._galTried = true;
      artworkFor(s).then((url) => { if (!url || !ov.isConnected) return; s.artwork = url; const c = stack.querySelector(`.gal-card[data-i="${i}"] .gc-cov`); if (c) c.outerHTML = cover(s); }).catch(() => {});
    }
  };
  const cur = () => stack.querySelector(`.gal-card[data-i="${top}"]`);
  const paintTray = () => {
    $('[data-mini]').innerHTML = added.map((s) => cover(s, 'mini')).join('');
    const q = $('[data-qc]'); q.textContent = `בתור · ${added.length}`;
    q.classList.remove('bump'); void q.offsetWidth; q.classList.add('bump');
    $('[data-mini]').scrollLeft = -9999;
  };
  const drag = (dx) => {
    const c = cur(); if (!c) return;
    c.style.transition = 'none';
    c.style.transform = `translateX(${dx}px) rotate(${dx / 16}deg)`;
    c.querySelector('.gal-stamp.yes').style.opacity = Math.max(0, Math.min(1, dx / 70));
    c.querySelector('.gal-stamp.no').style.opacity = Math.max(0, Math.min(1, -dx / 70));
  };
  let busy = false;
  const fly = async (yes) => {
    const c = cur(); if (!c || busy) return;
    busy = true;
    const r = list[top];
    if (yes && !(await onAdd(r.song))) { busy = false; lay(); return; }
    c.style.transition = 'transform .35s cubic-bezier(.3,.7,.4,1), opacity .35s';
    c.style.transform = `translateX(${(yes ? 1 : -1) * Math.round(innerWidth * 1.2)}px) rotate(${yes ? 22 : -22}deg)`;
    c.style.opacity = 0;
    navigator.vibrate?.(yes ? 12 : 0);
    hist.push([top, yes]);
    if (yes) { added.push(r.song); paintTray(); }
    top++;
    setTimeout(() => { lay(); fetchArt(); busy = false; }, 60);
  };
  const undo = async () => {
    const h = hist.pop(); if (!h || busy) return;
    top = h[0];
    if (h[1]) { const s = list[top].song; added = added.filter((x) => x.id !== s.id); await onUndo?.(s); paintTray(); }
    lay();
  };

  // the viewer's swipes
  let x0 = null, y0 = 0, pid = null;
  stack.addEventListener('pointerdown', (e) => {
    if (busy || !e.target.closest('.gal-card') || e.target.closest('.gal-card') !== cur()) return;
    x0 = e.clientX; y0 = e.clientY; pid = e.pointerId;
    try { stack.setPointerCapture(pid); } catch { /* */ }
  });
  stack.addEventListener('pointermove', (e) => { if (x0 !== null && e.pointerId === pid) drag(e.clientX - x0); });
  const end = (e) => {
    if (x0 === null || e.pointerId !== pid) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy)) fly(dx > 0);
    else lay();
  };
  stack.addEventListener('pointerup', end);
  stack.addEventListener('pointercancel', (e) => { x0 = null; if (e.pointerId === pid) lay(); });

  const close = () => {
    document.removeEventListener('keydown', onKey);
    document.body.style.overflow = '';
    ov.remove();
    onDone?.(added.length);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') fly(true);
    else if (e.key === 'ArrowLeft') fly(false);
    else if ((e.metaKey || e.ctrlKey) && e.key === 'z') undo();
  };
  document.addEventListener('keydown', onKey);
  ov.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-x]')) return close();
    if (t.closest('[data-yes]')) return fly(true);
    if (t.closest('[data-no]')) return fly(false);
    if (t.closest('[data-undo]')) return undo();
    const f = t.closest('[data-f]');
    if (f) { filter = f.dataset.f; ov.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('on', b === f)); build(); draw(); }
  });
  window.addEventListener('hashchange', close, { once: true });
  build(); draw();
}

// 🖼 Build from the gallery: a stack of song cards on the Jam screen, the other way to fill the queue (next to the search).
// Under the stack, one pill: V on the right, X on the left. Drag the card (or the knob) right = into the queue,
// left = skip; the knob follows, the icon fills like a gauge and the knob locks into it with a pop. Tap the knob = back.
// While dragging, the card's back fills with the result's colour and shows its icon. The tray row counts the picks;
// a tap on it opens a drawer with all of them.
import { computeStats, artworkFor } from '../store.js';
import { esc, daysAgo, agoText, artSize, modal } from '../ui.js';
import { ic } from '../icons.js';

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
const RING = '<svg class="gp-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" pathLength="100"/></svg>';
const lastText = (r) => (r.last ? `נוגן ${agoText(daysAgo(r.last))}` : 'עוד לא נוגן');

/** exclude: song ids already playing / queued. onAdd(song) → Promise<boolean>, onUndo(song), onDone(addedCount, added)
 *  source (optional, other uses of the same gallery, e.g. song suggestions): { rows: [{song}], title, filters, filter(rows, key),
 *  sub(row) → html, count, tray, yes, no, out, empty, onSkip(song, skipped) } */
export async function openGallery({ exclude = new Set(), onAdd, onUndo, onDone, source = null }) {
  const st = source ? { rows: source.rows } : await computeStats();
  const filters = source?.filters || FILTERS, count = source?.count || 'בתור';
  let filter = filters[0][0], list = [], top = 0, added = [];
  const hist = []; // [index, added?]
  const pool = () => st.rows.filter((r) => !exclude.has(r.song.id) && !added.some((s) => s.id === r.song.id));
  const build = () => {
    let rows = pool();
    if (source) { list = source.filter ? source.filter(rows, filter) : rows; top = 0; hist.length = 0; return; }
    if (filter === 'fav') rows = rows.filter((r) => r.song.favorite);
    if (filter === 'r5') rows = rows.filter((r) => r.song.rating === 5);
    // the ones not played for the longest time first (never played = first of all); otherwise most played first
    if (filter === 'old') rows.sort((a, b) => (a.last || '').localeCompare(b.last || '') || b.plays - a.plays);
    else rows.sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0));
    list = rows; top = 0; hist.length = 0;
  };

  const ov = document.createElement('div');
  ov.className = 'gal-ov';
  ov.innerHTML = `<div class="gal-top"><button class="pm-btn" data-x aria-label="סגור">✕</button><b class="grow">${esc(source?.title || 'בנה מגלריה')}</b><span class="gal-qc" data-qc>${count} · 0</span></div>
    <div class="gal-chips" data-chips${filters.length < 2 ? ' hidden' : ''}>${filters.map(([k, l]) => `<button class="fchip${k === filter ? ' on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="gal-stage"><div class="gal-stack" data-stack></div>
      <div class="gal-pill" data-pill><i class="gp-g l" data-gl></i><i class="gp-g r" data-gr></i>
        <button class="gp-end r" data-yes aria-label="הוסף לתור">${RING}<i class="gp-burst"></i>${ic('tick-02')}</button>
        <button class="gp-end l" data-no aria-label="דלג">${RING}<i class="gp-burst"></i>${ic('cancel-01')}</button>
        <button class="gp-knob" data-knob aria-label="בטל את האחרון">${ic('undo-02', 'k-undo')}<svg class="k-grip" viewBox="0 0 12 18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.15"/><circle cx="9" cy="3" r="1.15"/><circle cx="3" cy="9" r="1.15"/><circle cx="9" cy="9" r="1.15"/><circle cx="3" cy="15" r="1.15"/><circle cx="9" cy="15" r="1.15"/></g></svg>${ic('tick-02', 'k-yes')}${ic('cancel-01', 'k-no')}</button></div></div>
    <div class="gal-tray" data-tray role="button" tabindex="0" aria-label="הבחירות שלי"><small>${esc(source?.tray || 'התור')}</small><b class="gal-tc" data-tc>0</b><span class="gal-mini" data-mini></span><span class="gal-car" aria-hidden="true">▴</span><button class="btn primary gal-done" data-x>סיום ✓</button></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);
  const stack = $('[data-stack]');

  // the stamps sit on the cover, bottom centre
  const STAMPS = `<span class="gal-stamp yes">${source?.yes || 'לתור ✓'}</span><span class="gal-stamp no">${source?.no || 'דלג ✕'}</span>`;
  // a song brought back from the tray is still in the queue: V keeps it, X takes it out
  const STAMPS_Q = '<span class="gal-stamp yes">נשאר בתור ✓</span><span class="gal-stamp no">הוצא מהתור ✕</span><span class="gal-inq">✓ בתור</span>';
  const cardHtml = (r, i) => `<div class="gal-card${r.inQ ? ' inq' : ''}" data-i="${i}">${cover(r.song).replace(/<\/span>$/, (r.inQ ? STAMPS_Q : STAMPS) + '</span>')}
      <span class="gal-res" aria-hidden="true">${ic('tick-02', 'r-yes')}${ic('cancel-01', 'r-no')}</span>
      <div class="gal-meta"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')}</small>
      <span class="gal-sub">${source?.sub ? source.sub(r) : `<span class="gal-st">${r.song.rating ? '★'.repeat(r.song.rating) : ''}</span><span>${lastText(r)}</span>${r.plays ? `<span>· ${r.plays} פעמים</span>` : ''}`}</span></div>
      </div>`;
  const draw = () => {
    if (!list.length) {
      stack.innerHTML = `<div class="gal-empty"><span aria-hidden="true">🎶</span><b>${source ? source.empty || 'אין כאן שירים' : filter === 'all' ? 'כל השירים כבר בתור' : 'אין כאן שירים'}</b>${filter !== filters[0][0] ? `<small>נסו את "${filters[0][1]}"</small>` : ''}</div>`;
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
      tint(c, 0);
    }
    // a soft glow of the top cover behind the glass cards
    const cv = stack.querySelector(`.gal-card[data-i="${top}"] .gc-cov`), img = cv?.querySelector('img');
    if (cv) $('.gal-stage').style.setProperty('--amb', img ? `url("${img.src}")` : cv.style.background);
    $('[data-knob]').classList.toggle('off', !hist.length);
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
  // while dragging, the card's back fills with the result's colour, light to deep, and shows its icon
  const mix = (a, b, k) => a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',');
  const tint = (c, v) => {
    const k = Math.min(1, Math.abs(v)), yes = v > 0;
    if (!k) { c.style.removeProperty('--tint'); c.removeAttribute('data-res'); c.style.removeProperty('--rk'); return; }
    const rgb = yes ? mix([52, 211, 153], [4, 110, 80], k) : mix([255, 90, 110], [150, 18, 52], k);
    c.style.setProperty('--tint', `rgba(${rgb},${(.14 + .74 * k).toFixed(2)})`);
    c.style.setProperty('--rk', k.toFixed(2));
    c.dataset.res = yes ? 'yes' : 'no';
  };
  const paintTray = () => {
    const look = list[top]?.inQ ? list[top].song.id : '';
    $('[data-mini]').innerHTML = added.map((s) => `<span class="gal-mb${s.id === look ? ' look' : ''}">${cover(s, 'mini')}</span>`).join('');
    const tc = $('[data-tc]'); tc.textContent = added.length; tc.classList.remove('bump'); void tc.offsetWidth; tc.classList.add('bump');
    const q = $('[data-qc]'); q.textContent = `${count} · ${added.length}`;
    q.classList.remove('bump'); void q.offsetWidth; q.classList.add('bump');
    $('[data-mini]').scrollLeft = -9999;
  };
  // the pill follows the drag: dx > 0 = toward the V (add, right), dx < 0 = toward the X (skip, left)
  const TH = 90, pill = $('[data-pill]'), knob = $('[data-knob]'), yesB = $('[data-yes]'), noB = $('[data-no]');
  let locked = 0;
  const gauge = (dx) => {
    const p = Math.max(-1, Math.min(1, dx / TH)), half = pill.clientWidth / 2 - 27;
    const yp = Math.max(0, p), np = Math.max(0, -p);
    knob.style.transform = `translateX(${p * half}px)`;
    yesB.style.setProperty('--p', yp); noB.style.setProperty('--p', np);
    // the trail: a capsule from the centre that wraps the knob, its round end concentric with the knob
    const off = p * half, R = 24;
    $('[data-gr]').style.width = `${yp ? off + R : 0}px`; $('[data-gl]').style.width = `${np ? -off + R : 0}px`;
    const now = yp >= 1 ? 1 : np >= 1 ? -1 : 0;
    knob.dataset.st = now > 0 ? 'yes' : now < 0 ? 'no' : '';
    yesB.classList.toggle('full', now > 0); noB.classList.toggle('full', now < 0);
    if (now && now !== locked) {
      [knob, now > 0 ? yesB : noB].forEach((el) => { el.classList.remove('lock'); void el.offsetWidth; el.classList.add('lock'); });
      navigator.vibrate?.(15);
    }
    locked = now;
  };
  const settle = () => { pill.classList.remove('dragging'); gauge(0); };
  const drag = (dx) => {
    const c = cur(); if (!c) return;
    pill.classList.add('dragging');
    c.style.transition = 'none';
    c.style.transform = `translateX(${dx}px) rotate(${dx / 16}deg)`;
    const sy = c.querySelector('.gal-stamp.yes'), sn = c.querySelector('.gal-stamp.no');
    const oy = Math.max(0, Math.min(1, dx / 70)), on = Math.max(0, Math.min(1, -dx / 70));
    sy.style.opacity = oy; sy.style.scale = .8 + oy * .2; sn.style.opacity = on; sn.style.scale = .8 + on * .2;
    tint(c, dx / TH);
    gauge(dx);
  };
  let busy = false;
  const fly = async (yes) => {
    const c = cur(); if (!c || busy) return;
    busy = true;
    const r = list[top];
    if (r.inQ) {
      // back from the tray: V leaves it in the queue, X takes it out
      r.inQ = false;
      if (!yes) { added = added.filter((x) => x.id !== r.song.id); await onUndo?.(r.song); }
      hist.push([top, yes ? 'keep' : 'out']);
    } else {
      if (yes && !(await onAdd(r.song))) { busy = false; settle(); lay(); return; }
      hist.push([top, yes]); if (yes) added.push(r.song); else source?.onSkip?.(r.song, true);
    }
    const dir = yes ? 1 : -1; // V is on the right
    if (!locked) { pill.classList.remove('dragging'); gauge(dir * TH); }
    c.style.transition = 'transform .35s cubic-bezier(.3,.7,.4,1), opacity .35s';
    c.style.transform = `translateX(${dir * Math.round(innerWidth * 1.2)}px) rotate(${dir * 22}deg)`;
    c.style.opacity = 0;
    navigator.vibrate?.(yes ? 12 : 0);
    top++;
    paintTray();
    setTimeout(() => { lay(); fetchArt(); }, 60);
    setTimeout(() => { settle(); busy = false; }, 320);
  };
  const undo = async () => {
    const h = hist.pop(); if (!h || busy) return;
    top = h[0];
    const s = list[top].song;
    if (h[1] === true) { added = added.filter((x) => x.id !== s.id); await onUndo?.(s); }
    else if (h[1] === false) source?.onSkip?.(s, false);
    else if (h[1] === 'out') { if (await onAdd(s)) added.push(s); list[top].inQ = true; }
    else if (h[1] === 'keep') list[top].inQ = true;
    if (h[1] === 'out' || h[1] === 'keep') draw();
    paintTray();
    knob.animate?.([{ rotate: '0deg' }, { rotate: '-360deg' }], { duration: 450, easing: 'cubic-bezier(.3,1.2,.5,1)' });
    lay();
  };

  // the viewer's swipes
  // the knob moves a shorter way than the card, so its drag counts a bit more
  let x0 = null, y0 = 0, pid = null, gain = 1;
  const start = (el, k) => (e) => {
    if (busy || !cur()) return;
    if (!k && e.target.closest('.gal-card') !== cur()) return;
    x0 = e.clientX; y0 = e.clientY; pid = e.pointerId; gain = k ? 1.5 : 1;
    try { el.setPointerCapture(pid); } catch { /* */ }
  };
  const move = (e) => { if (x0 !== null && e.pointerId === pid) drag((e.clientX - x0) * gain); };
  const end = (e) => {
    if (x0 === null || e.pointerId !== pid) return;
    const dx = (e.clientX - x0) * gain, dy = e.clientY - y0, wasKnob = gain > 1; x0 = null;
    if (wasKnob && Math.abs(dx) < 6) { settle(); lay(); undo(); return; }
    if (Math.abs(dx) >= TH && Math.abs(dx) > Math.abs(dy)) fly(dx > 0);
    else { settle(); lay(); }
  };
  const cancel = (e) => { if (e.pointerId !== pid) return; x0 = null; settle(); lay(); };
  for (const [el, k] of [[stack, false], [knob, true]]) {
    el.addEventListener('pointerdown', start(el, k));
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', cancel);
  }

  const close = () => {
    document.removeEventListener('keydown', onKey);
    document.body.style.overflow = '';
    ov.remove();
    onDone?.(added.length, added);
  };
  const onKey = (e) => {
    if (document.querySelector('.modal-backdrop')) return; // the drawer handles its own keys
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') fly(true);
    else if (e.key === 'ArrowLeft') fly(false);
    else if ((e.metaKey || e.ctrlKey) && e.key === 'z') undo();
  };
  document.addEventListener('keydown', onKey);
  $('[data-tray]').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('[data-x]')) { e.preventDefault(); openPicks(); } });
  ov.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-x]')) return close();
    if (t.closest('[data-yes]')) return fly(true);
    if (t.closest('[data-no]')) return fly(false);
    if (t.closest('[data-tray]')) return openPicks();
    const f = t.closest('[data-f]');
    if (f) { filter = f.dataset.f; ov.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('on', b === f)); build(); draw(); }
  });
  function bringBack(id) {
    const s = added.find((x) => x.id === id);
    if (!s || busy || (list[top]?.inQ && list[top].song.id === s.id)) return;
    const row = st.rows.find((r) => r.song.id === s.id) || { song: s, plays: 0 };
    list.splice(top, 0, { ...row, inQ: true });
    draw(); paintTray();
    const c = cur(); c?.animate?.([{ transform: 'translateY(60%) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.3,1.3,.5,1)' });
  }
  // the drawer: all my picks in order; ✕ takes one out, a tap brings it back up, "סיום" closes the gallery
  function openPicks() {
    const row = (s, i) => `<div class="item gal-pick" data-pid="${s.id}"><span class="gp-n">${i + 1}</span>${cover(s, 'mini')}
      <span class="grow"><span class="t">${esc(s.title)}</span><span class="s">${esc(s.artist || '')}</span></span>
      <button class="x" data-prm="${s.id}" aria-label="להוציא ${source?.out || 'מהתור'}">✕</button></div>`;
    const body = () => `<h2>הבחירות שלי <span class="gal-tc">${added.length}</span></h2>
      ${added.length ? `<p class="muted small" style="margin:-4px 0 10px">הקשה על שיר מחזירה אותו לערימה · ✕ מוציא אותו ${source?.out || 'מהתור'}</p><div class="list gal-picks">${added.map(row).join('')}</div>` : '<p class="muted" style="text-align:center">עוד לא בחרתם שירים</p>'}
      <button class="btn primary big gal-fin" data-fin style="width:100%;margin-top:12px">סיום ✓</button>`;
    modal(`<div data-pk>${body()}</div>`, (m, closeM) => {
      m.onclick = async (e) => {
        if (e.target.closest('[data-fin]')) { closeM(); close(); return; }
        const rm = e.target.closest('[data-prm]');
        if (rm) {
          const s = added.find((x) => x.id === rm.dataset.prm); if (!s) return;
          added = added.filter((x) => x !== s); await onUndo?.(s);
          if (list[top]?.inQ && list[top].song.id === s.id) { list.splice(top, 1); draw(); }
          paintTray(); m.querySelector('[data-pk]').innerHTML = body(); return;
        }
        const r = e.target.closest('[data-pid]');
        if (r) { closeM(); bringBack(r.dataset.pid); }
      };
    });
  }
  window.addEventListener('hashchange', close, { once: true });
  build(); draw(); settle();
}

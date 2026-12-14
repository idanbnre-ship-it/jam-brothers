// The one random-song draw used everywhere: a Cover Flow strip of album covers glides by, slows down,
// lands on a weighted pick (stars, favorites, lyrics, not played lately), then a soft confetti burst.
import * as db from '../db.js';
import { weightedPick } from '../store.js';
import { addToCurrentJam } from '../jamdraft.js';
import { artSize, esc, modal, toast, confetti } from '../ui.js';
import { openSong, playMode } from './song.js';
import { coverTint } from '../nowviz.js';

const defaultActions = (r) => `${r.song.sheet || r.song.chords ? '<button class="btn primary grow" data-go="play">▶️ נגן עכשיו</button>' : ''}
  <button class="btn grow" data-go="jam">🔴 לתור של הג׳אם</button>
  <button class="btn" data-go="again">🎲 הגרל שוב</button>
  <button class="btn ghost" data-go="info">ℹ️</button>`;

async function defaultAction(go, r, close) {
  const id = r.song.id;
  if (go === 'info') { close(); openSong(id); return; }
  if (go === 'play') { close(); playMode(await db.get('songs', id)); return; }
  if (go === 'jam') {
    const ok = await addToCurrentJam(id);
    close(); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); location.hash = '#/jam';
  }
}

/**
 * rows: stats rows ({ song, plays, last, ... }).
 * opts.title: the heading. opts.note: small explanation under the slot. opts.actions(r): buttons HTML (data-go="…"; "again" is built in).
 * opts.onAction(go, r, close): handles the other buttons.
 */
export function spinPick(rows, opts = {}) {
  if (!rows.length) { toast(opts.empty || 'אין שירים להגריל'); return; }
  const actions = opts.actions || defaultActions, onAction = opts.onAction || defaultAction;
  modal(`<h2>${esc(opts.title || '🎲 מה ננגן?')}</h2>
    <div class="slot cf" data-slot style="margin-bottom:12px"><div class="cf-stage" data-stage></div><div class="cf-cap" data-cap></div></div>
    <div class="row" data-after hidden></div>
    <p class="muted small" style="margin-bottom:0">${esc(opts.note || `מגריל מתוך ${rows.length} שירים, עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.`)}</p>`, (m, close) => {
    let pick = null, raf = 0;
    const slot = m.querySelector('[data-slot]'), stage = m.querySelector('[data-stage]'), cap = m.querySelector('[data-cap]'), after = m.querySelector('[data-after]');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // a cover tile: the artwork, or a colored tile with the title's first letter
    const cover = (song) => {
      if (song.artwork) return `<img src="${esc(artSize(song.artwork, 600))}" alt="">`;
      const hue = [...(song.title || 'x')].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
      return `<b style="--h:${hue}">${esc([...(song.title || '?').trim()][0] || '?')}</b>`;
    };
    const caption = (song, extra = '') => `<div class="t">${esc(song.title)}</div><div class="s">${esc(song.artist)}</div>${extra}`;
    // Cover Flow: a strip of covers glides past (fast, then slowing down) and the pick stops in the middle.
    // Positions are computed per frame from one number (p = which cover is centred), so it's one smooth motion.
    const place = (els, p) => {
      const W = stage.clientWidth || 300, gap = Math.min(78, W * 0.24), far = Math.min(34, W * 0.1);
      for (let i = 0; i < els.length; i++) {
        const o = i - p, a = Math.abs(o), el = els[i];
        if (a > 4.5) { if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
        el.style.visibility = '';
        const k = Math.min(a, 1), sign = o < 0 ? -1 : 1;
        // RTL: the next covers wait on the left and slide to the right
        const x = -sign * (k * gap + Math.max(0, a - 1) * far);
        el.style.transform = `translate3d(${x}px,0,${-k * 90 - Math.max(0, a - 1) * 20}px) rotateY(${sign * k * 58}deg)`;
        el.style.zIndex = String(100 - Math.round(a * 10));
        el.style.opacity = String(Math.max(0, 1 - Math.max(0, a - 2.5) * 0.5));
      }
    };
    // the sheet glides to its new height when the buttons come in or go away (instead of jumping)
    let rt = 0;
    const resize = (change) => {
      if (reduce) { change(); return; }
      const h0 = m.offsetHeight; change(); const h1 = m.offsetHeight;
      if (Math.abs(h1 - h0) < 2) return;
      clearTimeout(rt);
      m.style.transition = 'none'; m.style.height = h0 + 'px'; m.style.overflow = 'hidden'; void m.offsetHeight;
      m.style.transition = 'height .5s cubic-bezier(.2,.8,.2,1)'; m.style.height = h1 + 'px';
      const done = () => { clearTimeout(rt); m.removeEventListener('transitionend', end); m.style.height = m.style.overflow = m.style.transition = ''; };
      const end = (e) => { if (e.target === m && e.propertyName === 'height') done(); };
      m.addEventListener('transitionend', end); rt = setTimeout(done, 1500);
    };
    const spin = () => {
      cancelAnimationFrame(raf);
      // "הגרל שוב" never lands on the same song twice in a row (when there's a choice)
      pick = weightedPick(pick && rows.length > 1 ? rows.filter((x) => x !== pick) : rows);
      resize(() => { after.hidden = true; });
      slot.classList.remove('done'); slot.classList.add('spin'); slot.style.removeProperty('--spot');
      const target = reduce ? 0 : 24;
      const strip = [];
      let prev = null;
      for (let i = 0; i < target + 5; i++) {
        let s; do { s = rows[Math.floor(Math.random() * rows.length)].song; } while (rows.length > 2 && s === prev);
        strip.push(i === target ? pick.song : s); prev = strip[i];
      }
      stage.innerHTML = strip.map((s) => `<div class="cf-item">${cover(s)}</div>`).join('');
      const els = [...stage.children];
      if (pick.song.artwork) { const im = new Image(); im.src = artSize(pick.song.artwork, 600); }
      const start = -3, dur = reduce ? 0 : 3400, t0 = performance.now();
      let shown = -1;
      const land = () => {
        place(els, target);
        els[target].classList.add('pick');
        // the spotlight behind the covers takes the picked cover's colour
        const hue = [...(pick.song.title || 'x')].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
        slot.style.setProperty('--spot', `hsl(${hue} 70% 55%)`);
        if (pick.song.artwork) coverTint(artSize(pick.song.artwork, 300)).then((c) => { if (c && m.isConnected) slot.style.setProperty('--spot', c); });
        slot.classList.remove('spin'); slot.classList.add('done');
        const r = pick;
        cap.innerHTML = caption(r.song, `<div class="s small">${[r.song.rating ? '★'.repeat(r.song.rating) : '', r.plays ? `ניגנו ${r.plays} פעמים` : '', r.song.favorite ? '❤️' : '', r.song.sheet ? '📜' : ''].filter(Boolean).join(' · ')}</div>`);
        cap.classList.add('land');
        resize(() => { after.innerHTML = actions(r); after.hidden = false; });
        navigator.vibrate?.(60);
        setTimeout(() => m.isConnected && confetti(slot), 250);
      };
      cap.classList.remove('land');
      const frame = (now) => {
        if (!m.isConnected) return;
        const t = Math.min(1, (now - t0) / (dur || 1));
        const e = 1 - Math.pow(1 - t, 4); // fast start, long gentle stop
        const p = start + (target - start) * e;
        place(els, p);
        const c = Math.max(0, Math.round(p));
        if (c !== shown) { shown = c; cap.innerHTML = caption(strip[c]); if (t < 0.85) navigator.vibrate?.(3); }
        if (t < 1) raf = requestAnimationFrame(frame); else land();
      };
      if (reduce) land(); else raf = requestAnimationFrame(frame);
    };
    spin();
    m.onclick = async (e) => {
      const b = e.target.closest('[data-go]'); if (!b || !pick || after.hidden) return;
      if (b.dataset.go === 'again') { spin(); return; }
      await onAction(b.dataset.go, pick, close);
    };
  });
}

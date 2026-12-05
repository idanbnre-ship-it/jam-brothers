// Small reactions to touch, in one place so every screen gets them without changes:
// pressed buttons sink (+ a light ripple on the main ones), the tab highlight slides,
// a new favorite bursts, stars light up one after another, and the swipe gesture is hinted once.
// Everything here only adds classes/overlays; with "reduce motion" on, it all stays still.
import { K } from './config.js';

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const RIPPLE = '.btn.primary, .np-play, .q-play, .jam-start-btn';

export function setupMotion() {
  // iOS only applies :active (the pressed look) when the page listens to touches
  document.addEventListener('touchstart', () => {}, { passive: true });

  // ripple from the touch point on the main buttons
  document.addEventListener('pointerdown', (e) => {
    if (reduce()) return;
    const b = e.target.closest(RIPPLE);
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement('span');
    s.className = 'ripple';
    s.style.left = `${e.clientX - r.left}px`; s.style.top = `${e.clientY - r.top}px`;
    s.style.setProperty('--s', String(Math.max(r.width, r.height) / 10));
    b.appendChild(s);
    setTimeout(() => s.remove(), 560);
  }, { passive: true });

  // capture phase: runs before the screens' own handlers (some stop the click from bubbling)
  document.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav && !fav.classList.contains('on')) burst(e.clientX, e.clientY, fav);
    const star = e.target.closest('.stars [data-star]');
    if (star) lightStars(star.closest('.stars'));
  }, true);

  setupTabPill();
  setupJamPress();
}

/** the round jam button presses like a real button: sinks under the finger, a ripple spreads
 *  from the touch point inside the disc, a light tick, and it springs back on release */
function setupJamPress() {
  const a = document.querySelector('.tabbar a.tab-jam');
  if (!a) return;
  const disc = a.querySelector('span');
  let t0 = 0, timer = 0;
  const up = () => { clearTimeout(timer); timer = setTimeout(() => a.classList.remove('press'), Math.max(0, 110 - (performance.now() - t0))); };
  a.addEventListener('pointerdown', (e) => {
    t0 = performance.now(); clearTimeout(timer);
    a.classList.add('press');
    navigator.vibrate?.(8);
    if (reduce()) return;
    const r = disc.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 6), r.width - 6), y = Math.min(Math.max(e.clientY - r.top, 6), r.height - 6);
    const s = document.createElement('span');
    s.className = 'ripple';
    s.style.left = `${x}px`; s.style.top = `${y}px`; s.style.setProperty('--s', String(r.width / 4));
    disc.appendChild(s);
    setTimeout(() => s.remove(), 560);
  }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => a.addEventListener(ev, up, { passive: true }));
}

/** heart pops + sparks at the tap, on an overlay (works even if the screen redraws right after) */
function burst(x, y, el) {
  navigator.vibrate?.(12);
  if (reduce()) return;
  const r = el.getBoundingClientRect();
  const cx = r.width < 80 ? r.left + r.width / 2 : x, cy = r.height < 80 ? r.top + r.height / 2 : y;
  const layer = document.createElement('div');
  layer.className = 'burst'; layer.style.left = `${cx}px`; layer.style.top = `${cy}px`;
  const cols = ['#ff5d8f', '#f59e0b', '#a78bfa', '#34d399'];
  layer.innerHTML = '<span class="burst-heart">❤️</span>' + Array.from({ length: 10 }, (_, i) => `<i style="--a:${i * 36}deg;background:${cols[i % 4]}"></i>`).join('');
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 700);
}

/** after the rating changes, the lit stars pop one after another (right → left, the reading direction) */
function lightStars(box) {
  if (!box || reduce()) return;
  let done = false;
  const go = () => {
    if (done) return; done = true; mo.disconnect();
    requestAnimationFrame(() => {
      [...box.querySelectorAll('button')].forEach((b, i) => {
        b.classList.remove('lit');
        if (b.classList.contains('on')) { void b.offsetWidth; b.style.setProperty('--i', String(i)); b.classList.add('lit'); }
      });
    });
  };
  const mo = new MutationObserver(go);
  mo.observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] });
  setTimeout(() => { mo.disconnect(); }, 800);
}

/** the active-tab highlight slides between tabs; the new icon hops once */
function setupTabPill() {
  const bar = document.querySelector('.tabbar');
  if (!bar) return;
  const pill = document.createElement('span');
  pill.className = 'tab-pill';
  bar.prepend(pill);
  let last = null;
  const place = (animate) => {
    const a = bar.querySelector('a.active');
    const show = a && !a.classList.contains('tab-jam');
    pill.classList.toggle('off', !show);
    if (!show) { last = a; return; }
    const br = bar.getBoundingClientRect(), r = a.getBoundingClientRect();
    pill.classList.toggle('instant', !animate || !last || last.classList.contains('tab-jam'));
    pill.style.width = `${r.width}px`; pill.style.height = `${r.height}px`;
    pill.style.transform = `translate(${r.left - br.left}px, ${r.top - br.top}px)`;
    last = a;
  };
  new MutationObserver(() => place(true)).observe(bar, { subtree: true, attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => place(false)).observe(bar);
  bar.classList.add('has-pill');
  place(false);
}

/** first visit to the songs list: one row slides a little to show it can be swiped (twice in total, then never) */
export function swipeHint(list) {
  let n = 0;
  try { n = +localStorage.getItem(K('swipeHint')) || 0; } catch { /* */ }
  if (n >= 2 || reduce()) return;
  const row = list.querySelector('.swipe .sw-row');
  if (!row) return;
  setTimeout(() => {
    if (!row.isConnected) return;
    const wrap = row.closest('.swipe');
    wrap.classList.add('sw-open-start'); // lets the actions under the row show while it moves
    row.classList.add('hint');
    row.addEventListener('animationend', () => { row.classList.remove('hint'); if (!row.style.transform) wrap.classList.remove('sw-open-start'); }, { once: true });
    try { localStorage.setItem(K('swipeHint'), String(n + 1)); } catch { /* */ }
  }, 900);
}

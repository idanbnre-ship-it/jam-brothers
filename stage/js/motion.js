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
  setupSegPills();
  setupQueueFlight();
  // remember what was tapped last, so a song page can grow out of the row that opened it
  document.addEventListener('pointerdown', (e) => { lastTap = e.target; lastTapAt = performance.now(); }, { capture: true, passive: true });
}

let lastTap = null, lastTapAt = 0;
/** the artwork of the row the user just tapped (null if the tap was long ago or had no art) */
function tappedArt() {
  if (!lastTap?.isConnected || performance.now() - lastTapAt > 1500) return null;
  const row = lastTap.closest('.art') || lastTap.closest('[data-song], [data-open], .song-row, .item, .result, .now-card, .card, li');
  const art = row?.classList?.contains('art') ? row : row?.querySelector('.art');
  return art && art.getBoundingClientRect().width ? art : null;
}

/** shared element: the small cover in the list flies and grows into the song page's big cover */
export function morphIntoModal(dst, panel) {
  const src = tappedArt();
  if (!src || !dst || reduce() || src.closest('.modal')) return;
  panel?.classList.add('morph'); // the sheet fades in place instead of sliding, so the cover lands where it stays
  const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
  if (!b.width) return;
  const ghost = src.cloneNode(true);
  ghost.classList.add('morph-ghost');
  Object.assign(ghost.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, fontSize: getComputedStyle(src).fontSize });
  document.body.appendChild(ghost);
  dst.style.visibility = 'hidden';
  const sx = b.width / a.width, sy = b.height / a.height;
  const anim = ghost.animate([
    { transform: 'translate(0,0) scale(1)', borderRadius: getComputedStyle(src).borderRadius },
    { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${sx}, ${sy})`, borderRadius: getComputedStyle(dst).borderRadius },
  ], { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
  const done = () => { dst.style.visibility = ''; ghost.remove(); };
  anim.onfinish = done; anim.oncancel = done;
}

/** in-page tabs (.seg): one highlight that slides to the chosen tab, like the bottom bar.
 *  Works across re-renders: the last chosen tab of each tab group is remembered. */
function setupSegPills() {
  // a tap on a tab remembers where the highlight was, so it can slide from there even when the
  // screen redraws the whole tab group (route change); in-place groups slide from their own last spot
  let pending = null;
  const items = (seg) => [...seg.children].filter((c) => c.matches('a, button'));
  const keyOf = (seg) => seg.className.replace(/\bhas-pill\b/, '').trim() + ':' + items(seg).map((c) => c.getAttribute('href') || c.dataset.g || c.textContent.trim()).join('|');
  const onIndex = (seg) => items(seg).findIndex((c) => c.classList.contains('on'));
  document.addEventListener('pointerdown', (e) => {
    const seg = e.target.closest('.seg');
    if (seg) pending = { key: keyOf(seg), from: onIndex(seg), t: performance.now() };
  }, { capture: true, passive: true });

  const sync = (seg, instant = false) => {
    const its = items(seg);
    if (its.length < 2) return;
    let pill = seg.querySelector(':scope > .seg-pill');
    if (!pill) {
      pill = document.createElement('span'); pill.className = 'seg-pill instant'; seg.prepend(pill); seg.classList.add('has-pill');
      // tabs inside a closed panel have no size yet: place the pill once they appear / resize
      let first = true;
      new ResizeObserver(() => { if (first) { first = false; return; } sync(seg, true); }).observe(seg);
    }
    const i = onIndex(seg);
    if (i < 0) { pill.style.opacity = '0'; return; }
    pill.style.opacity = '';
    const to = its[i];
    if (!to.offsetWidth) return; // not laid out yet (hidden): the ResizeObserver places it later
    let from = null;
    if (!instant && !reduce()) {
      if (pill.dataset.at != null && +pill.dataset.at !== i) from = +pill.dataset.at;
      else if (pill.dataset.at == null && pending && pending.key === keyOf(seg) && pending.from !== i && pending.from >= 0 && performance.now() - pending.t < 2500) from = pending.from;
    }
    const place = (el) => { pill.style.width = `${el.offsetWidth}px`; pill.style.height = `${el.offsetHeight}px`; pill.style.transform = `translate3d(${el.offsetLeft}px, ${el.offsetTop}px, 0)`; };
    pill.classList.add('instant');
    place(its[from] || to);
    void pill.offsetWidth; // commit the start position before turning the transition on
    pill.classList.remove('instant');
    if (from != null) {
      place(to);
      // the new tab's text darkens as the light arrives, not before (dark text on the dark track is unreadable)
      seg.classList.add('sliding'); clearTimeout(seg._sl); seg._sl = setTimeout(() => seg.classList.remove('sliding'), 200);
    }
    pill.dataset.at = String(i);
  };
  const scan = (n) => { if (n.nodeType !== 1) return; if (n.matches('.seg')) sync(n); n.querySelectorAll?.('.seg').forEach((x) => sync(x)); };
  new MutationObserver((muts) => {
    const segs = new Set();
    for (const m of muts) {
      if (m.type === 'attributes') { const seg = m.target.parentElement; if (seg?.classList.contains('seg') && !m.target.classList.contains('seg-pill')) segs.add(seg); }
      else m.addedNodes.forEach(scan);
    }
    segs.forEach((seg) => sync(seg)); // one sync per tab group, even when two tabs changed class
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  scan(document.body);
}

/** a song added to the jam queue flies in an arc from where it was tapped into the jam button,
 *  which catches it with a bounce and shows how many songs are waiting */
function setupQueueFlight() {
  const tab = document.querySelector('.tabbar a.tab-jam');
  if (!tab) return;
  const disc = tab.querySelector('span');
  const badge = document.createElement('b');
  badge.className = 'jam-badge'; badge.hidden = true;
  tab.appendChild(badge);
  // the number rolls: up when a song joins, down when one leaves; the last one out shrinks the badge away
  let shown = null, outT = 0;
  const label = (n) => (n > 9 ? '9+' : String(n));
  const setCount = (n) => {
    n = n || 0;
    const prev = shown; shown = n;
    if (prev === n) return; // the same count again (save + refresh both report it): leave a roll running
    clearTimeout(outT); badge.classList.remove('out');
    if (prev === null || reduce()) { badge.hidden = !n; badge.textContent = n ? label(n) : ''; return; }
    if (!n) { badge.classList.add('out'); outT = setTimeout(() => { badge.hidden = true; badge.classList.remove('out'); badge.textContent = ''; }, 260); return; }
    if (!prev) { badge.hidden = false; badge.textContent = label(n); badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop'); return; }
    badge.hidden = false;
    badge.innerHTML = `<i class="jb-old">${label(prev)}</i><i class="jb-new">${label(n)}</i>`;
    badge.classList.remove('roll-up', 'roll-down'); void badge.offsetWidth;
    badge.classList.add(n > prev ? 'roll-up' : 'roll-down');
    // a song left: a small "−1" floats up out of the badge
    if (n < prev) { const m = document.createElement('b'); m.className = 'jam-minus'; m.textContent = `−${prev - n}`; m.setAttribute('aria-hidden', 'true'); tab.appendChild(m); setTimeout(() => m.remove(), 900); }
    setTimeout(() => { if (shown === n) { badge.classList.remove('roll-up', 'roll-down'); badge.textContent = label(n); } }, 420);
  };
  // live jam: a soft equalizer behind the guitar (tall in the middle, short at the edges); calmer when no song is playing
  const eq = document.createElement('i');
  eq.className = 'jam-eq'; eq.setAttribute('aria-hidden', 'true');
  const N = 13;
  eq.innerHTML = Array.from({ length: N }, (_, i) => {
    const t = Math.abs(i - (N - 1) / 2) / ((N - 1) / 2);
    return `<b style="height:${Math.round(24 - 16 * t * t)}px;animation-duration:${(0.55 + ((i * 37) % 11) / 20).toFixed(2)}s;animation-delay:-${((i * 53) % 12) / 10}s"></b>`;
  }).join('');
  disc.prepend(eq);
  const setLive = (d) => { const on = !!d?.ses?.startedAt; tab.classList.toggle('live', on); tab.classList.toggle('live-idle', on && !d.ses.now); };
  const refresh = () => import('./jamdraft.js').then(async (m) => { const d = await m.loadDraft(); setCount(d.ses.queue.length); setLive(d); }).catch(() => {});
  window.addEventListener('hashchange', refresh);
  window.addEventListener('jam:saved', () => setTimeout(refresh, 50));
  // a save right after a flight shouldn't make the number jump before the song lands
  let flying = 0;
  window.addEventListener('jam:saved', (e) => { if (!flying) setCount(e.detail.count); });
  refresh();
  window.addEventListener('jam:queued', (e) => {
    const n = e.detail?.count ?? 0;
    const land = () => {
      setCount(n);
      if (reduce()) return;
      disc.classList.remove('catch'); void disc.offsetWidth; disc.classList.add('catch');
      badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop');
    };
    const src = tappedArt() || (lastTap?.isConnected && performance.now() - lastTapAt < 1500 ? lastTap.closest('button, a, .result') : null);
    const visible = getComputedStyle(tab.closest('.tabbar')).visibility !== 'hidden';
    if (!src || !visible || reduce()) { land(); return; }
    flying++;
    const a = src.getBoundingClientRect(), b = disc.getBoundingClientRect();
    const size = 40;
    const g = document.createElement('div');
    g.className = 'fly-ghost';
    const art = src.classList.contains('art') ? src.cloneNode(true) : null;
    if (art) { art.className = 'art'; g.appendChild(art); } else g.innerHTML = '<span class="fly-note">🎵</span>';
    const x0 = a.left + a.width / 2 - size / 2, y0 = a.top + a.height / 2 - size / 2;
    const x1 = b.left + b.width / 2 - size / 2, y1 = b.top + b.height / 2 - size / 2;
    Object.assign(g.style, { left: `${x0}px`, top: `${y0}px`, width: `${size}px`, height: `${size}px` });
    document.body.appendChild(g);
    const dx = x1 - x0, dy = y1 - y0, lift = Math.min(160, Math.max(70, Math.abs(dy) * 0.45));
    const anim = g.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${Math.min(0, dy) * 0.5 - lift}px) scale(.9) rotate(-12deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(.35) rotate(-24deg)`, opacity: 0.4 },
    ], { duration: 650, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'forwards' });
    anim.onfinish = anim.oncancel = () => { flying--; g.remove(); land(); };
  });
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

/** "now playing" card → song sheet: the card is drawn like the sheet's head, so it simply grows into it.
 *  The cover, name, stars and the tab-like pills settle into the same parts of the sheet (the pills become
 *  the tabs and "lyrics" lights up), "next song" gives way to the words, and the floating full-screen button comes in last.
 *  Closing shrinks the sheet back into the card. Phones only; returns false when it can't run. */
export function growFromCard(card, wrap) {
  const m = wrap?.querySelector('.modal');
  if (!m || !card?.isConnected || reduce() || !matchMedia('(max-width: 639px)').matches) return false;
  const a = card.getBoundingClientRect();
  if (!a.width || a.top < 0 || a.bottom > innerHeight) return false;
  wrap.classList.add('grow-wrap');
  wrap.style.animation = 'none'; // no fade of the whole layer: the sheet is opaque from the first frame, the dim comes in below
  m.classList.add('grown');
  m.style.animation = 'none';
  const ease = 'cubic-bezier(.2,.8,.3,1)', T = 440;
  const cr = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 20;
  const sr = parseFloat(getComputedStyle(m).borderTopLeftRadius) || 22;
  const clipOf = (r) => { const b = m.getBoundingClientRect();
    return `inset(${r.top - b.top}px ${b.right - r.right}px ${b.bottom - r.bottom}px ${r.left - b.left}px round ${cr}px ${cr}px ${cr}px ${cr}px)`; };
  const full = `inset(0px 0px 0px 0px round ${sr}px ${sr}px 0px 0px)`;
  // the parts that travel: card element → sheet element, anchored at their start (right) top corner
  const PAIRS = [['.ns-art .art', '.sm-art .art'], ['.now-title', '.sm-tt h2'], ['.ns-tt > .muted', '.sm-tt > .muted'], ['.ns-rate .stars', '.sm-rate .stars']];
  const flip = (c, back) => PAIRS.map(([cs, ss]) => {
    const x = c.querySelector(cs), y = m.querySelector(ss);
    if (!x || !y) return null;
    const ra = x.getBoundingClientRect(), rb = y.getBoundingClientRect();
    if (!ra.width || !rb.width) return null;
    const s = cs.includes('.art') ? ra.width / rb.width : ra.height / rb.height;
    const k = [{ transformOrigin: '100% 0', transform: `translate(${ra.right - rb.right}px, ${ra.top - rb.top}px) scale(${s})` }, { transformOrigin: '100% 0', transform: 'none' }];
    return y.animate(back ? k.reverse() : k, { duration: T, easing: ease, fill: back ? 'forwards' : 'none', delay: back ? 60 : 0 });
  });
  // the card's own buttons, copied over the growing sheet where they were, to fade out (or back in)
  const ghost = (c) => {
    const g = document.createElement('div');
    g.className = c.className + ' grow-ghost';
    g.setAttribute('aria-hidden', 'true');
    for (const el of c.querySelectorAll(':scope > .ns-top, :scope > .ns-foot, :scope > .ns-upnext')) {
      const r = el.getBoundingClientRect(), k = el.cloneNode(true);
      Object.assign(k.style, { position: 'fixed', margin: '0', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
      g.appendChild(k);
    }
    wrap.appendChild(g);
    return g;
  };
  const rest = () => [...m.children].filter((c) => !c.matches('.sm-hd, .sm-tabrow, .sm-fabwrap, .modal-close'))
    .concat([...m.querySelectorAll('.sm-hd > :not(.sm-id), .sm-tabrow > :not(.sm-tabs), .sm-tabs > .seg-pill')]);
  const fab = m.querySelector('.sm-fab:not([hidden])');

  // open
  const bgA = getComputedStyle(card).backgroundColor, bgB = getComputedStyle(m).backgroundColor;
  m.animate([{ clipPath: clipOf(a), backgroundColor: bgA }, { clipPath: full, backgroundColor: bgB }], { duration: T, easing: ease });
  wrap.animate([{ background: 'rgba(5,2,10,0)' }, { background: getComputedStyle(wrap).backgroundColor }], { duration: T });
  flip(card, false);
  const g = ghost(card);
  g.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(10px)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).onfinish = () => g.remove();
  rest().forEach((el) => el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 200, easing: 'ease-out', fill: 'backwards' }));
  fab?.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1.08)', offset: .7 }, { opacity: 1, transform: 'none' }], { duration: 340, delay: T + 80, easing: 'ease-out', fill: 'backwards' });

  // close: shrink back into the card (if it's still there, on screen and the sheet wasn't swiped away)
  const songId = card.querySelector('[data-open]')?.dataset.open;
  wrap._shrink = (done) => {
    const c = document.querySelector('.now-card');
    const r = c?.getBoundingClientRect();
    if (!c || !r?.width || r.top < 0 || r.bottom > innerHeight || m.style.transform || (songId && !c.querySelector(`[data-open="${CSS.escape(songId)}"]`))) return false;
    m.getAnimations().forEach((x) => x.finish());
    const f = m.querySelector('.sm-fab:not([hidden])');
    f?.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.5)' }], { duration: 140, fill: 'forwards' });
    rest().forEach((el) => el.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(12px)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' }));
    const g2 = ghost(c);
    g2.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: T - 160, easing: 'ease-out', fill: 'both' });
    flip(c, true);
    wrap.style.transition = `background ${T}ms`; wrap.style.background = 'rgba(5,2,10,0)';
    const an = m.animate([{ clipPath: full, backgroundColor: getComputedStyle(m).backgroundColor }, { clipPath: clipOf(r), backgroundColor: getComputedStyle(c).backgroundColor }], { duration: T, delay: 60, easing: ease, fill: 'forwards' });
    an.onfinish = done; an.oncancel = done;
    return true;
  };
  return true;
}

// iPhone-style swipe on list rows.
// Row markup: <div class="swipe" data-swipe="id"><div class="sw-act sw-start">…</div><div class="sw-act sw-end">…</div><div class="sw-row">…</div></div>
//  • swipe left  → reveals .sw-end (on the right). Swiping all the way calls onFullLeft(id).
//  • swipe right → reveals .sw-start (on the left).
// Works with touch and mouse; vertical scrolling stays native (touch-action: pan-y).
export function setupSwipe(list, { onFullLeft, onBlockedLeft } = {}) {
  let open = null; // { wrap, x }
  const rowOf = (w) => w.querySelector('.sw-row');
  const setX = (w, x, anim) => { const r = rowOf(w); r.style.transition = anim ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none'; r.style.transform = x ? `translateX(${x}px)` : ''; w.style.setProperty('--pull', `${Math.max(0, -x)}px`); w.classList.toggle('sw-open-end', x < 0); w.classList.toggle('sw-open-start', x > 0); };
  const close = (anim = true) => { if (open) { setX(open.wrap, 0, anim); open = null; } };
  const widthOf = (w, side) => w.querySelector(side === 'end' ? '.sw-end' : '.sw-start')?.offsetWidth || 0;

  list.addEventListener('pointerdown', (e) => {
    const wrap = e.target.closest('.swipe');
    if (!wrap || e.button > 0 || e.target.closest('input, select, textarea, .sw-act')) { if (!e.target.closest('.sw-act')) close(); return; }
    if (open && open.wrap !== wrap) close();
    const x0 = e.clientX, y0 = e.clientY, base = open?.wrap === wrap ? open.x : 0;
    const endW = widthOf(wrap, 'end'), startW = widthOf(wrap, 'start'), full = wrap.offsetWidth;
    let axis = null, x = base;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!axis) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (axis === 'x') wrap.classList.add('sw-dragging'); }
      if (axis !== 'x') return;
      ev.preventDefault();
      x = base + dx;
      if (x > startW) x = startW + (x - startW) * 0.25;            // rubber band past the start actions
      if (!endW && x < 0) x *= 0.25;                                // nothing on that side (e.g. a protected row): only a rubber band
      if (x < -full) x = -full;
      setX(wrap, x, false);
      wrap.classList.toggle('sw-full', !!onFullLeft && endW > 0 && x < -full * 0.6);
    };
    const up = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      wrap.classList.remove('sw-dragging');
      if (axis !== 'x') return;
      // swallow the click that follows a swipe
      const stop = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
      wrap.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => wrap.removeEventListener('click', stop, { capture: true }), 50);
      if (!endW && x < -20) { setX(wrap, 0, true); onBlockedLeft?.(wrap.dataset.swipe, wrap); return; }
      if (onFullLeft && x < -full * 0.6) {
        wrap.classList.remove('sw-full');
        setX(wrap, -full, true); navigator.vibrate?.(30);
        open = null;
        const done = await onFullLeft(wrap.dataset.swipe, wrap);
        if (!done) setX(wrap, 0, true);
        return;
      }
      if (x < -endW / 2) { setX(wrap, -endW, true); open = { wrap, x: -endW }; }
      else if (x > startW / 2) { setX(wrap, startW, true); open = { wrap, x: startW }; }
      else { setX(wrap, 0, true); if (open?.wrap === wrap) open = null; }
    };
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
  // tapping an action closes the row after the action runs; tapping elsewhere on the page closes it too
  list.addEventListener('click', (e) => { if (e.target.closest('.sw-act')) setTimeout(() => close(), 0); });
  const outside = (e) => { if (open && !open.wrap.contains(e.target)) close(); };
  document.addEventListener('pointerdown', outside, true);
  return { close, destroy: () => document.removeEventListener('pointerdown', outside, true) };
}

/** Collapse a row away (after a delete). */
export function collapseRow(wrap) {
  return new Promise((res) => {
    wrap.style.height = wrap.offsetHeight + 'px'; wrap.offsetHeight; // eslint-disable-line no-unused-expressions
    wrap.classList.add('sw-gone'); wrap.style.height = '0px';
    setTimeout(res, 260);
  });
}

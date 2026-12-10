// The app frame: the screen itself never scrolls. Only #scroller (top bar + the current screen) does,
// and the tab bar is part of the frame below it, so nothing can move it (see CLAUDE.md "The frame").
// Use these instead of window.scrollY / window.scrollTo / window 'scroll' events.
export const scroller = () => document.getElementById('scroller');
export const getY = () => scroller()?.scrollTop || 0;
export function setY(top, smooth = false) {
  const s = scroller(); if (!s) return;
  s.scrollTo({ top, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
}
export const scrollByY = (dy) => scroller()?.scrollBy(0, dy);
export function onScroll(fn) { const s = scroller(); s?.addEventListener('scroll', fn, { passive: true }); return () => s?.removeEventListener('scroll', fn); }

// iPhone may still pan the whole document (when the keyboard opens, or a field near the bottom gets focus) even
// though nothing in it overflows; once that's over, put it back to the top, every time.
export function setupFrame() {
  const home = () => { if (window.scrollY || window.scrollX || document.documentElement.scrollTop || document.body.scrollTop) { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; } };
  const field = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
  const later = () => setTimeout(() => { if (!field()) home(); }, 350);
  document.addEventListener('focusout', later);
  window.visualViewport?.addEventListener('resize', later);
  addEventListener('scroll', () => { if (!field()) home(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) home(); });
  addEventListener('pageshow', home);
  home();
}

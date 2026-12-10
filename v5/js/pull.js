// Pull-to-refresh: at the top of the page, pull down and release → the app reloads (fresh data + latest version).
// Home-screen apps on iPhone have no built-in pull-to-refresh, so we draw our own.
import { getY } from './scroller.js';
const THRESHOLD = 90;   // px of pull needed to refresh
const MAX = 140;

export function setupPullToRefresh() {
  const ind = document.createElement('div');
  ind.className = 'ptr';
  ind.innerHTML = '<svg class="ptr-icon" viewBox="0 0 24 28" width="18" height="21" aria-hidden="true"><path d="M12 27C6 21 1 14 1 8c0-4 4-7 11-7s11 3 11 7c0 6-5 13-11 19z" fill="currentColor"/></svg><span class="ptr-text">משכו לרענון</span>';
  document.body.appendChild(ind);
  let startY = 0, pull = 0, active = false;

  const blocked = (t) => document.querySelector('.play-mode') || document.querySelector('#modal-root > *') || t.closest('[data-drag], input, textarea, select, .chip-scroll, audio, video') || t.closest('.top-scroll')?.scrollTop > 0;
  const set = (y) => {
    pull = y;
    const p = Math.min(y / THRESHOLD, 1);
    ind.style.transform = `translate(-50%, ${Math.min(y, MAX) - 60}px)`;
    ind.style.opacity = String(Math.min(1, y / 40));
    ind.querySelector('.ptr-icon').style.transform = `rotate(${p * 540}deg)`; // a guitar pick that turns as you pull
    ind.querySelector('.ptr-text').textContent = p >= 1 ? 'שחררו לרענון' : 'משכו לרענון';
    ind.classList.toggle('ready', p >= 1);
  };
  const reset = () => { ind.classList.add('back'); set(0); setTimeout(() => ind.classList.remove('back'), 250); };

  window.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || getY() > 0 || blocked(e.target)) { active = false; return; }
    startY = e.touches[0].clientY; active = true; pull = 0;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!active) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0 || getY() > 0) { if (pull) reset(); return; }
    const y = dy * 0.55; // resistance
    if (y > 8 && e.cancelable) e.preventDefault(); // stop the page bounce while we pull
    set(y);
  }, { passive: false });

  window.addEventListener('touchend', () => {
    if (!active) return;
    active = false;
    if (pull >= THRESHOLD) {
      ind.classList.add('loading');
      ind.querySelector('.ptr-text').textContent = 'מרענן…';
      navigator.vibrate?.(30);
      setTimeout(() => location.reload(), 250);
    } else if (pull) reset();
  });
}

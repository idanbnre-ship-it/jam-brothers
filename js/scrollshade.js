// A soft shade between the content and the bottom tab bar, shown only while there is more to scroll.
// It fades out quickly when the page reaches the end.
export function setupScrollShade() {
  const shade = document.createElement('div');
  shade.className = 'scroll-shade';
  shade.setAttribute('aria-hidden', 'true');
  document.body.appendChild(shade);
  let raf = 0;
  const update = () => {
    raf = 0;
    const doc = document.documentElement;
    const more = doc.scrollHeight - (window.scrollY + window.innerHeight);
    shade.classList.toggle('on', more > 4);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('hashchange', () => setTimeout(schedule, 50));
  // content changes (renders, collapses, images loading) change the page height
  new ResizeObserver(schedule).observe(document.body);
  schedule();
}

/** sticky blocks ([data-sticky]) sit right under the top bar; while stuck they get a shadow, like a layer above the list */
export function setupStickyBlocks() {
  const bar = document.querySelector('.topbar');
  const setH = () => document.documentElement.style.setProperty('--tbh', `${bar.offsetHeight}px`);
  // border-box: the safe-area padding (iPhone status bar) can arrive after start-up without changing the content box
  new ResizeObserver(setH).observe(bar, { box: 'border-box' });
  addEventListener('resize', setH); addEventListener('orientationchange', () => setTimeout(setH, 300));
  document.addEventListener('visibilitychange', setH);
  setH(); setTimeout(setH, 500); setTimeout(setH, 2000);
  let raf = 0;
  const update = () => {
    raf = 0;
    const top = bar.offsetHeight;
    document.querySelectorAll('[data-sticky]').forEach((el) => el.classList.toggle('stuck', el.getBoundingClientRect().top <= (parseFloat(getComputedStyle(el).top) || top) + 0.5 && window.scrollY > 0));
    // a screen's tabs move up into the top bar (in place of the title) once its own tabs scroll under it
    const anchor = document.querySelector('#view [data-top-anchor]');
    bar.classList.toggle('slot-on', bar.classList.contains('has-slot') && (!anchor || anchor.getBoundingClientRect().bottom <= top + 2));
  };
  window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
  window.addEventListener('hashchange', () => setTimeout(update, 60));
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(update); }).observe(document.getElementById('top-slot'), { childList: true });
}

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

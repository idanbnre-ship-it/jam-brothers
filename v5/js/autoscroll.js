// Auto-scroll for a lyrics view (the play mode and the guest's live view share it).
// The ▶ button and a tap on the lyrics toggle it; dragging by hand pauses it until the finger lifts.
export function autoScroll(scroller, btn, speedOf) {
  let playing = false, raf = 0, lastT = 0, acc = 0;
  const step = (t) => {
    if (!playing) return;
    if (lastT) {
      acc += ((t - lastT) / 1000) * speedOf();
      if (acc >= 1) { const px = Math.floor(acc); scroller.scrollTop += px; acc -= px; }
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) { set(false); return; }
    }
    lastT = t;
    raf = requestAnimationFrame(step);
  };
  function set(on) {
    playing = on;
    btn.textContent = on ? '❚❚' : '▶';
    cancelAnimationFrame(raf);
    lastT = 0;
    if (on) raf = requestAnimationFrame(step);
  }
  btn.onclick = () => set(!playing);
  scroller.addEventListener('click', (e) => { if (!e.target.closest('a, button')) set(!playing); });
  scroller.addEventListener('touchstart', () => { if (playing) { cancelAnimationFrame(raf); lastT = 0; } }, { passive: true });
  scroller.addEventListener('touchend', () => { if (playing) raf = requestAnimationFrame(step); }, { passive: true });
  return { set, isPlaying: () => playing };
}

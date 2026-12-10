// One place that knows how much of the screen is really visible (iPhone keyboard included).
// Sets on <html>:  --kb  (height the keyboard covers),  --vvt (visual viewport offset),  --vvh (visible height)
// and the class "kb-open". Everything that has to sit above the keyboard reads these.
//
// iOS doesn't reliably fire visualViewport events when the keyboard closes (or fires them before the
// animation ends), which left a keyboard-sized gap behind. So we measure on every hint that the layout
// may have changed, measure again a few times while things settle, and treat the keyboard as closed
// whenever no text field has focus.
const root = document.documentElement;
const vv = window.visualViewport;
const isField = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !/^(checkbox|radio|button|submit|range|file|color)$/.test(el.type || '');
let last = '', watch = 0;

export function measure() {
  const full = root.clientHeight; // on iPhone innerHeight shrinks with the keyboard, clientHeight doesn't
  const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : full;
  let kb = Math.max(0, Math.round(full - top - h));
  if (kb < 80 || !isField(document.activeElement)) kb = 0; // small gaps are toolbars, not a keyboard
  // --vvfix: how far the real visible bottom is from where position:fixed puts "bottom: 0".
  // iPhone sometimes leaves the two apart after the keyboard closes (the tab bar then floats mid-screen while
  // scrolling); everything pinned to the bottom adds this as a translate, so it stays on the visible bottom.
  // measured on the tab bar itself (where it really is now, minus the correction already applied), so it is right
  // in the home-screen app and in Safari with its toolbars alike
  let fix = 0;
  const bar = !kb && vv && document.querySelector('.tabbar');
  if (bar && bar.getClientRects().length) { // (offsetParent is always null for a fixed element)
    const cur = parseFloat(root.style.getPropertyValue('--vvfix')) || 0;
    fix = Math.round(top + h - (bar.getBoundingClientRect().bottom - cur));
  }
  const key = `${kb}|${Math.round(top)}|${Math.round(h)}|${fix}`;
  if (key === last) return;
  last = key;
  root.style.setProperty('--vvfix', (Math.abs(fix) > 1 ? fix : 0) + 'px');
  // while a correction is on, keep checking: if iPhone puts things back by itself (no event), it drops to 0 again
  clearInterval(watch); watch = Math.abs(fix) > 1 ? setInterval(measure, 500) : 0;
  root.style.setProperty('--kb', kb + 'px');
  root.style.setProperty('--vvt', (kb ? Math.round(top) : 0) + 'px');
  root.style.setProperty('--vvh', Math.round(h) + 'px');
  root.classList.toggle('kb-open', kb > 0);
}

let timers = [];
/** measure now and again while the keyboard / rotation / toolbar animation settles */
export function settle() {
  timers.forEach(clearTimeout);
  measure();
  timers = [60, 180, 350, 650, 1000].map((ms) => setTimeout(measure, ms));
}

vv?.addEventListener('resize', settle);
vv?.addEventListener('scroll', measure);
let raf = 0; // while scrolling: at most once a frame, and nothing is written unless a number changed
addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; measure(); }); }, { passive: true });
// keyboard just closed: give iPhone a nudge to put its viewport back where it belongs
document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) { scrollTo(scrollX, scrollY); measure(); } }, 400));
addEventListener('resize', settle);
addEventListener('orientationchange', settle);
addEventListener('pageshow', settle);
document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
document.addEventListener('focusin', settle);
document.addEventListener('focusout', settle);
settle();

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
let last = '';

export function measure() {
  const full = root.clientHeight; // on iPhone innerHeight shrinks with the keyboard, clientHeight doesn't
  const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : full;
  let kb = Math.max(0, Math.round(full - top - h));
  if (kb < 80 || !isField(document.activeElement)) kb = 0; // small gaps are toolbars, not a keyboard
  const key = `${kb}|${Math.round(top)}|${Math.round(h)}`;
  if (key === last) return;
  last = key;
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
addEventListener('resize', settle);
addEventListener('orientationchange', settle);
addEventListener('pageshow', settle);
document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
document.addEventListener('focusin', settle);
document.addEventListener('focusout', settle);
settle();

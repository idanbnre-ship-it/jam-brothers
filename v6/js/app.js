import * as spotify from './spotify.js';
import './lyricsfont.js';
import { $, $$, esc, setRefresher, toast, setTopSlot, setupSheetStack } from './ui.js';
import { renderHome } from './views/home.js';
import { renderSessions, renderSession } from './views/sessions.js';
import { renderMashup } from './views/mashup.js';
import { renderPlaylists, renderPlaylist } from './views/playlists.js';
import { renderRandom } from './views/random.js';
import { renderSongs } from './views/songs.js';
import { renderJam, renderShared } from './views/jam.js';
import { renderMore } from './views/more.js';
import { renderMedia } from './views/media.js';
import { renderBackup } from './views/backup.js';
import { maybeShowWelcome } from './welcome.js';
import { IS_PREVIEW, ART_STRIP, MERGE_FROM } from './config.js';
// the one-time merge of the older version's data (db.js) says what it brought
window.addEventListener('data:merged', async (e) => { const { mergeMsg } = await import('./views/settings.js'); toast(`🔀 מגרסה ${MERGE_FROM?.label}: ${mergeMsg(e.detail)}`); });
document.documentElement.classList.toggle('art-strip', ART_STRIP);
import { openSettings } from './views/settings.js';
import { setupPullToRefresh } from './pull.js';
import { setupScrollShade, setupStickyBlocks } from './scrollshade.js';
import { setupMotion } from './motion.js';
import { setupIcons } from './icons.js';
import { setupRecStrip } from './bgrec.js';
import { setupWake } from './wake.js';
import { setupCloud } from './cloud.js';
import { setupInbox } from './inbox.js';
import { setupAutoLyrics } from './autolyrics.js';
import { setupLive } from './live.js';
import { getY, setY, setupFrame } from './scroller.js';
import { renderLive } from './views/live.js';
import { cleanStoredTitles } from './store.js';
cleanStoredTitles().catch(() => {});

const routes = [
  [/^\/?$/, renderHome, 'home', 'ג׳אם אחים'],
  [/^\/songs$/, renderSongs, 'songs', 'השירים שלנו'],
  [/^\/jam$/, renderJam, 'jam', 'ג׳אם'],
  [/^\/sessions$/, renderSessions, 'jam', 'ג׳אמים קודמים'],
  [/^\/session\/([\w-]+)$/, renderSession, 'jam', 'ג׳אם', true],
  [/^\/more$/, renderMore, 'more', 'עוד'],
  [/^\/planned$/, () => location.replace('#/more'), 'more', 'עוד'], // planned jams were removed
  [/^\/media$/, renderMedia, 'more', 'מדיה', true],
  [/^\/backup$/, renderBackup, 'more', 'גיבוי ושחזור', true],
  [/^\/shared$/, renderShared, 'jam', 'התור של הג׳אם'],
  [/^\/live$/, renderLive, 'jam', 'מילים לכולם', true],
  [/^\/mashup$/, renderMashup, 'mashup', 'מאשאפ חי'],
  [/^\/playlists$/, () => location.replace('#/songs?tab=pl'), 'songs', 'השירים שלנו'],
  [/^\/playlist\/([\w-]+)$/, renderPlaylist, 'songs', 'פלייליסט', true],
  [/^\/random$/, renderRandom, 'songs', 'מה ננגן?', true],
];

// someone who opened a live jam link (#/live?c=…) gets only that screen: no tabs, no other screens, nothing of the app
const GUEST = /^#\/live(\?|$)/.test(location.hash) ? location.hash : '';
if (GUEST) document.body.classList.add('guest');

let cleanup = null, prevTab = null;
const TAB_ORDER = [...document.querySelectorAll('.tabbar a[data-tab]')].map((a) => a.dataset.tab);
async function route(keepModal = false) {
  if (GUEST && !/^#\/live(\?|$)/.test(location.hash)) { location.replace(GUEST); return; }
  try { cleanup?.(); } catch (e) { console.warn(e); }
  cleanup = null;
  if (keepModal !== true) $('#modal-root').innerHTML = '';
  const [path, qs] = (location.hash.replace(/^#/, '') || '/').split('?');
  const query = new URLSearchParams(qs || '');
  for (const [re, fn, tab, title, sub] of routes) {
    const m = path.match(re);
    if (!m) continue;
    $('#page-title').textContent = title;
    setTopSlot('');
    $$('.tb-end [data-tb-extra]').forEach((x) => x.remove()); // a screen's own top-bar button (jam: "מילים לכולם")
    $('#btn-back').hidden = !sub;
    document.body.dataset.tab = tab; // the "more" area keeps a calm background (no stage lights)
    $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const view = $('#view');
    const keepY = keepModal === true ? getY() : 0, keepH = view.offsetHeight;
    view.innerHTML = '';
    view.onclick = view.oninput = view.onchange = view.onkeydown = view.onfocusout = null;
    // a refresh of the same screen (🎸 on a song row, a rating…) keeps the place in the list; a new screen starts at the top
    view.style.minHeight = keepY ? `${keepH}px` : ''; // hold the height while it redraws, so the place can't clamp
    setY(keepY);
    try { cleanup = (await fn(view, m[1], query)) || null; }
    catch (e) { console.error(e); view.innerHTML = `<div class="card">אופס, משהו השתבש: ${esc(e.message)}</div>`; }
    if (keepY) { setY(keepY); view.style.minHeight = ''; }
    // a new screen fades in with a slight grow (not on a refresh of the same screen)
    // switching tabs: the new screen slides in from the side of the tab that was tapped (RTL: a tab further on sits to the left)
    const dir = prevTab && prevTab !== tab ? Math.sign(TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(prevTab)) : 0;
    prevTab = tab;
    if (dir && keepModal !== true && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      view.animate([{ opacity: 0, transform: `translateX(${-dir * 32}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } else if (keepModal !== true && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      view.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 0, transform: 'scale(.98)', offset: 0.3 }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
    }
    return;
  }
  location.replace('#/');
}

setRefresher(() => route(true));

/** Updates: check for a new version whenever the app comes back to the foreground, and reload once it's installed. */
async function setupUpdates() {
  if (IS_PREVIEW) return; // the preview never installs a service worker (keeps it fully separate from the real app)
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || location.hostname === 'localhost')) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
}

/** Splash: the controller lives in index.html (min 3.6s of animation, tap to skip); tell it the app is ready. */
function hideSplash() { window.splashReady?.(); }
window.addEventListener('hashchange', () => route());
// the version label lives in More → about, not in the top bar
if (IS_PREVIEW) document.body.classList.add('is-preview');
$('#btn-settings').onclick = openSettings;
$('#btn-back').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/');

(async () => {
  try { if (await spotify.handleRedirect()) toast('ספוטיפיי מחובר ✅'); }
  catch (e) { toast('חיבור ספוטיפיי נכשל: ' + e.message); }
  await route();
  hideSplash();
  if (GUEST) { setupUpdates(); return; } // the guest screen needs none of the app's background parts
  navigator.storage?.persist?.();
  setupUpdates();
  setupPullToRefresh();
  setupScrollShade();
  setupStickyBlocks();
  setupMotion();
  setupIcons();
  setupRecStrip(); setupSheetStack(); setupWake(); setupCloud(); setupInbox(); setupAutoLyrics(); setupLive(); setupFrame(); maybeShowWelcome().catch(() => {});
})();

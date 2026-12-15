// "ברוכים הבאים" and "מה חדש": one full-screen page in two modes.
// · welcome – the app's main benefits, for someone opening it for the first time (no songs yet)
// · news    – after an update: the new features first, then the small improvements, apart
// It opens by itself once per release (RELEASE below), and from עוד → על האפליקציה at any time.
import * as db from './db.js';
import { K } from './config.js';
import { ic } from './icons.js';
import { mountCharacters } from './jamchars.js';

/** bump with every release that has notes; the page opens once for each */
export const RELEASE = '6';

const BENEFITS = [
  ['dice-faces-03', 'מה מנגנים?', 'בוחרים מהשירים שלכם ומוסיפים לג׳אם. לא בטוחים? מגרילים.'],
  ['scroll', 'מפסיקים להמהם, מתחילים לשיר', 'המילים כבר מחכות בכרטיס השיר, ובמצב נגינה נגללות לבד. חסרים אקורדים? מוצאים בכמה שניות.'],
  ['smartphone-wifi', 'מילים לכל מי שבחדר', 'קישור אחד, וכולם רואים את השיר בטלפון שלהם.'],
  ['mic-01', 'הקלטות, תמונות וקליפים', 'מקליטים תוך כדי, מעלים לג׳אם את התמונות והקליפים, משתפים עם החברים בקלות.'],
];
const MORE = 'ועוד: הצעות לשירים לפי הטעם שלכם · גיבוי אוטומטי';

const NOTES = {
  6: {
    features: [
      ['sparkles', 'שירים בשבילכם', 'הצעות לשירים חדשים לפי האמנים שאתם הכי מנגנים. ✓ מוסיף לרשימה, ✕ מדלג.'],
      ['music-note-square-01', 'כרטיס שיר חדש', 'מילים, מאשאפ והקלטות בלשוניות אחת ליד השנייה, בצבעי העטיפה.'],
      ['mic-01', 'עוצרים הקלטה בלחיצה ארוכה', 'מחזיקים עד שהעיגול מתמלא. בלי שאלות, ובלי עצירה בטעות.'],
      ['floppy-disk', 'מסך גיבויים', 'הגיבוי האוטומטי והגיבוי לקובץ, במקום אחד.'],
    ],
    fixes: [
      'שמות שירים מוצגים בלי סוגריים ותוספות',
      'שמות באנגלית נחתכים בסוף, לא בהתחלה',
      'בלי הודעה קופצת כשנמצאות מילים לשיר',
      'בחיפוש להוספה, שירים שכבר אצלכם מקובצים בנפרד',
      'בג׳אם: כפתור "+ הוספה" ליד התור',
    ],
  },
};

const SEEN = K('seenRelease'), HIDE = K('welcomeHide');
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* */ } },
};
const once = () => { try { if (sessionStorage.getItem('jb-welcome')) return false; sessionStorage.setItem('jb-welcome', '1'); } catch { /* */ } return true; };

/** every launch, right after the splash: what's new the first time after an update, the welcome page otherwise;
 *  "אל תציג שוב עד הגרסה הבאה" hides it until RELEASE changes */
export async function maybeShowWelcome() {
  if (ls.get(HIDE) === RELEASE || !once()) return;
  const seen = ls.get(SEEN);
  ls.set(SEEN, RELEASE);
  const songs = await db.getAll('songs').catch(() => []);
  await afterSplash();
  openWelcome(seen && seen !== RELEASE ? 'news' : 'welcome', !songs.length);
}
const afterSplash = () => new Promise((res) => {
  const sp = document.getElementById('splash');
  if (!sp || !sp.isConnected || sp.classList.contains('hide')) return res();
  const done = () => { mo.disconnect(); res(); };
  const mo = new MutationObserver(() => { if (!sp.isConnected || sp.classList.contains('hide')) done(); });
  mo.observe(sp, { attributes: true, attributeFilter: ['class'] });
  mo.observe(document.body, { childList: true });
});

// notes rising from behind the two of us: each starts in full colour and fades away as it floats up
const GLYPHS = ['♪', '♫', '♩', '♬'];
let noteTimer = 0;
function notes(layer) {
  clearInterval(noteTimer);
  if (!layer || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = (a, b) => a + Math.random() * (b - a);
  const one = () => {
    if (!layer.isConnected) { clearInterval(noteTimer); return; }
    const w = layer.clientWidth, h = layer.clientHeight, size = r(14, 34);
    const n = document.createElement('i');
    n.className = 'wn-note c' + Math.floor(r(0, 4));
    n.textContent = GLYPHS[Math.floor(r(0, 4))];
    n.style.fontSize = size + 'px';
    layer.appendChild(n);
    const x = r(-.08, 1.02) * w, y = r(.3, .62) * h, up = r(.55, .95) * h, sway = r(8, 18) * (Math.random() < .5 ? -1 : 1), tilt = r(-16, 16);
    n.animate([0, .35, .7, 1].map((t) => ({ offset: t, opacity: 1 - t, transform: `translate(${x + Math.sin(t * Math.PI * 1.5) * sway}px, ${y - up * t}px) rotate(${tilt * t}deg)` })),
      { duration: r(3200, 4800), easing: 'cubic-bezier(.25,.6,.35,1)', fill: 'forwards' }).onfinish = () => n.remove();
  };
  for (let i = 0; i < 3; i++) setTimeout(one, i * 250);
  noteTimer = setInterval(one, 520);
}

const row = ([icon, t, s], i, cls = '') => `<li class="wn-row ${cls}" style="--i:${i}"><span class="wn-ic">${ic(icon)}</span><span class="grow"><b>${t}</b><span>${s}</span></span></li>`;

export function openWelcome(mode = 'welcome', first = false) {
  document.querySelector('.wn-ov')?.remove();
  const ov = document.createElement('div');
  ov.className = 'wn-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  const draw = (m) => {
    const n = NOTES[RELEASE];
    ov.innerHTML = `<div class="wn-scroll"><button class="pm-btn wn-x" data-x aria-label="סגור">✕</button>
      ${m === 'news' && n ? `<header class="wn-hero"><span class="wn-badge">גרסה ${RELEASE}</span><h1>מה חדש</h1><p>מה נוסף לג׳אם אחים בגרסה הזו.</p></header>
        <h2 class="wn-h">חדש</h2><ul class="wn-list">${n.features.map((f, i) => row(f, i, 'feat')).join('')}</ul>
        <h2 class="wn-h">שיפורים קטנים</h2><ul class="wn-fixes" style="--i:${n.features.length}">${n.fixes.map((f) => `<li>${ic('tick-02')}<span>${f}</span></li>`).join('')}</ul>
        <button class="wn-link" data-mode="welcome">כל מה שג׳אם אחים יודעת לעשות ←</button>`
      : `<header class="wn-hero wn-hero-w"><span class="wn-stage"><span class="wn-notes" aria-hidden="true"></span><span data-rig hidden></span></span><small>ג׳אם אחים</small><h1>המתכון לערב נגינה מושלם</h1><p>אסף כבר מכיר את הכל, אבל מה איתכם? האפליקציה שתעשה לכם סדר ותעזור לכם לשמור על הקצב 😆</p></header>
        <ul class="wn-list wn-tight">${BENEFITS.map((b, i) => row(b, i)).join('')}</ul>
        <p class="wn-more">${MORE}</p>
        ${n ? `<button class="wn-link" data-mode="news">מה חדש בגרסה ${RELEASE} ←</button>` : ''}`}
    </div><div class="wn-foot"><label class="check-row wn-hide"><input type="checkbox" data-hide${ls.get(HIDE) === RELEASE ? ' checked' : ''}> <span>אל תציג שוב עד הגרסה הבאה</span></label><button class="btn primary block" data-x${m !== 'news' && first ? ' data-first' : ''}>${m === 'news' ? 'מעולה, ממשיכים' : first ? 'הוסיפו את השיר הראשון' : 'יאללה, מנגנים'}</button></div>`;
    ov.querySelector('.wn-scroll').scrollTop = 0;
    ov.classList.toggle('is-welcome', m !== 'news');
    const slot = ov.querySelector('[data-rig]');
    if (slot) slot.replaceWith(mountCharacters(document.createDocumentFragment(), { size: null, mode: 'entrance', loop: true, className: 'wn-duo' }));
    notes(ov.querySelector('.wn-notes'));
  };
  const close = () => {
    notes(null);
    document.removeEventListener('keydown', onKey);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { ov.remove(); return; }
    ov.classList.add('out');
    setTimeout(() => ov.remove(), 220);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  ov.addEventListener('change', (e) => { if (e.target.matches('[data-hide]')) ls.set(HIDE, e.target.checked ? RELEASE : null); });
  ov.addEventListener('click', (e) => {
    if (e.target.closest('[data-first]')) location.hash = '#/songs';
    if (e.target.closest('[data-x]')) close();
    const m = e.target.closest('[data-mode]');
    if (m) draw(m.dataset.mode);
  });
  document.addEventListener('keydown', onKey);
  draw(mode);
  document.body.appendChild(ov);
}

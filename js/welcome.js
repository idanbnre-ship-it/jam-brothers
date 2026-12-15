// "ברוכים הבאים" and "מה חדש": one full-screen page in two modes.
// · welcome – the app's main benefits, for someone opening it for the first time (no songs yet)
// · news    – after an update: the new features first, then the small improvements, apart
// It opens by itself once per release (RELEASE below), and from עוד → על האפליקציה at any time.
import * as db from './db.js';
import { K } from './config.js';
import { ic } from './icons.js';

/** bump with every release that has notes; the page opens once for each */
export const RELEASE = '6';

const BENEFITS = [
  ['dice-faces-03', 'מה מנגנים?', 'בוחרים מהשירים שלכם ומוסיפים לג׳אם. לא בטוחים? מגרילים.'],
  ['scroll', 'מפסיקים להמהם, מתחילים לשיר', 'המילים כבר מחכות בכרטיס השיר, ובמצב נגינה נגללות לבד. חסרים אקורדים? מוצאים בכמה שניות.'],
  ['smartphone-wifi', 'מילים לכל מי שבחדר', 'קישור אחד, וכולם רואים את השיר בטלפון שלהם.'],
  ['mic-01', 'הקלטות, תמונות וקליפים', 'מקליטים תוך כדי, מעלים לג׳אם את התמונות והקליפים, ומשתפים עם החברים בלחיצה.'],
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

const SEEN = K('seenRelease');
const ls = { get: () => { try { return localStorage.getItem(SEEN); } catch { return null; } }, set: (v) => { try { localStorage.setItem(SEEN, v); } catch { /* */ } } };

/** on start: first time → welcome; after an update → what's new; otherwise nothing */
export async function maybeShowWelcome() {
  const seen = ls.get();
  if (seen === RELEASE) return;
  ls.set(RELEASE);
  const songs = await db.getAll('songs').catch(() => []);
  openWelcome(!seen && !songs.length ? 'welcome' : 'news', !songs.length);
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
      : `<header class="wn-hero wn-hero-w"><img class="wn-duo" src="assets/splash/characters.webp" alt=""><small>ג׳אם אחים</small><h1>המתכון לערב נגינה מושלם</h1><p>אסף כבר מכיר את הכל, אבל מה איתכם? האפליקציה שתעשה לכם סדר ותעזור לכם לשמור על הקצב 😆</p></header>
        <ul class="wn-list wn-tight">${BENEFITS.map((b, i) => row(b, i)).join('')}</ul>
        <p class="wn-more">${MORE}</p>
        ${n ? `<button class="wn-link" data-mode="news">מה חדש בגרסה ${RELEASE} ←</button>` : ''}`}
    </div><div class="wn-foot"><button class="btn primary block" data-x${m !== 'news' && first ? ' data-first' : ''}>${m === 'news' ? 'מעולה, ממשיכים' : first ? 'הוסיפו את השיר הראשון' : 'יאללה, מנגנים'}</button></div>`;
    ov.querySelector('.wn-scroll').scrollTop = 0;
    ov.classList.toggle('is-welcome', m !== 'news');
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { ov.remove(); return; }
    ov.classList.add('out');
    setTimeout(() => ov.remove(), 220);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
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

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
  ['scroll', 'המילים והאקורדים כבר מחכים', 'מוסיפים שיר, והמילים מגיעות לבד. במצב נגינה הן נגללות בזמן שאתם מנגנים.'],
  ['playlist-01', 'ג׳אם נבנה בחצי דקה', 'מחליקים על השירים שלכם: ימינה לתור, שמאלה לדלג.'],
  ['mic-01', 'כל ג׳אם נשמר', 'מקליטים בלחיצה אחת, וההקלטה ממשיכה גם כשעוברים מסך.'],
  ['smartphone-wifi', 'מילים לכל מי שבחדר', 'שולחים קישור, וכולם רואים את השיר שמתנגן בטלפון שלהם. בלי הרשמה.'],
  ['dice-faces-03', 'אין יותר "מה ננגן?"', 'הגרלה מהשירים שלכם, והצעות לשירים חדשים לפי הטעם שלכם.'],
  ['cloud', 'שום דבר לא הולך לאיבוד', 'גיבוי אוטומטי לגיטהאב אחרי כל שינוי.'],
];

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
  openWelcome(!seen && !songs.length ? 'welcome' : 'news');
}

const row = ([icon, t, s], i, cls = '') => `<li class="wn-row ${cls}" style="--i:${i}"><span class="wn-ic">${ic(icon)}</span><span class="grow"><b>${t}</b><span>${s}</span></span></li>`;

export function openWelcome(mode = 'welcome') {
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
      : `<header class="wn-hero"><span class="wn-logo">${ic('guitar')}</span><h1>ברוכים הבאים לג׳אם אחים</h1><p>כל מה שצריך לערב נגינה, מהשיר הראשון ועד ההקלטה האחרונה.</p></header>
        <ul class="wn-list">${BENEFITS.map((b, i) => row(b, i)).join('')}</ul>
        ${n ? `<button class="wn-link" data-mode="news">מה חדש בגרסה ${RELEASE} ←</button>` : ''}`}
    </div><div class="wn-foot"><button class="btn primary block" data-x>${m === 'news' ? 'מעולה, ממשיכים' : 'יאללה, מנגנים'}</button></div>`;
    ov.querySelector('.wn-scroll').scrollTop = 0;
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { ov.remove(); return; }
    ov.classList.add('out');
    setTimeout(() => ov.remove(), 220);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  ov.addEventListener('click', (e) => {
    if (e.target.closest('[data-x]')) close();
    const m = e.target.closest('[data-mode]');
    if (m) draw(m.dataset.mode);
  });
  document.addEventListener('keydown', onKey);
  draw(mode);
  document.body.appendChild(ov);
}

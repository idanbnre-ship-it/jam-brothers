// ••• עוד – everything that isn't needed during the jam itself.
import * as db from '../db.js';
import { esc } from '../ui.js';
import { openSettings, APP_VERSION } from './settings.js';
import { recordInVoiceMemos } from '../bgrec.js';
import { loadAllMedia } from '../media.js';
import { openSendSetup } from '../inbox.js';
import { ENV, IS_PREVIEW, BUILD } from '../config.js';
import { openWelcome } from '../welcome.js';

const verLabel = IS_PREVIEW && /^v\d+$/.test(ENV) ? 'גרסה ' + ENV.slice(1) : 'גרסה ' + APP_VERSION;

export async function renderMore(el) {
  const [pls, media] = await Promise.all([db.getAll('playlists'), loadAllMedia().then((x) => x.length)]);
  const row = (href, art, t, sub) => `<a class="item" href="${href}"><span class="art">${art}</span><span class="grow"><span class="t">${t}</span><span class="s">${sub}</span></span><span>←</span></a>`;
  el.innerHTML = `<div class="list more-list">
    ${row('#/songs?tab=pl', '📜', 'פלייליסטים', pls.length ? `${pls.length} ${pls.length === 1 ? 'פלייליסט' : 'פלייליסטים'}` : 'יצירה וייבוא')}
    ${row('#/jam?tab=past', '📚', 'ג׳אמים קודמים', 'הארכיון')}
    ${row('#/media', '📸', 'מדיה', media ? `${media} פריטים` : 'תמונות והקלטות')}
  </div>
  <div class="list more-list">
    ${row('#/backup', '💾', 'גיבוי ושחזור', 'אוטומטי לגיטהאב, או לקובץ')}
    <button class="item" data-vmhelp style="width:100%;text-align:start"><span class="art">🎙️</span><span class="grow"><span class="t">הקלטה ברשמקול</span><span class="s">הקלטה שממשיכה גם כשהמסך נעול · הגדרה חד-פעמית</span></span><span>←</span></button>
    <button class="item" data-settings style="width:100%;text-align:start"><span class="art">⚙️</span><span class="grow"><span class="t">הגדרות</span><span class="s">שמות, חיבור לספוטיפיי</span></span><span>←</span></button>
  </div>
  <div class="card more-about" style="margin-top:14px"><h2>ℹ️ על האפליקציה</h2>
    <p class="about-ver"><span class="preview-badge">${esc(verLabel)}</span><span class="muted small">עדכון ${esc(BUILD)}</span></p>
    <p class="muted small" style="margin:0">הכל נשמר על הטלפון שלכם. מומלץ לגבות מדי פעם.</p>
    <div class="row" style="margin-top:10px"><button class="btn small grow" data-wn="news">✨ מה חדש</button><button class="btn small grow" data-wn="welcome">🎸 היכרות</button></div>
    <p class="about-rights">© כל הזכויות שמורות: עידן בן ארי</p></div>`;
  el.onclick = (e) => { if (e.target.closest('[data-settings]')) openSettings(); if (e.target.closest('[data-vmhelp]')) recordInVoiceMemos(true); if (e.target.closest('[data-sendbm]')) openSendSetup(); const w = e.target.closest('[data-wn]'); if (w) openWelcome(w.dataset.wn); };
}

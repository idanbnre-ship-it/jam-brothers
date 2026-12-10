// ••• עוד – everything that isn't needed during the jam itself. Plus the planned (future) jams page.
import * as db from '../db.js';
import { esc, songArt, toast, confirmDialog, fmtDate, songSearch, refresh } from '../ui.js';
import { countdown } from '../celebrate.js';
import { listPlanned, savePlanned, createPlanned, startFromPlanned, loadDraft, hasContent } from '../jamdraft.js';
import { openSettings, APP_VERSION } from './settings.js';
import { openSong } from './song.js';
import { recordInVoiceMemos } from '../bgrec.js';
import { loadAllMedia } from '../media.js';
import { openSendSetup } from '../inbox.js';
import { ENV, IS_PREVIEW, BUILD } from '../config.js';

const verLabel = IS_PREVIEW && /^v\d+$/.test(ENV) ? 'גרסה ' + ENV.slice(1) : 'גרסה ' + APP_VERSION;

export async function renderMore(el) {
  const [pls, planned, media] = await Promise.all([db.getAll('playlists'), listPlanned(), loadAllMedia().then((x) => x.length)]);
  el.innerHTML = `<div class="list more-list">
    <a class="item" href="#/songs?tab=pl"><span class="art">📜</span><span class="grow"><span class="t">פלייליסטים</span><span class="s">${pls.length} פלייליסטים · יצירה, ייבוא מספוטיפיי, "למפגש הבא"</span></span><span>←</span></a>
    <a class="item" href="#/planned"><span class="art">📅</span><span class="grow"><span class="t">ג׳אמים מתוכננים</span><span class="s">${planned.length ? planned.length + ' מתוכננים' : 'אוספים שירים מראש לג׳אם הבא'}</span></span><span>←</span></a>
    <a class="item" href="#/media"><span class="art">📸</span><span class="grow"><span class="t">מדיה</span><span class="s">${media ? `${media} תמונות, סרטונים והקלטות מהג׳אמים` : 'התמונות, הסרטונים וההקלטות מהג׳אמים'}</span></span><span>←</span></a>
    <a class="item" href="#/jam?tab=past"><span class="art">📚</span><span class="grow"><span class="t">ג׳אמים קודמים</span><span class="s">הארכיון: שירים, הקלטות ותמונות</span></span><span>←</span></a>
    <button class="item" data-settings style="width:100%;text-align:start"><span class="art">💾</span><span class="grow"><span class="t">גיבוי ושחזור</span><span class="s">שמירת כל הנתונים לקובץ, ושחזור ממנו</span></span><span>←</span></button>
    <button class="item" data-sendbm style="width:100%;text-align:start"><span class="art">🎸</span><span class="grow"><span class="t">"שלח לג׳אם" מספארי</span><span class="s">אקורדים מכל אתר בהקשה אחת · הגדרה חד-פעמית</span></span><span>←</span></button>
    <button class="item" data-vmhelp style="width:100%;text-align:start"><span class="art">🎙️</span><span class="grow"><span class="t">הקלטה ברשמקול</span><span class="s">הקלטה שממשיכה גם כשהמסך נעול · הגדרה חד-פעמית</span></span><span>←</span></button>
    <button class="item" data-settings style="width:100%;text-align:start"><span class="art">⚙️</span><span class="grow"><span class="t">הגדרות</span><span class="s">שמות, חיבור לספוטיפיי</span></span><span>←</span></button>
  </div>
  <div class="card" style="margin-top:14px"><h2>ℹ️ על האפליקציה</h2>
    <p class="about-ver"><span class="preview-badge">${esc(verLabel)}</span><span class="muted small">עדכון ${esc(BUILD)}</span></p>
    <p class="muted small" style="margin:0">הכל נשמר על הטלפון שלכם. מומלץ לגבות מדי פעם.</p>
    <p class="about-rights">© כל הזכויות שמורות: עידן בן ארי</p></div>`;
  el.onclick = (e) => { if (e.target.closest('[data-settings]')) openSettings(); if (e.target.closest('[data-vmhelp]')) recordInVoiceMemos(true); if (e.target.closest('[data-sendbm]')) openSendSetup(); };
}

export async function renderPlanned(el) {
  const songs = new Map((await db.getAll('songs')).map((s) => [s.id, s]));
  let list = await listPlanned();
  const live = hasContent(await loadDraft());
  let openId = list[0]?.id || null;

  let searchFor = null;
  function draw() {
    const prevSearch = searchFor === openId ? el.querySelector('[data-search]') : null;
    el.innerHTML = `
      <p class="muted" style="margin-top:0">אוספים שירים מראש לג׳אם הבא. כשהערב מגיע לוחצים "התחל", והשירים נכנסים לתור.</p>
      <div class="row nowrap" style="margin-bottom:14px"><input class="input grow" data-name placeholder="שם, למשל: אצל אסף בשישי"><input class="input" type="date" data-date style="max-width:150px"><button class="btn primary" data-create><span class="plus">+</span></button></div>
      ${list.length ? list.map((p) => `<div class="card planned-card" data-pid="${p.id}">
        <h2 data-toggle style="cursor:pointer">📅 ${esc(p.name)}<span class="spacer"></span><span class="muted small">${p.date ? fmtDate(p.date, false) + ' · ' : ''}${p.songIds.length} שירים</span></h2>
        ${openId === p.id ? `
          <div data-search style="margin-bottom:8px"></div>
          <div class="list">${p.songIds.map((id, i) => songs.get(id)).map((s, i) => s ? `<div class="item">${songArt(s)}<span class="grow"><span class="t" data-open="${s.id}">${esc(s.title)}</span><span class="s">${esc(s.artist)}</span></span><button class="x" data-rm="${i}" aria-label="הסר">✕</button></div>` : '').join('') || '<p class="muted small">עוד אין שירים. חפשו למעלה.</p>'}</div>
          <div class="row" style="margin-top:10px"><button class="btn primary grow" data-start>▶ התחל את הג׳אם הזה</button><button class="btn danger" data-del>🗑️</button></div>` : ''}
      </div>`).join('') : '<div class="card empty"><span class="big">📅</span>אין ג׳אמים מתוכננים. צרו אחד למעלה, או שייכו שיר מעמוד השירים.</div>'}`;
    const box = el.querySelector('[data-search]');
    searchFor = box ? openId : null;
    if (box && prevSearch) box.replaceWith(prevSearch);
    else if (box) songSearch(box, async (song) => {
      const p = list.find((x) => x.id === openId);
      if (!p) return;
      if (p.songIds.includes(song.id)) { toast('השיר כבר שם'); return; }
      p.songIds.push(song.id); songs.set(song.id, song); await savePlanned(list); toast(`"${song.title}" נוסף`); draw();
    }, 'הוספת שיר לג׳אם הזה', { multi: true });
  }

  el.onclick = async (e) => {
    const card = e.target.closest('[data-pid]');
    const p = card && list.find((x) => x.id === card.dataset.pid);
    if (e.target.closest('[data-create]')) {
      const np = await createPlanned(el.querySelector('[data-name]').value.trim(), el.querySelector('[data-date]').value);
      list = await listPlanned(); openId = np.id; draw(); return;
    }
    if (!p) return;
    if (e.target.closest('[data-toggle]')) { openId = openId === p.id ? null : p.id; draw(); return; }
    if (e.target.closest('[data-open]')) { openSong(e.target.closest('[data-open]').dataset.open); return; }
    if (e.target.closest('[data-rm]')) { p.songIds.splice(+e.target.closest('[data-rm]').dataset.rm, 1); await savePlanned(list); draw(); return; }
    if (e.target.closest('[data-del]')) { if (await confirmDialog(`למחוק את "${p.name}"?`)) { list = list.filter((x) => x !== p); await savePlanned(list); openId = list[0]?.id || null; draw(); } return; }
    if (e.target.closest('[data-start]')) {
      if (live && !(await confirmDialog('יש כבר ג׳אם פתוח. להוסיף את השירים האלה לתור שלו?', 'כן, להוסיף'))) return;
      await startFromPlanned(p.id); location.hash = '#/jam'; countdown();
    }
  };
  draw();
  void refresh;
}

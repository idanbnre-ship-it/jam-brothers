import * as db from '../db.js';
import * as spotify from '../spotify.js';
import { exportData, importData } from '../store.js';
import { modal, esc, toast, download, refresh } from '../ui.js';

export const APP_VERSION = '1.3.1';

export async function openSettings() {
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const connected = spotify.isConnected();
  modal(`<h2>⚙️ הגדרות</h2>
    <div class="card"><h2>👥 מי מנגן</h2>
      <div class="row nowrap"><label class="field grow"><span>אני</span><input class="input" data-me value="${esc(names.me)}"></label>
      <label class="field grow"><span>החבר</span><input class="input" data-partner value="${esc(names.partner)}"></label></div>
      <button class="btn" data-savenames>שמירה</button>
    </div>
    <div class="card"><h2>🟢 ספוטיפיי ${connected ? '<span class="badge">מחובר ✓</span>' : ''}</h2>
      ${connected ? '<button class="btn danger" data-disconnect>ניתוק</button>' : `
      <details ${spotify.getClientId() ? '' : 'open'}><summary>איך מחברים? (פעם אחת, 3 דקות)</summary>
        <ol class="small" style="padding-inline-start:18px;line-height:1.7">
          <li>נכנסים ל-<a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> עם החשבון שלכם ולוחצים <b>Create app</b>.</li>
          <li>בשדה <b>Redirect URI</b> מדביקים בדיוק את הכתובת: <code>${esc(spotify.redirectUri())}</code></li>
          <li>מסמנים <b>Web API</b>, שומרים, ומעתיקים את ה-<b>Client ID</b> לכאן.</li>
        </ol>
      </details>
      <label class="field"><span>Client ID</span><input class="input" data-cid value="${esc(spotify.getClientId())}" style="direction:ltr" placeholder="a1b2c3…"></label>
      <button class="btn primary" data-connect>התחברות לספוטיפיי</button>
      <p class="muted small">גם בלי ספוטיפיי – החיפוש עובד (דרך מאגר השירים של iTunes).</p>`}
    </div>
    <div class="card"><h2>💾 גיבוי ושיתוף עם אסף</h2>
      <p class="muted small" style="margin-top:0">הנתונים נשמרים על הטלפון. אפשר לייצא קובץ ולשלוח לאסף בוואטסאפ – והוא מייבא אצלו (התמונות וההקלטות לא נכללות בקובץ).</p>
      <div class="row"><button class="btn" data-export>⬇️ ייצוא</button><label class="btn">⬆️ ייבוא<input type="file" accept="application/json,.json" data-import hidden></label></div>
    </div>
    <p class="muted small center">ג׳אם אחים · גרסה ${APP_VERSION}</p>`, (m, close) => {
    m.querySelector('[data-savenames]').onclick = async () => {
      await db.kvSet('names', { me: m.querySelector('[data-me]').value.trim() || 'אני', partner: m.querySelector('[data-partner]').value.trim() || 'אסף' });
      toast('נשמר'); refresh();
    };
    m.querySelector('[data-connect]')?.addEventListener('click', async () => {
      const cid = m.querySelector('[data-cid]').value.trim();
      if (!cid) { toast('הדביקו Client ID'); return; }
      spotify.setClientId(cid);
      try { await spotify.login(); } catch (e) { toast(e.message); }
    });
    m.querySelector('[data-disconnect]')?.addEventListener('click', () => { spotify.disconnect(); close(); toast('נותק'); refresh(); });
    m.querySelector('[data-export]').onclick = async () => {
      const data = await exportData();
      const file = new File([JSON.stringify(data, null, 1)], `jam-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'גיבוי ג׳אם אחים' }); return; } catch { /* fall through */ } }
      download(file.name, file);
    };
    m.querySelector('[data-import]').onchange = async (e) => {
      try {
        const n = await importData(JSON.parse(await e.target.files[0].text()));
        toast(`יובאו ${n} פריטים ✅`); close(); refresh();
      } catch (err) { toast('שגיאה: ' + err.message); }
    };
  });
}

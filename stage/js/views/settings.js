import * as db from '../db.js';
import { SEED_FROM, MERGE_FROM, ENV, skipDeleteConfirm, setSkipDeleteConfirm } from '../config.js';
import * as spotify from '../spotify.js';
import { backupNow, restoreBackup, lastBackupAt, needsBackup } from '../backup.js';
import { modal, esc, toast, refresh } from '../ui.js';
import * as cloud from '../cloud.js';

export const APP_VERSION = '3.0 (בטא)';

/** "נוספו 12 שירים, 3 ג׳אמים · 5 שירים קיבלו מילים/אקורדים" */
export function mergeMsg(r) {
  const c = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
  const add = [r.songs && c(r.songs, 'שיר אחד', 'שירים'), r.sessions && c(r.sessions, 'ג׳אם אחד', 'ג׳אמים'), r.playlists && c(r.playlists, 'פלייליסט אחד', 'פלייליסטים'), r.media && c(r.media, 'קובץ מדיה אחד', 'קבצי מדיה')].filter(Boolean);
  const parts = [add.length && `נוספו ${add.join(', ')}`, r.filled && `${c(r.filled, 'שיר אחד הושלם', 'שירים הושלמו')} (מילים, אקורדים…)`].filter(Boolean);
  return parts.length ? parts.join(' · ') + ' ✅' : 'הכל כבר כאן ✅';
}

export async function openSettings() {
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const connected = spotify.isConnected();
  modal(`<h2>⚙️ הגדרות</h2>
    <div class="card"><h2>👥 מי מנגן</h2>
      <div class="row nowrap"><label class="field grow"><span>אני</span><input class="input" data-me value="${esc(names.me)}"></label>
      <label class="field grow"><span>החבר</span><input class="input" data-partner value="${esc(names.partner)}"></label></div>
      <button class="btn" data-savenames>שמירה</button>
    </div>
    <div class="card"><h2>כללי</h2>
      <label class="check-row"><input type="checkbox" data-askdel ${skipDeleteConfirm() ? '' : 'checked'}> <span>לשאול לפני הסרת שיר</span></label>
      <p class="muted small" style="margin-bottom:0">אם סימנתם "אל תציג לי שוב", השאלה תחזור אחרי העדכון הבא של האפליקציה.</p>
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
    <div class="card" data-cloud></div>
    <div class="card ${needsBackup() ? 'backup-warn' : ''}"><h2>💾 גיבוי ושחזור</h2>
      <p class="small" style="margin-top:0">באייפון, <b>מחיקת האייקון ממסך הבית מוחקת גם את כל המידע שבאפליקציה</b>. הגיבוי שומר קובץ אחד מחוץ לאפליקציה – בחרו <b>"שמירה בקבצים" ← iCloud Drive</b>.</p>
      <p class="muted small">${lastBackupAt() ? `גיבוי מלא אחרון: ${new Date(lastBackupAt()).toLocaleString('he-IL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}${needsBackup() ? ' · <b style="color:var(--accent)">יש שינויים חדשים מאז</b>' : ' ✓'}` : '<b style="color:var(--accent)">עוד לא נשמר גיבוי</b>'}</p>
      <button class="btn primary block" data-backupfull>💾 גיבוי מלא (כולל תמונות, וידאו והקלטות)</button>
      <div class="row" style="margin-top:8px">
        <button class="btn grow" data-backuplite>📤 גיבוי קטן לשליחה לאסף</button>
        <label class="btn grow">⬆️ שחזור מגיבוי<input type="file" data-import hidden></label>
      </div>
      <p class="muted small" style="margin-bottom:0">שחזור <b>מוסיף</b> את מה שבקובץ למה שכבר יש באפליקציה – לא מוחק כלום. הגיבוי הקטן כולל שירים, מפגשים ופלייליסטים בלי המדיה.</p>
    </div>
    ${SEED_FROM ? `<div class="card"><h2>📥 הנתונים מגרסה ${SEED_FROM.db.slice(-1)}</h2>
      <p class="small" style="margin-top:0">בפתיחה הראשונה גרסה ${ENV.slice(1)} מעתיקה אליה את השירים, הג׳אמים והפלייליסטים מגרסה ${SEED_FROM.db.slice(-1)}. אם משהו חסר, הכפתור מוסיף רק את מה שחסר ולא דורס שינויים שעשיתם כאן.</p>
      <button class="btn block" data-fromprev>📥 ייבא מגרסה ${SEED_FROM.db.slice(-1)}</button>
      <p class="muted small" style="margin-bottom:0">לא נמצא כלום? באייפון, אפליקציה במסך הבית ו-Safari שומרים נתונים בנפרד. אז פתחו את גרסה ${SEED_FROM.db.slice(-1)} איפה שעבדתם עליה, עשו שם "גיבוי מלא", וכאן לחצו "שחזור מגיבוי".</p>
    </div>` : ''}
    ${MERGE_FROM ? `<div class="card"><h2>🔀 מיזוג מגרסה ${MERGE_FROM.label}</h2>
      <p class="small" style="margin-top:0">מוסיף את השירים, הג׳אמים, הפלייליסטים והמדיה מגרסה ${MERGE_FROM.label}. שיר שקיים בשתיהן נשאר כמו שהוא כאן, ומקבל מגרסה ${MERGE_FROM.label} רק מה שחסר בו (מילים, אקורדים, תמונה…). שום דבר לא נמחק ולא נדרס.</p>
      <button class="btn block" data-merge>🔀 מזג עכשיו מגרסה ${MERGE_FROM.label}</button>
      <p class="muted small" style="margin-bottom:0">לא נמצא כלום? באייפון, כל אפליקציה במסך הבית ו-Safari שומרים נתונים בנפרד. אז פתחו את גרסה ${MERGE_FROM.label} איפה שעבדתם עליה, עשו שם "גיבוי מלא", וכאן לחצו "שחזור מגיבוי": גם הוא ממזג באותה דרך.</p>
    </div>` : ''}
    <p class="muted small center">ג׳אם אחים · גרסה ${APP_VERSION}</p>`, (m, close) => {
    m.querySelector('[data-savenames]').onclick = async () => {
      await db.kvSet('names', { me: m.querySelector('[data-me]').value.trim() || 'אני', partner: m.querySelector('[data-partner]').value.trim() || 'אסף' });
      toast('נשמר'); refresh();
    };
    m.querySelector('[data-askdel]').onchange = (e) => { setSkipDeleteConfirm(!e.currentTarget.checked); toast(e.currentTarget.checked ? 'אשאל לפני הסרה' : 'לא אשאל עד העדכון הבא'); };
    m.querySelector('[data-connect]')?.addEventListener('click', async () => {
      const cid = m.querySelector('[data-cid]').value.trim();
      if (!cid) { toast('הדביקו Client ID'); return; }
      spotify.setClientId(cid);
      try { await spotify.login(); } catch (e) { toast(e.message); }
    });
    m.querySelector('[data-disconnect]')?.addEventListener('click', () => { spotify.disconnect(); close(); toast('נותק'); refresh(); });
    // ── quiet GitHub backup
    const cloudBox = m.querySelector('[data-cloud]');
    const when = (t) => new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const drawCloud = () => {
      if (!cloudBox.isConnected) return;
      if (!cloud.isOn()) {
        cloudBox.innerHTML = `<h2>☁️ גיבוי אוטומטי לגיטהאב</h2>
          <p class="small" style="margin-top:0">אחרי כל שינוי, השירים, האקורדים, הג׳אמים והפלייליסטים נשמרים לבד ב-Gist פרטי בחשבון הגיטהאב שלך. בלי שום הקשה. הקלטות ותמונות נשארות בגיבוי המלא שלמטה.</p>
          <ol class="small" style="padding-inline-start:18px;line-height:1.7;margin:0 0 8px">
            <li><a href="${cloud.tokenUrl()}" target="_blank" rel="noopener">פותחים את גיטהאב ליצירת מפתח</a> (ההרשאה <b>gist</b> כבר מסומנת).</li>
            <li>בוחרים תוקף (<b>No expiration</b> הכי נוח), לוחצים <b>Generate token</b> ומעתיקים.</li>
            <li>מדביקים כאן ולוחצים "חיבור".</li>
          </ol>
          <label class="field"><span>המפתח מגיטהאב</span><input class="input" type="password" data-ghtoken autocomplete="off" autocapitalize="off" spellcheck="false" style="direction:ltr" placeholder="ghp_…"></label>
          <button class="btn primary block" data-ghconnect>חיבור והפעלה</button>
          <p class="muted small" style="margin-bottom:0">המפתח נשמר רק בטלפון הזה, ומאפשר רק קריאה וכתיבה של Gists. אם כבר יש גיבוי בחשבון (מטלפון אחר), הוא יתווסף לכאן קודם, בלי למחוק כלום.</p>`;
        cloudBox.querySelector('[data-ghconnect]').onclick = async (e) => {
          const b = e.currentTarget, token = cloudBox.querySelector('[data-ghtoken]').value.trim();
          if (!token) { toast('הדביקו את המפתח מגיטהאב'); return; }
          b.disabled = true; b.textContent = 'בודק את המפתח…';
          try {
            const p = await cloud.probe(token);
            b.textContent = p.found ? 'מצרף את הגיבוי הקיים…' : 'שומר גיבוי ראשון…';
            const r = await cloud.connect(token, { login: p.login, gistId: p.found?.id || null, restoreFirst: !!p.found });
            toast(r && (r.songs || r.sessions) ? `מחובר ✓ · צורף הגיבוי הקיים (${r.songs} שירים, ${r.sessions} ג׳אמים)` : 'מחובר ✓ · הגיבוי האוטומטי פועל');
            drawCloud(); if (r && (r.songs || r.sessions)) refresh();
          } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'חיבור והפעלה'; }
        };
        return;
      }
      const st = cloud.status(), at = cloud.lastAt(), err = cloud.lastError();
      const line = st === 'saving' ? '☁️ מגבה…'
        : err ? `<b style="color:var(--accent)">⚠️ הגיבוי האחרון נכשל: ${esc(err)}</b>`
        : at ? `☁️ גובה ✓ ${when(at)}` : '☁️ עוד לא גובה';
      cloudBox.innerHTML = `<h2>☁️ גיבוי אוטומטי לגיטהאב <span class="badge">פועל ✓</span></h2>
        <p class="small" style="margin-top:0">${line}</p>
        <p class="muted small">מחובר כ-<b dir="ltr">${esc(cloud.login())}</b>. כל שינוי נשמר לבד אחרי כמה שניות, וגם כשיוצאים מהאפליקציה.</p>
        <div class="row"><button class="btn grow" data-ghsave>גבה עכשיו</button><button class="btn grow" data-ghrestore>שחזור מהענן</button></div>
        <button class="btn ghost small" data-ghoff style="margin-top:8px">ניתוק</button>`;
      cloudBox.querySelector('[data-ghsave]').onclick = async (e) => { e.currentTarget.disabled = true; const ok = await cloud.saveNow(); toast(ok ? 'גובה ✓' : 'הגיבוי נכשל: ' + cloud.lastError()); drawCloud(); };
      cloudBox.querySelector('[data-ghrestore]').onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'משחזר…';
        try { const r = await cloud.restoreNow(); toast(`שוחזרו ${r.songs} שירים, ${r.sessions} ג׳אמים ו-${r.playlists} פלייליסטים ✅`); close(); refresh(); }
        catch (err2) { toast('שגיאה: ' + err2.message); b.disabled = false; b.textContent = 'שחזור מהענן'; }
      };
      cloudBox.querySelector('[data-ghoff]').onclick = () => { cloud.disconnect(); toast('הגיבוי האוטומטי כבוי. הגיבוי בגיטהאב נשאר שם'); drawCloud(); };
    };
    drawCloud();
    const offCloud = cloud.onStatus(() => (cloudBox.isConnected ? drawCloud() : offCloud()));
    const run = async (btn, full) => {
      const label = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'מכין גיבוי…';
      try { const r = await backupNow(full); if (r.done) { toast(full ? 'הגיבוי המלא נשמר ✅' : 'הקובץ מוכן לשליחה ✅'); refresh(); } }
      catch (err) { toast('שגיאה בגיבוי: ' + err.message); }
      btn.disabled = false; btn.innerHTML = label;
    };
    m.querySelector('[data-backupfull]').onclick = (e) => run(e.currentTarget, true);
    m.querySelector('[data-backuplite]').onclick = (e) => run(e.currentTarget, false);
    m.querySelector('[data-merge]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await db.mergeFromOlder();
        if (!r) toast(`לא נמצאו כאן נתונים מגרסה ${MERGE_FROM.label}. אפשר להעביר דרך גיבוי מלא ושחזור`);
        else { toast(mergeMsg(r)); close(); refresh(); }
      } catch (err) { toast('שגיאה: ' + err.message); }
      b.disabled = false;
    });
    m.querySelector('[data-fromprev]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await db.importFromPrevious();
        if (!r) toast(`לא נמצאו כאן נתונים מגרסה ${SEED_FROM.db.slice(-1)}. אפשר להעביר דרך גיבוי ושחזור`);
        else { const n = (r.songs || 0) + (r.sessions || 0) + (r.playlists || 0); const c = (k, one, many) => (r[k] === 1 ? one : `${r[k]} ${many}`);
          toast(n ? `נוספו ${[r.songs && c('songs', 'שיר אחד', 'שירים'), r.sessions && c('sessions', 'ג׳אם אחד', 'ג׳אמים'), r.playlists && c('playlists', 'פלייליסט אחד', 'פלייליסטים')].filter(Boolean).join(', ')} ✅` : 'הכל כבר כאן ✅'); if (n) { close(); refresh(); } }
      } catch (err) { toast('שגיאה: ' + err.message); }
      b.disabled = false;
    });
    m.querySelector('[data-import]').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      toast('משחזר…');
      try {
        const r = await restoreBackup(f);
        toast(`שוחזרו ${r.songs} שירים, ${r.sessions} ג׳אמים ו-${r.playlists} פלייליסטים${r.media ? ` + ${r.media} קבצי מדיה` : ''} ✅`); close(); refresh();
      } catch (err) { toast('שגיאה: ' + err.message); }
    };
  });
}

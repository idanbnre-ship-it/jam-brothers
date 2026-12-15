// 💾 גיבוי ושחזור (under עוד): a screen of its own with two sections –
// the quiet automatic GitHub backup, and the manual backup file / restore.
import { backupNow, restoreBackup, lastBackupAt, needsBackup } from '../backup.js';
import { esc, toast, refresh } from '../ui.js';
import * as cloud from '../cloud.js';

const when = (t, year) => new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), hour: '2-digit', minute: '2-digit' });
const warn = (t) => `<b style="color:var(--accent)">${t}</b>`;

export async function renderBackup(el) {
  const last = lastBackupAt();
  el.innerHTML = `<div class="card" data-cloud></div>
    <div class="card ${needsBackup() ? 'backup-warn' : ''}"><h2>💾 גיבוי ושחזור ידני</h2>
      <p class="small" style="margin-top:0">מחיקת האפליקציה ממסך הבית <b>מוחקת את כל המידע</b>. שמרו את הקובץ ב-iCloud Drive.</p>
      <p class="muted small">${last ? `אחרון: ${when(last, true)}${needsBackup() ? ' · ' + warn('יש שינויים מאז') : ' ✓'}` : warn('עוד לא נשמר גיבוי')}</p>
      <button class="btn primary block" data-backupfull>💾 גיבוי מלא (כולל מדיה)</button>
      <div class="row" style="margin-top:8px">
        <button class="btn grow" data-backuplite>📤 גיבוי קטן</button>
        <label class="btn grow">⬆️ שחזור מקובץ<input type="file" data-import hidden></label>
      </div>
      <p class="muted small" style="margin-bottom:0">הגיבוי הקטן בלי תמונות והקלטות. שחזור רק מוסיף, לא מוחק כלום.</p>
    </div>`;

  // ── 1. automatic GitHub backup
  const box = el.querySelector('[data-cloud]');
  const draw = () => {
    if (!box.isConnected) return;
    if (!cloud.isOn()) {
      box.innerHTML = `<h2>☁️ גיבוי אוטומטי לגיטהאב</h2>
        <p class="small" style="margin-top:0">כל שינוי נשמר לבד ב-Gist פרטי שלכם. בלי תמונות והקלטות.</p>
        <ol class="small" style="padding-inline-start:18px;line-height:1.7;margin:0 0 8px">
          <li><a href="${cloud.tokenUrl()}" target="_blank" rel="noopener">יוצרים מפתח בגיטהאב</a> (gist כבר מסומן)</li>
          <li><b>No expiration</b> ← <b>Generate token</b> ← מעתיקים</li>
          <li>מדביקים כאן ומחברים</li>
        </ol>
        <label class="field"><span>המפתח מגיטהאב</span><input class="input" type="password" data-ghtoken autocomplete="off" autocapitalize="off" spellcheck="false" style="direction:ltr" placeholder="ghp_…"></label>
        <button class="btn primary block" data-ghconnect>חיבור והפעלה</button>
        <p class="muted small" style="margin-bottom:0">המפתח נשמר רק בטלפון הזה. גיבוי קיים בחשבון יתווסף לכאן, בלי למחוק.</p>`;
      box.querySelector('[data-ghconnect]').onclick = async (e) => {
        const b = e.currentTarget, token = box.querySelector('[data-ghtoken]').value.trim();
        if (!token) { toast('הדביקו את המפתח מגיטהאב'); return; }
        b.disabled = true; b.textContent = 'בודק את המפתח…';
        try {
          const p = await cloud.probe(token);
          b.textContent = p.found ? 'מצרף את הגיבוי הקיים…' : 'שומר גיבוי ראשון…';
          const r = await cloud.connect(token, { login: p.login, gistId: p.found?.id || null, restoreFirst: !!p.found });
          toast(r && (r.songs || r.sessions) ? `מחובר ✓ · צורף הגיבוי הקיים (${r.songs} שירים, ${r.sessions} ג׳אמים)` : 'מחובר ✓ · הגיבוי האוטומטי פועל');
          draw(); if (r && (r.songs || r.sessions)) refresh();
        } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'חיבור והפעלה'; }
      };
      return;
    }
    const st = cloud.status(), at = cloud.lastAt(), err = cloud.lastError();
    const line = st === 'saving' ? 'מגבה…' : err ? warn('⚠️ הגיבוי האחרון נכשל: ' + esc(err)) : at ? `גובה ✓ ${when(at)}` : 'עוד לא גובה';
    box.innerHTML = `<h2>☁️ גיבוי אוטומטי לגיטהאב <span class="badge">פועל ✓</span></h2>
      <p class="small" style="margin-top:0">${line}</p>
      <p class="muted small">מחובר כ-<b dir="ltr">${esc(cloud.login())}</b> · נשמר לבד אחרי כל שינוי.</p>
      <div class="row"><button class="btn grow" data-ghsave>גבה עכשיו</button><button class="btn grow" data-ghrestore>שחזור מהענן</button></div>
      <button class="btn ghost small" data-ghoff style="margin-top:8px">ניתוק</button>`;
    box.querySelector('[data-ghsave]').onclick = async (e) => { e.currentTarget.disabled = true; const ok = await cloud.saveNow(); toast(ok ? 'גובה ✓' : 'הגיבוי נכשל: ' + cloud.lastError()); draw(); };
    box.querySelector('[data-ghrestore]').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'משחזר…';
      try { const r = await cloud.restoreNow(); toast(`שוחזרו ${r.songs} שירים, ${r.sessions} ג׳אמים ו-${r.playlists} פלייליסטים ✅`); refresh(); }
      catch (err2) { toast('שגיאה: ' + err2.message); b.disabled = false; b.textContent = 'שחזור מהענן'; }
    };
    box.querySelector('[data-ghoff]').onclick = () => { cloud.disconnect(); toast('הגיבוי האוטומטי כבוי. הגיבוי בגיטהאב נשאר שם'); draw(); };
  };
  draw();
  const off = cloud.onStatus(() => draw());

  // ── 2. manual backup file and restore
  const run = async (btn, full) => {
    const label = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'מכין גיבוי…';
    try { const r = await backupNow(full); if (r.done) { toast(full ? 'הגיבוי המלא נשמר ✅' : 'הקובץ מוכן לשליחה ✅'); refresh(); } }
    catch (err) { toast('שגיאה בגיבוי: ' + err.message); }
    btn.disabled = false; btn.innerHTML = label;
  };
  el.querySelector('[data-backupfull]').onclick = (e) => run(e.currentTarget, true);
  el.querySelector('[data-backuplite]').onclick = (e) => run(e.currentTarget, false);
  el.querySelector('[data-import]').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    toast('משחזר…');
    try {
      const r = await restoreBackup(f);
      toast(`שוחזרו ${r.songs} שירים, ${r.sessions} ג׳אמים ו-${r.playlists} פלייליסטים${r.media ? ` + ${r.media} קבצי מדיה` : ''} ✅`); refresh();
    } catch (err) { toast('שגיאה: ' + err.message); }
  };
  return () => off?.();
}

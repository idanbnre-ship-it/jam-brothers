// Reminder card: shown when there are changes that are not in a backup file yet.
import { needsBackup, lastBackupAt, backupNow } from '../backup.js';
import { toast } from '../ui.js';

export function mountBackupBanner(holder, { force = false } = {}) {
  if (!holder || !(force || needsBackup())) { if (holder) holder.innerHTML = ''; return; }
  const last = lastBackupAt();
  holder.innerHTML = `<div class="card backup-warn">
    <h2>☁️ יש שינויים שעוד לא גובו</h2>
    <p class="small" style="margin:0 0 10px">באייפון, מחיקת האייקון מוחקת גם את המידע שבאפליקציה. שמרו גיבוי ב-<b>קבצים ← iCloud Drive</b> וכלום לא ילך לאיבוד.
    ${last ? `<br><span class="muted">גיבוי אחרון: ${new Date(last).toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : ''}</p>
    <button class="btn primary block" data-backupnow>💾 גיבוי עכשיו (כולל תמונות והקלטות)</button>
  </div>`;
  holder.querySelector('[data-backupnow]').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'מכין גיבוי…';
    try {
      const r = await backupNow(true);
      if (r.done) { toast('הגיבוי נשמר ✅'); holder.innerHTML = ''; }
      else { b.disabled = false; b.textContent = '💾 גיבוי עכשיו (כולל תמונות והקלטות)'; }
    } catch (err) { toast('שגיאה בגיבוי: ' + err.message); b.disabled = false; b.textContent = '💾 נסו שוב'; }
  };
}

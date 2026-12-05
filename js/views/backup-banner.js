// Slim reminder when there are changes that aren't in a backup file yet.
// ✕ hides it until the next change; the full explanation lives in Settings → גיבוי ושחזור.
import { needsBackup, backupNow } from '../backup.js';
import { toast } from '../ui.js';
import { K } from '../config.js';

const ls = { get: (k) => { try { return localStorage.getItem(K(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(K(k), v); } catch { /* */ } } };
const snoozed = () => { const s = +ls.get('backupSnooze') || 0; return s && s >= (+ls.get('lastChange') || 0); };

export function mountBackupBanner(holder, { force = false } = {}) {
  if (!holder) return;
  if (!(force || (needsBackup() && !snoozed()))) { holder.innerHTML = ''; return; }
  const label = '💾 גבה עכשיו';
  holder.innerHTML = `<div class="backup-bar" role="status">
    <span class="grow">☁️ יש שינויים שעוד לא גובו</span>
    <button class="btn small primary" data-backupnow>${label}</button>
    <button class="x" data-snooze aria-label="הסתר עד השינוי הבא">✕</button>
  </div>`;
  holder.querySelector('[data-snooze]').onclick = () => { ls.set('backupSnooze', String(Date.now())); holder.innerHTML = ''; };
  holder.querySelector('[data-backupnow]').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'מכין…';
    try {
      const r = await backupNow(true);
      if (r.done) { toast('הגיבוי נשמר ✅'); holder.innerHTML = ''; }
      else { b.disabled = false; b.textContent = label; }
    } catch (err) { toast('שגיאה בגיבוי: ' + err.message); b.disabled = false; b.textContent = label; }
  };
}

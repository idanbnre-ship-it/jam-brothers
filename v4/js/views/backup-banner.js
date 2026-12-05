// Slim reminder when there are changes that aren't in a backup file yet.
// ✕ hides it until the next change; the full explanation lives in Settings → גיבוי ושחזור.
import { needsBackup, backupNow, lastBackupAt } from '../backup.js';
import { openSettings } from './settings.js';
import { toast, agoText } from '../ui.js';
import { K } from '../config.js';

const ls = { get: (k) => { try { return localStorage.getItem(K(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(K(k), v); } catch { /* */ } } };
const snoozed = () => { const s = +ls.get('backupSnooze') || 0; return s && s >= (+ls.get('lastChange') || 0); };

export function mountBackupBanner(holder, { force = false } = {}) {
  if (!holder) return;
  if (!(force || (needsBackup() && !snoozed()))) { holder.innerHTML = ''; return; }
  const label = '💾 גבה עכשיו';
  const at = +lastBackupAt() || 0;
  const last = at ? `גיבוי אחרון: ${agoText(Math.floor((Date.now() - at) / 864e5))}` : 'עוד לא נשמר גיבוי';
  holder.innerHTML = `<div class="backup-bar" role="status">
    <div class="bb-row"><span class="grow">☁️ יש שינויים שטרם גובו</span>
      <button class="bb-link" data-howto aria-expanded="false">איך מגבים?</button>
      <button class="x" data-snooze aria-label="הסתר עד השינוי הבא">✕</button></div>
    <div class="bb-more"><div><div class="bb-in">
      <div class="bb-meta">${last}. הכל שמור רק בטלפון, אז כדאי לשמור עותק בקבצים.</div>
      <ol><li>לוחצים "גבה עכשיו"</li><li>בחלון השיתוף בוחרים "שמירה בקבצים"</li><li>בוחרים iCloud Drive ולוחצים "שמירה"</li></ol>
      <div class="bb-acts"><button class="btn small primary" data-backupnow>${label}</button><button class="btn small" data-restore>איך משחזרים?</button></div>
    </div></div></div>
  </div>`;
  const bar = holder.querySelector('.backup-bar'), how = holder.querySelector('[data-howto]');
  how.onclick = () => { const open = bar.classList.toggle('open'); how.textContent = open ? 'הסתר פרטים' : 'איך מגבים?'; how.setAttribute('aria-expanded', open); };
  holder.querySelector('[data-restore]').onclick = () => openSettings();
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

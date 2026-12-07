// "שיוך לג׳אם" – add a song to the jam that's running now, or to a planned (future) jam.
import { modal, esc, toast, refresh } from '../ui.js';
import { addToCurrentJam, listPlanned, createPlanned, addToPlanned, loadDraft, hasContent } from '../jamdraft.js';
import { fmtDate } from '../ui.js';

export async function assignToJam(song) {
  const planned = await listPlanned();
  const live = hasContent(await loadDraft());
  modal(`<h2>🎸 שיוך לג׳אם</h2>
    <p class="muted" style="margin-top:-4px">${esc(song.title)}${song.artist ? ' · ' + esc(song.artist) : ''}</p>
    <button class="btn primary big" style="width:100%" data-now>🔴 ${live ? 'לג׳אם שרץ עכשיו (סוף התור)' : 'לג׳אם עכשיו (פותח ג׳אם חדש)'}</button>
    <h3 class="section-title" style="margin:16px 0 8px">📅 לג׳אם עתידי</h3>
    <div class="list">${planned.map((p) => `<button class="item" data-plan="${p.id}" style="width:100%;text-align:start">
      <span class="art">📅</span><span class="grow"><span class="t">${esc(p.name)}</span><span class="s">${p.date ? fmtDate(p.date, false) + ' · ' : ''}${p.songIds.length} שירים${p.songIds.includes(song.id) ? ' · ✓ כבר שם' : ''}</span></span></button>`).join('')}</div>
    <div class="row nowrap" style="margin-top:8px"><input class="input grow" data-newname placeholder="ג׳אם חדש, למשל: אצל אסף בשישי"><button class="btn" data-new><span class="plus">+</span> צור והוסף</button></div>`,
  (m, close) => {
    m.onclick = async (e) => {
      if (e.target.closest('[data-now]')) {
        const ok = await addToCurrentJam(song.id);
        close(); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); refresh();
        return;
      }
      const pb = e.target.closest('[data-plan]');
      if (pb) {
        const ok = await addToPlanned(pb.dataset.plan, song.id);
        close(); toast(ok ? 'נוסף לג׳אם העתידי 📅' : 'השיר כבר שם');
        return;
      }
      if (e.target.closest('[data-new]')) {
        const name = m.querySelector('[data-newname]').value.trim();
        const p = await createPlanned(name);
        await addToPlanned(p.id, song.id);
        close(); toast(`נוצר "${p.name}" והשיר נוסף 📅`);
      }
    };
  });
}

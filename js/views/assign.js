// 🎸 on a song: into the queue of the jam that's on now (opens one if none is); tapped again (lit), out of it.
import { toast, refresh } from '../ui.js';
import { addToCurrentJam, loadDraft, saveDraft } from '../jamdraft.js';

export async function assignToJam(song) {
  if (!song) return;
  const d = await loadDraft();
  if (d.ses.now?.songId === song.id) { toast('זה השיר שמנגנים עכשיו'); return; }
  const i = d.ses.queue.findIndex((x) => x.songId === song.id);
  if (i >= 0) {
    d.ses.queue.splice(i, 1);
    await saveDraft(d);
    // the ✓ shrinks away before the list redraws
    const lit = document.querySelectorAll(`.x-jam.on[data-assign="${CSS.escape(song.id)}"]`);
    if (lit.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) { lit.forEach((b) => b.classList.add('ck-out')); await new Promise((r) => setTimeout(r, 220)); }
    refresh(); // no toast: the lit button and the jam badge counting down say it
    return;
  }
  const ok = await addToCurrentJam(song.id);
  refresh();
  if (!ok) toast('השיר כבר בתור'); // added: the lit button and the jam badge counting up say it
}

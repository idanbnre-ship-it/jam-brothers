// 🎸 on a song: into the queue of the jam that's on now (opens one if none is); tapped again (lit), out of it.
import { toast, refresh } from '../ui.js';
import { addToCurrentJam, loadDraft, saveDraft } from '../jamdraft.js';
import { toastUndo } from '../recplayer.js';

export async function assignToJam(song) {
  if (!song) return;
  const d = await loadDraft();
  if (d.ses.now?.songId === song.id) { toast('זה השיר שמנגנים עכשיו'); return; }
  const i = d.ses.queue.findIndex((x) => x.songId === song.id);
  if (i >= 0) {
    const [item] = d.ses.queue.splice(i, 1);
    await saveDraft(d);
    // the ✓ shrinks away before the list redraws
    const lit = document.querySelectorAll(`.x-jam.on[data-assign="${CSS.escape(song.id)}"]`);
    if (lit.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) { lit.forEach((b) => b.classList.add('ck-out')); await new Promise((r) => setTimeout(r, 220)); }
    refresh();
    toastUndo(`"${song.title}" הוסר מהג׳אם`, async () => {
      const d2 = await loadDraft();
      if (!d2.ses.queue.some((x) => x.songId === song.id) && d2.ses.now?.songId !== song.id) { d2.ses.queue.splice(Math.min(i, d2.ses.queue.length), 0, item); await saveDraft(d2); }
      refresh();
    });
    return;
  }
  const ok = await addToCurrentJam(song.id);
  refresh();
  if (!ok) { toast('השיר כבר בתור'); return; }
  // the same toast as removing: the song's name, and בטל takes it back out
  toastUndo(`"${song.title}" נוסף לג׳אם`, async () => {
    const d2 = await loadDraft();
    d2.ses.queue = d2.ses.queue.filter((x) => x.songId !== song.id);
    await saveDraft(d2);
    refresh();
  });
}

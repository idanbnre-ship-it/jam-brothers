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
    await saveDraft(d); refresh();
    toastUndo('הוסר מהתור של הג׳אם', async () => {
      const d2 = await loadDraft();
      if (!d2.ses.queue.some((x) => x.songId === song.id) && d2.ses.now?.songId !== song.id) { d2.ses.queue.splice(Math.min(i, d2.ses.queue.length), 0, item); await saveDraft(d2); }
      refresh();
    });
    return;
  }
  const ok = await addToCurrentJam(song.id);
  toast(ok ? `"${song.title}" נוסף לתור של הג׳אם 🔴` : 'השיר כבר בתור');
  refresh();
}

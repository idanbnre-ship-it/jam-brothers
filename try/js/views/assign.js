// "לג׳אם" on a song: straight into the queue of the jam that's on now (opens one if none is).
import { toast, refresh } from '../ui.js';
import { addToCurrentJam } from '../jamdraft.js';

export async function assignToJam(song) {
  if (!song) return;
  const ok = await addToCurrentJam(song.id);
  toast(ok ? `"${song.title}" נוסף לתור של הג׳אם 🔴` : 'השיר כבר בתור');
  refresh();
}

// 🎯 the suggestions gallery (the jam screen's gallery): ✓ = into our songs (with "חדש" at the top), ✕ = not for us.
// Shared by the songs screen and the home screen's news list.
import * as db from '../db.js';
import { esc } from '../ui.js';

/** sug: suggestions from suggest.js · isNew(id): true if that song is not in the list yet · onDone(n, made): n songs were added */
export async function openSuggestionGallery(sug, { isNew, onDone }) {
  if (!sug.length) return;
  const [{ openGallery }, { turnDown }, { isHebrew, ensureSong }] = await Promise.all([import('./gallery.js'), import('../suggest.js'), import('../store.js')]);
  const made = new Map(); // suggestion id → our song (and whether we created it)
  const heOf = (r) => isHebrew(r.song.title + ' ' + r.song.artist);
  const both = sug.some((x) => isHebrew(x.title + x.artist)) && sug.some((x) => !isHebrew(x.title + x.artist));
  await openGallery({
    source: {
      rows: sug.map((song) => ({ song })), title: 'שירים בשבילכם', count: 'נוספו', tray: 'נוספו', out: 'מהשירים שלנו',
      yes: 'לשירים שלנו ✓', no: 'לא בשבילנו ✕', empty: 'סיימתם לעבור על השירים להיום 🎉 "עוד הצעות" מחכה בבית ובמסך השירים',
      filters: both ? [['all', 'הכול'], ['he', 'עברית'], ['en', 'לועזית']] : [['all', 'הכול']],
      filter: (rows, k) => (k === 'all' ? rows : rows.filter((r) => heOf(r) === (k === 'he'))),
      sub: (r) => `<span>✨ ${esc(r.song.why || '')}</span>`,
      onSkip: (song, on) => turnDown(song, on),
    },
    onAdd: async (cand) => {
      const { title, artist, artwork, preview } = cand;
      const song = await ensureSong({ title, artist, artwork, preview });
      made.set(cand.id, { id: song.id, isNew: isNew(song.id) });
      return true;
    },
    onUndo: async (cand) => {
      const m = made.get(cand.id); made.delete(cand.id);
      if (!m?.isNew) return;
      const f = await db.get('songs', m.id); if (f) { f.removed = true; f.removedAt = new Date().toISOString(); await db.put('songs', f); }
    },
    onDone: (n) => onDone?.(n, made),
  });
}

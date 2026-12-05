// The one random-song draw used everywhere: a slot that spins through song names, slows down,
// lands on a weighted pick (stars, favorites, lyrics, not played lately), then a soft confetti burst.
import * as db from '../db.js';
import { weightedPick } from '../store.js';
import { addToCurrentJam } from '../jamdraft.js';
import { esc, modal, toast, confetti } from '../ui.js';
import { openSong, playMode } from './song.js';

const defaultActions = (r) => `${r.song.sheet ? '<button class="btn primary grow" data-go="play">▶️ נגן עכשיו</button>' : ''}
  <button class="btn grow" data-go="jam">🔴 לתור של הג׳אם</button>
  <button class="btn" data-go="again">🎲 הגרל שוב</button>
  <button class="btn ghost" data-go="info">ℹ️</button>`;

async function defaultAction(go, r, close) {
  const id = r.song.id;
  if (go === 'info') { close(); openSong(id); return; }
  if (go === 'play') { close(); playMode(await db.get('songs', id)); return; }
  if (go === 'jam') {
    const ok = await addToCurrentJam(id);
    close(); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); location.hash = '#/jam';
  }
}

/**
 * rows: stats rows ({ song, plays, last, ... }).
 * opts.note: small explanation under the slot. opts.actions(r): buttons HTML (data-go="…"; "again" is built in).
 * opts.onAction(go, r, close): handles the other buttons.
 */
export function spinPick(rows, opts = {}) {
  if (!rows.length) { toast(opts.empty || 'אין שירים להגריל'); return; }
  const actions = opts.actions || defaultActions, onAction = opts.onAction || defaultAction;
  modal(`<h2>🎲 מה ננגן?</h2>
    <div class="slot" data-slot style="margin-bottom:12px"><div><div class="t">🎲</div><div class="s">מגרילים…</div></div></div>
    <div class="row" data-after hidden></div>
    <p class="muted small" style="margin-bottom:0">${esc(opts.note || `מגריל מתוך ${rows.length} שירים, עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.`)}</p>`, (m, close) => {
    let pick = null, timer = 0;
    const slot = m.querySelector('[data-slot]'), after = m.querySelector('[data-after]');
    const spin = () => {
      clearTimeout(timer);
      // "שוב" never lands on the same song twice in a row (when there's a choice)
      pick = weightedPick(pick && rows.length > 1 ? rows.filter((x) => x !== pick) : rows);
      after.hidden = true;
      slot.classList.remove('done'); slot.classList.add('spin');
      const frames = 20;
      let n = 0;
      const tick = () => {
        if (!m.isConnected) return;
        const s = n < frames ? rows[Math.floor(Math.random() * rows.length)].song : pick.song;
        slot.innerHTML = `<div><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist)}</div></div>`;
        if (n++ < frames) { timer = setTimeout(tick, 45 + n * n * 0.7); return; }
        slot.classList.remove('spin'); slot.classList.add('done');
        const r = pick;
        slot.firstElementChild.insertAdjacentHTML('beforeend', `<div class="s small">${r.song.rating ? '★'.repeat(r.song.rating) + ' · ' : ''}${r.plays ? `ניגנו ${r.plays} פעמים` : 'עוד לא ניגנו 🌱'}${r.song.favorite ? ' · ❤️' : ''}${r.song.sheet ? ' · 📜' : ''}</div>`);
        after.innerHTML = actions(r);
        after.hidden = false;
        navigator.vibrate?.(60);
        confetti(slot);
      };
      tick();
    };
    spin();
    m.onclick = async (e) => {
      const b = e.target.closest('[data-go]'); if (!b || !pick || after.hidden) return;
      if (b.dataset.go === 'again') { spin(); return; }
      await onAction(b.dataset.go, pick, close);
    };
  });
}

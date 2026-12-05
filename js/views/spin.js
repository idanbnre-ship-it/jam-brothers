// The one random-song draw used everywhere: a slot that spins through song names, slows down,
// lands on a weighted pick (stars, favorites, lyrics, not played lately), then a soft confetti burst.
import * as db from '../db.js';
import { weightedPick } from '../store.js';
import { addToCurrentJam } from '../jamdraft.js';
import { esc, modal, toast, confetti, songArt } from '../ui.js';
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
    <div class="slot reel" data-slot style="margin-bottom:12px"></div>
    <div class="row" data-after hidden></div>
    <p class="muted small" style="margin-bottom:0">${esc(opts.note || `מגריל מתוך ${rows.length} שירים, עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.`)}</p>`, (m, close) => {
    let pick = null, timer = 0;
    const slot = m.querySelector('[data-slot]'), after = m.querySelector('[data-after]');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const card = (song) => `<div class="reel-art">${song.artwork ? `<img src="${esc(song.artwork)}" alt="">` : `<span>${songArt(song).replace(/^<span class="art ">|<\/span>$/g, '')}</span>`}</div><div class="t">${esc(song.title)}</div><div class="s">${esc(song.artist)}</div>`;
    // reel: every frame the next song rolls in from below while the previous one rolls out the top
    const roll = (song, ms, final) => {
      const item = document.createElement('div');
      item.className = 'reel-item' + (final ? ' final' : '');
      item.innerHTML = card(song);
      const blur = final ? 0 : Math.max(0, 6 - ms / 40);
      item.style.setProperty('--d', `${Math.max(70, ms)}ms`); item.style.setProperty('--b', `${blur}px`);
      slot.querySelectorAll('.reel-item:not(.out)').forEach((old) => {
        old.style.setProperty('--d', `${Math.max(70, ms)}ms`); old.style.setProperty('--b', `${blur}px`);
        old.classList.add('out'); setTimeout(() => old.remove(), Math.max(70, ms) + 40);
      });
      slot.appendChild(item);
      return item;
    };
    const spin = () => {
      clearTimeout(timer);
      // "הגרל שוב" never lands on the same song twice in a row (when there's a choice)
      pick = weightedPick(pick && rows.length > 1 ? rows.filter((x) => x !== pick) : rows);
      after.hidden = true;
      slot.classList.remove('done'); slot.classList.add('spin');
      slot.innerHTML = '';
      const frames = reduce ? 0 : 22;
      // warm the final cover so it's ready when the reel stops
      if (pick.song.artwork) { const im = new Image(); im.src = pick.song.artwork; }
      let n = 0, prev = null;
      const tick = () => {
        if (!m.isConnected) return;
        const delay = 45 + (n + 1) * (n + 1) * 0.7;
        if (n < frames) {
          let s; do { s = rows[Math.floor(Math.random() * rows.length)].song; } while (rows.length > 2 && s === prev);
          prev = s; roll(s, delay, false); n++;
          if (n % 4 === 0) navigator.vibrate?.(4);
          timer = setTimeout(tick, delay); return;
        }
        const item = roll(pick.song, 420, true);
        slot.classList.remove('spin'); slot.classList.add('done');
        const r = pick;
        item.insertAdjacentHTML('beforeend', `<div class="s small">${[r.song.rating ? '★'.repeat(r.song.rating) : '', r.plays ? `ניגנו ${r.plays} פעמים` : '', r.song.favorite ? '❤️' : '', r.song.sheet ? '📜' : ''].filter(Boolean).join(' · ')}</div>`);
        after.innerHTML = actions(r);
        after.hidden = false;
        navigator.vibrate?.(60);
        setTimeout(() => m.isConnected && confetti(slot), 250);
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

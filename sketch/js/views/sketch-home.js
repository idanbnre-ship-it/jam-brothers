// UI sketch – new main screen (top part only): profile, settings, logo, "what do we feel like playing?" search + growing list.
import { K } from '../config.js';
import * as db from '../db.js';
import { toggleFavorite } from '../store.js';
import { esc, songArt, stars, songSearch, toast } from '../ui.js';
import { openSettings } from './settings.js';
import { openSong } from './song.js';

const LS = K('sketchList');
const loadIds = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch { return []; } };
const saveIds = (ids) => { try { localStorage.setItem(LS, JSON.stringify(ids)); } catch { /* */ } };

export async function renderSketchHome(el) {
  document.body.classList.add('sketch-home');

  el.innerHTML = `
    <div class="sk-top">
      <span class="sk-avatar" aria-hidden="true">👤</span>
      <button class="sk-gear" data-settings aria-label="הגדרות">⚙️</button>
    </div>
    <div class="sk-logo"><img src="icons/icon-512.png" alt="Jam Brothers"></div>
    <div class="sk-panel">
      <div class="sk-search" data-search></div>
      <div class="card sk-list-card">
        <h2 data-n>🎵 הרשימה שלנו</h2>
        <div class="list" data-list></div>
      </div>
    </div>`;

  el.querySelector('[data-settings]').onclick = openSettings;

  const inp = songSearch(el.querySelector('[data-search]'), async (song) => {
    const ids = loadIds();
    if (ids.includes(song.id)) { toast(`"${song.title}" כבר ברשימה`); return; }
    ids.push(song.id); saveIds(ids);
    toast(`"${song.title}" נוסף לרשימה 🎶`);
    draw();
  }, 'מה בא לנו לנגן?');
  inp.closest('.search-row').insertAdjacentHTML('afterbegin', '<span class="sk-mag" aria-hidden="true">🔍</span>');

  async function draw() {
    const ids = loadIds();
    const songs = (await Promise.all(ids.map((id) => db.get('songs', id)))).filter(Boolean);
    el.querySelector("[data-n]").textContent = `🎵 הרשימה שלנו (${songs.length})`;
    el.querySelector('[data-list]').innerHTML = songs.map((s) => `<div class="item" data-id="${s.id}">${songArt(s)}
        <span class="grow"><span class="t" data-open>${esc(s.title)}</span><span class="s">${esc(s.artist)}</span>${stars(s.rating || 0)}</span>
        <button class="fav ${s.favorite ? 'on' : ''}" data-fav aria-label="מועדף">❤️</button>
        <button class="x" data-rm aria-label="הסר">✕</button></div>`).reverse().join('')
      || '<p class="muted small" style="margin:0">חפשו שיר למעלה והוסיפו אותו לרשימה. כל שיר שתוסיפו יופיע כאן.</p>';
  }
  await draw();

  el.querySelector('[data-list]').onclick = async (e) => {
    const row = e.target.closest('[data-id]'); if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest('[data-rm]')) { saveIds(loadIds().filter((x) => x !== id)); draw(); return; }
    const fav = e.target.closest('[data-fav]');
    if (fav) { fav.classList.toggle('on', await toggleFavorite(id)); return; }
    const st = e.target.closest('[data-star]');
    if (st) { const s = await db.get('songs', id); s.rating = s.rating === +st.dataset.star ? 0 : +st.dataset.star; await db.put('songs', s); draw(); return; }
    if (e.target.closest('[data-open]')) openSong(id);
  };

  return () => document.body.classList.remove('sketch-home');
}

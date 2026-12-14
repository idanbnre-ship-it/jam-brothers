// Hanukkah banner on the jam start screen: a ready playlist to save or to jam right away.
// Shows only during Hanukkah (or with ?hanukkah=1 for a preview), and can be closed.
import * as db from './db.js';
import { ensureSong } from './store.js';
import { esc } from './ui.js';

const DAYS = [['2026-12-04', '2026-12-13'], ['2027-12-24', '2028-01-02']];
const NAME = 'פלייליסט חנוכה 🕎';
export const SONGS = [
  { title: 'מעוז צור', artist: 'מסורתי' },
  { title: 'באנו חושך לגרש', artist: 'שירי חנוכה' },
  { title: 'סביבון סוב סוב סוב', artist: 'שירי חנוכה' },
  { title: 'הנרות הללו', artist: 'מסורתי' },
  { title: 'מי ימלל', artist: 'שירי חנוכה' },
  { title: 'חנוכה חג יפה', artist: 'שירי חנוכה' },
  { title: 'ימי החנוכה', artist: 'שירי חנוכה' },
  { title: 'Light One Candle', artist: 'Peter, Paul and Mary' },
];
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const key = () => 'hanukkahOff-' + today().slice(0, 4);

export async function hanukkahOn() {
  if (/[?&]hanukkah=1/.test(location.href)) return true;
  const t = today();
  if (!DAYS.some(([a, b]) => t >= a && t < b)) return false;
  return !(await db.kvGet(key(), false));
}
export const hideHanukkah = () => db.kvSet(key(), true);

/** the playlist if it was already saved */
export const savedPlaylist = async () => (await db.getAll('playlists')).find((p) => p.hanukkah);

/** make sure the songs are in the library; returns their ids in order */
export async function hanukkahSongIds() {
  const ids = [];
  for (const s of SONGS) ids.push((await ensureSong(s)).id);
  return ids;
}

export async function saveHanukkahPlaylist() {
  const ex = await savedPlaylist();
  if (ex) return ex;
  return db.put('playlists', { id: db.uid(), name: NAME, songIds: await hanukkahSongIds(), forNext: false, hanukkah: true, createdAt: new Date().toISOString() });
}

// candles fill from the right, one more each night; the shamash in the middle is always lit
const candles = (lit) => Array.from({ length: 9 }, (_, i) => {
  const shamash = i === 4, on = shamash || (i < 4 ? i : i - 1) < lit;
  return `<i class="hk-c${shamash ? ' sh' : ''}${on ? ' on' : ''}" style="--d:${(i * 0.37) % 1.3}s"></i>`;
}).join('');

/** night of Hanukkah today (1–8); 8 outside the dates */
const night = () => { const t = today(), r = DAYS.find(([a, b]) => t >= a && t < b); if (!r) return 8; return Math.min(8, Math.max(1, Math.round((new Date(t) - new Date(r[0])) / 864e5) + 1)); };

export async function hanukkahBanner() {
  if (!(await hanukkahOn())) return '';
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const pl = await savedPlaylist();
  return `<section class="hk" aria-label="חנוכה שמח">
    <button class="hk-x" data-hk-x aria-label="סגור">✕</button>
    <div class="hk-meno" aria-hidden="true">${candles(night())}<b class="hk-base"></b></div>
    <h2 class="hk-t">חנוכה שמח, ${esc(names.me)}!</h2>
    <p class="hk-s">פלייליסט חנוכה במיוחד בשבילך · ${SONGS.length} שירים</p>
    <p class="hk-songs">${SONGS.slice(0, 3).map((s) => esc(s.title)).join(' · ')} ועוד</p>
    <div class="hk-acts">
      <button class="btn primary hk-go" data-hk-jam>🕎 ג׳אם חנוכה עכשיו</button>
      ${pl ? `<a class="btn hk-add done" href="#/songs?tab=pl">✓ בפלייליסטים</a>` : `<button class="btn hk-add" data-hk-add>➕ לפלייליסטים שלי</button>`}
    </div>
  </section>`;
}

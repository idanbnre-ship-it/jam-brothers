// 📸 מדיה (under עוד): every photo, video and recording from the jams, in one grid by month, with a filter.
// A tile opens the full-screen viewer (media.js). Recordings are always listed in the app's recording player.
import { esc, fmtDate } from '../ui.js';
import { loadAllMedia, jamLabels, tile, wireTiles, openViewer } from '../media.js';
import { recRow, mountRecs, fmtSize } from '../recplayer.js';
import { getY, setY } from '../scroller.js';

const FILTERS = [['all', 'הכל'], ['image', '📷 תמונות'], ['video', '🎥 וידאו'], ['audio', '🎙️ הקלטות'], ['other', '📂 אחר']];
// "אחר": files that belong to no jam (their jam was deleted and the files were kept)
// "הכל" is split by kind: [type, title, how many show before "עוד"]
const SECTIONS = [['image', '📷 תמונות', 8], ['video', '🎥 וידאו', 8], ['audio', '🎙️ הקלטות', 3]];
const monthOf = (m) => (m.createdAt || '').slice(0, 7);
const monthLabel = (ym) => { const [y, mo] = ym.split('-').map(Number); if (!y) return 'בלי תאריך'; const t = new Date(y, mo - 1, 1); return t.toLocaleDateString('he-IL', { month: 'long', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };

export async function renderMedia(el, _p, query) {
  let filter = FILTERS.some(([k]) => k === query.get('f')) ? query.get('f') : 'all';
  const sid = query.get('s') || '';
  const load = () => loadAllMedia(sid ? (m) => m.sessionId === sid : undefined);
  let all = await load();
  const labels = await jamLabels();
  let urls = [], unRecs = () => {};
  const open = new Set(); // sections of "הכל" opened with "עוד"

  const draw = () => {
    unRecs(); unRecs = () => {};
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
    const isOther = (m) => !m.inDraft && !labels.has(m.sessionId);
    const list = filter === 'all' ? all : filter === 'other' ? all.filter(isOther) : all.filter((m) => m.type === filter);
    let groups = [];
    if (filter === 'all') {
      // "הכל": one section per kind, each showing its newest few, with "עוד" to open the rest in place
      groups = SECTIONS.map(([type, title, cap]) => ({ k: type, title, cap, items: list.filter((m) => m.type === type) })).filter((g) => g.items.length);
    } else for (const m of list) { const k = monthOf(m); let g = groups.find((x) => x.k === k); if (!g) groups.push(g = { k, items: [] }); g.items.push(m); }
    // recordings always show in the app's recording player (as in a song's recordings), photos and videos in the grid
    groups.forEach((g) => {
      const shown = g.cap && !open.has(g.k) ? g.items.slice(0, g.cap) : g.items;
      g.aud = shown.filter((m) => m.type === 'audio'); g.vis = shown.filter((m) => m.type !== 'audio');
      g.more = g.cap && g.items.length > g.cap ? g.items.length - g.cap : 0;
    });
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };
    const n = (t) => (t === 'other' ? all.filter(isOther) : all.filter((m) => m.type === t)).length;
    el.innerHTML = `${sid ? `<div class="mg-jam"><b>📎 תיעוד · ${esc(labels.get(sid) || 'ג׳אם')}</b><a href="#/media">לכל המדיה ←</a></div>` : ''}<div class="media-chips">${FILTERS.filter(([k]) => k !== 'other' || n(k) || filter === 'other').map(([k, l]) => `<button class="fchip${k === filter ? ' on' : ''}" data-f="${k}">${l}${k !== 'all' && n(k) ? ` <small>${n(k)}</small>` : ''}</button>`).join('')}</div>
      ${!all.length ? '<div class="card empty"><span class="big">📸</span>עוד אין כאן תמונות, סרטונים או הקלטות.<br>בזמן ג׳אם מוסיפים אותם בסקשן "📎 תיעוד".</div>'
      : !list.length ? '<div class="card empty"><span class="big">🔍</span>אין כאן פריטים מהסוג הזה</div>'
      : groups.map((g) => `<section class="mg"><div class="mg-h"><b>${esc(g.title || monthLabel(g.k))}</b><small>${g.items.length}${g.title ? '' : ' פריטים'}</small>${g.more ? `<button class="top-all mg-more" data-mx="${g.k}" aria-expanded="${open.has(g.k)}">${open.has(g.k) ? 'פחות ▴' : `עוד ${g.more} ▾`}</button>` : ''}</div>
        ${g.vis.length ? `<div class="mgrid">${g.vis.map((m) => tile(m, url(m), `data-mi="${list.indexOf(m)}" aria-label="פתיחה"`)).join('')}</div>` : ''}
        ${g.aud.length ? `<div class="mg-recs" data-recs="${g.k}">${g.aud.map((m, i) => recRow(m, i, { url: url(m), sub: `${labels.get(m.sessionId) || (isOther(m) ? `אחר${m.fromJam ? ' · היה ב: ' + m.fromJam : ''}` : fmtDate(m.createdAt.slice(0, 10), false))} · ${fmtSize(m.size || m.blob.size)}` })).join('')}</div>` : ''}</section>`).join('')}`;
    wireTiles(el);
    {
      const uns = groups.filter((g) => g.aud.length).map((g) => mountRecs(el.querySelector(`[data-recs="${g.k}"]`), { recs: () => g.aud, changed: reload }));
      unRecs = () => uns.forEach((u) => u());
    }
    el._list = list;
  };
  const reload = async () => { const y = getY(); all = await load(); draw(); setY(y); };

  el.onclick = (e) => {
    const mx = e.target.closest('[data-mx]');
    if (mx) { const k = mx.dataset.mx; open.has(k) ? open.delete(k) : open.add(k); const y = getY(); draw(); setY(y); return; }
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; const qs = new URLSearchParams(); if (sid) qs.set('s', sid); if (filter !== 'all') qs.set('f', filter); history.replaceState(null, '', `#/media${qs.toString() ? '?' + qs : ''}`); draw(); return; }
    const t = e.target.closest('[data-mi]');
    if (t) openViewer([...el._list], +t.dataset.mi, { labels, changed: reload });
  };
  draw();
  return () => { unRecs(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}

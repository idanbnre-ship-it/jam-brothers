// 📸 מדיה (under עוד): every photo, video and recording from the jams, in one grid by month, with a filter.
// A tile opens the full-screen viewer (media.js). The "הקלטות" filter lists them in the app's recording player.
import { esc, fmtDate } from '../ui.js';
import { loadAllMedia, jamLabels, tile, wireTiles, openViewer } from '../media.js';
import { recRow, mountRecs } from '../recplayer.js';
import { getY, setY } from '../scroller.js';

const FILTERS = [['all', 'הכל'], ['image', '📷 תמונות'], ['video', '🎥 וידאו'], ['audio', '🎙️ הקלטות'], ['other', '📂 אחר']];
// "אחר": files that belong to no jam (their jam was deleted and the files were kept)
const monthOf = (m) => (m.createdAt || '').slice(0, 7);
const monthLabel = (ym) => { const [y, mo] = ym.split('-').map(Number); if (!y) return 'בלי תאריך'; const t = new Date(y, mo - 1, 1); return t.toLocaleDateString('he-IL', { month: 'long', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };

export async function renderMedia(el, _p, query) {
  let filter = FILTERS.some(([k]) => k === query.get('f')) ? query.get('f') : 'all';
  const sid = query.get('s') || '';
  const load = () => loadAllMedia(sid ? (m) => m.sessionId === sid : undefined);
  let all = await load();
  const labels = await jamLabels();
  let urls = [], unRecs = () => {};

  const draw = () => {
    unRecs(); unRecs = () => {};
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
    const isOther = (m) => !m.inDraft && !labels.has(m.sessionId);
    const list = filter === 'all' ? all : filter === 'other' ? all.filter(isOther) : all.filter((m) => m.type === filter);
    const groups = [];
    for (const m of list) { const k = monthOf(m); let g = groups.find((x) => x.k === k); if (!g) groups.push(g = { k, items: [] }); g.items.push(m); }
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };
    const n = (t) => (t === 'other' ? all.filter(isOther) : all.filter((m) => m.type === t)).length;
    el.innerHTML = `${sid ? `<div class="mg-jam"><b>📎 תיעוד · ${esc(labels.get(sid) || 'ג׳אם')}</b><a href="#/media">לכל המדיה ←</a></div>` : ''}<div class="media-chips">${FILTERS.filter(([k]) => k !== 'other' || n(k) || filter === 'other').map(([k, l]) => `<button class="fchip${k === filter ? ' on' : ''}" data-f="${k}">${l}${k !== 'all' && n(k) ? ` <small>${n(k)}</small>` : ''}</button>`).join('')}</div>
      ${!all.length ? '<div class="card empty"><span class="big">📸</span>עוד אין כאן תמונות, סרטונים או הקלטות.<br>בזמן ג׳אם מוסיפים אותם בסקשן "📎 תיעוד".</div>'
      : !list.length ? '<div class="card empty"><span class="big">🔍</span>אין כאן פריטים מהסוג הזה</div>'
      : groups.map((g) => `<section class="mg"><div class="mg-h"><b>${esc(monthLabel(g.k))}</b><small>${g.items.length} פריטים</small></div>
        ${filter === 'audio'
          ? `<div data-recs="${g.k}">${g.items.map((m, i) => recRow(m, i, { url: url(m), sub: `${esc(labels.get(m.sessionId) || (isOther(m) ? `אחר${m.fromJam ? ' · היה ב: ' + m.fromJam : ''}` : fmtDate(m.createdAt.slice(0, 10), false)))}` })).join('')}</div>`
          : `<div class="mgrid">${g.items.map((m) => tile(m, url(m), `data-mi="${list.indexOf(m)}" aria-label="פתיחה"`)).join('')}</div>`}</section>`).join('')}`;
    wireTiles(el);
    if (filter === 'audio') {
      const uns = groups.map((g) => mountRecs(el.querySelector(`[data-recs="${g.k}"]`), { recs: () => g.items, changed: reload }));
      unRecs = () => uns.forEach((u) => u());
    }
    el._list = list;
  };
  const reload = async () => { const y = getY(); all = await load(); draw(); setY(y); };

  el.onclick = (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; const qs = new URLSearchParams(); if (sid) qs.set('s', sid); if (filter !== 'all') qs.set('f', filter); history.replaceState(null, '', `#/media${qs.toString() ? '?' + qs : ''}`); draw(); return; }
    const t = e.target.closest('[data-mi]');
    if (t) openViewer([...el._list], +t.dataset.mi, { labels, changed: reload });
  };
  draw();
  return () => { unRecs(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}

import { ChordListener } from '../chords.js';
import * as db from '../db.js';
import { mashupPool, ensureSong, songKey } from '../store.js';
import { chordName, progName, detectLoop, findMatches, parseProgression, romanize, keyFromChords, keyName, nameProgression, NOTES } from '../music.js';
import { guessLoop } from '../sheet.js';
import { esc, songArt, toast, songSearch, confirmDialog } from '../ui.js';
import { openSong } from './song.js';

const HIST_KEY = 'mashupHistory';
const HIST_MAX = 100;
const SRC_ICON = { mic: '🎙️', manual: '⌨️', song: '🎵' };

const loadHistory = () => db.kvGet(HIST_KEY, []);
const saveHistory = (h) => db.kvSet(HIST_KEY, h.slice(0, HIST_MAX));
const rotKey = (loop) => loop.map((_, r) => progName(loop.slice(r).concat(loop.slice(0, r)))).sort()[0];

/** The chord loop we know for a song: its saved loop, or one guessed from its lyrics sheet. */
function songLoop(song) {
  const sec = song.sections?.find((s) => parseProgression(s.chords).length >= 2);
  if (sec) return parseProgression(sec.chords);
  if (song.sheet) { const g = guessLoop(song.sheet); if (g) return parseProgression(g); }
  return null;
}

function whenLabel(iso) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? `היום ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
}

export async function renderMashup(el, _p, query = new URLSearchParams()) {
  const pool = await mashupPool();
  let listener = null, lastLoopKey = '', lastMicLoop = null;
  let current = null;       // the song we said we're playing
  let micEntryId = null;    // one history entry per listening run
  let openHist = null;

  el.innerHTML = `
  <div class="card"><h2>🎵 מה מנגנים עכשיו?</h2>
    <p class="muted small" style="margin-top:0">חפשו, הקלידו או אמרו בקול 🎤 את שם השיר – ואקבל ממנו את התבנית. אפשר גם לשלב עם האזנה: האפליקציה תלמד את האקורדים של השיר.</p>
    <div data-songsearch></div>
    <div data-nowsong></div>
  </div>
  <div class="card center">
    <p class="muted small" style="margin-top:0">או שימו את הטלפון ליד הגיטרה ותנו לאסף לנגן כמה סבבים – האפליקציה תזהה את האקורדים ותציע שירים באותה תבנית.</p>
    <button class="listen-btn" data-listen>🎙️<br>התחל להאזין</button>
    <div class="level"><div data-level></div></div>
    <div class="now-chord" data-now>–</div>
    <div class="muted small" data-live>&nbsp;</div>
    <div class="chroma" data-chroma>${NOTES.map(() => '<div></div>').join('')}</div>
    <div class="chroma-labels">${NOTES.map((n) => `<span>${n}</span>`).join('')}</div>
  </div>
  <div class="card"><h2>🔁 התבנית<span class="spacer"></span><button class="btn ghost small" data-reset>איפוס</button></h2>
    <div class="chips" data-history><span class="muted small">עוד לא זוהו אקורדים</span></div>
    <div data-loop style="margin-top:10px"></div>
  </div>
  <div class="card"><h2>⌨️ או הקלידו אקורדים</h2>
    <div class="row nowrap"><input class="input chords-ltr grow" data-manual placeholder="Am F C G" style="direction:ltr;text-align:left"><button class="btn primary" data-go>מצא</button></div>
  </div>
  <div class="card"><h2>✨ הצעות למאשאפ</h2><div data-results class="list"><p class="muted small">ההצעות יופיעו כאן. ככל שתוסיפו אקורדים לשירים שלכם (גם בעברית!) – יהיו יותר התאמות.</p></div></div>
  <div class="card"><h2>🕘 היסטוריה<span class="spacer"></span><button class="btn ghost small" data-clearhist>ניקוי</button></h2><div data-hist></div></div>`;

  const $ = (s) => el.querySelector(s);
  const chromaBars = [...$('[data-chroma]').children];

  // ---------- results ----------
  function computeMatches(loop) {
    const skip = current ? songKey(current.title, current.artist) : null;
    return findMatches(loop, pool).filter((m) => songKey(m.song.title, m.song.artist) !== skip).slice(0, 12);
  }

  function showResults(loop, sourceLabel, matches = computeMatches(loop)) {
    const key = keyFromChords(loop);
    const named = nameProgression(loop);
    $('[data-loop]').innerHTML = `<div class="muted small">${sourceLabel}</div>
      <div class="chips" style="margin:6px 0">${loop.map((c) => `<span class="chip hl">${chordName(c)}</span>`).join('')}</div>
      <div class="small">סולם משוער: <b>${keyName(key)}</b> · <span class="chords-ltr">${romanize(loop, key).join(' – ')}</span></div>
      ${named ? `<div class="small" style="margin-top:4px">🏷️ <b>${esc(named.name)}</b> – ${esc(named.desc)}</div>` : ''}`;
    $('[data-results]').innerHTML = matches.length ? matches.map((m, i) => `<div class="item" data-m="${i}">${songArt(m.song)}
      <span class="grow"><span class="t">${esc(m.song.title)}</span><span class="s">${esc(m.song.artist)}${m.section?.name ? ' · ' + esc(m.section.name) : ''}</span>
      <span class="small chords-ltr" style="display:block;margin-top:2px">${progName(m.inKey)}</span></span>
      <span class="match-score">${Math.round(m.score * 100)}%</span></div>`).join('')
      : '<p class="muted small">לא נמצאה התאמה בספרייה. הוסיפו אקורדים לשירים שלכם כדי להרחיב את מאגר המאשאפ.</p>';
    $('[data-results]').onclick = async (e) => {
      const it = e.target.closest('[data-m]');
      if (!it) return;
      openSong((await ensureSong(matches[+it.dataset.m].song)).id);
    };
    return { key, named, matches };
  }

  // ---------- history ----------
  async function record(entry, upsertId) {
    const h = await loadHistory();
    const i = upsertId ? h.findIndex((x) => x.id === upsertId) : -1;
    if (i >= 0) h[i] = { ...h[i], ...entry, id: upsertId };
    else {
      const top = h[0];
      // don't duplicate the exact same search twice in a row
      if (top && top.chords === entry.chords && top.songTitle === entry.songTitle && top.source === entry.source) h[0] = { ...top, at: entry.at, matches: entry.matches };
      else h.unshift({ id: upsertId || db.uid(), ...entry });
    }
    await saveHistory(h);
    drawHistory();
  }

  function entryFrom(loop, source, res) {
    return {
      at: new Date().toISOString(), source,
      songId: current?.id || null, songTitle: current?.title || '', songArtist: current?.artist || '',
      chords: progName(loop), key: keyName(res.key), named: res.named?.name || '',
      matches: res.matches.map((m) => ({ title: m.song.title, artist: m.song.artist, score: Math.round(m.score * 100), inKey: progName(m.inKey) })),
    };
  }

  async function drawHistory() {
    const h = await loadHistory();
    $('[data-hist]').innerHTML = h.length ? h.slice(0, 30).map((x) => `<div class="hist-item" data-h="${x.id}">
      <div class="hist-head"><span>${SRC_ICON[x.source] || '🔎'}</span>
        <b class="grow" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.songTitle ? esc(x.songTitle) + (x.songArtist ? ` <span class="muted small">· ${esc(x.songArtist)}</span>` : '') : '<span class="muted">ללא שם שיר</span>'}</b>
        <span class="when">${whenLabel(x.at)}</span></div>
      <div class="chips" style="margin-top:6px">${parseProgression(x.chords).map((c) => `<span class="chip">${chordName(c)}</span>`).join('')}${x.named ? `<span class="badge" style="align-self:center">${esc(x.named)}</span>` : ''}</div>
      <div class="hist-recs">${x.matches.length ? `✨ ${x.matches.slice(0, 3).map((m) => esc(m.title)).join(' · ')}${x.matches.length > 3 ? ` <b>+${x.matches.length - 3}</b>` : ''}` : 'לא נמצאו התאמות'}</div>
      ${openHist === x.id ? `<div class="hist-detail">
        <div class="list">${x.matches.map((m, i) => `<div class="item" data-hm="${i}"><span class="grow"><span class="t">${esc(m.title)}</span><span class="s">${esc(m.artist)} · <span class="chords-ltr">${esc(m.inKey)}</span></span></span><span class="match-score">${m.score}%</span></div>`).join('')}</div>
        <div class="row" style="margin-top:8px"><button class="btn" data-rerun>🔁 חפש שוב</button><button class="btn danger" data-delh>🗑️ מחיקה</button></div>
      </div>` : ''}
    </div>`).join('') : '<p class="muted small" style="margin:0">כל חיפוש – מהמיקרופון, מאקורדים או משם שיר – יישמר כאן יחד עם השירים שהומלצו.</p>';
  }

  $('[data-hist]').onclick = async (e) => {
    const item = e.target.closest('[data-h]');
    if (!item) return;
    const id = item.dataset.h;
    const h = await loadHistory();
    const x = h.find((y) => y.id === id);
    if (e.target.closest('[data-delh]')) { await saveHistory(h.filter((y) => y.id !== id)); openHist = null; return drawHistory(); }
    if (e.target.closest('[data-rerun]')) {
      const loop = parseProgression(x.chords);
      const res = showResults(loop, `מההיסטוריה${x.songTitle ? ' · ' + esc(x.songTitle) : ''}:`);
      await record({ ...entryFrom(loop, x.source, res), songId: x.songId, songTitle: x.songTitle, songArtist: x.songArtist }, id);
      $('[data-loop]').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const hm = e.target.closest('[data-hm]');
    if (hm) { const m = x.matches[+hm.dataset.hm]; openSong((await ensureSong({ ...(pool.find((s) => songKey(s.title, s.artist) === songKey(m.title, m.artist)) || {}), title: m.title, artist: m.artist })).id); return; }
    openHist = openHist === id ? null : id;
    drawHistory();
  };
  $('[data-clearhist]').onclick = async () => { if (await confirmDialog('לנקות את כל היסטוריית המאשאפ?', 'כן, לנקות')) { await saveHistory([]); drawHistory(); } };

  // ---------- "what are we playing?" ----------
  function drawNowSong() {
    if (!current) { $('[data-nowsong]').innerHTML = ''; return; }
    const loop = songLoop(current);
    const canLearn = !loop && lastMicLoop;
    $('[data-nowsong]').innerHTML = `<div class="now-song">${songArt(current)}
      <span class="grow" style="min-width:0"><span class="t" style="display:block;font-weight:700">${esc(current.title)}</span>
      <span class="s small muted">${loop ? `🎸 <span class="chords-ltr">${progName(loop)}</span>` : 'עוד אין אקורדים לשיר הזה'}</span></span>
      <button class="x" data-clearsong aria-label="נקה">✕</button></div>
      ${!loop ? `<div class="row" style="margin-top:8px">
        ${canLearn ? `<button class="btn primary" data-learn>💾 שמור את הלופ ששמענו (<span class="chords-ltr">${progName(lastMicLoop)}</span>)</button>` : '<span class="muted small">הפעילו האזנה – והאפליקציה תלמד את הלופ של השיר. או:</span>'}
        <button class="btn" data-opensong>📜 הוספת אקורדים</button></div>` : ''}`;
  }

  async function selectSong(song) {
    current = await db.get('songs', song.id) || song;
    micEntryId = listener ? db.uid() : null; // a new song = a new history entry for the running mic
    const loop = songLoop(current);
    drawNowSong();
    if (loop) {
      const res = showResults(loop, `הלופ של "${esc(current.title)}":`);
      await record(entryFrom(loop, 'song', res));
    } else {
      toast(listener ? 'מאזין… נגנו את השיר והלופ יזוהה' : 'אין עדיין אקורדים לשיר – הפעילו האזנה או הוסיפו אקורדים');
    }
  }
  songSearch($('[data-songsearch]'), selectSong, 'שם השיר שמנגנים…');
  if (query.get('song')) { const s = await db.get('songs', query.get('song')); if (s) selectSong(s); }

  $('[data-nowsong]').onclick = async (e) => {
    if (e.target.closest('[data-clearsong]')) { current = null; micEntryId = listener ? db.uid() : null; drawNowSong(); return; }
    if (e.target.closest('[data-opensong]')) { openSong(current.id); return; }
    if (e.target.closest('[data-learn]')) {
      const s = await db.get('songs', current.id);
      s.sections = [{ name: 'מהמיקרופון', chords: progName(lastMicLoop) }];
      await db.put('songs', s);
      current = s;
      pool.unshift(s);
      toast(`הלופ נשמר ל"${s.title}" – הוא נכנס עכשיו למאגר המאשאפ 🎸`);
      drawNowSong();
    }
  };

  // ---------- microphone ----------
  function onUpdate(u) {
    $('[data-level]').style.width = `${u.level * 100}%`;
    u.chroma.forEach((v, i) => { chromaBars[i].style.height = `${Math.max(3, v * 100)}%`; });
    $('[data-now]').textContent = u.current ? chordName(u.current) : '–';
    $('[data-live]').textContent = u.silent ? 'שקט… נגנו משהו 🎸' : u.live ? `שומע: ${chordName(u.live)} (${Math.min(100, Math.round(u.live.score * 100))}%)` : '';
    if (u.history.length) {
      $('[data-history]').innerHTML = u.history.slice(-12).map((c, i, a) => `<span class="chip ${i === a.length - 1 ? 'hl' : ''}">${chordName(c)}</span>`).join('');
    }
    const loop = detectLoop(u.history);
    if (loop && loop.length >= 2) {
      const k = rotKey(loop);
      if (k !== lastLoopKey) {
        lastLoopKey = k;
        lastMicLoop = loop;
        const res = showResults(loop, `לופ מהמיקרופון${current ? ` · ${esc(current.title)}` : ''}:`);
        if (!micEntryId) micEntryId = db.uid();
        record(entryFrom(loop, 'mic', res), micEntryId);
        if (current && !songLoop(current)) drawNowSong();
      }
    }
  }

  $('[data-listen]').onclick = async (e) => {
    const b = e.currentTarget;
    if (listener) {
      listener.stop(); listener = null; micEntryId = null;
      $('[data-level]').style.width = '0%';
      $('[data-live]').innerHTML = '&nbsp;';
      chromaBars.forEach((bar) => { bar.style.height = '3%'; });
      b.classList.remove('on'); b.innerHTML = '🎙️<br>התחל להאזין';
      return;
    }
    try {
      listener = new ChordListener(onUpdate);
      await listener.start();
      micEntryId = null; lastLoopKey = '';
      b.classList.add('on'); b.innerHTML = '⏹️<br>מאזין…';
    } catch (err) {
      listener = null;
      toast('צריך אישור גישה למיקרופון');
      console.error(err);
    }
  };
  $('[data-reset]').onclick = () => { listener?.reset(); lastLoopKey = ''; lastMicLoop = null; micEntryId = listener ? db.uid() : null; $('[data-history]').innerHTML = '<span class="muted small">עוד לא זוהו אקורדים</span>'; $('[data-loop]').innerHTML = ''; drawNowSong(); };

  const runManual = async () => {
    const seq = parseProgression($('[data-manual]').value);
    if (seq.length < 2) { toast('הקלידו לפחות 2 אקורדים, למשל Am F C G'); return; }
    const res = showResults(seq, 'האקורדים שהקלדתם:');
    await record(entryFrom(seq, 'manual', res));
  };
  $('[data-go]').onclick = runManual;
  $('[data-manual]').onkeydown = (e) => { if (e.key === 'Enter') runManual(); };

  drawHistory();
  return () => listener?.stop();
}

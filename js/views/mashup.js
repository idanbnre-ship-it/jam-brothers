import { ChordListener } from '../chords.js';
import * as db from '../db.js';
import { mashupPool, ensureSong, songKey } from '../store.js';
import { chordName, progName, detectLoop, findMatches, parseProgression, romanize, keyFromChords, keyName, nameProgression, NOTES } from '../music.js';
import { guessLoop } from '../sheet.js';
import { esc, songArt, toast, songSearch, confirmDialog, hydrateArt } from '../ui.js';
import { openSong } from './song.js';
import { addToCurrentJam } from '../jamdraft.js';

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
  if (!song.noGuess && (song.chords || song.sheet)) { const g = guessLoop(song.chords || song.sheet); if (g) return parseProgression(g); }
  return null;
}

/** every loop we know for a song (verse, chorus…): its saved ones, or one guessed from its chords */
function songLoops(song) {
  const secs = (song.sections || []).filter((x) => parseProgression(x.chords).length >= 2).map((x) => ({ name: x.name || 'לופ', loop: parseProgression(x.chords) }));
  if (secs.length) return secs;
  const l = songLoop(song);
  return l ? [{ name: 'מהשיר', loop: l }] : [];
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
  let loopIdx = 0;          // which of its patterns (verse, chorus…) is shown
  let micEntryId = null;    // one history entry per listening run
  let openHist = null;

  const EXAMPLES = ['Am F C G', 'C G Am F', 'G D Em C', 'Dm G C'];
  const ghostRows = [72, 55, 64].map((w, i) => `<div class="mx-grow" style="--i:${i}"><i class="mx-gart"></i><span><i style="width:${w}%"></i><i style="width:${w - 22}%"></i></span><i class="mx-gsc"></i></div>`).join('');
  el.innerHTML = `
  <div class="card hero hero-big mx-hero" data-mxhero><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span>
    <div class="hb-top"><span class="hb-kicker">🎧 מאשאפ חי</span><span class="hb-streak mx-state" data-mxstate>מוכן להאזין</span></div>
    <b class="hb-title">מה מנגנים עכשיו?</b>
    <small>שימו את הטלפון ליד הגיטרה ונגנו כמה סבבים. נזהה את האקורדים ונציע שירים באותה תבנית.</small>
    <div class="mx-stage">
      <div class="chroma mx-chroma" data-chroma aria-hidden="true">${NOTES.map((_, i) => { const t = Math.abs(i - 5.5) / 5.5; return `<div style="--h:${Math.round(70 - 50 * t * t)}%;animation-duration:${(0.9 + ((i * 37) % 11) / 14).toFixed(2)}s;animation-delay:-${((i * 53) % 12) / 10}s"></div>`; }).join('')}</div>
      <button class="mx-listen" data-listen aria-pressed="false"><span class="mx-ring"></span><span class="mx-ic" data-lic>🎙️</span></button>
    </div>
    <div class="mx-ltxt" data-ltxt>התחל להאזין</div>
    <div class="mx-live">
      <div class="now-chord mx-chord" data-now>–</div>
      <div class="level mx-level"><div data-level></div></div>
      <div class="mx-heard" data-live>&nbsp;</div>
    </div>
  </div>
  <div class="card mx-alt">
    <div class="mx-alt-t">או בלי מיקרופון</div>
    <div class="seg mx-seg" data-mxseg><button class="on" data-mode="song">🎵 לפי שיר</button><button data-mode="chords">🎸 לפי אקורדים</button></div>
    <div data-pane="song">
      <div data-songsearch></div>
      <div data-nowsong></div>
    </div>
    <div data-pane="chords" hidden>
      <div class="row nowrap"><input class="input chords-ltr grow" data-manual placeholder="Am F C G" style="direction:ltr;text-align:left" aria-label="אקורדים"><button class="btn primary" data-go>מצא</button></div>
      <div class="jam-quick mx-ex">${EXAMPLES.map((x) => `<button class="jq chords-ltr" data-ex="${x}">${x}</button>`).join('')}</div>
    </div>
  </div>
  <div class="card mx-pat" data-pat hidden><h2>🔁 התבנית<span class="spacer"></span><button class="btn ghost small" data-reset>איפוס</button></h2>
    <div class="chips" data-history><span class="muted small">עוד לא זוהו אקורדים</span></div>
    <div data-loop style="margin-top:10px"></div>
  </div>
  <div class="card"><h2>✨ הצעות למאשאפ<span class="spacer"></span><span class="badge mx-count" data-mxcount hidden></span></h2>
    <div data-results class="list"><div class="mx-empty">${ghostRows}<p>נגנו, בחרו שיר או הקלידו אקורדים, וההצעות יופיעו כאן.<br><span>ככל שיש יותר אקורדים בשירים שלכם, יש יותר התאמות.</span></p></div></div></div>
  <div class="card"><h2>🕘 היסטוריה<span class="spacer"></span><button class="btn ghost small" data-clearhist hidden>ניקוי</button></h2><div data-hist></div></div>`;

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
    $('[data-pat]').hidden = false;
    $('[data-loop]').innerHTML = `<div class="muted small">${sourceLabel}</div>
      <div class="chips" style="margin:6px 0">${loop.map((c) => `<span class="chip hl">${chordName(c)}</span>`).join('')}</div>
      <div class="small">סולם משוער: <b>${keyName(key)}</b> · <span class="chords-ltr">${romanize(loop, key).join(' – ')}</span></div>
      ${named ? `<div class="small" style="margin-top:4px">🏷️ <b>${esc(named.name)}</b> – ${esc(named.desc)}</div>` : ''}`;
    const cnt = $('[data-mxcount]');
    cnt.hidden = !matches.length; cnt.textContent = matches.length;
    $('[data-results]').innerHTML = matches.length ? matches.map((m, i) => { const sc = Math.round(m.score * 100);
      return `<div class="item mx-item" data-m="${i}" style="--i:${Math.min(i, 10)}">${songArt(m.song)}
      <span class="grow"><span class="t">${esc(m.song.title)}</span><span class="s">${esc(m.song.artist)}${m.section?.name ? ' · ' + esc(m.section.name) : ''}</span>
      <span class="mx-prog chords-ltr">${progName(m.inKey)}</span></span>
      <span class="match-score mx-score ${sc >= 90 ? 'hi' : sc >= 70 ? 'mid' : ''}" style="--p:${sc}"><b>${sc}%</b></span>
      <button class="mx-add" data-q="${i}" aria-label="הוספה לתור של הג׳אם">➕</button></div>`; }).join('')
      : `<div class="mx-empty none"><p>לא מצאנו שיר עם התבנית הזאת.<br><span>הוסיפו אקורדים לעוד שירים, וכל שיר כזה נכנס למאגר המאשאפ.</span></p></div>`;
    hydrateArt([...$('[data-results]').querySelectorAll('[data-m]')], matches.map((m) => m.song));
    $('[data-results]').onclick = async (e) => {
      const q = e.target.closest('[data-q]');
      if (q) {
        const song = await ensureSong(matches[+q.dataset.q].song);
        const ok = await addToCurrentJam(song.id);
        toast(ok ? `"${song.title}" נוסף לתור של הג׳אם` : 'השיר כבר בתור');
        return;
      }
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
    $('[data-clearhist]').hidden = !h.length;
    $('[data-hist]').innerHTML = h.length ? h.slice(0, 30).map((x, i) => `<div class="hist-item mx-item" data-h="${x.id}" style="--i:${Math.min(i, 8)}">
      <div class="hist-head"><span>${SRC_ICON[x.source] || '🔎'}</span>
        <b class="grow" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.songTitle ? esc(x.songTitle) + (x.songArtist ? ` <span class="muted small">· ${esc(x.songArtist)}</span>` : '') : '<span class="muted">ללא שם שיר</span>'}</b>
        <span class="when">${whenLabel(x.at)}</span></div>
      <div class="chips" style="margin-top:6px">${parseProgression(x.chords).map((c) => `<span class="chip">${chordName(c)}</span>`).join('')}${x.named ? `<span class="badge" style="align-self:center">${esc(x.named)}</span>` : ''}</div>
      <div class="hist-recs">${x.matches.length ? `✨ ${x.matches.slice(0, 3).map((m) => esc(m.title)).join(' · ')}${x.matches.length > 3 ? ` <b>+${x.matches.length - 3}</b>` : ''}` : 'לא נמצאו התאמות'}</div>
      ${openHist === x.id ? `<div class="hist-detail">
        <div class="list">${x.matches.map((m, i) => `<div class="item" data-hm="${i}">${songArt(m)}<span class="grow"><span class="t">${esc(m.title)}</span><span class="s">${esc(m.artist)} · <span class="chords-ltr">${esc(m.inKey)}</span></span></span><span class="match-score">${m.score}%</span></div>`).join('')}</div>
        <div class="row" style="margin-top:8px"><button class="btn" data-rerun>🔁 חפש שוב</button><button class="btn danger" data-delh>🗑️ מחיקה</button></div>
      </div>` : ''}
    </div>`).join('') : '<p class="muted small mx-hempty">כל חיפוש, מהמיקרופון, מאקורדים או לפי שיר, יישמר כאן יחד עם השירים שהומלצו.</p>';
    const open = openHist && h.find((y) => y.id === openHist);
    if (open) hydrateArt([...$('[data-hist]').querySelectorAll('[data-hm]')], open.matches);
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
    const loops = songLoops(current), loop = loops[loopIdx]?.loop || songLoop(current);
    const canLearn = !loop && lastMicLoop;
    $('[data-nowsong]').innerHTML = `<div class="now-song">${songArt(current)}
      <span class="grow" style="min-width:0"><span class="t" style="display:block;font-weight:700">${esc(current.title)}</span>
      <span class="s small muted">${loop ? `🎸 <span class="chords-ltr">${progName(loop)}</span>` : 'עוד אין אקורדים לשיר הזה'}</span></span>
      <button class="x" data-clearsong aria-label="נקה">✕</button></div>
      ${loops.length > 1 ? `<div class="sm-loops" role="tablist" style="margin-top:8px">${loops.map((l, i) => `<button type="button" class="sm-loop ${i === loopIdx ? 'on' : ''}" data-loopi="${i}" role="tab" aria-selected="${i === loopIdx}"><b>${esc(l.name)}</b><span class="chords-ltr">${progName(l.loop)}</span></button>`).join('')}</div>` : ''}
      ${!loop ? `<div class="row" style="margin-top:8px">
        ${canLearn ? `<button class="btn primary" data-learn>💾 שמור את הלופ ששמענו (<span class="chords-ltr">${progName(lastMicLoop)}</span>)</button>` : '<span class="muted small">הפעילו האזנה – והאפליקציה תלמד את הלופ של השיר. או:</span>'}
        <button class="btn" data-opensong>📜 הוספת אקורדים</button></div>` : ''}`;
  }

  async function selectSong(song) {
    current = await db.get('songs', song.id) || song;
    micEntryId = listener ? db.uid() : null; // a new song = a new history entry for the running mic
    loopIdx = 0;
    const loop = songLoops(current)[0]?.loop || null;
    drawNowSong();
    if (loop) {
      const names = songLoops(current); const res = showResults(loop, names.length > 1 ? `${esc(names[0].name)} · "${esc(current.title)}":` : `הלופ של "${esc(current.title)}":`);
      await record(entryFrom(loop, 'song', res));
    } else {
      toast(listener ? 'מאזין… נגנו את השיר והלופ יזוהה' : 'אין עדיין אקורדים לשיר – הפעילו האזנה או הוסיפו אקורדים');
    }
  }
  songSearch($('[data-songsearch]'), selectSong, 'מה מנגנים עכשיו?');
  if (query.get('song')) { const s = await db.get('songs', query.get('song')); if (s) selectSong(s); }

  $('[data-nowsong]').onclick = async (e) => {
    if (e.target.closest('[data-clearsong]')) { current = null; micEntryId = listener ? db.uid() : null; drawNowSong(); return; }
    const lt = e.target.closest('[data-loopi]');
    if (lt && current) { // another pattern of the same song: its matches and percentages replace the list
      loopIdx = +lt.dataset.loopi; const l = songLoops(current)[loopIdx]; if (!l) return;
      drawNowSong();
      const res = showResults(l.loop, `${esc(l.name)} · "${esc(current.title)}":`);
      await record(entryFrom(l.loop, 'song', res));
      return;
    }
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
    const nc = u.current ? chordName(u.current) : '–', nowEl = $('[data-now]');
    if (nowEl.textContent !== nc) { nowEl.textContent = nc; nowEl.classList.remove('pop'); void nowEl.offsetWidth; nowEl.classList.add('pop'); }
    $('[data-live]').textContent = u.silent ? 'שקט… נגנו משהו 🎸' : u.live ? `שומע: ${chordName(u.live)} (${Math.min(100, Math.round(u.live.score * 100))}%)` : '';
    if (u.history.length) {
      $('[data-pat]').hidden = false;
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

  const hero = $('[data-mxhero]');
  function setListening(on) {
    hero.classList.toggle('listening', on);
    $('[data-listen]').setAttribute('aria-pressed', String(on));
    $('[data-lic]').textContent = on ? '⏹️' : '🎙️';
    $('[data-ltxt]').textContent = on ? 'מאזין… לחצו כדי לעצור' : 'התחל להאזין';
    $('[data-mxstate]').textContent = on ? 'מאזין עכשיו' : 'מוכן להאזין';
    if (!on) $('[data-now]').textContent = '–';
  }
  $('[data-listen]').onclick = async () => {
    if (listener) {
      listener.stop(); listener = null; micEntryId = null;
      $('[data-level]').style.width = '0%';
      $('[data-live]').innerHTML = '&nbsp;';
      chromaBars.forEach((bar) => { bar.style.height = '3%'; });
      setListening(false);
      return;
    }
    try {
      listener = new ChordListener(onUpdate);
      await listener.start();
      micEntryId = null; lastLoopKey = '';
      setListening(true);
    } catch (err) {
      listener = null;
      toast('צריך אישור גישה למיקרופון');
      console.error(err);
    }
  };
  $('[data-reset]').onclick = () => { listener?.reset(); lastLoopKey = ''; lastMicLoop = null; micEntryId = listener ? db.uid() : null; $('[data-history]').innerHTML = '<span class="muted small">עוד לא זוהו אקורדים</span>'; $('[data-loop]').innerHTML = ''; $('[data-pat]').hidden = !listener; drawNowSong(); };

  // song / chords switch (the sliding pill comes from motion.js)
  $('[data-mxseg]').onclick = (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    $('[data-mxseg]').querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    el.querySelectorAll('[data-pane]').forEach((pn) => { pn.hidden = pn.dataset.pane !== b.dataset.mode; });
    if (b.dataset.mode === 'chords') setTimeout(() => $('[data-manual]').focus(), 50);
  };
  el.querySelector('.mx-ex').onclick = (e) => { const x = e.target.closest('[data-ex]'); if (!x) return; $('[data-manual]').value = x.dataset.ex; runManual(); };

  const runManual = async () => {
    const seq = parseProgression($('[data-manual]').value);
    if (seq.length < 2) { toast('הקלידו לפחות 2 אקורדים, למשל Am F C G'); return; }
    const res = showResults(seq, 'האקורדים שהקלדתם:');
    $('[data-pat]').scrollIntoView({ behavior: 'smooth', block: 'start' });
    await record(entryFrom(seq, 'manual', res));
  };
  $('[data-go]').onclick = runManual;
  $('[data-manual]').onkeydown = (e) => { if (e.key === 'Enter') runManual(); };

  drawHistory();
  return () => listener?.stop();
}

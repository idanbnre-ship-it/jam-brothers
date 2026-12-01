import { ChordListener } from '../chords.js';
import { mashupPool, ensureSong } from '../store.js';
import { chordName, progName, detectLoop, findMatches, parseProgression, romanize, keyFromChords, keyName, nameProgression, NOTES } from '../music.js';
import { esc, songArt, toast } from '../ui.js';
import { openSong } from './song.js';

export async function renderMashup(el) {
  const pool = await mashupPool();
  let listener = null, lastLoopKey = '';

  el.innerHTML = `
  <div class="card center">
    <p class="muted small" style="margin-top:0">שימו את הטלפון ליד הגיטרה ותנו לאסף לנגן כמה סבבים. האפליקציה תזהה את האקורדים, תמצא את הלופ ותציע שירים שאפשר לשיר על אותה תבנית – בזמן אמת.</p>
    <button class="listen-btn" data-listen>🎙️<br>התחל להאזין</button>
    <div class="level"><div data-level></div></div>
    <div class="now-chord" data-now>–</div>
    <div class="muted small" data-live>&nbsp;</div>
    <div class="chroma" data-chroma>${NOTES.map(() => '<div></div>').join('')}</div>
    <div class="chroma-labels">${NOTES.map((n) => `<span>${n}</span>`).join('')}</div>
  </div>
  <div class="card"><h2>🔁 התבנית שזוהתה<span class="spacer"></span><button class="btn ghost small" data-reset>איפוס</button></h2>
    <div class="chips" data-history><span class="muted small">עוד לא זוהו אקורדים</span></div>
    <div data-loop style="margin-top:10px"></div>
  </div>
  <div class="card"><h2>⌨️ או הקלידו אקורדים</h2>
    <div class="row nowrap"><input class="input chords-ltr grow" data-manual placeholder="Am F C G" style="direction:ltr;text-align:left"><button class="btn primary" data-go>מצא</button></div>
  </div>
  <div class="card"><h2>✨ הצעות למאשאפ</h2><div data-results class="list"><p class="muted small">ההצעות יופיעו כאן. ככל שתוסיפו אקורדים לשירים שלכם (גם בעברית!) – יהיו יותר התאמות.</p></div></div>`;

  const $ = (s) => el.querySelector(s);
  const chromaBars = [...$('[data-chroma]').children];

  function showResults(loop, sourceLabel) {
    const matches = findMatches(loop, pool).slice(0, 12);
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
      const m = matches[+it.dataset.m];
      const song = await ensureSong(m.song);
      openSong(song.id);
    };
  }

  function onUpdate(u) {
    $('[data-level]').style.width = `${u.level * 100}%`;
    u.chroma.forEach((v, i) => { chromaBars[i].style.height = `${Math.max(3, v * 100)}%`; });
    $('[data-now]').textContent = u.current ? chordName(u.current) : '–';
    $('[data-live]').textContent = u.silent ? 'שקט… נגנו משהו 🎸' : u.live ? `שומע: ${chordName(u.live)} (${Math.round(u.live.score * 100)}%)` : '';
    if (u.history.length) {
      $('[data-history]').innerHTML = u.history.slice(-12).map((c, i, a) => `<span class="chip ${i === a.length - 1 ? 'hl' : ''}">${chordName(c)}</span>`).join('');
    }
    const loop = detectLoop(u.history);
    if (loop && loop.length >= 2) {
      const k = loop.map((_, r) => progName(loop.slice(r).concat(loop.slice(0, r)))).sort()[0]; // rotation-invariant
      if (k !== lastLoopKey) { lastLoopKey = k; showResults(loop, 'לופ מהמיקרופון:'); }
    }
  }

  $('[data-listen]').onclick = async (e) => {
    const b = e.currentTarget;
    if (listener) {
      listener.stop(); listener = null;
      b.classList.remove('on'); b.innerHTML = '🎙️<br>התחל להאזין';
      return;
    }
    try {
      listener = new ChordListener(onUpdate);
      await listener.start();
      b.classList.add('on'); b.innerHTML = '⏹️<br>מאזין…';
    } catch (err) {
      listener = null;
      toast('צריך אישור גישה למיקרופון');
      console.error(err);
    }
  };
  $('[data-reset]').onclick = () => { listener?.reset(); lastLoopKey = ''; $('[data-history]').innerHTML = '<span class="muted small">עוד לא זוהו אקורדים</span>'; $('[data-loop]').innerHTML = ''; };
  const runManual = () => {
    const seq = parseProgression($('[data-manual]').value);
    if (seq.length < 2) { toast('הקלידו לפחות 2 אקורדים, למשל Am F C G'); return; }
    showResults(seq, 'האקורדים שהקלדתם:');
  };
  $('[data-go]').onclick = runManual;
  $('[data-manual]').onkeydown = (e) => { if (e.key === 'Enter') runManual(); };

  return () => listener?.stop();
}

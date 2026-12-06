// Turn a recording (m4a / webm / wav) into an MP3, right in the phone.
// The encoder (lamejs, LGPL, js/vendor/lame.min.js) loads only the first time someone asks for an MP3.
let loading = null;
function loadLame() {
  if (window.lamejs?.Mp3Encoder) return Promise.resolve(window.lamejs);
  loading ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/lame.min.js', import.meta.url).href;
    s.onload = () => (window.lamejs?.Mp3Encoder ? ok(window.lamejs) : fail(new Error('encoder')));
    s.onerror = () => { loading = null; fail(new Error('encoder')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** blob → MP3 blob (mono, 128kbps). onProgress gets 0..1. */
export async function toMp3(blob, onProgress = () => {}) {
  const [lame, buf] = await Promise.all([loadLame(), blob.arrayBuffer()]);
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  let audio;
  try { audio = await new Promise((ok, fail) => { const p = ctx.decodeAudioData(buf, ok, fail); p?.catch?.(fail); }); }
  finally { ctx.close?.(); }
  const rate = [48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].includes(audio.sampleRate) ? audio.sampleRate : 44100;
  // mono mix, as 16-bit samples
  const n = audio.length, chs = audio.numberOfChannels, pcm = new Int16Array(n);
  const data = Array.from({ length: chs }, (_, c) => audio.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let v = 0; for (let c = 0; c < chs; c++) v += data[c][i];
    v /= chs; pcm[i] = v < 0 ? Math.max(-1, v) * 0x8000 : Math.min(1, v) * 0x7fff;
  }
  const enc = new lame.Mp3Encoder(1, rate, 128);
  const out = [], STEP = 1152;
  for (let i = 0; i < n; i += STEP) {
    const mp3 = enc.encodeBuffer(pcm.subarray(i, i + STEP));
    if (mp3.length) out.push(new Uint8Array(mp3));
    if (i % (STEP * 400) === 0) { onProgress(i / n); await new Promise((r) => setTimeout(r)); } // let the screen breathe
  }
  const end = enc.flush();
  if (end.length) out.push(new Uint8Array(end));
  onProgress(1);
  return new Blob(out, { type: 'audio/mpeg' });
}

// Keeps the screen awake while it matters: during a live jam (anywhere in the app) and while a song is open.
// Several places can ask at once (hold/release by name); the lock is re-taken when the app comes back to the front,
// because the browser drops it whenever the app goes to the background.
import { loadDraft } from './jamdraft.js';

const reasons = new Set();
let lock = null;

async function sync() {
  const want = reasons.size > 0 && document.visibilityState === 'visible';
  if (want && !lock) {
    try {
      lock = await navigator.wakeLock?.request('screen') || null;
      lock?.addEventListener?.('release', () => { lock = null; });
      if (!reasons.size) { lock?.release?.().catch(() => {}); lock = null; }
    } catch { lock = null; /* not supported, or low battery mode */ }
  } else if (!want && lock && !reasons.size) {
    const l = lock; lock = null; l.release?.().catch(() => {});
  }
}

export function holdAwake(name) { reasons.add(name); sync(); }
export function releaseAwake(name) { reasons.delete(name); sync(); }
export const isAwakeHeld = () => reasons.size > 0;

/** Live jam = screen stays on everywhere until the jam is closed. */
async function checkJam() {
  try { const d = await loadDraft(); d?.ses?.startedAt ? holdAwake('jam') : releaseAwake('jam'); } catch { /* */ }
}

export function setupWake() {
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('jam:stored', checkJam); // fired once the draft is written
  checkJam();
}

// Environment: a test copy served from a sub-folder (/v3/, /v4/, /v5/, /preview/, /sketch/) gets its OWN database and keys,
// so trying it out can never touch the real app's data.
const m = location.pathname.match(/\/(v3|v4|v5|preview|sketch|stage|try)\//);
export const IS_PREVIEW = !!m;
export const ENV = m ? m[1] : '';
export const DB_NAME = m ? `jam-brothers-${m[1]}` : 'jam-brothers';
/** namespaced localStorage / sessionStorage key */
export const K = (k) => (m ? `jam-${m[1]}.` : 'jam.') + k;
/** a newer test version starts with a one-time copy of the previous version's data (the source is only read, never changed) */
export const SEED_FROM = { v4: { db: 'jam-brothers-v3', keys: 'jam-v3.' }, v5: { db: 'jam-brothers-v4', keys: 'jam-v4.' }, stage: { db: 'jam-brothers-v5', keys: 'jam-v5.' }, try: { db: 'jam-brothers-stage', keys: 'jam-stage.' } }[ENV] || null;
/** changes with every release. "Don't ask me again" choices are tied to it, so they reset after an update */
export const BUILD = 'try-gal1';
// Song rows: album art as a full-height strip (true) or the earlier 44px square (false).
export const ART_STRIP = true;
const SKIP_DEL = K('skipDelConfirm');
export const skipDeleteConfirm = () => { try { return localStorage.getItem(SKIP_DEL) === BUILD; } catch { return false; } };
export const setSkipDeleteConfirm = (on) => { try { on ? localStorage.setItem(SKIP_DEL, BUILD) : localStorage.removeItem(SKIP_DEL); } catch {} };

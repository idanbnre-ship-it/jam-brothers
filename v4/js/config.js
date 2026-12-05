// Environment: a test copy served from a sub-folder (/v3/, /v4/, /preview/, /sketch/) gets its OWN database and keys,
// so trying it out can never touch the real app's data.
const m = location.pathname.match(/\/(v3|v4|preview|sketch)\//);
export const IS_PREVIEW = !!m;
export const ENV = m ? m[1] : '';
export const DB_NAME = m ? `jam-brothers-${m[1]}` : 'jam-brothers';
/** namespaced localStorage / sessionStorage key */
export const K = (k) => (m ? `jam-${m[1]}.` : 'jam.') + k;
/** a newer test version starts with a one-time copy of the previous version's data (the source is only read, never changed) */
export const SEED_FROM = { v4: { db: 'jam-brothers-v3', keys: 'jam-v3.' } }[ENV] || null;

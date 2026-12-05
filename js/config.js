// Environment: a test copy served from a sub-folder (/v3/, /preview/, /sketch/) gets its OWN database and keys,
// so trying it out can never touch the real app's data.
const m = location.pathname.match(/\/(v3|preview|sketch)\//);
export const IS_PREVIEW = !!m;
export const ENV = m ? m[1] : '';
export const DB_NAME = m ? `jam-brothers-${m[1]}` : 'jam-brothers';
/** namespaced localStorage / sessionStorage key */
export const K = (k) => (m ? `jam-${m[1]}.` : 'jam.') + k;

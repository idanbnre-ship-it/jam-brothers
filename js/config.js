// Environment: the UI sketch (served under /sketch/) gets its OWN database and keys,
// so trying it out can never touch the real app's data.
export const IS_PREVIEW = /\/sketch\//.test(location.pathname);
export const DB_NAME = IS_PREVIEW ? 'jam-brothers-sketch' : 'jam-brothers';
/** namespaced localStorage / sessionStorage key */
export const K = (k) => (IS_PREVIEW ? 'jams.' : 'jam.') + k;

// Environment: the experimental preview (served under /preview/) gets its OWN database and keys,
// so trying it out can never touch the real app's data.
export const IS_PREVIEW = /\/preview\//.test(location.pathname);
export const DB_NAME = IS_PREVIEW ? 'jam-brothers-preview' : 'jam-brothers';
/** namespaced localStorage / sessionStorage key */
export const K = (k) => (IS_PREVIEW ? 'jamp.' : 'jam.') + k;

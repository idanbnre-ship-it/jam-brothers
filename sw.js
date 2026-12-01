// Network-first for the app files (so updates show up right away), cache fallback for offline.
const CACHE = 'jam-v6';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/ui.js', 'js/store.js', 'js/music.js', 'js/chords.js', 'js/library.js', 'js/sheet.js', 'js/spotify.js',
  'js/views/home.js', 'js/views/sessions.js', 'js/views/song.js', 'js/views/mashup.js', 'js/views/playlists.js', 'js/views/random.js', 'js/views/settings.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-64.png', 'assets/splash-logo.jpg',
];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});

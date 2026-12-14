// Network-first for the app files (so updates show up right away), cache fallback for offline.
// Each copy of the app (the main one, /v3/, /v4/, /v5/…) shares one cache storage per site, so the name carries the
// folder and old versions are cleaned up only within that same folder — never another copy's offline files.
const SCOPE = new URL(self.registration.scope).pathname;
const PREFIX = 'jam' + SCOPE.replace(/\//g, '_') + '-';
const CACHE = PREFIX + '220';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/autoscroll.js', 'js/structure.js', 'js/hanukkah.js', 'js/bgrec.js', 'js/db.js', 'js/ui.js', 'js/store.js', 'js/music.js', 'js/chords.js', 'js/library.js', 'js/sheet.js', 'js/backup.js', 'js/config.js', 'js/pull.js', 'js/scrollshade.js', 'js/swipe.js', 'js/artists.js', 'js/jamdraft.js', 'js/spotify.js', 'js/motion.js', 'js/icons.js', 'js/celebrate.js', 'js/vendor/huge-static.js', 'js/vendor/huge-anim.js', 'js/vendor/animateicons.js', 'js/vendor/lame.min.js', 'js/mp3.js', 'js/wake.js', 'js/cloud.js', 'js/live.js', 'js/vendor/qrcode.js',
  'js/views/home.js', 'js/views/sessions.js', 'js/views/song.js', 'js/views/mashup.js', 'js/views/playlists.js', 'js/views/random.js', 'js/views/settings.js', 'js/views/backup-banner.js', 'js/views/songs.js', 'js/views/jam.js', 'js/views/more.js', 'js/views/assign.js', 'js/views/spin.js', 'js/views/live.js', 'js/views/quickfill.js', 'js/views/gallery.js', 'js/recplayer.js', 'js/preview.js', 'js/nowviz.js', 'js/translit.js', 'js/media.js', 'js/views/media.js', 'js/inbox.js', 'js/autolyrics.js', 'js/scroller.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-64.png', 'assets/splash/bg.webp', 'assets/splash/ring.webp', 'assets/splash/logo.webp', 'assets/splash/tag-1.webp', 'assets/splash/tag-2.webp', 'assets/splash/tag-3.webp', 'assets/splash/characters.webp', 'assets/jam-duo.webp',
];
// cache: 'reload' bypasses the browser's HTTP cache, so a new version never stores stale files
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // GitHub Pages sends max-age=600: always revalidate with the server (cheap 304 when nothing changed)
  const fresh = e.request.mode === 'navigate'
    ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(fresh).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }).then((r) => r || c.match('index.html'))))
  );
});

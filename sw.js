// オフライン用：ネットにつながるときは最新を、つながらないときは保存しておいたものを返す
const CACHE = 'pachimori-v7';
const CORE = [
  './', 'index.html', 'css/style.css',
  'js/main.js', 'js/physics3d.js', 'js/scene3d.js', 'js/hand.js', 'js/tally.js', 'js/seg7.js', 'js/audio.js', 'js/config.js', 'lib/three.min.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png',
  'assets/audio/bgm_title.mp3', 'assets/audio/bgm_game.mp3', 'assets/audio/bgm_hand.mp3',
  'assets/audio/se_chin.mp3', 'assets/audio/se_jara.mp3', 'assets/audio/se_shake.mp3', 'assets/audio/se_countdown.mp3',
  'assets/audio/se_timeup.mp3', 'assets/audio/se_zannen.mp3', 'assets/audio/se_coin.mp3', 'assets/audio/se_fanfare.mp3',
  'assets/audio/se_record.mp3', 'assets/audio/se_button.mp3', 'assets/audio/se_cursor.mp3', 'assets/audio/se_phase.mp3',
  'assets/audio/se_count.mp3', 'assets/audio/se_print.mp3', 'assets/audio/se_shutter.mp3', 'assets/audio/se_rankup.mp3',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

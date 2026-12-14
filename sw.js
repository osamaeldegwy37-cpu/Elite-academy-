// يخلي التطبيق يشتغل من غير نت
const CACHE = 'ai-company-v9';
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/data.js', 'js/board.js', 'js/prompts.js', 'js/auth.js', 'js/local.js', 'js/cloud.js', 'js/config.js', 'js/social.js', 'js/pages.js', 'supabase/functions/social-auth/logic.js', 'vendor/supabase.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // الشبكة الأول عشان التحديثات توصل، والكاش لو مفيش نت
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});

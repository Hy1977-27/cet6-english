/**
 * 六级上岸 · Service Worker
 *  - 应用壳 + 数据（exams / words / materials / icons）安装时预缓存
 *  - 听力音频运行时缓存（播放哪段缓存哪段，不一次性预缓存 42MB）
 *  - 导航请求离线回退到缓存 index.html
 * 变更缓存清单/版本时同步修改 VERSION。
 */
const VERSION = 'v1.1.2';
const SHELL_CACHE = `cet6-shell-${VERSION}`;
const DATA_CACHE = `cet6-data-${VERSION}`;
const AUDIO_CACHE = 'cet6-audio-v1';

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/planner.js',
  './js/store.js',
  './js/ui.js',
  './js/pages/today.js',
  './js/pages/plan.js',
  './js/pages/vocab.js',
  './js/pages/vocab_story.js',
  './js/pages/listening.js',
  './js/pages/reading.js',
  './js/pages/writing.js',
  './js/pages/papers.js',
  './js/pages/wrongbook.js',
  './js/pages/stats.js',
  './js/pages/settings.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

const DATA_FILES = [
  './data/exams_index.json',
  './data/materials.json',
  './data/words.json',
  './data/words_cet4.json',
  './data/stories.json',
  './data/exams/cet6_2024_06_1.json',
  './data/exams/cet6_2024_06_2.json',
  './data/exams/cet6_2024_06_3.json',
  './data/exams/cet6_2024_12_1.json',
  './data/exams/cet6_2024_12_2.json',
  './data/exams/cet6_2024_12_3.json',
  './data/exams/cet6_2025_12_1.json',
  './data/exams/cet6_2025_12_2.json',
  './data/exams/cet6_2025_12_3.json',
  './data/exams/cet6_2026_06_1.json',
  './data/exams/cet6_2026_06_2.json',
  './data/exams/cet6_2026_06_3.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL_FILES.map(u => new Request(u, { cache: 'reload' })));
    const data = await caches.open(DATA_CACHE);
    await data.addAll(DATA_FILES.map(u => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, DATA_CACHE, AUDIO_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('cet6-') && !keep.has(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isAudio(url) {
  return url.pathname.includes('/audio/') && /\.mp3$/i.test(url.pathname);
}

function isData(url) {
  return url.pathname.includes('/data/') && /\.json$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 音频：缓存优先，未命中则联网并写入音频缓存（按需缓存）
  // 统一用不带 Range 的完整 URL 作为缓存键：GitHub Pages 对带 Range 的请求会返回 206，
  // 这里主动拉取完整 200 响应再缓存，之后即使请求带 Range 也直接返回整段缓存（浏览器可自行拖动）。
  if (isAudio(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(AUDIO_CACHE);
      const key = new Request(url.origin + url.pathname);
      const cached = await cache.match(key);
      if (cached) return cached;
      try {
        const res = await fetch(key);
        if (res && res.ok) {
          await cache.put(key, res.clone());
          return res;
        }
        return res;
      } catch (e) {
        const fallback = await cache.match(req, { ignoreSearch: true });
        if (fallback) return fallback;
        return new Response('音频暂未缓存，请联网后重试', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // 导航：先缓存壳，离线也能打开
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match('./index.html');
      if (cached) return cached;
      try { return await fetch(req); } catch (e) {
        return new Response('离线中，请联网首次打开以缓存应用', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // 数据：缓存优先（预缓存），未命中联网后写入
  if (isData(url)) {
    event.respondWith((async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await caches.open(DATA_CACHE);
          cache.put(req, res.clone());
        }
        return res;
      } catch (e) {
        return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }

  // 其余静态资源：缓存优先，回退网络并补缓存
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        const cache = await caches.open(SHELL_CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (e) {
      return new Response('离线中，资源暂不可用', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});

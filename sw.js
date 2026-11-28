/* ============================================================================
 * sw.js — SinleyCoooper 博客 Service Worker
 * 策略：
 *  1) 预缓存：8 个页面 + min CSS/JS + 5 个图标 + 头像变体（全部相对路径，
 *     以 sw.js 所在目录为基准，GitHub Pages 的 /blog/ 子路径下同样成立）；
 *  2) 导航请求 network-first（3s 超时回落缓存）——HTML 永远不会长期陈旧；
 *  3) 静态资源 stale-while-revalidate——先给缓存，后台顺手更新；
 *  4) 离线时导航回落 index.html；
 *  5) skipWaiting + clients.claim，activate 时清掉旧版本缓存。
 *
 * 版本号由 tools/build.mjs 注入，形如 2026-11-28-1a2b3c4d，勿手改标记区间。
 * ========================================================================== */

/* @build-version-start */
const VERSION = "2026-11-28-35a6d45f";
/* @build-version-end */

const CACHE_NAME = "sinley-blog-" + VERSION;
const NET_TIMEOUT = 3000;

const PRECACHE = [
  "./",
  "./index.html",
  "./posts.html",
  "./about.html",
  "./contact.html",
  "./post-two-pointers.html",
  "./post-cache-aside.html",
  "./post-http2.html",
  "./post-ios-glass.html",
  "./assets/css/style.min.css",
  "./assets/js/app.min.js",
  "./assets/js/posts.min.js",
  "./assets/img/avatar-96.webp",
  "./assets/img/avatar-192.webp",
  "./assets/img/avatar-96.jpg",
  "./assets/img/avatar-192.jpg",
  "./assets/icons/forum.svg",
  "./assets/icons/mail.svg",
  "./assets/icons/qq.svg",
  "./assets/icons/telegram.svg",
  "./assets/icons/weixin.svg"
];

const FALLBACK_URL = "./index.html";

/* 单条预缓存失败不拖垮 install：逐个 put，失败静默（下次访问再补） */
async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    PRECACHE.map(function (url) {
      return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
    })
  );
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    precache()
      .then(function () {
        return self.skipWaiting();
      })
      .catch(function () {})
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              return k.indexOf("sinley-blog-") === 0 && k !== CACHE_NAME;
            })
            .map(function (k) {
              return caches.delete(k);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
      .catch(function () {})
  );
});

/* 导航：离线 / 超时的兜底页面 */
function offlineFallback(cache, request) {
  return cache
    .match(request, { ignoreSearch: true })
    .then(function (hit) {
      return hit || cache.match(FALLBACK_URL);
    })
    .then(function (res) {
      if (res) return res;
      return new Response(
        "<!doctype html><meta charset=utf-8><title>离线</title>" +
          "<body style=\"font:16px/1.6 system-ui;padding:32px\">当前处于离线状态，回到<a href=\"./index.html\">首页</a>试试。",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    });
}

/* network-first：3s 内拿不到网络就吃缓存，网络稍后回来仍可用真实响应 */
async function networkFirst(event, cache) {
  const request = event.request;
  const net = fetch(request);
  net.catch(function () {});
  const timeout = new Promise(function (resolve) {
    setTimeout(function () {
      resolve(null);
    }, NET_TIMEOUT);
  });
  const first = await Promise.race([net.catch(function () { return null; }), timeout]);
  if (first && first.ok) {
    cache.put(request, first.clone()).catch(function () {});
    return first;
  }
  const cached = await offlineFallback(cache, request);
  if (cached) return cached;
  try {
    const late = await net;
    if (late) return late;
  } catch (err) {}
  return new Response("", { status: 504, statusText: "offline" });
}

/* stale-while-revalidate：缓存先回，后台刷新（event.waitUntil 保证不被回收） */
function staleWhileRevalidate(event, cache) {
  const request = event.request;
  const update = fetch(request)
    .then(function (res) {
      if (res && res.ok && res.type === "basic") {
        cache.put(request, res.clone()).catch(function () {});
      }
      return res;
    })
    .catch(function () {
      return null;
    });
  event.waitUntil(update);
  return cache.match(request, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    return update.then(function (res) {
      return res || fetch(request);
    });
  });
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      if (request.mode === "navigate") return networkFirst(event, cache);
      return staleWhileRevalidate(event, cache);
    })
  );
});

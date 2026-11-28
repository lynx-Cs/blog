/* ============================================================================
 * sw.js — SinleyCoooper 博客 Service Worker
 *
 * 策略（2026-11-28 线上事故后修订）：
 *  0) 【核心】导航请求（request.mode === "navigate"）一律不拦截：fetch 事件里
 *     直接 return，交给浏览器原生网络栈。SW 不参与 HTML 的取回、超时与离线回落。
 *     事故根因就是这套导航拦截：真实 HTTP/2 + Cloudflare 环境下，约第 6 次导航起
 *     所有文档请求变成 net::ERR_FAILED（同站 no-sw 上下文连续 10 次全 200）。
 *  1) 预缓存：8 个页面 + min CSS/JS + 5 个图标 + 头像变体（全部相对路径，
 *     以 sw.js 所在目录为基准，GitHub Pages 的 /blog/ 子路径下同样成立）；
 *  2) 静态资源 stale-while-revalidate——先给缓存，后台顺手更新；
 *  3) skipWaiting + clients.claim，activate 时清掉旧版本缓存；
 *  4) 页面侧 SKIP_WAITING 消息保留，用于新版本立即接管静态资源缓存。
 *
 * 取舍（写死在此，别再加回来）：导航离线时由浏览器自己报错，不伪造离线页。
 *   用 SW 造一个 Response 去顶导航，在真实链路上会退化成整页 ERR_FAILED；
 *   稳定性优先于离线可用性 —— 静态资源仍有缓存，HTML 交给浏览器 HTTP 缓存。
 *   navigationPreload 随之删除（它只对导航有意义，留着是死代码）。
 *
 * 铁律：respondWith 的 promise 不允许 reject（一次 reject 就是资源加载失败）。
 *       所有缓存 / 网络路径都 try-catch，静态资源兜底永远是一个 Response。
 *
 * 版本号由 tools/build.mjs 注入（app.min.js + 本文件内容哈希），勿手改标记区间。
 * ========================================================================== */

/* @build-version-start */
const VERSION = "2026-11-28-3f7b1979";
/* @build-version-end */

const CACHE_NAME = "sinley-blog-" + VERSION;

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

/* ---------------------------------------------------------------- 兜底响应 -- */
/* 静态资源专用兜底：永远返回一个 Response，缓存挂了、网络挂了都不能抛。 */
function gatewayTimeout() {
  try {
    return new Response("", { status: 504, statusText: "Gateway Timeout" });
  } catch (err) {
    return new Response(null);
  }
}

/* ------------------------------------------------------------ 缓存安全封装 -- */
/* 三个入口全部吞异常：caches.open / cache.match / cache.put 抛错只降级不冒泡。 */
function openCache() {
  try {
    return caches.open(CACHE_NAME).catch(function () {
      return null;
    });
  } catch (err) {
    return Promise.resolve(null);
  }
}

function cacheLookup(cache, request) {
  if (!cache) return Promise.resolve(null);
  try {
    return cache.match(request, { ignoreSearch: true }).then(
      function (res) {
        return res || null;
      },
      function () {
        return null;
      }
    );
  } catch (err) {
    return Promise.resolve(null);
  }
}

function cacheStore(cache, request, response) {
  if (!cache || !response) return;
  try {
    var copy = response.clone();
    var put = cache.put(request, copy);
    if (put && put.catch) put.catch(function () {});
  } catch (err) {}
}

function safeFetch(request) {
  try {
    var p = fetch(request);
    if (p && p.catch) p.catch(function () {});
    return p;
  } catch (err) {
    return Promise.reject(err);
  }
}

/* 单条预缓存失败不拖垮 install：逐个 put，失败静默（下次访问再补） */
async function precache() {
  try {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(
      PRECACHE.map(function (url) {
        return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
      })
    );
  } catch (err) {}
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
  var cleanup = Promise.resolve()
    .then(function () {
      try {
        return caches.keys();
      } catch (err) {
        return [];
      }
    })
    .then(function (keys) {
      return Promise.all(
        (keys || [])
          .filter(function (k) {
            return k.indexOf("sinley-blog-") === 0 && k !== CACHE_NAME;
          })
          .map(function (k) {
            return caches.delete(k).catch(function () {});
          })
      );
    })
    .catch(function () {});

  event.waitUntil(
    cleanup
      .then(function () {
        return self.clients.claim();
      })
      .catch(function () {})
  );
});

/* 页面侧可主动要求新 SW 立刻接管（app.js 的 updatefound 流程） */
self.addEventListener("message", function (event) {
  try {
    var data = event.data;
    if (data === "SKIP_WAITING" || (data && data.type === "SKIP_WAITING")) {
      self.skipWaiting();
    }
  } catch (err) {}
});

/* stale-while-revalidate：缓存先回，后台刷新（event.waitUntil 保证不被回收） */
function staleWhileRevalidate(event, cache) {
  const request = event.request;
  var net;
  try {
    net = safeFetch(request);
  } catch (err) {
    net = Promise.resolve(null);
  }
  const update = Promise.resolve(net)
    .then(function (res) {
      if (res && res.ok && res.type === "basic") cacheStore(cache, request, res);
      return res || null;
    })
    .catch(function () {
      return null;
    });

  try {
    event.waitUntil(update);
  } catch (err) {}

  return cacheLookup(cache, request)
    .then(function (hit) {
      if (hit) return hit;
      return update;
    })
    .then(function (res) {
      if (res) return res;
      return networkOnly(request);
    })
    .catch(function () {
      return networkOnly(request);
    });
}

/* 纯网络兜底：fetch 同步抛、网络断、DNS 失败，都收成一个 Response */
function networkOnly(request) {
  var p;
  try {
    p = fetch(request);
  } catch (err) {
    p = Promise.reject(err);
  }
  return Promise.resolve(p).catch(function () {
    return gatewayTimeout();
  });
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (!request || request.method !== "GET") return;

  /* 【核心】导航请求直接放行：不 respondWith，浏览器原生处理。
     这是本次热修的唯一实质行为变更，别在这里加任何分支。 */
  if (request.mode === "navigate") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  /* 关键：整条链只允许 resolve。caches.open 被禁用 / 抛错 -> 直接走网络。 */
  var handled = openCache()
    .then(function (cache) {
      return staleWhileRevalidate(event, cache);
    })
    .catch(function () {
      return networkOnly(request);
    });

  event.respondWith(
    handled
      .then(function (res) {
        return res || networkOnly(request);
      })
      .catch(function () {
        return networkOnly(request);
      })
  );
});

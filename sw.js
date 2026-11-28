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
 * 铁律：respondWith 的 promise 不允许 reject（一次 reject 就是整页 ERR_FAILED）。
 *       所有缓存 / 网络路径都 try-catch，最后兜底永远是一个 Response。
 *
 * 版本号由 tools/build.mjs 注入，形如 2026-11-28-1a2b3c4d，勿手改标记区间。
 * ========================================================================== */

/* @build-version-start */
const VERSION = "2026-11-28-c44022e6";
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

/* ---------------------------------------------------------------- 兜底响应 -- */
/* 永远返回一个可用的 Response：缓存 API 挂了、网络挂了，都不能抛。 */
function offlinePage() {
  try {
    return new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\">" +
        "<title>离线</title>" +
        "<body style=\"font:16px/1.6 system-ui;padding:32px\">当前处于离线状态，回到" +
        "<a href=\"./index.html\">首页</a>试试。",
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  } catch (err) {
    return new Response("", { status: 504, statusText: "offline" });
  }
}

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

function cacheLookup(cache, request, withFallback) {
  if (!cache) return Promise.resolve(null);
  var hit = function (req) {
    try {
      return cache.match(req, { ignoreSearch: true }).then(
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
  };
  return hit(request).then(function (res) {
    if (res || !withFallback) return res;
    return hit(FALLBACK_URL);
  });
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

  /* 旧 SW / 旧缓存卡住导航的常见来源：关掉对旧响应的复用，强制走网络预载 */
  var preload = Promise.resolve()
    .then(function () {
      var np = self.registration && self.registration.navigationPreload;
      if (!np) return null;
      return np.enable().then(function () {
        try {
          return np.setHeaderValue("true");
        } catch (err) {
          return null;
        }
      });
    })
    .catch(function () {});

  event.waitUntil(
    Promise.all([cleanup, preload])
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

/* 导航：离线 / 超时的兜底页面（缓存不可用时返回离线页，绝不抛） */
function offlineFallback(cache, request) {
  return cacheLookup(cache, request, true).then(function (res) {
    return res || offlinePage();
  });
}

/* network-first：3s 内拿不到网络就吃缓存，网络稍后回来仍可用真实响应 */
async function networkFirst(event, cache) {
  const request = event.request;
  var net = null;
  try {
    net = safeFetch(request);
  } catch (err) {
    net = null;
  }

  var first = null;
  if (net) {
    const timeout = new Promise(function (resolve) {
      setTimeout(function () {
        resolve(null);
      }, NET_TIMEOUT);
    });
    try {
      first = await Promise.race([
        net.then(
          function (res) {
            return res;
          },
          function () {
            return null;
          }
        ),
        timeout
      ]);
    } catch (err) {
      first = null;
    }
  }

  if (first && first.ok) {
    cacheStore(cache, request, first);
    return first;
  }

  const cached = await offlineFallback(cache, request);
  if (cached) return cached;

  if (net) {
    try {
      const late = await net;
      if (late) return late;
    } catch (err) {}
  }
  return gatewayTimeout();
}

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

  return cacheLookup(cache, request, false)
    .then(function (hit) {
      if (hit) return hit;
      return update;
    })
    .then(function (res) {
      if (res) return res;
      return networkOnly(request, false);
    })
    .catch(function () {
      return networkOnly(request, false);
    });
}

/* 纯网络兜底：fetch 同步抛、网络断、DNS 失败，都收成一个 Response */
function networkOnly(request, isNavigate) {
  var p;
  try {
    p = fetch(request);
  } catch (err) {
    p = Promise.reject(err);
  }
  return Promise.resolve(p).catch(function () {
    return isNavigate ? offlinePage() : gatewayTimeout();
  });
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (!request || request.method !== "GET") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  var isNavigate = request.mode === "navigate";

  /* 关键：整条链只允许 resolve。caches.open 被禁用 / 抛错 -> 直接走网络。 */
  var handled = openCache()
    .then(function (cache) {
      if (isNavigate) return networkFirst(event, cache);
      return staleWhileRevalidate(event, cache);
    })
    .catch(function () {
      return networkOnly(request, isNavigate);
    });

  event.respondWith(
    handled
      .then(function (res) {
        return res || networkOnly(request, isNavigate);
      })
      .catch(function () {
        return networkOnly(request, isNavigate);
      })
  );
});

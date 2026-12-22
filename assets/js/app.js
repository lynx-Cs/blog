/* app.js — 博客交互层：无框架、无依赖、无外部请求，file:// 可运行。滚动监听 passive，入场/TOC 用 IntersectionObserver。 */
(function () {
  "use strict";

  var doc = document;
  var root = doc.documentElement;
  var prefersReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var isReduced = function () {
    return prefersReduce.matches;
  };
  var $ = function (sel, ctx) {
    return (ctx || doc).querySelector(sel);
  };
  var $$ = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel));
  };

  /* ------------------------------------------------------------ 主题切换 -- */
  function initTheme() {
    var toggle = $("[data-theme-toggle]");
    var meta = $('meta[name="theme-color"]');
    function apply(theme) {
      root.setAttribute("data-theme", theme);
      if (toggle) {
        toggle.setAttribute(
          "aria-label",
          theme === "dark" ? "切换到浅色主题" : "切换到深色主题"
        );
        toggle.setAttribute("aria-pressed", theme === "light" ? "true" : "false");
      }
      if (meta) meta.setAttribute("content", theme === "dark" ? "#05060a" : "#eef1f8");
    }
    apply(root.getAttribute("data-theme") === "light" ? "light" : "dark");
    if (!toggle) return;
    toggle.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      apply(next);
      try {
        localStorage.setItem("sc-theme", next);
      } catch (e) {}
    });
  }

  /* ------------------------------------------------------------ 顶栏状态 -- */
  function initHeader() {
    var header = $(".site-header");
    if (!header) return;
    var lastY = window.pageYOffset || 0;
    var ticking = false;

    function update() {
      ticking = false;
      var y = window.pageYOffset || 0;
      var dy = y - lastY;
      header.classList.toggle("is-scrolled", y > 8);
      if (y < 120) {
        header.classList.remove("is-hidden");
      } else if (dy > 6) {
        header.classList.add("is-hidden");
      } else if (dy < -6) {
        header.classList.remove("is-hidden");
      }
      lastY = y;
    }
    window.addEventListener(
      "scroll",
      function () {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    update();
  }

  /* ------------------------------------------------------ 指针高光（rAF） -- */
  function initPointerGlow() {
    if (isReduced()) return;
    if (!window.matchMedia("(hover: hover)").matches) return;
    var GLOW_SEL = ".glass, .glass--strong, .glass-pill, .glass--flat";
    var loop = 0;
    var idleTimer = 0;
    var pending = null;
    var activeEl = null;
    var rect = null; // 缓存，只在换元素 / 滚动 / 尺寸变化时重量

    function measure() {
      rect = activeEl ? activeEl.getBoundingClientRect() : null;
    }
    function tick() {
      loop = 0;
      var p = pending;
      pending = null;
      if (!p || !activeEl) return;
      if (!rect) measure();
      if (!rect) return;
      // 一帧只写一次 CSS 变量；坐标是缓存的，不再逐帧读布局
      activeEl.style.setProperty("--mx", Math.round(p.x - rect.left) + "px");
      activeEl.style.setProperty("--my", Math.round(p.y - rect.top) + "px");
    }
    function schedule() {
      if (!loop) loop = requestAnimationFrame(tick);
    }
    function stop() {
      if (loop) {
        cancelAnimationFrame(loop);
        loop = 0;
      }
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = 0;
      }
      pending = null;
    }
    function release() {
      stop();
      activeEl = null;
      rect = null;
    }
    function onMove(e) {
      if (e.pointerType === "touch") return;
      var el = e.target && e.target.closest ? e.target.closest(GLOW_SEL) : null;
      if (!el) {
        if (activeEl) release();
        return;
      }
      if (el !== activeEl) {
        activeEl = el;
        measure();
      }
      pending = { x: e.clientX, y: e.clientY };
      schedule();
      if (idleTimer) clearTimeout(idleTimer);
      // 200ms 无指针事件 → 停 rAF，hover 结束 / 指针离开文档 → 立刻停
      idleTimer = setTimeout(stop, 200);
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    doc.addEventListener("pointerleave", release, { passive: true });
    window.addEventListener("blur", release);
    // 滚动与尺寸变化只让缓存失效，不主动读布局
    window.addEventListener(
      "scroll",
      function () {
        rect = null;
      },
      { passive: true }
    );
    window.addEventListener("resize", function () {
      rect = null;
    }, { passive: true });
  }

  /* -------------------------------------------------------------- 入场 -- */
  function initReveal() {
    var items = $$(".reveal");
    if (!items.length) return;
    if (!("IntersectionObserver" in window) || isReduced()) {
      items.forEach(function (el) {
        el.classList.add("is-in");
      });
      return;
    }
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add("is-in");
            io.unobserve(en.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.08 }
    );
    items.forEach(function (el, i) {
      el.style.setProperty("--reveal-delay", Math.min(i, 5) * 60 + "ms");
      io.observe(el);
    });
  }

  /* ------------------------------------------------------------ 打字机 -- */
  function initTyping() {
    var host = $("[data-typing]");
    if (!host) return;
    var out = $(".hero__type-text", host);
    var caret = $(".caret", host);
    if (!out) return;
    var timer = 0;
    var gen = 0; /* 点击换句时递增，作废旧的异步回调 */
    var pending = null; /* 预取的下一句 Promise */

    /* 纯网络文案：一言 API 随机取文学/诗词/哲学，超 60 字或失败退避重试，无本地保底 */
    function fetchLine() {
      var attempt = 0;
      function once() {
        var ctrl = window.AbortController ? new AbortController() : null;
        var kill = ctrl ? setTimeout(function () { ctrl.abort(); }, 4000) : 0;
        return fetch(
          "https://v1.hitokoto.cn/?encode=text&c=" + "dik"[Math.floor(Math.random() * 3)],
          ctrl ? { signal: ctrl.signal } : {}
        )
          .then(function (r) {
            clearTimeout(kill);
            if (!r.ok) throw new Error(r.status);
            return r.text();
          })
          .then(function (t) {
            t = (t || "").trim();
            if (!t || t.length > 60) throw new Error("bad line");
            return t;
          })
          .catch(function (err) {
            clearTimeout(kill);
            attempt++;
            var wait = Math.min(800 * Math.pow(2, attempt - 1), 5000);
            return new Promise(function (res) { setTimeout(res, wait); }).then(once);
          });
      }
      return once();
    }
    function nextLine() {
      if (!pending) pending = fetchLine();
      var p = pending;
      pending = null;
      return p;
    }

    function show(line, my) {
      if (my !== gen) return;
      pending = fetchLine(); /* 展示当前句时预取下一句 */
      if (isReduced()) {
        out.textContent = line;
        if (caret) caret.style.display = "none";
        return;
      }
      var ci = 0;
      var dir = 1;
      (function step() {
        if (my !== gen) return;
        if (doc.hidden) { timer = setTimeout(step, 400); return; }
        if (dir > 0) {
          ci++;
          out.textContent = line.slice(0, ci);
          if (ci >= line.length) { dir = -1; timer = setTimeout(step, 2200); return; }
          timer = setTimeout(step, 62 + Math.random() * 44);
          return;
        }
        ci--;
        out.textContent = line.slice(0, Math.max(0, ci));
        if (ci <= 0) { advance(); return; }
        timer = setTimeout(step, 24);
      })();
    }
    function advance() {
      var my = ++gen;
      clearTimeout(timer);
      out.textContent = "…";
      nextLine().then(function (line) { show(line, my); });
    }
    host.addEventListener("click", advance);
    advance();
  }


  /* ------------------------------------------------------ 访客小工具 -- */
  function toast(msg) {
    var el = $("[data-toast]");
    if (!el) {
      el = doc.createElement("div");
      el.className = "site-toast";
      el.setAttribute("data-toast", "");
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      doc.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("is-show"); }, 2200);
  }
  function copyText(text, okMsg) {
    function done() { toast(okMsg || "已复制"); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { toast("复制失败，请手动复制"); });
    } else {
      var ta = doc.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      doc.body.appendChild(ta); ta.select();
      try { doc.execCommand("copy"); done(); } catch (e) { toast("复制失败，请手动复制"); }
      ta.remove();
    }
  }
  function sharePage() {
    var data = { title: doc.title, url: location.href };
    if (navigator.share) { navigator.share(data).catch(function () {}); }
    else copyText(location.href, "链接已复制，去分享吧");
  }
  function initVisitor() {
    var greet = $("[data-greeting]");
    if (greet) {
      var h = new Date().getHours();
      greet.textContent = " · " + (h < 6 ? "夜深了" : h < 9 ? "早上好" : h < 12 ? "上午好" : h < 14 ? "中午好" : h < 18 ? "下午好" : h < 23 ? "晚上好" : "夜深了");
    }
    $$("[data-random-post]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var posts = window.BLOG_POSTS || [];
        if (!posts.length) return;
        var here = location.pathname.split("/").pop();
        var pool = posts.filter(function (p) { return p.url !== here; });
        var pick = (pool.length ? pool : posts)[Math.floor(Math.random() * (pool.length || posts.length))];
        location.href = pick.url;
      });
    });
    $$("[data-share]").forEach(function (btn) { btn.addEventListener("click", sharePage); });
    $$("[data-copy-site-info]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        copyText("SinleyCoooper\nhttps://lynx.us.kg\nPython / C 语言 / Vibe Coding", "本站信息已复制");
      });
    });
    /* 浮动工具：回到顶部（全站）+ 分享/收藏（文章页） */
    var bar = doc.createElement("div");
    bar.className = "float-tools";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "页面工具");
    var isPost = !!$("#waline");
    var key = location.pathname;
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem("sc-bookmarks") || "[]"); } catch (e) {}
    function mkBtn(label, aria, fn) {
      var b = doc.createElement("button");
      b.type = "button"; b.textContent = label; b.setAttribute("aria-label", aria);
      b.addEventListener("click", fn); bar.appendChild(b); return b;
    }
    if (isPost) {
      var bm = mkBtn(saved.indexOf(key) > -1 ? "★" : "☆", "收藏本文", function () {
        try { saved = JSON.parse(localStorage.getItem("sc-bookmarks") || "[]"); } catch (e) { saved = []; }
        var i = saved.indexOf(key);
        if (i > -1) { saved.splice(i, 1); bm.textContent = "☆"; bm.setAttribute("aria-pressed", "false"); toast("已取消收藏"); }
        else { saved.push(key); bm.textContent = "★"; bm.setAttribute("aria-pressed", "true"); toast("已收藏（存在本机浏览器）"); }
        try { localStorage.setItem("sc-bookmarks", JSON.stringify(saved)); } catch (e) {}
      });
      bm.setAttribute("aria-pressed", saved.indexOf(key) > -1 ? "true" : "false");
      mkBtn("↗", "分享本文", sharePage);
    }
    var top = mkBtn("↑", "回到顶部", function () {
      window.scrollTo({ top: 0, behavior: isReduced() ? "auto" : "smooth" });
    });
    top.className = "float-tools__top";
    doc.body.appendChild(bar);
    var ticking = false;
    function onScroll() {
      if (ticking) return; ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        bar.classList.toggle("is-show", (window.pageYOffset || 0) > 600 || isPost);
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* --------------------------------------------------------- 阅读进度条 -- */
  function initProgress() {
    var bar = $("[data-progress]");
    if (!bar) return;
    var ticking = false;
    function update() {
      ticking = false;
      var h = doc.documentElement;
      var max = h.scrollHeight - window.innerHeight;
      var p = max > 0 ? (window.pageYOffset || 0) / max : 0;
      bar.style.transform = "scaleX(" + Math.min(1, Math.max(0, p)).toFixed(4) + ")";
    }
    window.addEventListener(
      "scroll",
      function () {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  /* ------------------------------------------------------------- TOC -- */
  function initToc() {
    var links = $$(".toc__link");
    if (!links.length) return;
    var map = {};
    var targets = [];
    links.forEach(function (a) {
      var id = decodeURIComponent((a.getAttribute("href") || "").replace("#", ""));
      var el = id ? doc.getElementById(id) : null;
      if (el) {
        map[id] = a;
        targets.push(el);
      }
    });
    if (!targets.length) return;

    function setActive(id) {
      links.forEach(function (a) {
        var on = a.getAttribute("href") === "#" + id;
        a.classList.toggle("is-active", on);
        // 屏幕阅读器可感知的当前位置（滚回页首时清空）
        if (on) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
    }
    function clearActive() {
      links.forEach(function (a) {
        a.classList.remove("is-active");
        a.removeAttribute("aria-current");
      });
    }
    if (!("IntersectionObserver" in window)) return;
    var visible = {};
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          visible[en.target.id] = en.isIntersecting;
        });
        for (var i = 0; i < targets.length; i++) {
          if (visible[targets[i].id]) {
            setActive(targets[i].id);
            return;
          }
        }
        // 没有任何小节在视口里：滚回页首就清空，避免留下过期的高亮
        if ((window.pageYOffset || 0) < 120) clearActive();
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: 0 }
    );
    targets.forEach(function (t) {
      io.observe(t);
    });
    // 平滑滚动回到页首时，最后一个 IO 回调可能发生在 y>120 的位置，
    // 之后就再没有事件了；这里在顶部补一次判断，保证高亮真的被清空。
    var topTick = 0;
    function inBand(el) {
      var r = el.getBoundingClientRect();
      var vh = window.innerHeight || 0;
      return r.top < vh * 0.38 && r.bottom > vh * 0.18;
    }
    doc.addEventListener(
      "scroll",
      function () {
        if ((window.pageYOffset || 0) >= 120 || topTick) return;
        topTick = requestAnimationFrame(function () {
          topTick = 0;
          if (window.pageYOffset < 120 && !targets.some(inBand)) clearActive();
        });
      },
      { passive: true }
    );
  }

  /* ---------------------------------------------------------- 代码复制 -- */
  function initCopy() {
    doc.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".copy-btn") : null;
      if (!btn) return;
      var block = btn.closest(".code-block");
      var code = block ? block.querySelector("pre code, pre") : null;
      if (!code) return;
      var text = code.textContent || "";
      var done = function () {
        var old = btn.getAttribute("data-label") || btn.textContent.trim();
        btn.textContent = "已复制";
        btn.classList.add("is-done");
        setTimeout(function () {
          btn.textContent = old;
          btn.classList.remove("is-done");
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {
          fallback(text, done);
        });
      } else {
        fallback(text, done);
      }
    });
    function fallback(text, done) {
      var ta = doc.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
      doc.body.appendChild(ta);
      ta.select();
      try {
        doc.execCommand("copy");
      } catch (err) {}
      doc.body.removeChild(ta);
      done();
    }
  }

  /* ---------------------------------------------------------- 开场加载 -- */
  /* 时序：CSS 首帧即显示（HTML 里就是可见的，不靠 JS 点亮）。
     window.load 后再等满最短 420ms 退场；readyState 已是 complete 时立刻兜底；
     最迟 2.5s 强制退场，慢网/挂起的资源不会把页面钉在开场层。
     退场只做 420ms 的 opacity/transform，结束后 display:none 并移出 DOM，
     动画与合成层一起释放；全程不锁滚动、不遮挡交互超过半秒。 */
  function initBoot() {
    var boot = doc.getElementById("boot");
    if (!boot) return;

    var done = false;
    var start = Date.now();
    var MIN_SHOW = 420;
    var MAX_SHOW = 2500;
    var DECODE_WAIT = 300;
    var cap = null;

    /* 退场前等圆盘头像解码完（上限 DECODE_WAIT），失败也不阻塞退场：
       慢网首帧不会只剩一个空圈；decode 不存在/抛错/超时都直接放行。 */
    function waitAvatar() {
      var img = boot ? boot.querySelector("img.boot__avatar") : null;
      if (!img || typeof img.decode !== "function" || typeof Promise !== "function") {
        return null;
      }
      var dec = null;
      try {
        dec = img.decode();
      } catch (err) {
        return null;
      }
      if (!dec || typeof dec.then !== "function") return null;
      try {
        return Promise.race([
          dec.then(null, function () {}),
          new Promise(function (resolve) {
            setTimeout(resolve, DECODE_WAIT);
          })
        ]);
      } catch (err) {
        return null;
      }
    }

    function release() {
      boot.classList.add("is-done");
      if (boot.parentNode) boot.parentNode.removeChild(boot);
      boot = null;
    }
    function exit() {
      if (done) return;
      done = true;
      if (cap) clearTimeout(cap);
      window.removeEventListener("load", onLoad);
      if (isReduced()) {
        release();
        return;
      }
      boot.classList.add("is-out");
      setTimeout(release, 440);
    }
    function onLoad() {
      var remain = Math.max(0, MIN_SHOW - (Date.now() - start));
      var wait = waitAvatar();
      if (!wait) {
        setTimeout(exit, remain);
        return;
      }
      wait.then(function () {
        setTimeout(exit, remain);
      }, function () {
        setTimeout(exit, remain);
      });
    }

    /* 系统开启「减少动态」：CSS 已 display:none，这里直接把节点摘掉 */
    if (isReduced()) {
      release();
      return;
    }
    cap = setTimeout(exit, MAX_SHOW);

    if (doc.readyState === "complete") {
      onLoad();
    } else {
      window.addEventListener("load", onLoad);
    }
    /* load 之后仍可能被长任务拖住，pageshow（含 bfcache 回退）也兜一次 */
    window.addEventListener("pageshow", function () {
      if (doc.readyState === "complete") onLoad();
    });
  }

  /* ------------------------------------------------------------ toast -- */
  /* 轻量 toast：实色底、无模糊层，role=status / aria-live=polite，1.6s 自消 */
  var toastEl = null;
  var toastTimer = null;
  function showToast(msg, hold) {
    if (!toastEl) {
      toastEl = doc.createElement("div");
      toastEl.className = "toast";
      toastEl.id = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      doc.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    /* 强制回流，保证连续点击也能重放淡入 */
    void toastEl.offsetWidth;
    toastEl.classList.add("is-in");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.classList.remove("is-in");
    }, hold || 1600);
  }

  function selectNode(node) {
    if (!node || !window.getSelection || !doc.createRange) return;
    try {
      var range = doc.createRange();
      range.selectNodeContents(node);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (err) {}
  }

  function legacyCopy(text) {
    var ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
    doc.body.appendChild(ta);
    ta.select();
    var ok = false;
    try {
      ok = doc.execCommand("copy");
    } catch (err) {
      ok = false;
    }
    doc.body.removeChild(ta);
    return ok;
  }

  /* 复制：Clipboard API → execCommand 兜底；都失败时 toast 长驻并选中可复制文本。
     值由调用方传入，DOM 上只有解锁之后才写 data-copy。 */
  function copyText(btn, text, name) {
    if (!text) return;
    var done = function () {
      showToast("已复制" + (name || "内容") + "：" + text);
      if (btn && btn.classList) {
        btn.classList.add("is-done");
        setTimeout(function () {
          btn.classList.remove("is-done");
        }, 1600);
      }
    };
    var failed = function () {
      if (legacyCopy(text)) {
        done();
        return;
      }
      var card = btn && btn.closest ? btn.closest(".contact-card") : null;
      var value = card ? card.querySelector(".contact-card__value") : null;
      showToast("复制失败，请手动选中：" + text, 6000);
      selectNode(value || btn);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, failed);
    } else {
      failed();
    }
  }

  /* ------------------------------------------------------ 联系方式复制 -- */
  /* 两个委托：任意 [data-copy] 按钮 → 复制其值（值由保险箱解锁后写入）；
     [data-copy-public] 按钮 → 复制公开联系方式的字面值（值在 PUBLIC_CONTACT）。
     两套 data 属性刻意分开，公开值不经过保险箱、也不写进 data-copy。 */
  function initContacts() {
    doc.addEventListener("click", function (e) {
      if (!e.target.closest) return;
      var pub = e.target.closest("[data-copy-public]");
      if (pub) {
        e.preventDefault();
        var item = PUBLIC_CONTACT[pub.getAttribute("data-copy-public")];
        if (item) copyText(pub, item.value, item.label);
        return;
      }
      var btn = e.target.closest("[data-copy]");
      if (!btn) return;
      e.preventDefault();
      copyText(
        btn,
        btn.getAttribute("data-copy") || "",
        btn.getAttribute("data-copy-name") || "内容"
      );
    });
  }

  /* ---------------------------------------------------- 联系方式保险箱 -- */
  /* 邮箱是公开联系方式，值直接写在 HTML 上（about 公开卡 / 首页胶囊 / 页脚图标），
     不进密文；这里只保留它的复制文本，供 data-copy-public="email" 用。 */
  var PUBLIC_CONTACT = {
    email: { value: "CS@lynx.us.kg", label: "邮箱" }
  };

  /* 其余 4 个渠道的值只在解密后的内存里出现，页面 / 样式 / 文档里只剩下面这个密文对象：
     PBKDF2-SHA256 · 600000 次 · 16B salt → AES-GCM-256 · 12B iv，
     明文是 UTF-8 NFC 的 JSON（只有 wechat/qq/tg/linuxdo 四个键，不含 email）。
     姓名是唯一口令，GCM 校验失败即姓名错误。
     解锁后把导出的 AES 原始密钥（base64）放 sessionStorage，同标签页跨页免二次输入；
     sessionStorage 不可用（部分 file:// 场景）时静默退化为仅内存，不抛错。 */
  var VAULT = {
    salt: "YGDla/CfdIS9Pet14HAMsA==",
    iv: "cUyyBJwoWiDObN/Y",
    ct:
      "OVTr0qnGG7yejJ0+K1ht7v6HLk4Q0TmRwfiyoVJy9IKC6K5Od8Ow6Cx49OsUOCgV7j/J3+54O83Kcx47j33/SxzjHLNQW00VejNklqVqTEdLM75fKYrECT61+lio9oXLr7I=",
    iterations: 600000,
    store: "sc-vault-key",
    stagger: 55,
    typeMs: 18
  };

  var LOCKED_LABEL = {
    wechat: "微信（需解锁）",
    qq: "QQ（需解锁）",
    linuxdo: "linux.do（需解锁）"
  };

  var vstate = { unlocked: false, data: null, map: null, busy: false, panel: null, lastFocus: null };

  function vaultSubtle() {
    return window.crypto && window.crypto.subtle ? window.crypto.subtle : null;
  }

  function vaultB64dec(b64) {
    var bin = window.atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function vaultB64enc(bytes) {
    var out = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return window.btoa(out);
  }

  function vaultDerive(pass) {
    var sub = vaultSubtle();
    var enc = new TextEncoder();
    return sub
      .importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"])
      .then(function (base) {
        return sub.deriveKey(
          {
            name: "PBKDF2",
            salt: vaultB64dec(VAULT.salt),
            iterations: VAULT.iterations,
            hash: "SHA-256"
          },
          base,
          { name: "AES-GCM", length: 256 },
          true,
          ["decrypt"]
        );
      });
  }

  function vaultDecrypt(key) {
    return vaultSubtle()
      .decrypt({ name: "AES-GCM", iv: vaultB64dec(VAULT.iv) }, key, vaultB64dec(VAULT.ct))
      .then(function (buf) {
        return JSON.parse(new TextDecoder().decode(buf));
      });
  }

  /* 解密结果 → 展示模型。跳转链接由字段现拼，源码里没有明文。 */
  function vaultMap(d) {
    var s = function (v) {
      return v == null ? "" : String(v);
    };
    return {
      wechat: { name: "微信", value: s(d.wechat), copy: s(d.wechat), label: "微信号" },
      qq: {
        name: "QQ",
        value: s(d.qq),
        copy: s(d.qq),
        label: "QQ 号",
        href: "https://wpa.qq.com/msgrd?v=3&uin=" + encodeURIComponent(s(d.qq)) + "&site=qq&menu=yes"
      },
      linuxdo: {
        name: "linux.do",
        value: s(d.linuxdo),
        copy: s(d.linuxdo),
        label: "linux.do 用户名",
        href: "https://linux.do/u/" + encodeURIComponent(s(d.linuxdo).toLowerCase())
      }
    };
  }

  function setMsg(scope, text, isErr) {
    var msg = scope ? scope.querySelector("[data-vault-msg]") : null;
    if (!msg) return;
    msg.textContent = text || "";
    if (isErr) msg.setAttribute("data-tone", "err");
    else msg.removeAttribute("data-tone");
  }

  function setBusy(scope, busy) {
    var btn = scope ? scope.querySelector("[data-vault-submit]") : null;
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? "解密中…" : "解锁";
  }

  function shake(scope) {
    if (!scope || isReduced()) return;
    scope.classList.remove("is-shake");
    void scope.offsetWidth;
    scope.classList.add("is-shake");
    setTimeout(function () {
      scope.classList.remove("is-shake");
    }, 220);
  }

  /* 防连点：200ms 内按钮保持 disabled */
  function cooldown(scope) {
    var btn = scope ? scope.querySelector("[data-vault-submit]") : null;
    if (!btn) return;
    btn.disabled = true;
    setTimeout(function () {
      btn.disabled = false;
      btn.textContent = "解锁";
    }, 200);
  }

  /* 逐字填充（prefers-reduced-motion 下直接写满） */
  function typeValue(el, text, instant) {
    if (!el) return;
    if (instant || isReduced()) {
      el.textContent = text;
      return;
    }
    var i = 0;
    el.textContent = "";
    (function step() {
      i += 1;
      el.textContent = text.slice(0, i);
      if (i < text.length) setTimeout(step, VAULT.typeMs);
    })();
  }

  function revealCards(instant, after) {
    var grid = $("[data-vault-grid]");
    var cards = $$("[data-vault-card]");
    if (!cards.length) {
      if (after) after();
      return;
    }
    if (grid) grid.hidden = false;
    var slow = !instant && !isReduced();
    cards.forEach(function (card, i) {
      var item = vstate.map ? vstate.map[card.getAttribute("data-vault-card")] : null;
      var value = card.querySelector(".contact-card__value");
      card.hidden = false;
      card.classList.remove("is-in");
      if (!slow) {
        card.style.animationDelay = "";
        card.classList.add("is-in");
        if (value && item) value.textContent = item.value;
        return;
      }
      var delay = i * VAULT.stagger;
      card.style.animationDelay = delay + "ms";
      card.classList.add("is-in");
      setTimeout(function () {
        typeValue(value, item ? item.value : "", false);
      }, delay + 80);
    });
    if (after) {
      var wait = slow ? (cards.length - 1) * VAULT.stagger + 260 : 0;
      setTimeout(after, wait);
    }
  }

  function paintUnlocked(instant, after) {
    var map = vstate.map || {};
    $$("[data-vault-card]").forEach(function (card) {
      var item = map[card.getAttribute("data-vault-card")];
      if (!item) return;
      var copy = card.querySelector("[data-vault-copy]");
      if (copy) {
        copy.setAttribute("data-copy", item.copy);
        copy.setAttribute("data-copy-name", item.label);
        copy.setAttribute("aria-label", "复制" + item.label + " " + item.value);
      }
      var link = card.querySelector("[data-vault-href]");
      if (link && item.href) {
        link.setAttribute("href", item.href);
        link.setAttribute("aria-label", item.name + " " + item.value);
      }
    });
    $$("[data-vault-pill],[data-vault-social]").forEach(function (el) {
      var key = el.getAttribute("data-vault-pill") || el.getAttribute("data-vault-social");
      var item = map[key];
      if (!item) return;
      el.classList.remove("is-locked");
      el.setAttribute(
        "aria-label",
        item.name + " " + item.value + (key === "wechat" ? "（点击复制）" : "（点击打开）")
      );
    });
    var relock = $("[data-vault-lock]");
    if (relock) relock.hidden = false;

    var inline = $("[data-vault-inline]");
    if (!inline) {
      revealCards(instant, after);
      return;
    }
    if (instant) {
      inline.hidden = true;
      inline.classList.remove("is-out");
      inline.style.height = "";
      revealCards(true, after);
      return;
    }
    collapseInline(function () {
      revealCards(false, after);
    });
  }

  function collapseInline(done) {
    var inline = $("[data-vault-inline]");
    if (!inline) {
      if (done) done();
      return;
    }
    if (isReduced()) {
      inline.hidden = true;
      if (done) done();
      return;
    }
    var h = inline.offsetHeight;
    inline.style.height = h + "px";
    void inline.offsetHeight;
    inline.classList.add("is-out");
    inline.style.height = "0px";
    setTimeout(function () {
      inline.hidden = true;
      inline.classList.remove("is-out");
      inline.style.height = "";
      if (done) done();
    }, 280);
  }

  function paintLocked() {
    vstate.unlocked = false;
    vstate.data = null;
    vstate.map = null;
    $$("[data-vault-card]").forEach(function (card) {
      card.hidden = true;
      card.classList.remove("is-in");
      card.style.animationDelay = "";
      var value = card.querySelector(".contact-card__value");
      if (value) value.textContent = "";
      var copy = card.querySelector("[data-vault-copy]");
      if (copy) {
        copy.removeAttribute("data-copy");
        copy.removeAttribute("data-copy-name");
        copy.removeAttribute("aria-label");
      }
      var link = card.querySelector("[data-vault-href]");
      if (link) {
        link.removeAttribute("href");
        link.removeAttribute("aria-label");
      }
    });
    var grid = $("[data-vault-grid]");
    if (grid) grid.hidden = true;
    var inline = $("[data-vault-inline]");
    if (inline) {
      inline.hidden = false;
      inline.classList.remove("is-out");
      inline.style.height = "";
      var input = $("[data-vault-input]", inline);
      if (input) input.value = "";
      setMsg(inline, "", false);
    }
    var relock = $("[data-vault-lock]");
    if (relock) relock.hidden = true;
    $$("[data-vault-pill],[data-vault-social]").forEach(function (el) {
      var key = el.getAttribute("data-vault-pill") || el.getAttribute("data-vault-social");
      el.classList.add("is-locked");
      el.setAttribute("aria-label", LOCKED_LABEL[key] || "联系方式（需解锁）");
    });
  }

  function persistKey(key) {
    var sub = vaultSubtle();
    if (!sub || !sub.exportKey) return;
    try {
      sub.exportKey("raw", key).then(
        function (raw) {
          try {
            sessionStorage.setItem(VAULT.store, vaultB64enc(new Uint8Array(raw)));
          } catch (e) {}
        },
        function () {}
      );
    } catch (e) {}
  }

  function vaultUnlock(pass, scope) {
    if (vstate.busy) return;
    if (!vaultSubtle()) {
      setMsg(scope, "当前环境没有 WebCrypto，无法解密（请用本地 http 打开）", true);
      return;
    }
    vstate.busy = true;
    setBusy(scope, true);
    setMsg(scope, "正在解密…", false);
    vaultDerive(pass).then(
      function (key) {
        vaultDecrypt(key).then(
          function (data) {
            vstate.unlocked = true;
            vstate.data = data;
            vstate.map = vaultMap(data);
            vstate.busy = false;
            setBusy(scope, false);
            setMsg(scope, "已解锁", false);
            persistKey(key);
            closePanel();
            paintUnlocked(false, function () {
              var first = $(".contact-card [data-copy]");
              if (first) first.focus({ preventScroll: true });
            });
          },
          function () {
            vstate.busy = false;
            setBusy(scope, false);
            setMsg(scope, "姓名不对，再想想", true);
            shake(scope);
            cooldown(scope);
          }
        );
      },
      function () {
        vstate.busy = false;
        setBusy(scope, false);
        setMsg(scope, "解密失败，稍后重试", true);
        cooldown(scope);
      }
    );
  }

  function vaultRestore() {
    var raw = null;
    try {
      raw = sessionStorage.getItem(VAULT.store);
    } catch (e) {
      raw = null;
    }
    if (!raw) return;
    var sub = vaultSubtle();
    if (!sub) return;
    sub
      .importKey("raw", vaultB64dec(raw), { name: "AES-GCM" }, false, ["decrypt"])
      .then(function (key) {
        return vaultDecrypt(key).then(function (data) {
          vstate.unlocked = true;
          vstate.data = data;
          vstate.map = vaultMap(data);
          paintUnlocked(true, null);
        });
      })
      .catch(function () {
        try {
          sessionStorage.removeItem(VAULT.store);
        } catch (e) {}
      });
  }

  function panelInner() {
    return (
      '<div class="vault__top">' +
      '<span class="vault__badge" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="4.5" y="10.5" width="15" height="10" rx="3"></rect>' +
      '<path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"></path>' +
      '<circle cx="12" cy="15.5" r="1.3"></circle>' +
      "</svg></span>" +
      '<div class="vault__head">' +
      '<h3 class="vault__title" id="vault-pop-title">联系方式已加密</h3>' +
      '<p class="vault__hint">输入我的姓名后解锁</p>' +
      "</div></div>" +
      '<form class="vault__form" data-vault-form novalidate>' +
      '<label class="vault__label" for="vault-pop-name">姓名</label>' +
      '<div class="vault__row">' +
      '<input class="vault__input" id="vault-pop-name" name="vault-name" type="text" autocomplete="off" spellcheck="false" autocapitalize="off" enterkeyhint="go" data-vault-input>' +
      '<button class="vault__submit" type="submit" data-vault-submit>解锁</button>' +
      "</div>" +
      '<p class="vault__msg" role="status" aria-live="polite" data-vault-msg></p>' +
      "</form>"
    );
  }

  function ensurePanel() {
    if (vstate.panel) return vstate.panel;
    var wrap = doc.createElement("div");
    wrap.className = "vault-pop";
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="vault-pop__scrim" data-vault-close></div>' +
      '<div class="vault-pop__panel" role="dialog" aria-modal="true" aria-labelledby="vault-pop-title">' +
      '<button class="vault-pop__x" type="button" data-vault-close aria-label="关闭解锁面板">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>' +
      "</button>" +
      panelInner() +
      "</div>";
    doc.body.appendChild(wrap);
    vstate.panel = wrap;
    return wrap;
  }

  function openPanel(trigger) {
    if (vstate.unlocked) return;
    var inline = $("[data-vault-inline]");
    if (inline) {
      try {
        inline.scrollIntoView({
          block: "center",
          behavior: isReduced() ? "auto" : "smooth"
        });
      } catch (e) {}
      var box = $("[data-vault-input]", inline);
      if (box) {
        setTimeout(function () {
          box.focus({ preventScroll: true });
        }, 160);
      }
      return;
    }
    var panel = ensurePanel();
    vstate.lastFocus = trigger || doc.activeElement;
    panel.hidden = false;
    doc.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      panel.classList.add("is-open");
    });
    setTimeout(function () {
      var input = $("[data-vault-input]", panel);
      if (input) input.focus();
    }, 40);
  }

  function closePanel() {
    var panel = vstate.panel;
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove("is-open");
    doc.body.style.overflow = "";
    var back = vstate.lastFocus;
    vstate.lastFocus = null;
    if (back && back.focus) back.focus({ preventScroll: true });
  }

  function vaultLock() {
    try {
      sessionStorage.removeItem(VAULT.store);
    } catch (e) {}
    paintLocked();
    var inline = $("[data-vault-inline]");
    var input = inline ? $("[data-vault-input]", inline) : null;
    if (input) input.focus({ preventScroll: true });
    showToast("已锁定联系方式");
  }

  function initVault() {
    if (
      !$("[data-vault-inline]") &&
      !$("[data-vault-pill]") &&
      !$("[data-vault-social]") &&
      !$("[data-vault-card]")
    ) {
      return;
    }
    paintLocked();

    doc.addEventListener("submit", function (e) {
      var form = e.target.closest ? e.target.closest("[data-vault-form]") : null;
      if (!form) return;
      e.preventDefault();
      var scope = form.closest("[data-vault-inline],.vault-pop__panel") || doc.body;
      var input = $("[data-vault-input]", form);
      var value = input ? String(input.value) : "";
      if (value.normalize) value = value.normalize("NFC");
      value = value.trim();
      if (!value) {
        setMsg(scope, "先输入姓名", true);
        shake(scope);
        cooldown(scope);
        return;
      }
      vaultUnlock(value, scope);
    });

    doc.addEventListener("click", function (e) {
      if (!e.target.closest) return;
      var el = e.target.closest(
        "[data-vault-pill],[data-vault-social],[data-vault-close],[data-vault-lock]"
      );
      if (!el) return;
      if (el.hasAttribute("data-vault-close")) {
        e.preventDefault();
        closePanel();
        return;
      }
      if (el.hasAttribute("data-vault-lock")) {
        e.preventDefault();
        vaultLock();
        return;
      }
      e.preventDefault();
      if (!vstate.unlocked) {
        openPanel(el);
        return;
      }
      var key = el.getAttribute("data-vault-pill") || el.getAttribute("data-vault-social");
      var item = vstate.map && vstate.map[key];
      if (!item) return;
      if (key === "wechat") {
        copyText(el, item.copy, item.label);
        return;
      }
      if (item.href) window.open(item.href, "_blank", "noopener");
    });

    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && vstate.panel && !vstate.panel.hidden) {
        e.preventDefault();
        closePanel();
      }
    });

    vaultRestore();
  }

  /* ------------------------------------------------------------ 搜索 -- */
  function initSearch() {
    var modal = $("[data-search-modal]");
    if (!modal) return;
    var input = $("[data-search-input]", modal);
    var body = $("[data-search-results]", modal);
    var posts = window.BLOG_POSTS || [];
    var active = -1;
    var results = [];
    var lastFocus = null;

    function esc(s) {
      return String(s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
    function hl(text, q) {
      if (!q) return esc(text);
      var i = text.toLowerCase().indexOf(q.toLowerCase());
      if (i < 0) return esc(text);
      return (
        esc(text.slice(0, i)) +
        "<mark>" +
        esc(text.slice(i, i + q.length)) +
        "</mark>" +
        esc(text.slice(i + q.length))
      );
    }
    function search(q) {
      var query = q.trim().toLowerCase();
      var pool = posts.slice().sort(function (a, b) {
        return a.date < b.date ? 1 : -1;
      });
      if (!query) return pool;
      return pool.filter(function (p) {
        var hay = [p.title, p.excerpt, p.categoryLabel, p.tags.join(" ")]
          .join(" ")
          .toLowerCase();
        return hay.indexOf(query) > -1;
      });
    }
    function render(q) {
      results = search(q);
      active = results.length ? 0 : -1;
      if (!results.length) {
        body.innerHTML =
          '<div class="search-empty">没有匹配「' +
          esc(q) +
          '」的文章。<br>试试「缓存」「HTTP/2」「玻璃」。</div>';
        return;
      }
      var html =
        '<div class="search-hint">' +
        (q.trim() ? "匹配 " + results.length + " 篇" : "全部文章 · " + results.length + " 篇") +
        "</div>";
      results.forEach(function (p, i) {
        html +=
          '<a class="search-result' +
          (i === 0 ? " is-active" : "") +
          '" href="' +
          esc(p.url) +
          '" data-idx="' +
          i +
          '">' +
          '<span class="search-result__title">' +
          hl(p.title, q.trim()) +
          "</span>" +
          '<span class="search-result__meta"><span>' +
          esc(p.categoryLabel) +
          "</span><span>" +
          esc(p.date) +
          "</span><span>" +
          p.minutes +
          " 分钟</span></span></a>";
      });
      body.innerHTML = html;
    }
    function setActive(i) {
      var items = $$(".search-result", body);
      if (!items.length) return;
      active = (i + items.length) % items.length;
      items.forEach(function (el, idx) {
        el.classList.toggle("is-active", idx === active);
      });
      var cur = items[active];
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    }
    var closeTimer = 0;
    var openFrame = 0;
    /* 显式的开关状态：不能用 modal.hidden 判断，淡出的 200ms 里它还是 false，
       这时按 Ctrl/⌘K 会被误判成“已打开”而再关一次 */
    var openState = false;
    function syncTriggers(isOpen) {
      $$("[data-search-open]").forEach(function (b) {
        b.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
    }
    function open() {
      if (openState) return;
      // 先掐掉上一次关闭留下的 hidden 定时器，否则 200ms 内重开会被它重新藏起来
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = 0;
      }
      openState = true;
      lastFocus = doc.activeElement;
      modal.hidden = false;
      if (input) input.value = "";
      render("");
      if (openFrame) cancelAnimationFrame(openFrame);
      openFrame = requestAnimationFrame(function () {
        openFrame = 0;
        if (openState) modal.classList.add("is-open");
      });
      doc.body.style.overflow = "hidden";
      syncTriggers(true);
      setTimeout(function () {
        if (input) input.focus();
      }, 40);
    }
    function close() {
      if (!openState) return;
      openState = false;
      // 掐掉还没执行的开场帧，否则它会在这次关闭之后再把 is-open 贴回去
      if (openFrame) {
        cancelAnimationFrame(openFrame);
        openFrame = 0;
      }
      modal.classList.remove("is-open");
      doc.body.style.overflow = "";
      syncTriggers(false);
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(function () {
        closeTimer = 0;
        // 先藏浮层，再把焦点还给触发器：焦点不能落在一个还在淡出的对话框里
        modal.hidden = true;
        var back = lastFocus;
        lastFocus = null;
        if (back && back.focus) back.focus({ preventScroll: true });
      }, 200);
    }

    var closeBtn = $("[data-search-close]", modal);
    if (closeBtn) closeBtn.addEventListener("click", close);

    $$("[data-search-open]").forEach(function (b) {
      b.addEventListener("click", open);
    });
    modal.addEventListener("click", function (e) {
      if (e.target === modal) close();
    });
    if (input) {
      input.addEventListener("input", function () {
        render(input.value);
      });
    }
    modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive(active + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive(active - 1);
      } else if (e.key === "Enter") {
        var items = $$(".search-result", body);
        if (items[active]) {
          e.preventDefault();
          window.location.href = items[active].getAttribute("href");
        }
      } else if (e.key === "Tab") {
        // 焦点陷阱：输入框 / 关闭按钮 ⇄ 结果区
        var focusables = [input]
          .concat(closeBtn ? [closeBtn] : [])
          .concat($$(".search-result", body));
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && doc.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && doc.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    doc.addEventListener("keydown", function (e) {
      var k = e.key;
      var typing =
        /^(input|textarea|select)$/i.test((doc.activeElement || {}).tagName || "") ||
        (doc.activeElement && doc.activeElement.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && (k === "k" || k === "K")) {
        e.preventDefault();
        openState ? close() : open();
      } else if (k === "/" && !typing && !openState) {
        e.preventDefault();
        open();
      }
    });
  }

  /* ------------------------------------------------------------ 抽屉 -- */
  function initDrawer() {
    var sidebar = $(".sidebar");
    var scrim = $("[data-drawer-scrim]");
    var btn = $("[data-drawer-toggle]");
    if (!sidebar || !btn) return;
    var header = $(".site-header");
    var main = $("#main");
    var footer = $(".site-footer");
    var savedY = 0;
    var scrimTimer = 0;

    function isMobile() {
      return window.matchMedia("(max-width: 1099px)").matches;
    }
    function focusables() {
      return $$('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])', sidebar)
        .filter(function (el) {
          return el.offsetWidth || el.offsetHeight || el.getClientRects().length;
        });
    }
    // 打开时把主内容与页脚置为 inert：焦点和读屏都进不了抽屉背后的页面
    function setBehindInert(on) {
      [main, footer].forEach(function (el) {
        if (!el) return;
        if (on) {
          el.setAttribute("inert", "");
          el.setAttribute("aria-hidden", "true");
        } else {
          el.removeAttribute("inert");
          el.removeAttribute("aria-hidden");
        }
      });
    }
    // iOS Safari 不认 overflow:hidden 锁 body，用 position:fixed + 记录偏移的经典方案
    function lockScroll() {
      savedY = window.pageYOffset || 0;
      doc.body.style.position = "fixed";
      doc.body.style.top = -savedY + "px";
      doc.body.style.left = "0";
      doc.body.style.right = "0";
      doc.body.style.width = "100%";
      doc.body.style.overflow = "hidden";
    }
    function unlockScroll() {
      doc.body.style.position = "";
      doc.body.style.top = "";
      doc.body.style.left = "";
      doc.body.style.right = "";
      doc.body.style.width = "";
      doc.body.style.overflow = "";
      if (savedY) window.scrollTo(0, savedY);
      savedY = 0;
    }
    function open() {
      sidebar.classList.add("is-open");
      btn.setAttribute("aria-expanded", "true");
      if (scrim) {
        if (scrimTimer) {
          clearTimeout(scrimTimer);
          scrimTimer = 0;
        }
        scrim.hidden = false;
        requestAnimationFrame(function () {
          if (!scrim.hidden) scrim.classList.add("is-open");
        });
      }
      lockScroll();
      setBehindInert(true);
      var first = focusables()[0];
      if (first) first.focus({ preventScroll: true });
    }
    function close(restore) {
      if (!sidebar.classList.contains("is-open")) return;
      sidebar.classList.remove("is-open");
      btn.setAttribute("aria-expanded", "false");
      unlockScroll();
      setBehindInert(false);
      if (scrim) {
        scrim.classList.remove("is-open");
        if (scrimTimer) clearTimeout(scrimTimer);
        scrimTimer = setTimeout(function () {
          scrimTimer = 0;
          scrim.hidden = true;
        }, 260);
      }
      if (restore) btn.focus({ preventScroll: true });
    }
    btn.addEventListener("click", function () {
      if (sidebar.classList.contains("is-open")) {
        close(true);
        return;
      }
      // 顶栏隐藏时汉堡反向位移常驻在视口右上；点击等价于先显示顶栏再打开抽屉
      if (header) header.classList.remove("is-hidden");
      open();
    });
    if (scrim)
      scrim.addEventListener("click", function () {
        close(true);
      });
    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sidebar.classList.contains("is-open")) close(true);
    });
    // Tab 在抽屉内循环，别让焦点跑到 inert 的主内容里
    sidebar.addEventListener("keydown", function (e) {
      if (e.key !== "Tab" || !sidebar.classList.contains("is-open")) return;
      var list = focusables();
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && doc.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    sidebar.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a") : null;
      if (a && a.classList.contains("nojs-close")) {
        // 抽屉顶部的「收起导航」：只收抽屉，别去改地址栏 hash
        e.preventDefault();
        if (isMobile()) close(true);
        return;
      }
      if (a && isMobile()) close(false);
    });
    window.addEventListener(
      "resize",
      function () {
        if (!isMobile() && sidebar.classList.contains("is-open")) close(false);
      },
      { passive: true }
    );
    // 无 JS 的 :target 兜底入口若被打开过，这里负责把地址栏 hash 清掉
    if (window.location.hash === "#site-sidebar") {
      try {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch (err) {}
    }
  }

  /* -------------------------------------------------- View Transitions -- */
  // 跨文档过渡只走 CSS 的 @view-transition { navigation: auto }。
  // 这里不再 preventDefault + startViewTransition：两套机制并存会互相抢导航，
  // 且把 location.href 写进 update 回调里一旦抛错就再也回不到原页面。
  function initTransitions() {
    // 只保留 bfcache 恢复时的状态复位（锁过滚动 / 开着浮层的页面可能被整页缓存）
    window.addEventListener("pageshow", function (e) {
      if (!e.persisted) return;
      doc.body.style.position = "";
      doc.body.style.top = "";
      doc.body.style.left = "";
      doc.body.style.right = "";
      doc.body.style.width = "";
      doc.body.style.overflow = "";
      var m = $("[data-search-modal]");
      if (m) {
        m.classList.remove("is-open");
        m.hidden = true;
      }
      var sidebar = $(".sidebar");
      if (sidebar) sidebar.classList.remove("is-open");
      $$("[data-search-open]").forEach(function (b) {
        b.setAttribute("aria-expanded", "false");
      });
      /* bfcache 回来时开场层早就播过了：直接摘掉，别再闪一次 */
      var bootLayer = doc.getElementById("boot");
      if (bootLayer && bootLayer.parentNode) {
        bootLayer.parentNode.removeChild(bootLayer);
      }
    });
  }

  /* ------------------------------------------------- 后台暂停动画 -- */
  // 页面不可见时停掉光球 / 折射层的无限动画，别让后台标签页空转
  function initPauseAnim() {
    function apply() {
      if (doc.hidden) root.setAttribute("data-page-hidden", "");
      else root.removeAttribute("data-page-hidden");
    }
    doc.addEventListener("visibilitychange", apply);
    apply();
  }

  /* ------------------------------------------------------- 列表页筛选 -- */
  function initFilters() {
    var list = $("[data-post-list]");
    if (!list) return;
    var rows = $$(".post-row", list);
    // 只取筛选 chips；.post-row 也带 data-cat，不能用裸 [data-cat] 选择
    var chips = $$(".chip[data-cat]", doc);
    var input = $("[data-filter-input]");
    var count = $("[data-filter-count]");
    var empty = $("[data-filter-empty]");
    var params = new URLSearchParams(window.location.search);
    var state = {
      cat: (params.get("category") || "all").toLowerCase(),
      q: params.get("q") || ""
    };
    if (!chips.some(function (c) {
      return c.getAttribute("data-cat") === state.cat;
    })) {
      state.cat = "all";
    }
    if (input && state.q) input.value = state.q;

    rows.forEach(function (r) {
      r.dataset.search = (
        (r.dataset.title || "") +
        " " +
        (r.dataset.excerpt || "") +
        " " +
        (r.dataset.tags || "") +
        " " +
        (r.dataset.catLabel || "")
      ).toLowerCase();
    });

    function apply(push) {
      var q = state.q.trim().toLowerCase();
      var shown = 0;
      rows.forEach(function (r) {
        var catOk = state.cat === "all" || r.dataset.cat === state.cat;
        var qOk = !q || (r.dataset.search || "").indexOf(q) > -1;
        var ok = catOk && qOk;
        r.hidden = !ok;
        if (ok) shown++;
      });
      chips.forEach(function (c) {
        var on = c.getAttribute("data-cat") === state.cat;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      if (count) count.textContent = shown + " / " + rows.length + " 篇";
      if (empty) empty.hidden = shown !== 0;
      if (push) {
        var url = new URL(window.location.href);
        state.cat === "all" ? url.searchParams.delete("category") : url.searchParams.set("category", state.cat);
        state.q ? url.searchParams.set("q", state.q) : url.searchParams.delete("q");
        try {
          window.history.replaceState(null, "", url);
        } catch (e) {}
      }
    }

    chips.forEach(function (c) {
      c.addEventListener("click", function () {
        state.cat = c.getAttribute("data-cat");
        apply(true);
        var first = list.querySelector(".post-row:not([hidden])");
        if (first && window.matchMedia("(max-width: 760px)").matches) {
          first.scrollIntoView({ block: "nearest" });
        }
      });
    });
    if (input) {
      var t = 0;
      input.addEventListener("input", function () {
        state.q = input.value;
        clearTimeout(t);
        t = setTimeout(function () {
          apply(true);
        }, 90);
      });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          input.value = "";
          state.q = "";
          apply(true);
        }
      });
    }
    // 空态出口：0 篇的筛选（或搜不到）能一键回全部
    var reset = $("[data-filter-reset]");
    if (reset) {
      reset.addEventListener("click", function () {
        state.cat = "all";
        state.q = "";
        if (input) input.value = "";
        apply(true);
        var chipAll = chips.filter(function (c) {
          return c.getAttribute("data-cat") === "all";
        })[0];
        if (chipAll) chipAll.focus();
      });
    }
    apply(false);
  }

  /* ------------------------------------------------------------ SW -- */
  /* 二次访问零请求：sw.js 与页面同目录，register("sw.js") 相对解析，
     在 /blog/ 子路径下也落在正确 scope；file:// 与不支持的环境静默跳过。 */
  function initSW() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "http:" && location.protocol !== "https:") return;
    // 新 SW 装好就让它接管，避免旧 SW 卡住导航（注册失败一律静默）
    var promote = function (worker) {
      if (!worker) return;
      try {
        var ping = function () {
          if (worker.state !== "installed") return;
          try {
            worker.postMessage({ type: "SKIP_WAITING" });
          } catch (err) {}
        };
        worker.addEventListener("statechange", ping);
        ping();
      } catch (err) {}
    };
    var reg = function () {
      try {
        navigator.serviceWorker
          .register("sw.js")
          .then(function (registration) {
            if (!registration) return;
            promote(registration.installing || registration.waiting);
            try {
              registration.addEventListener("updatefound", function () {
                promote(registration.installing);
              });
            } catch (err) {}
          })
          .catch(function () {});
      } catch (err) {}
    };
    if (doc.readyState === "complete") reg();
    else window.addEventListener("load", reg, { once: true });
  }


  /* ------------------------------------------------------ 轻量交互 -- */
  /* 名片 tilt + 按钮磁吸：仅桌面精确指针，rAF 节流，只写 transform；
     头像点击旋转 + toast。reduced-motion 全部关闭，无常驻动画循环。 */
  function initPlay() {
    var avatar = $(".idcard__avatar");
    if (avatar) {
      var clicks = 0;
      var msgs = ["你好，我是 SinleyCoooper", "别戳了，头发会乱", "再戳就转晕了", "好吧，你赢了"];
      avatar.addEventListener("click", function () {
        clicks++;
        if (!isReduced()) {
          avatar.classList.remove("is-spin");
          void avatar.offsetWidth;
          avatar.classList.add("is-spin");
        }
        toast(msgs[Math.min(clicks - 1, msgs.length - 1)]);
      });
    }
    if (isReduced() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    var card = $(".idcard");
    if (card) {
      var raf = 0, px = 0, py = 0;
      card.addEventListener("pointermove", function (e) {
        px = e.clientX; py = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          var r = card.getBoundingClientRect();
          var x = (px - r.left) / r.width - 0.5;
          var y = (py - r.top) / r.height - 0.5;
          card.style.transform =
            "perspective(900px) rotateX(" + (-y * 4).toFixed(2) + "deg) rotateY(" + (x * 5).toFixed(2) + "deg)";
        });
      }, { passive: true });
      card.addEventListener("pointerleave", function () { card.style.transform = ""; }, { passive: true });
    }
    $$(".idcard__actions .btn").forEach(function (btn) {
      var raf = 0, px = 0, py = 0;
      btn.addEventListener("pointermove", function (e) {
        px = e.clientX; py = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          var r = btn.getBoundingClientRect();
          var x = (px - r.left - r.width / 2) / r.width;
          var y = (py - r.top - r.height / 2) / r.height;
          btn.style.transform = "translate(" + (x * 6).toFixed(1) + "px," + (y * 4 - 2).toFixed(1) + "px)";
        });
      }, { passive: true });
      btn.addEventListener("pointerleave", function () { btn.style.transform = ""; }, { passive: true });
    });
  }

  /* --------------------------------------------------- 目录折叠（窄屏） -- */
  /* 文章页的 <details data-toc> 承载「本页目录」：≥1280px 恒展开（CSS 隐藏 summary），
     ≤1279px 默认收起成一条 44px 高的抽屉头，点一下展开。只有极少行，且不碰 initToc 的滚动高亮。 */
  function initTocFold() {
    var toc = $("[data-toc]");
    if (!toc) return;
    var mq = window.matchMedia("(max-width: 1279px)");
    if (mq.matches) toc.open = false;
    var widen = function () {
      if (!mq.matches) toc.open = true;
    };
    if (mq.addEventListener) mq.addEventListener("change", widen);
    else if (mq.addListener) mq.addListener(widen);
  }

  /* ------------------------------------------------------------ 启动 -- */
  function boot() {
    initTheme();
    initHeader();
    initPointerGlow();
    initReveal();
    initTyping();
    initPlay();
    initVisitor();
    initProgress();
    initToc();
    initTocFold();
    initCopy();
    initBoot();
    initContacts();
    initVault();
    initSearch();
    initDrawer();
    initFilters();
    initTransitions();
    initPauseAnim();
    initSW();
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();

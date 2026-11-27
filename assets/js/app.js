/* ============================================================================
 * app.js — SinleyCoooper 博客交互层
 * 原则：
 *  1) 只有一个 rAF 循环，只在指针移动时运行，200ms 空闲自动停；
 *  2) 滚动监听全部 passive，回写只在 rAF 内发生，scroll 回调里不读布局；
 *  3) 入场 / 顶栏 / TOC 用 IntersectionObserver，不用 scroll 计算；
 *  4) 无框架、无依赖、无外部请求，file:// 可直接运行。
 * ========================================================================== */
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
    var lines = (host.getAttribute("data-lines") || "For what?")
      .split("|")
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    if (!lines.length) lines = ["For what?"];

    // reduced-motion：直接显示第一条，不逐字、不留光标
    if (isReduced()) {
      out.textContent = lines[0];
      if (caret) caret.style.display = "none";
      return;
    }
    // 单行循环：逐字打出 → 停 1.6s → 逐字退格 → 下一条（高度由 CSS clamp 预留）
    var li = 0;
    var ci = 0;
    var dir = 1;
    var timer = 0;

    function step() {
      var line = lines[li];
      if (dir > 0) {
        ci++;
        out.textContent = line.slice(0, ci);
        if (ci >= line.length) {
          dir = -1;
          timer = setTimeout(step, 1600);
          return;
        }
        timer = setTimeout(step, 62 + Math.random() * 44);
        return;
      }
      ci--;
      out.textContent = line.slice(0, Math.max(0, ci));
      if (ci <= 0) {
        dir = 1;
        li = (li + 1) % lines.length;
        timer = setTimeout(step, 240);
        return;
      }
      timer = setTimeout(step, 26);
    }

    doc.addEventListener("visibilitychange", function () {
      clearTimeout(timer);
      if (!doc.hidden) timer = setTimeout(step, 400);
    });
    timer = setTimeout(step, 500);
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
    var cap = null;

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
      setTimeout(exit, Math.max(0, MIN_SHOW - (Date.now() - start)));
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

  /* ------------------------------------------------------ 联系方式复制 -- */
  /* 单一委托：任意 [data-copy] 按钮 → 复制其值。
     成功：轻量 toast（role=status，1.6s 自动消失），不新增模糊层。
     失败：toast 提示 + 把值文本选中，用户可直接 Ctrl/⌘+C。 */
  function initContacts() {
    var toastEl = null;
    var toastTimer = null;

    function toast(msg, hold) {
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

    /* 复制失败：优先选中卡片里那行值；胶囊/页脚没有值文本时，
       toast 停留 6s 且自身可选中，用户能长按取走 */
    function failed(btn, text) {
      var card = btn.closest(".contact-card");
      var value = card ? card.querySelector(".contact-card__value") : null;
      toast("复制失败，请手动选中：" + text, 6000);
      selectNode(value || btn);
    }

    function copied(btn, text) {
      var name = btn.getAttribute("data-copy-name") || "内容";
      toast("已复制" + name + "：" + text);
      btn.classList.add("is-done");
      setTimeout(function () {
        btn.classList.remove("is-done");
      }, 1600);
    }

    doc.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-copy]") : null;
      if (!btn) return;
      e.preventDefault();
      var text = btn.getAttribute("data-copy") || "";
      if (!text) return;

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () {
            copied(btn, text);
          },
          function () {
            if (legacyCopy(text)) {
              copied(btn, text);
            } else {
              failed(btn, text);
            }
          }
        );
      } else if (legacyCopy(text)) {
        copied(btn, text);
      } else {
        failed(btn, text);
      }
    });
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

  /* ------------------------------------------------------------ 启动 -- */
  function boot() {
    initTheme();
    initHeader();
    initPointerGlow();
    initReveal();
    initTyping();
    initProgress();
    initToc();
    initCopy();
    initBoot();
    initContacts();
    initSearch();
    initDrawer();
    initFilters();
    initTransitions();
    initPauseAnim();
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();

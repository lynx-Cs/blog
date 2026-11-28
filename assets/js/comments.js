/* ============================================================================
 * comments.js — 评论区的按需加载层（Waline，Waline Server 跑在 Cloudflare Workers）
 *
 * 设计目标：
 *  1) 站点首屏仍然零第三方请求：只有含 #waline 的 4 篇文章页会引入本文件，
 *     而且脚本 / 样式要等评论区接近视口（rootMargin 300px）才注入；
 *  2) 配置未填（serverURL 仍是 __ 占位符）时保持完全静态：不请求任何外部资源，
 *     容器里给一行克制的说明，console.info 一次，绝不抛错；
 *  3) 网络或 CDN 失败时给一行说明 + 公开邮箱兜底（mailto），不留白屏；
 *  4) 同一页只初始化一次，主题切换只同步属性，不重建实例。
 *
 * 配置：把 serverURL / turnstileSiteKey 换成自己的值，然后 node tools/build.mjs。
 * ========================================================================== */
(function () {
  "use strict";

  var WALINE_CONFIG = {
    serverURL: "__WALINE_SERVER_URL__",
    lang: "zh-CN",
    turnstileSiteKey: "__TURNSTILE_SITE_KEY__",
    cdn: "https://cdn.jsdelivr.net/npm/@waline/client@3.5.7/dist/"
  };

  var MOUNT_ID = "waline";
  /* 公开邮箱：兜底文案里的可点击入口（mailto），不再指向需要解锁的「关于」页 */
  var PUBLIC_EMAIL = "CS@lynx.us.kg";

  function mailHint() {
    var frag = document.createDocumentFragment();
    frag.appendChild(document.createTextNode("也可以直接发邮件到 "));
    var a = document.createElement("a");
    a.href = "mailto:" + PUBLIC_EMAIL;
    a.textContent = PUBLIC_EMAIL;
    frag.appendChild(a);
    frag.appendChild(document.createTextNode("。"));
    return frag;
  }

  var mount = document.getElementById(MOUNT_ID);
  if (!mount) return;

  var logged = false;
  function infoOnce(msg) {
    if (logged) return;
    logged = true;
    try {
      console.info("[comments] " + msg);
    } catch (e) {}
  }

  function isPlaceholder(value) {
    return typeof value !== "string" || value.slice(0, 2) === "__" || value.indexOf("__") > -1;
  }

  /* 容器内的静态提示：文本由本文件控制，兜底入口是公开邮箱 mailto 链接 */
  function showState(text, withHint) {
    var p = document.createElement("p");
    p.className = "comments__state";
    p.textContent = text;
    if (withHint) p.appendChild(mailHint());
    mount.textContent = "";
    mount.appendChild(p);
  }

  /* ---------------------------------------------------------- 未配置状态 -- */
  if (isPlaceholder(WALINE_CONFIG.serverURL)) {
    showState("评论服务尚未配置（serverURL 占位符）", false);
    infoOnce("WALINE_CONFIG.serverURL 仍是占位符，评论区不加载任何外部脚本。");
    return;
  }

  /* ------------------------------------------------------------ 主题同步 -- */
  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  /* Waline 3 的 dark 选项传选择器，深色变量由它生成的 CSS 选择器决定；
     这里的 MutationObserver 只做本地同步（容器属性 + 已挂载的 .waline 根），
     不重建实例、不改 app.js 的主题逻辑。 */
  function syncTheme() {
    var theme = currentTheme();
    mount.setAttribute("data-waline-theme", theme);
    var root = mount.querySelector(".waline");
    if (root) root.setAttribute("data-waline-theme", theme);
  }
  syncTheme();
  if (window.MutationObserver) {
    new MutationObserver(syncTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"]
    });
  }

  /* -------------------------------------------------------------- 加载 -- */
  var started = false;
  var instance = null;

  function fail() {
    showState("评论加载失败，可能是网络或 CDN 被拦截。", true);
    try {
      console.warn("[comments] Waline 脚本加载失败，已提示可用邮箱联系。");
    } catch (e) {}
  }

  function boot() {
    var Waline = window.Waline;
    if (!Waline || typeof Waline.init !== "function") {
      fail();
      return;
    }
    var options = {
      el: "#" + MOUNT_ID,
      serverURL: WALINE_CONFIG.serverURL,
      lang: WALINE_CONFIG.lang,
      dark: 'html[data-theme="dark"]',
      reaction: false,
      search: false,
      pageview: false,
      comment: true,
      login: "enable",
      requiredMeta: ["nick"],
      imageUploader: false,
      meta: ["nick", "mail", "link"]
    };
    if (!isPlaceholder(WALINE_CONFIG.turnstileSiteKey)) {
      options.turnstileKey = WALINE_CONFIG.turnstileSiteKey;
    }
    try {
      instance = Waline.init(options);
      syncTheme();
    } catch (e) {
      fail();
    }
  }

  function loadComments() {
    if (started) return;
    started = true;
    showState("正在加载评论…", false);

    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = WALINE_CONFIG.cdn + "waline.css";
    document.head.appendChild(css);

    var js = document.createElement("script");
    js.src = WALINE_CONFIG.cdn + "waline.js";
    js.async = true;
    js.onload = boot;
    js.onerror = fail;
    document.body.appendChild(js);
  }

  /* 接近视口才注入：首页 / 列表页永远不会走到这里（它们没有 #waline） */
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            io.disconnect();
            loadComments();
            return;
          }
        }
      },
      { rootMargin: "300px 0px" }
    );
    io.observe(mount);
  } else {
    loadComments();
  }

  /* 部分浏览器会在 bfcache 恢复时丢掉观察器回调：兜底再问一次可见性 */
  window.addEventListener("pageshow", function (event) {
    if (!event.persisted || started) return;
    var rect = mount.getBoundingClientRect();
    if (rect.top < (window.innerHeight || 0) + 300) loadComments();
  });
})();

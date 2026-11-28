/* ============================================================================
 * contact.js — 留言表单（同源 Pages Function；静态托管下自动降级到邮件）
 *
 *  1) 端点只有一个常量 CONTACT_ENDPOINT = "./api/contact"，同时写到 form 的 action 上，
 *     没 JS 时浏览器也能原生 POST（Pages Function 接受表单编码与 JSON）；
 *  2) 同源端点由 functions/api/contact.js 处理；纯静态托管（没有 Functions 运行时）
 *     下它会 404 并返回非 JSON，前端据此提示「留言暂时发不出去」并给出公开邮箱；
 *  3) 蜜罐字段 company 有值 → 静默成功，不发送（给爬虫/自动填充留的坑）；
 *  4) Turnstile 只在 site key 非占位时注入脚本并渲染，占位状态零外部请求；
 *  5) 任何失败都给公开邮箱兜底（mailto），不吞错误。
 *
 * 兜底：若需第三方转发，可把 CONTACT_ENDPOINT 换成 Formspree 的
 *   "https://formspree.io/f/<id>"，其余逻辑不用改（它也接受同样字段的 JSON）。
 * ========================================================================== */
(function () {
  "use strict";

  var CONTACT_ENDPOINT = "./api/contact";
  /* 真实 site key（域名 lynx.us.kg / blog-9q3.pages.dev 已在 Turnstile 后台白名单）。
     留 "__ 占位" 的写法（以 __ 开头或含 __）则 isPlaceholder 判定为占位 → 不渲染控件、零外部请求。 */
  var TURNSTILE_SITE_KEY = "0x4AAAAAAGWvw0u_IqAMOU9G";
  var TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  /* 公开邮箱：失败兜底的可点击入口（mailto） */
  var PUBLIC_EMAIL = "CS@lynx.us.kg";
  /* 端点不可用时的固定文案（前半句 + 邮箱链接 + 「。」拼在一起） */
  var OFFLINE_LEAD = "留言暂时发不出去，";

  function mailHint() {
    var frag = document.createDocumentFragment();
    frag.appendChild(document.createTextNode("直接发邮件到 "));
    var a = document.createElement("a");
    a.href = "mailto:" + PUBLIC_EMAIL;
    a.textContent = PUBLIC_EMAIL;
    frag.appendChild(a);
    frag.appendChild(document.createTextNode("。"));
    return frag;
  }

  var form = document.querySelector("[data-contact-form]");
  if (!form) return;

  var statusEl = form.querySelector("[data-contact-status]");
  var submitBtn = form.querySelector("[data-contact-submit]");
  var slot = form.querySelector("[data-turnstile-slot]");
  var busy = false;
  var logged = false;
  var widgetId = null;

  function infoOnce(msg) {
    if (logged) return;
    logged = true;
    try {
      console.info("[contact] " + msg);
    } catch (e) {}
  }

  function isPlaceholder(value) {
    return typeof value !== "string" || value.slice(0, 2) === "__" || value.indexOf("__") > -1;
  }

  /* 端点唯一来源：JS 与 HTML 的 action 指向同一个字符串 */
  form.setAttribute("action", CONTACT_ENDPOINT);

  function setStatus(text, tone, withHint) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.setAttribute("data-tone", tone || "info");
    if (withHint) statusEl.appendChild(mailHint());
  }

  function field(name) {
    return form.elements.namedItem(name);
  }

  function markInvalid(el, invalid) {
    if (!el) return;
    if (invalid) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }

  function readValues() {
    var get = function (name) {
      var el = field(name);
      return el && typeof el.value === "string" ? el.value.trim() : "";
    };
    return {
      name: get("name"),
      email: get("email"),
      topic: get("topic"),
      message: get("message"),
      company: get("company")
    };
  }

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function validate(values) {
    var nameEl = field("name");
    var mailEl = field("email");
    var msgEl = field("message");
    var ok = true;

    if (!values.name) {
      markInvalid(nameEl, true);
      ok = false;
    } else markInvalid(nameEl, false);

    if (!EMAIL_RE.test(values.email)) {
      markInvalid(mailEl, true);
      ok = false;
    } else markInvalid(mailEl, false);

    if (values.message.length < 10) {
      markInvalid(msgEl, true);
      setStatus("留言至少写 10 个字，方便我判断问题。", "err", false);
      msgEl && msgEl.focus();
      return false;
    }
    markInvalid(msgEl, false);

    if (!ok) {
      setStatus("昵称填一下，邮箱要写成 name@example.com 这种格式。", "err", false);
      (!values.name ? nameEl : mailEl) && (!values.name ? nameEl : mailEl).focus();
      return false;
    }
    if (values.message.length > 1000) {
      setStatus("留言超过 1000 字了，麻烦删减一下。", "err", false);
      return false;
    }
    return true;
  }

  function setBusy(next) {
    busy = next;
    if (submitBtn) {
      submitBtn.disabled = next;
      submitBtn.textContent = next ? "发送中…" : "发送留言";
    }
    if (next) form.setAttribute("aria-busy", "true");
    else form.removeAttribute("aria-busy");
  }

  /* Turnstile 把 token 同时写在控件内的隐藏 input（name=cf-turnstile-response）上，
     它是 widgetId 不可用时的权威兜底：getResponse 为空（widgetId 未接住 / 已失效）就读它。 */
  function tokenInput() {
    return form.querySelector('input[name="cf-turnstile-response"]');
  }

  function clearTokenFallback() {
    var input = tokenInput();
    if (!input) return;
    try {
      input.value = "";
    } catch (e) {}
  }

  function turnstileToken() {
    var token = "";
    if (widgetId !== null && window.turnstile && typeof window.turnstile.getResponse === "function") {
      try {
        token = window.turnstile.getResponse(widgetId) || "";
      } catch (e) {
        token = "";
      }
    }
    if (!token) {
      var input = tokenInput();
      token = (input && input.value) || "";
    }
    return token;
  }

  function resetTurnstile() {
    if (!window.turnstile || typeof window.turnstile.reset !== "function") return;
    try {
      if (widgetId !== null) window.turnstile.reset(widgetId);
      /* widgetId 已被 expired/error 回调作废时，全量复位这一个控件，避免用户卡在过期 token */
      else if (slot && slot.firstChild) window.turnstile.reset();
    } catch (e) {}
  }

  /* 端点不可用（404 / 非 JSON / 5xx）：不抛到控制台，直接把邮件兜底写在状态区 */
  function offline(reason) {
    setBusy(false);
    setStatus(OFFLINE_LEAD, "err", true);
    infoOnce("同源端点 " + CONTACT_ENDPOINT + " 不可用（" + reason + "），已提示邮件兜底。");
  }

  function send(values) {
    setBusy(true);
    setStatus("正在发送…", "info", false);

    var payload = {
      name: values.name,
      email: values.email,
      topic: values.topic,
      message: values.message
    };
    var token = turnstileToken();
    if (token) payload["cf-turnstile-response"] = token;

    fetch(CONTACT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        return res.text().then(function (raw) {
          var body = null;
          try {
            body = JSON.parse(raw);
          } catch (e) {
            body = null;
          }
          return { ok: res.ok, status: res.status, body: body };
        });
      })
      .then(function (r) {
        /* 只有「2xx + JSON { ok: true }」才算发出；静态宿主返回的 404 HTML 走兜底 */
        if (!r.ok || !r.body || r.body.ok !== true) {
          /* 服务端有明确原因（如 400「人机校验未通过」）就直接显示原文，不吞成通用文案 */
          var reason = r.body && typeof r.body.error === "string" ? r.body.error.trim() : "";
          if (reason) {
            setBusy(false);
            setStatus(reason + "，可以重试一次；", "err", true);
            /* 校验失败/token 过期 → 复位控件，让用户重新过一遍人机校验 */
            resetTurnstile();
            return;
          }
          offline(r.status ? "HTTP " + r.status : "响应异常");
          return;
        }
        form.reset();
        setBusy(false);
        /* 后端没有发信通道、把留言写进 D1 时返回 { ok: true, queued: true } */
        if (r.body.queued === true) {
          setStatus("留言已收到，会尽快回复", "ok", false);
        } else {
          setStatus("留言已发送，谢谢。我会在一两天内回复。", "ok", false);
        }
        resetTurnstile();
      })
      .catch(function () {
        offline("网络异常");
      });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (busy) return;

    var values = readValues();

    /* 蜜罐：机器人填了 company，直接当作成功，不发请求 */
    if (values.company) {
      form.reset();
      setStatus("留言已收到。", "ok", false);
      return;
    }

    if (!validate(values)) return;

    send(values);
  });

  /* ------------------------------------------------------------ Turnstile -- */
  /* sitekey 有效 → 显式 render 到 [data-turnstile-slot]，widgetId 供 getResponse/reset 使用；
     任何一步失败（脚本被拦、render 抛错、控件自身报错）都只 console.info 一条，
     提交照旧发出去，由服务端 400「人机校验未通过」文案兜底，不会静默卡死。 */
  function mountTurnstile() {
    if (!slot) return;
    if (isPlaceholder(TURNSTILE_SITE_KEY)) {
      /* 留 __ 占位则不启用控件：零外部请求 */
      slot.hidden = true;
      return;
    }

    var script = document.createElement("script");
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.defer = true;
    script.onerror = function () {
      infoOnce("Turnstile 脚本加载失败（网络被拦？），提交将由服务端校验兜底。");
    };
    script.onload = function () {
      if (!window.turnstile || typeof window.turnstile.render !== "function") {
        infoOnce("Turnstile 未就绪（window.turnstile.render 缺失），提交将由服务端校验兜底。");
        return;
      }
      try {
        /* render 的返回值必须落进外层闭包的 widgetId，getResponse/reset 都靠它 */
        var renderedId = window.turnstile.render(slot, {
          sitekey: TURNSTILE_SITE_KEY,
          language: "zh-cn",
          theme: document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark",
          "error-callback": function () {
            /* 控件报错：作废 widgetId 与兜底 token，下次提交不拿陈旧值 */
            widgetId = null;
            clearTokenFallback();
            infoOnce("Turnstile 控件报错（域名未授权或网络被拦），提交将由服务端 400 文案兜底。");
            return true; /* 返回 true 抑制 Turnstile 自带的弹窗 */
          },
          "expired-callback": function () {
            widgetId = null;
            clearTokenFallback();
            infoOnce("Turnstile token 已过期，已允许重新校验。");
          }
        });
        widgetId = renderedId === undefined || renderedId === null ? null : renderedId;
      } catch (e) {
        widgetId = null;
        infoOnce("Turnstile render 失败：" + (e && e.message ? e.message : e) + "，提交将由服务端 400 文案兜底。");
      }
    };
    document.head.appendChild(script);
  }

  mountTurnstile();
})();

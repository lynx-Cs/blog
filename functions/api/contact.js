/* ============================================================================
 * functions/api/contact.js — 留言表单的后端（Cloudflare Pages Function）
 *
 * 部署在 Cloudflare Pages 上时自动生效：静态站与 /api/contact 同源，
 *   前端（contact.html 的 <form action="api/contact"> 与 assets/js/contact.js 的
 *   CONTACT_ENDPOINT = "./api/contact"）直接 POST 到这里，不需要任何第三方表单服务。
 *
 * 静态托管（无 Functions 运行时）时本文件不参与运行，前端收到 404 / 非 JSON 后
 *   自己降级成「直接发邮件」提示，不会崩。若需要第三方转发兜底，把前端
 *   CONTACT_ENDPOINT 换成 Formspree 的 https://formspree.io/f/<id> 即可，字段名一致。
 *
 * 需要配置的环境变量（Pages 项目 → Settings → Environment variables）：
 *    TURNSTILE_SECRET   可选；填了就强制校验 Turnstile token
 *    RESEND_API_KEY     可选；有则用 Resend HTTP API 发信（推荐）
 *    CONTACT_TO         收件地址
 *    CONTACT_FROM       发件地址（Resend 需已验证域名）
 *    SITE_ORIGIN        允许的源，如 https://blog.example.com（可逗号分隔多个）
 *    EMAIL              可选；没有 RESEND_API_KEY 时回退到 Cloudflare Email Service
 *                       绑定（wrangler.toml: [[send_email]] / binding "EMAIL"）
 *    DB                 可选；D1 绑定（变量名必须是 DB）。没有任何发信通道时，
 *                       留言落库到 contact_messages 表，仍返回 200 { ok: true, queued: true }
 *
 * 投递三级策略（按顺序尝试，都没有可用通道才算失败）：
 *   1) RESEND_API_KEY → Resend HTTP API 发信（优先）；
 *   2) EMAIL 绑定 → Cloudflare Email Service 发信；
 *   3) DB（D1）→ 写 contact_messages 表，返回 { ok: true, queued: true }；
 *   4) 三者都没有（或 D1 写入异常）→ { ok: false, error } 502，前端提示改用邮件兜底。
 *
 * 返回：{ ok: true } / { ok: true, queued: true } / { ok: false, error: "..." }，全部 JSON。
 * ========================================================================== */

const MAX_BODY = 16 * 1024;
const TOPICS = ["合作", "纠错", "提问", "其他"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function originAllowed(request, env) {
  const allowed = String(env.SITE_ORIGIN || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!allowed.length) return true; // 未配置时不做同源限制（README 里写清了）
  const origin = request.headers.get("Origin");
  if (!origin) return true; // 部分客户端不带 Origin（如 curl），由 Turnstile/长度校验兜底
  return allowed.includes(origin);
}

async function verifyTurnstile(token, secret, ip) {
  if (!token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form
    });
    const data = await res.json();
    return data && data.success === true;
  } catch (err) {
    return false;
  }
}

function buildText(fields) {
  return [
    "站点留言",
    "",
    `昵称：${fields.name}`,
    `邮箱：${fields.email}`,
    `主题：${fields.topic}`,
    "",
    fields.message,
    "",
    "---",
    "由 contact.html 表单提交"
  ].join("\n");
}

async function sendWithResend(env, fields, text) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.CONTACT_FROM,
      to: [env.CONTACT_TO],
      reply_to: fields.email,
      subject: `[留言/${fields.topic}] ${fields.name}`,
      text
    })
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Resend ${res.status}: ${detail.slice(0, 200)}`);
  }
}

function hasEmailBinding(env) {
  return !!env.EMAIL && typeof env.EMAIL.send === "function";
}

async function sendWithBinding(env, fields, text) {
  if (!hasEmailBinding(env)) {
    throw new Error("没有可用的发信通道（缺 RESEND_API_KEY 或 EMAIL 绑定）");
  }
  await env.EMAIL.send({
    to: env.CONTACT_TO,
    from: env.CONTACT_FROM,
    subject: `[留言/${fields.topic}] ${fields.name}`,
    text,
    replyTo: fields.email
  });
}

/* 第三级：没有发信通道时落库。表结构见 cloudflare/pages/contact-schema.sql。
   参数化绑定，字段长度已在上面校验 / 截断；任何异常都吞掉并返回 false，
   由调用方回落到「发信失败」提示，接口绝不以 500 结束。 */
async function saveToDb(env, fields, request) {
  if (!env.DB || typeof env.DB.prepare !== "function") return false;
  try {
    const ip = (request.headers.get("CF-Connecting-IP") || "").slice(0, 64);
    const ua = (request.headers.get("User-Agent") || "").slice(0, 300);
    await env.DB.prepare(
      "INSERT INTO contact_messages (name, email, topic, message, ip, ua) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(fields.name, fields.email, fields.topic || "其他", fields.message, ip, ua)
      .run();
    return true;
  } catch (err) {
    try {
      console.error("[contact] D1 落库失败：", err && err.message ? err.message : String(err));
    } catch (e) {}
    return false;
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return json({ ok: false, error: "method not allowed" }, 405);
  }

  if (!originAllowed(request, env)) {
    return json({ ok: false, error: "origin not allowed" }, 403);
  }

  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY) {
    return json({ ok: false, error: "payload too large" }, 413);
  }

  let raw;
  try {
    raw = await request.text();
  } catch (err) {
    return json({ ok: false, error: "unreadable body" }, 400);
  }
  if (raw.length > MAX_BODY) {
    return json({ ok: false, error: "payload too large" }, 413);
  }

  let data;
  const type = request.headers.get("Content-Type") || "";
  try {
    if (type.includes("application/json")) {
      data = JSON.parse(raw || "{}");
    } else {
      data = Object.fromEntries(new URLSearchParams(raw));
    }
  } catch (err) {
    return json({ ok: false, error: "invalid body" }, 400);
  }

  const str = (v) => (typeof v === "string" ? v.trim() : "");
  const fields = {
    name: str(data.name).slice(0, 40),
    email: str(data.email).slice(0, 120),
    topic: str(data.topic),
    message: str(data.message).slice(0, 1200),
    company: str(data.company)
  };

  // 蜜罐命中：假装成功，避免告诉机器人它被拦了
  if (fields.company) return json({ ok: true });

  if (!fields.name || !EMAIL_RE.test(fields.email)) {
    return json({ ok: false, error: "昵称或邮箱格式不对" }, 400);
  }
  if (fields.message.length < 10 || fields.message.length > 1000) {
    return json({ ok: false, error: "留言长度需在 10–1000 字之间" }, 400);
  }
  if (TOPICS.indexOf(fields.topic) === -1) fields.topic = "其他";

  if (env.TURNSTILE_SECRET) {
    const token = str(data["cf-turnstile-response"]);
    const ip = request.headers.get("CF-Connecting-IP") || "";
    const passed = await verifyTurnstile(token, env.TURNSTILE_SECRET, ip);
    if (!passed) return json({ ok: false, error: "人机校验未通过" }, 400);
  }

  const text = buildText(fields);
  let failure = null;

  if (env.RESEND_API_KEY) {
    try {
      await sendWithResend(env, fields, text);
      return json({ ok: true });
    } catch (err) {
      failure = err;
    }
  }

  if (hasEmailBinding(env)) {
    try {
      await sendWithBinding(env, fields, text);
      return json({ ok: true });
    } catch (err) {
      failure = failure || err;
    }
  }

  if (await saveToDb(env, fields, request)) {
    return json({ ok: true, queued: true });
  }

  try {
    console.error(
      "[contact] 没有可用的发信通道，留言未保存：",
      failure && failure.message ? failure.message : "缺 RESEND_API_KEY / EMAIL / DB"
    );
  } catch (e) {}
  return json({ ok: false, error: "发信失败，请稍后再试" }, 502);
}

/* 预检（迁 CF Pages 后用同源请求其实不会触发，留着方便将来跨域） */
export async function onRequestOptions(context) {
  const { env } = context;
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": String(env.SITE_ORIGIN || "").split(",")[0].trim(),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400"
    }
  });
}

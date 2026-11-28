#!/usr/bin/env node
/* ============================================================================
 * tools/build.mjs — 一条命令重建静态站点的可交付产物
 *
 *   node tools/build.mjs
 *
 * 做四件事：
 *  1) 图片：缺 assets/img/avatar-{96,192}.{webp,jpg} 时用 Pillow 从 avatar.jpg 生成；
 *  2) 压缩：style.css → style.min.css、app.js/posts.js → *.min.js；
 *  3) 版本：把 2026-11-28-<app.min.js + sw.js 前 8 位 hash> 注入 sw.js；
 *  4) 体检：HTML 只做无风险清理（注释 / 空行），并打印体积表。
 *
 * 只依赖站点外已装的 clean-css-cli / terser（不写进站点依赖）：
 *   npm i --prefix /root/.build-tools clean-css-cli terser
 * 可用 BUILD_TOOLS=<前缀> 覆盖，前缀下需有 node_modules/.bin/{cleancss,terser}。
 * ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const TOOLS = process.env.BUILD_TOOLS || "/root/.build-tools";
const BIN = path.join(TOOLS, "node_modules", ".bin");

const PAGES = [
  "index.html",
  "posts.html",
  "about.html",
  "post-two-pointers.html",
  "post-cache-aside.html",
  "post-http2.html",
  "post-ios-glass.html",
  "contact.html"
];

const abs = (p) => path.join(ROOT, p);
const size = (p) => fs.statSync(abs(p)).size;
const gz = (p) => zlib.gzipSync(fs.readFileSync(abs(p)), { level: 9 }).length;

function need(bin) {
  const file = path.join(BIN, bin);
  if (!fs.existsSync(file)) {
    console.error(
      `缺少构建工具 ${bin}。先执行：\nnpm i --prefix ${TOOLS} clean-css-cli terser`
    );
    process.exit(1);
  }
  return file;
}

/* ---------------------------------------------------------------- 1. 图片 -- */
const IMAGES = [
  ["assets/img/avatar-96.webp", 96, "webp"],
  ["assets/img/avatar-192.webp", 192, "webp"],
  ["assets/img/avatar-96.jpg", 96, "jpeg"],
  ["assets/img/avatar-192.jpg", 192, "jpeg"]
];

function buildImages() {
  const missing = IMAGES.filter(([p]) => !fs.existsSync(abs(p)));
  if (!missing.length) return 0;
  const py = `
import sys
from PIL import Image
src = "assets/img/avatar.jpg"
im = Image.open(src)
for size in (96, 192):
    r = im.resize((size, size), Image.LANCZOS)
    r.save(f"assets/img/avatar-{size}.webp", "WEBP", quality=82, method=6)
    r.save(f"assets/img/avatar-{size}.jpg", "JPEG", quality=82, optimize=True, progressive=True)
`;
  execFileSync("python3", ["-c", py], { cwd: ROOT, stdio: "inherit" });
  return missing.length;
}

/* -------------------------------------------------------------- 2. 压缩 -- */
function buildCss() {
  execFileSync(need("cleancss"), [
    "-O1",
    "--format",
    "breakWith:lf",
    "-o",
    abs("assets/css/style.min.css"),
    abs("assets/css/style.css")
  ]);
}

function buildJs(src, out) {
  execFileSync(need("terser"), [abs(src), "-c", "-m", "--comments", "false", "-o", abs(out)]);
}

/* -------------------------------------------------------------- 3. SW 版本 -- */
function stampSW() {
  /* 哈希 = app.min.js + sw.js 自身（版本行先抹平，避免自我递归）。
     只哈希 app.min.js 时，改 sw.js 而不改 app.js 会得到同一个 VERSION，
     新 SW 装上了却复用旧缓存名 —— 这里必须包含 sw.js 的内容。 */
  const swBody = fs
    .readFileSync(abs("sw.js"), "utf8")
    .replace(/const VERSION = "[^"]*";/, 'const VERSION = "";');
  const hash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(abs("assets/js/app.min.js")))
    .update("\n")
    .update(swBody)
    .digest("hex")
    .slice(0, 8);
  const d = new Date();
  const date = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
  const version = `${date}-${hash}`;
  const file = abs("sw.js");
  const src = fs.readFileSync(file, "utf8");
  const next = src.replace(
    /(\/\* @build-version-start \*\/\nconst VERSION = ")[^"]*(";)/,
    `$1${version}$2`
  );
  if (next === src && !src.includes(version)) {
    console.error("sw.js 里找不到版本注入标记，未更新版本号");
    process.exit(1);
  }
  fs.writeFileSync(file, next);
  return version;
}

/* ------------------------------------------------ 4. HTML 无风险清理 -- */
/* 只删注释与空行；<pre> / <script> / <style> / <textarea> 原样不动，
   缩进与换行结构保留（站点可读性优先，不做结构重排）。 */
const CODE_BLOCK = /(<pre[\s\S]*?<\/pre>|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<textarea[\s\S]*?<\/textarea>)/i;

function trimHtml(file) {
  const src = fs.readFileSync(abs(file), "utf8");
  const parts = src.split(CODE_BLOCK);
  let next = parts
    .map((chunk, i) => {
      if (i % 2 === 1) return chunk; // 代码块原样保留
      return chunk
        .replace(/<!--(?!\[if)[\s\S]*?-->/g, "")
        .replace(/[ \t]+$/gm, "")
        .replace(/\n{2,}/g, "\n");
    })
    .join("");
  if (next !== src) fs.writeFileSync(abs(file), next);
  return src.length - next.length;
}

/* -------------------------------------------------------------- 5. 交付门禁 -- */
function check() {
  const problems = [];
  if (!fs.existsSync(abs(".nojekyll"))) problems.push("缺少 .nojekyll");
  for (const p of PAGES) {
    const html = fs.readFileSync(abs(p), "utf8");
    if (/href="\/(?!\/)/.test(html)) problems.push(`${p}: 存在以 / 开头的 href`);
    if (/src="\/(?!\/)/.test(html)) problems.push(`${p}: 存在以 / 开头的 src`);
    if (/assets\/css\/style\.css/.test(html)) problems.push(`${p}: 仍引用未压缩 CSS`);
    if (/assets\/js\/app\.js/.test(html)) problems.push(`${p}: 仍引用未压缩 app.js`);
    if (/assets\/js\/comments\.js/.test(html)) problems.push(`${p}: 仍引用未压缩 comments.js`);
    if (/assets\/js\/contact\.js/.test(html)) problems.push(`${p}: 仍引用未压缩 contact.js`);
  }
  return problems;
}

/* -------------------------------------------------------------- 6. 体积表 -- */
function report(version) {
  const rows = [];
  const add = (label, raw, gzipBytes) =>
    rows.push([
      label,
      (raw / 1024).toFixed(1).padStart(7) + " KB",
      (gzipBytes / 1024).toFixed(1).padStart(7) + " KB"
    ]);

  const pairs = [
    ["assets/css/style.css", "assets/css/style.min.css"],
    ["assets/js/app.js", "assets/js/app.min.js"],
    ["assets/js/posts.js", "assets/js/posts.min.js"],
    ["assets/js/comments.js", "assets/js/comments.min.js"],
    ["assets/js/contact.js", "assets/js/contact.min.js"]
  ];
  for (const [src, out] of pairs) {
    add(`${src} → ${path.basename(out)}`, size(out), gz(out));
  }
  for (const p of PAGES) add(p, size(p), gz(p));
  for (const [p] of IMAGES) add(p, size(p), gz(p));
  add("assets/img/avatar.jpg（og:image）", size("assets/img/avatar.jpg"), gz("assets/img/avatar.jpg"));
  for (const icon of fs.readdirSync(abs("assets/icons"))) {
    add(`assets/icons/${icon}`, size(`assets/icons/${icon}`), gz(`assets/icons/${icon}`));
  }

  const budget =
    gz("index.html") +
    gz("assets/css/style.min.css") +
    gz("assets/js/app.min.js") +
    gz("assets/js/posts.min.js") +
    gz("assets/img/avatar-96.webp");

  const pad = (s, n) => s + " ".repeat(Math.max(0, n - s.length));
  console.log(`\nSW 版本：${version}`);
  console.log(pad("产物", 42) + pad("raw", 12) + "gzip -9");
  console.log("-".repeat(66));
  for (const [label, raw, g] of rows) {
    console.log(pad(label, 42) + pad(raw, 12) + g);
  }
  console.log("-".repeat(66));
  console.log(`index.html 首访传输预算 = ${(budget / 1024).toFixed(1)} KB（html+css+js+posts+头像 96，gzip -9）`);
  console.log(`目标 ≤ 45 KB：${budget <= 45 * 1024 ? "达标" : "超标"}`);

  /* 评论 / 留言是本轮新增的按需产物：单独报一次体积，方便核对懒加载成本 */
  const extra = [
    ["assets/js/comments.min.js", "文章页懒加载（不占首访预算）"],
    ["assets/js/contact.min.js", "留言页"],
    ["contact.html", "留言页"]
  ];
  console.log("\n本轮新增产物：");
  for (const [file, note] of extra) {
    console.log(
      "  " + pad(file, 28) + pad(`${(size(file) / 1024).toFixed(1)} KB`, 10) +
      `${(gz(file) / 1024).toFixed(1)} KB gzip`.padEnd(14) + note
    );
  }
}

/* ---------------------------------------------------------------- 主流程 -- */
const made = buildImages();
buildCss();
buildJs("assets/js/app.js", "assets/js/app.min.js");
buildJs("assets/js/posts.js", "assets/js/posts.min.js");
buildJs("assets/js/comments.js", "assets/js/comments.min.js");
buildJs("assets/js/contact.js", "assets/js/contact.min.js");
const trimmed = PAGES.reduce((n, p) => n + trimHtml(p), 0);
const version = stampSW();
const problems = check();

report(version);
if (made) console.log(`生成缺失头像 ${made} 个`);
if (trimmed) console.log(`HTML 清理省下 ${trimmed} 字节`);
if (problems.length) {
  console.error("\n门禁未通过：\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(`门禁通过：.nojekyll 存在，${PAGES.length} 页全部相对路径，引用的是 min 产物。`);

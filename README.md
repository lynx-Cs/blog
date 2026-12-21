# SinleyCoooper · Blog

纯静态个人博客（液态玻璃 UI），线上 https://lynx.us.kg ，托管于 Cloudflare Pages。
页面零框架、相对路径，`file://` 直接打开或任意静态服务器均可。

## 预览与构建

```bash
python3 -m http.server 8099   # http://127.0.0.1:8099/index.html
npm i --prefix /tmp/build-tools clean-css-cli terser
BUILD_TOOLS=/tmp/build-tools node tools/build.mjs   # 重建 min 产物 + SW 版本 + 体积门禁
```

改了 `assets/css/style.css` 或 `assets/js/*.js` 源文件后必须跑一次构建，页面引用的是 `*.min.*`。

## 结构

```
index/posts/about/contact.html   首页 / 文章列表 / 关于（含友情链接）/ 留言
post-*.html                      文章页（评论区 #waline）
404.html  feed.xml  sitemap.xml  robots.txt
assets/css/style.css             设计系统（单文件）
assets/js/app.js                 全部交互（主题/搜索/目录/打字机/访客工具/SW 注册）
assets/js/posts.js               文章索引（新增文章先加这里）
assets/js/comments.js            Waline 评论按需加载
assets/js/contact.js             留言表单（校验/Turnstile/降级）
functions/api/contact.js         留言后端（Cloudflare Pages Function）
cloudflare/pages/                Pages 部署模板（wrangler.toml、.dev.vars.example、D1 表结构）
cloudflare/waline/               Waline 评论服务端部署模板（Worker + D1）
sw.js                            Service Worker（导航不拦截；版本由构建注入）
_headers                         Cloudflare Pages 缓存与安全头（GitHub Pages 忽略）
```

## 评论与留言

- 评论：Waline 服务端跑在 Cloudflare Worker + D1（`comment.lynx.us.kg`），客户端懒加载，
  配置在 `assets/js/comments.js` 的 `WALINE_CONFIG`。所有访客可读已通过审核的评论。
- 留言：`contact.html` → 同源 `/api/contact`（Pages Function）。投递顺序：
  Resend 发信 → Cloudflare Email 绑定 → D1 `contact_messages` 落库（返回 `queued`）。
  纯静态托管无 Function 时前端自动提示改发邮件到 CS@lynx.us.kg。
- Pages 环境变量（后台设置，勿入库）：`TURNSTILE_SECRET`、`RESEND_API_KEY`、
  `CONTACT_TO`、`CONTACT_FROM`、`SITE_ORIGIN`；D1 绑定变量名 `DB`。示例见
  `cloudflare/pages/.dev.vars.example`。

## 部署注意（Cloudflare Pages）

- Not Found handling 设为 “404 page”（不要 SPA 回退），否则 `404.html`、
  `robots.txt`、`sitemap.xml`、`feed.xml` 会被吞成首页。
- Browser Cache TTL 设为 “Respect Existing Headers”，否则后台 4h 会覆盖 `_headers` 的长缓存。
- canonical / og:url 用无扩展名形式（`/`、`/posts`、`/post-*`），与线上 308 跳转后的 URL 一致。
- 免费版 Cloudflare 无大陆节点；大陆速度靠长缓存、HTTP/3、少第三方请求（评论表情包已关，
  dns-prefetch 只留文章页 jsDelivr 与留言页 Turnstile）。

## 约定

- 联系方式加密逻辑（vault）在 `app.js`，改动前先读懂解锁流程，不要明文写入受保护信息。
- 友情链接在 `about.html#friends`，按其中注释格式往 `<ul class="friend-links__list">` 加条目。
- 收藏/主题只存浏览器 localStorage，不上传。

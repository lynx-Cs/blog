# SinleyCoooper · Blog

一个编程初学小白的个人博客源码。2024 年开始学 Python 和 C 语言，用 Vibe Coding 一边做一边学，记录学习笔记、折腾过程与学习资料。

纯静态站点，零框架、相对路径，托管于 Cloudflare Pages，推送 `main` 分支自动部署。`file://` 直接打开或任意静态服务器均可预览。

## 内容

- **博客**：首页、文章列表、关于（含友情链接）、留言，文章页带 Waline 评论
- **职教高考资料库**（`zhijiao/`）：四川计算机类对口升学语数英与计算机技能资料，思维导图入口、大板块知识卡、公式与例题详解、真题目录，单文件全自托管

## 预览与构建

```bash
python3 -m http.server 8099   # http://127.0.0.1:8099/index.html
npm i --prefix /tmp/build-tools clean-css-cli terser
BUILD_TOOLS=/tmp/build-tools node tools/build.mjs   # 重建 min 产物 + SW 版本 + 体积门禁
```

改了 `assets/css/style.css` 或 `assets/js/*.js` 源文件后必须跑一次构建，页面引用的是 `*.min.*`。

## 结构

```
index/posts/about/contact.html   首页 / 文章列表 / 关于 / 留言
post-*.html                      文章页（评论区 #waline）
zhijiao/index.html               职教高考资料库（单文件）
404.html  feed.xml  sitemap.xml  robots.txt
assets/css/style.css             设计系统（单文件）
assets/js/app.js                 全部交互（主题/搜索/目录/打字机/SW 注册）
assets/js/posts.js               文章索引（新增文章先加这里）
assets/js/comments.js            Waline 评论按需加载
assets/js/contact.js             留言表单（校验/Turnstile/降级）
cloudflare/                      Pages 与 Waline 部署模板
sw.js                            Service Worker（导航不拦截；版本由构建注入）
_headers                         Cloudflare Pages 缓存与安全头
```

## 评论与留言

- 评论：Waline（Cloudflare Worker + D1），客户端懒加载，配置在 `assets/js/comments.js`
- 留言：表单经 Turnstile 验证后由邮件转发 Worker 即时发送，并带同 IP 限流
- 密钥与环境变量只在部署后台设置，不入库；示例见 `cloudflare/pages/.dev.vars.example`

## 部署注意（Cloudflare Pages）

- Not Found handling 设为 “404 page”（不要 SPA 回退）
- Browser Cache TTL 设为 “Respect Existing Headers”，否则会覆盖 `_headers` 的长缓存
- canonical / og:url 用无扩展名形式，与线上跳转后的 URL 一致

## 约定

- 联系方式加密逻辑（vault）在 `app.js`，不要明文写入受保护信息
- 友情链接在 `about.html#friends`，按其中注释格式添加
- 收藏/主题只存浏览器 localStorage，不上传

# SinleyCoooper · Blog

一个纯静态的个人博客：固定玻璃顶栏 + 左侧导航 + 右侧文章目录 + 居中正文，也就是 MkDocs Material
那套信息架构；视觉换成 iOS 26 的液态玻璃。**零运行时外部请求**，直接用 `file://` 打开或挂到任意
静态服务器都行。压缩产物（`*.min.*`、`sw.js` 的版本号）已入库，改了源文件跑一次
`node tools/build.mjs` 重建即可，见「性能优化」一节。

## 预览

```bash
cd /sdcard/work1/blog
python3 -m http.server 8099
# 打开 http://127.0.0.1:8099/index.html
```

不带服务器也可以：双击 `index.html`。两点差异要知道：

- `file://` 下 `history.replaceState` 会被浏览器拒绝（筛选状态就不写进地址栏了），功能本身照常；
- 直接改地址栏加 `?category=network` 这种深链需要 http 环境才最稳。

主题首访跟随系统，之后记住选择；`⌘K` / `Ctrl+K` / `/` 打开搜索，`↑↓` 选择、`Enter` 打开、`Esc` 关闭。

## 目录结构

```
blog/
├── index.html                 首页：打字机 + 名片 + 三张卡 + 最近更新
├── posts.html                 文章列表：搜索 + 分类 chips + 空态（支持 ?category= ?q=）
├── post-two-pointers.html     双指针：从有序数组到滑动窗口
├── post-cache-aside.html      缓存旁路：一致性、穿透与雪崩的工程取舍
├── post-http2.html            HTTP/2 multiplexing 到底解决了什么
├── post-ios-glass.html        把 Liquid Glass 做进网页：折射、模糊与性能预算
├── about.html                 关于：技能矩阵 / 时间线 2021→2026 / #resume 简历 / 联系方式
├── contact.html               留言：表单（同源 api/contact；静态托管下自动降级邮件）
├── sw.js                      Service Worker（版本号由 tools/build.mjs 注入）
├── .nojekyll                  GitHub Pages 上关掉 Jekyll 处理
├── README.md
├── tools/build.mjs            一条命令重建 min 产物 / 头像变体 / SW 版本，并打印体积
├── functions/api/contact.js   Pages Function（CF Pages 上生效；静态托管下 404 → 前端邮件兜底）
├── cloudflare/                部署模板：waline/（Worker+D1）、pages/（wrangler + .dev.vars 示例）
└── assets/
    ├── css/style.css          单文件设计系统（7 个 @layer）· style.min.css 为产出物
    ├── js/app.js              全部交互（主题、顶栏、搜索、抽屉、筛选、TOC、复制、进度条、SW 注册）
    ├── js/comments.js         评论区按需加载 Waline（只在 4 篇文章页引用）
    ├── js/contact.js          留言表单校验 / 提交 / Turnstile / 端点不可用降级
    ├── js/posts.js            文章索引 window.BLOG_POSTS（搜索用，4 条）
    ├── icons/                 5 个联系图标源文件（weixin / qq / mail / telegram / forum）
    └── img/                   avatar.jpg（原图，仅 og:image 用）
                               avatar-96/192.webp（首屏用）+ avatar-96/192.jpg（不支持 webp 时兜底）
```

六页的顶栏、侧栏、页脚、搜索浮层都是**写死在每页 HTML 里的全量 chrome**，不靠 JS 注入——所以禁用
JS 仍然是完整站点，并且 `file://` 打开不会出现闪烁补位。

### 图标来源与本地化

| 图标 | 来源 | 文件 |
| --- | --- | --- |
| `ic-wechat` / `ic-qq` / `ic-mail` | iconfont.cn 公开项目字库，取 `icon-weixin2`、`icon-qq`、`icon-youxiang` 三条 path（原始字库脚本：`https://www.ecunkeji.com/Public/Home/font/iconfont.js`） | `assets/icons/weixin.svg`、`qq.svg`、`mail.svg` |
| `ic-telegram` / `ic-forum` | 原字库没有，按同一 1024×1024 网格手绘补齐 | `assets/icons/telegram.svg`、`forum.svg` |

五个文件全部复制到 `assets/icons/`，再以**每页内联 `<symbol>` 精灵**使用（`viewBox="0 0 1024 1024"`，
`fill="currentColor"`，线条粗细统一）：

```html
<svg class="icon-sprite" aria-hidden="true">
  <symbol id="ic-wechat" viewBox="0 0 1024 1024"><path d="…"/></symbol>
  <symbol id="ic-qq"     viewBox="0 0 1024 1024"><path d="…"/></symbol>
  <!-- … ic-mail / ic-telegram / ic-forum -->
</svg>
…
<svg class="ic" aria-hidden="true"><use href="#ic-wechat"/></svg>
```

这么做的三个后果，都是想要的：

- `file://` 打开可取：`<use href="#id">` 引的是**同文档**的 id，不跨文件请求，不受 CORS 限制；
- 颜色跟随 `currentColor`：`--muted` / `--text` / `--accent` 主题切换时图标自动变色，不用备两套图；
- 零外链：不再请求 at.alicdn.com（`grep -r alicdn` 全文 0 命中）。

> 要替换图标：把新 SVG 以 `fill="currentColor"`、`viewBox="0 0 1024 1024"` 导出，先替换
> `assets/icons/` 里的源文件，再同步每页顶部精灵里对应的 `<symbol>` 内容（7 页各一份，共 5 个 symbol）。

## 设计 token（`assets/css/style.css` 的 `@layer base`）

| 类别 | 值 |
| --- | --- |
| 深色底 / 文字 | `--bg #05060a`、`--text #e9ecf5`、`--muted #98a0b3` |
| 浅色底 / 文字 | `[data-theme="light"]` `--bg #eef1f8`、`--text #10131c` |
| 主色 | `--accent #7c5cff`、`--accent-2 #4aa8ff`、`--accent-3 #34e0d0` |
| 玻璃配方 | 深色 `13% → 5%`、浅色 `rgba(255,255,255,.50) → .28`，`backdrop-filter blur(20/28/14px) saturate(170%)`，1px 边框（深 `.17` / 浅 `.92`）+ `mask-composite` 渐变描边，双层内阴影 + 外投影；浅色投影用 `0 20px 40px rgba(31,45,80,.12)` |
| 圆角 | `--r-lg 28` / `--r-md 22` / `--r-sm 14` / `--r-xs 10` / `--pill 999` |
| 间距 | 8pt 栅格：`--sp1..--sp7` = 8/12/16/24/32/48/64 |
| 版式 | `--fs-body 19px`、`--lh-body 1.78`、`--font-sans` 系统栈、`--font-mono` 系统等宽栈（不引外部字体） |
| 楼层 | `--header-h 64px`、`--sidebar-w 250px`、`--toc-w 200px`、`--shell-max 1400px` |
| 动效 | `--ease cubic-bezier(.22,.61,.36,1)`、`--ease-out cubic-bezier(.16,1,.3,1)` |

### 三层玻璃怎么用

| 类 | 用途 | 带 `backdrop-filter` |
| --- | --- | --- |
| `.glass--strong` | 名片、关于页 hero、搜索面板 | 是（blur 28px） |
| `.glass` | 页脚卡（桌面侧栏面板也走这套配方） | 是（blur 20px） |
| `.glass-pill` | 顶栏搜索胶囊等小件 | 是（blur 14px） |
| `.glass--flat` | **列表行、网格卡、上下篇卡** | **否**（只用渐变 + 描边 + 阴影） |

顶栏只有**一层** `backdrop-filter`：`.site-header::before` 常驻 `blur(18px)`，滚动时换的是渐变与
描边颜色（`--header-a/-b` → `--header-a-s/-b-s`），不再叠第二层 `::after`。

## 开场加载动画（`#boot`）

每页 `<body>` 第一个节点，固定覆盖层（`position: fixed; inset: 0; z-index: 220`），CSS 首帧即显示，
不靠 JS 点亮，所以不会先闪一下正文再盖上。

```
#boot
├── .boot__inner
│   ├── .boot__disc          96px 圆盘，自身 1 层 backdrop-filter blur(10px)
│   │   ├── .boot__ring      conic 渐变光环，径向 mask 掏成 3px 细环，1.8s linear 旋转
│   │   └── .boot__avatar    44px 头像，1px 玻璃描边
│   └── .boot__word          SINLEYCOOPER 字标，mono 12px / 0.42em 字距，一次性收拢 600ms
└── .boot__track             底部 1px 进度轨道
    └── .boot__fill          accent→accent-2→accent-3 渐变，scaleX 2.4s 走完
```

时序（`assets/js/app.js` 的 `initBoot()`）：

| 触发 | 行为 |
| --- | --- |
| `window.load` | 补足最短 420ms（`MAX(0, 420 - elapsed)`）后开始退场 |
| 脚本运行时 `readyState === 'complete'` | 立即兜底退场，不再等 `load`（SW 缓存 / bfcache 场景） |
| 最迟 2.5s | `MAX_SHOW = 2500` 强制退场，慢网挂住的资源不会把页面钉在开场层 |
| 退场 | 加 `is-out`：整体 420ms 淡出、圆盘 `scale(1.06)`、字标上浮 4px；440ms 后 `display:none` 并 `removeChild` |
| `pageshow` | 兜底再走一次 `onLoad`；同时 bfcache 复位逻辑把残留节点直接 `removeChild`，回来不重播 |
| `<noscript>` | `<noscript><style>#boot{display:none}</style></noscript>` 写在 `#boot` 之前 |
| `prefers-reduced-motion: reduce` | CSS `display: none !important`，JS 里走 `release()` 立刻摘节点 |

性能取舍：

1. **最多 1 层 `backdrop-filter`**：只有 96px 的圆盘有 `blur(10px)`，面积小到可以忽略；噪点用内联
   data URI（一次绘制、0 请求），其余全是实色与渐变。
2. **结束后移出 DOM**：`is-done` 只是兜底，真正生效的是 `removeChild`——旋转、呼吸两条无限动画、
   一次性进度条与合成层随之释放，不留 `visibility: hidden` 的空壳。
3. **不锁滚动**：没有 `overflow: hidden`、没有挪 `body` 的 `position: fixed`；覆盖层本身不进文档流，
   所以 0 CLS、没有滚动条跳动。
4. **遮挡交互 ≈ 0.86s 上限**（420ms 最短展示 + 440ms 淡出；淡出层 `opacity: 0` 但仍在接收事件，
   所以按满额算）。一次性、只在首屏出现，之后节点已不在 DOM，滚动与点击全程不锁。

## 性能取舍

1. **同屏 `backdrop-filter` 实测 ≤5 块**（按文档计，`.glass*` + 顶栏 1 层）：首页 4（顶栏/搜索
   胶囊/名片/页脚）、文章页 3、搜索打开 5、抽屉打开 4。侧栏面板不带 `.glass*` 类，是独立的
   一层 blur，桌面常驻或抽屉展开时再加 1（最多 6）。列表行、网格卡、上下篇卡一律走
   `.glass--flat`，不加 blur——十几行每行都模糊会直接把帧率打到 30 以下；搜索浮层与抽屉遮罩
   用实色（`--scrim` / `rgba(3,4,9,.45)`），不再给整屏加 blur。
2. **只动 `transform` / `opacity`**：顶栏滚动隐藏、卡片 hover（`translateY(-2px)` + 一条
   `translate3d` 扫光层）、光球漂移、TOC 高亮全是 transform。`will-change` 默认 `auto`，只有
   抽屉展开期间（`.sidebar.is-open`）才挂 `transform`；环境光球不常驻 `will-change`，页面不可见时
   `animation-play-state: paused`（`html[data-page-hidden]`，由 `visibilitychange` 切）。
3. **滚动监听全部 passive + 单 rAF 合流**：阅读进度条只写 `transform: scaleX()`，一帧最多算一次。
4. **指针高光只在 `:hover` 的设备上生效，200ms 无移动自动停**：`getBoundingClientRect()` 只在
   「换元素 / 滚动 / 尺寸变化」后惰性算一次并缓存，`pointermove` 里只排队、rAF 内每帧写一次
   `--mx/--my`；`pointerleave`、`window.blur`、空闲 200ms 都会停掉 rAF。
5. **长列表 `content-visibility: auto` + `contain-intrinsic-size`**：只加在 `.post-row`、
   `.recent__row`、`.card` 上（`.timeline__item` 没加，它在关于页首屏内，加了反而会让滚动条跳动）。
6. **折射滤镜只给 hero**：`feTurbulence + feDisplacementMap` 用在一个绝对定位、`pointer-events: none`
   的装饰层上；滚动内容不用，避免每帧重算滤镜。
7. **无外部依赖**：没有字体 CDN、没有第三方脚本、没有图片外链。全文出现的绝对 URL 只有三类，
   都不产生请求：内联 SVG 噪点的 `xmlns`、`og:image` 的站点地址（给社交平台抓取用）、
   `dns-prefetch` 的 `//cdn.jsdelivr.net`（纯提示，见「性能优化 · 国内访问」）。
8. **降级**：`@supports not (backdrop-filter…)` 换成实色玻璃（Firefox 可用）；`prefers-reduced-motion`
   关掉漂移、打字机逐字、位移与 View Transitions；`@view-transition { navigation: auto }` 只被支持
   的浏览器采用，其余静默忽略。

## 性能优化（2026-11-28 轮）

目标：首访 gzip ≤45KB、二次访问近零请求，同时不改玻璃质感、不动任何交互。产物已入库，源文件全部
保留——改 JS/CSS/头像后跑一次 `node tools/build.mjs`。

### 首访体积与请求数（本地 gzip -9 服务 + Playwright，禁用 SW）

| 页面 | 优化前 transfer | 优化后 transfer | 优化后 raw | 请求数 前→后 |
| --- | --- | --- | --- | --- |
| index.html | 92.8 KB | **32.8 KB** | 110.9 KB | 5 → 5 |
| posts.html | 93.0 KB | **33.0 KB** | 111.9 KB | 5 → 5 |
| about.html | 93.7 KB | **40.5 KB** | 121.8 KB | 5 → 6 |
| post-two-pointers.html | 94.7 KB | **34.8 KB** | 113.4 KB | 5 → 5 |
| post-cache-aside.html | 94.5 KB | **34.5 KB** | 112.5 KB | 5 → 5 |
| post-http2.html | 94.1 KB | **34.2 KB** | 111.6 KB | 5 → 5 |
| post-ios-glass.html | 94.3 KB | **34.4 KB** | 112.2 KB | 5 → 5 |
| index.html @390×844 DPR2 | 92.8 KB | **36.8 KB** | — | 5 → 5 |

- 请求数没变（about 多 1 个，因为 hero 头像正好用 192 一档）；省的全在体积上：JS 53.8→26.6 KB、
  CSS 87.1→59.5 KB、头像 49.9 KB→2.5 KB（96 webp）。`sw.js` 是 load 之后才注册的，gzip 2.1 KB，
  不计入首屏关键资源。
- index 首访 gzip 明细：HTML 7.2 + CSS 12.4 + app 8.8 + posts 1.0 + 头像 2.5 = **31.2 KB**（预算 ≤45 KB）。
- 图片：`avatar-96.webp` 2.5 KB / `avatar-192.webp` 6.5 KB（quality 82），jpg 兜底 3.4 / 8.9 KB；
  原 48.8 KB 的 `avatar.jpg` 只留给 `og:image`，页面里不再引用。
- head 的 preload 按 DPR 分两条（`min-resolution:1.5dppx` → 192，否则 96），带 `type="image/webp"`
  与 `fetchpriority`，避免 DPR1 下预载了不用的 2x。

### 限速实测（CDP `Network.emulateNetworkConditions`：1.6 Mbps / 150ms）

| 指标（index.html） | 优化前 | 优化后 |
| --- | --- | --- |
| FCP 1440×900 | 1132 ms | **904 ms** |
| FCP 390×844 | 848 ms | **728 ms** |
| LCP（LCP 元素即首屏标题，与 FCP 同帧） | 1132 / 848 ms | **904 / 728 ms** |
| CLS | 0.0015 | **0.0012** |

### Service Worker 策略（`sw.js`）

- **注册**：`app.js` 的 `initSW()` 在 `load` 后 `navigator.serviceWorker.register('sw.js')`，相对路径
  适配 `/blog/` 子路径；非 http(s)（`file://`）或注册失败一律静默跳过。
- **版本**：`tools/build.mjs` 写进 `/* @build-version-start */ 2026-11-28-35a6d45f /* @build-version-end */`
  （本地日期 + `app.min.js` 的 sha256 前 8 位）。`CACHE_NAME = sinley-blog-<version>`；`activate` 时
  删掉所有其它 `sinley-blog-*` 旧缓存，再 `clients.claim()`。
- **预缓存 20 条**：7 个页面、`style.min.css`、`app.min.js`、`posts.min.js`、5 个图标、4 个头像变体。
- **导航请求 network-first**：3s 超时回落缓存；离线时回落 `index.html`（缓存里没有就返回内联离线页）。
  HTML 永远先问网络，所以不会出现长期陈旧。
- **静态资源 stale-while-revalidate**：缓存命中立刻返回，后台 `waitUntil` 更新；缓存缺失时直接走网络。
- **二次访问实测**：`navigator.serviceWorker.controller` 存在，4 个静态资源 `transferSize` 全 0，
  只剩文档本身 23.7 KB 走网络（network-first 的预期代价）；离线打开 about.html 返回 200。

### 构建

```bash
# 一次性：工具装在站点外，站点本身仍然零依赖
npm i --prefix /root/.build-tools clean-css-cli terser
node tools/build.mjs          # 跑在 /sdcard/work1/blog
```

`tools/build.mjs` 做四件事：clean-css（`-O1`）出 `style.min.css`、terser（`-c -m --comments false`）
出两个 `*.min.js`、缺图时用 Pillow 生成头像变体、按 `app.min.js` 哈希戳 SW 版本号。HTML 不做结构重排，
只删注释与空行（跳过 `pre / script / style / textarea`，保留缩进），保证仍然可读。脚本末尾打印
raw/gzip 体积表与 index 首访预算，并自带门禁：`.nojekyll` 存在、7 页 `href="/` 与 `src="/` 为 0
（协议相对 `//cdn.jsdelivr.net` 白名单）、没有页面还在引用未压缩的 CSS/JS。

### 国内访问

- **主线路**：GitHub Pages，`https://lynx-cs.github.io/blog/`（站点在子路径，全站相对路径，无 `/` 开头）。
- **备用线路**：jsDelivr 只加速静态文件、不替代 HTML，例如
  `https://cdn.jsdelivr.net/gh/lynx-Cs/blog@main/assets/css/style.min.css`。head 里只有一条
  `<link rel="dns-prefetch" href="//cdn.jsdelivr.net">` 作为线路提示，运行时不请求第三方。
- **实测结论**：从测试环境看 jsDelivr 反而比 Pages 更慢（节点回源 + 未命中缓存），所以只作应急备用，
  不作默认线路；真要切，也建议只切 CSS/JS 这两个静态文件。
- 头像已本地化、无字体 CDN、无第三方脚本，首屏 gzip 31–41 KB，弱网也能在 1s 级出首字。

## 可访问性

- 每页都有 `header / nav / aside / main#main / footer` 语义，页首「跳到主内容」链接。
- 当前导航项同时用视觉胶囊 + `aria-current="page"`；文章页的 `aria-current="page"` 挂在 `<h1>`
  上（面包屑里只表示层级）；TOC 活动项用 `aria-current="location"`，滚回页首时清空。chips 用
  `aria-pressed`；筛选计数 `aria-live="off"`，只有空态带 `role="status" aria-live="polite"`
  并给一个「查看全部文章」出口。
- 搜索浮层 `role="dialog" aria-modal="true"`，Tab 在输入框 / 关闭按钮 / 结果之间循环，`Esc` 关闭；
  关闭是「先 `hidden` 再还焦点」，200ms 内重开会先 `clearTimeout` 并取消未执行的开场帧。
- 抽屉（≤1099px）打开时锁 body 滚动（iOS 用 `position: fixed` + 记录偏移）、`main` 与页脚 `inert`、
  Tab 在抽屉内首尾循环、关闭还焦点给汉堡按钮；无 JS 时用 `<noscript>` 里的 `#site-sidebar:target`
  兜底入口。
- `:focus-visible` 有明确焦点环；正文与 `--muted` 的对比度都在 4.5:1 以上；粗指针设备（`pointer: coarse`）
  把小控件抬到 ≥44px。
- 头像 `width/height` + `decoding="async"`，无布局抖动。
- 首帧内联脚本设置 `data-theme`（localStorage 优先，其次 `prefers-color-scheme`），不会闪白/闪黑。

## 想改内容，从这里下手

1. **加/改文章**：新增一个 `post-xxx.html`（复制最接近的那篇，改标题、面包屑、`<h1>`、`.cover--*`、
   正文与 TOC 列表），同步改 `assets/js/posts.js` 里 `window.BLOG_POSTS` 的那一条（`slug / url /
   title / excerpt / category / categoryLabel / date / minutes / tags`）——搜索、`posts.html` 的
   `data-*` 属性、侧栏角标都依赖它的字段拼写。
2. **列表页条目**：`posts.html` 里每个 `<a class="post-row">` 的 `data-cat`、`data-cat-label`、
   `data-title`、`data-excerpt`、`data-tags` 必须和 `posts.js` 一致，否则分类/关键词筛选会漏。
3. **分类**：当前 6 类（算法 / 架构 / 网络 / 数据库 / 系统设计 / 工具），数量角标写在侧栏 `<span class="count">`
   与列表页 chips 的 `.chip__count`；新增分类要同时改这两处。
4. **个人信息**：姓名、bio、chips、时间线、简历卡分别在 `index.html`、`about.html`；
   **联系方式的值是密文**，改值要按「联系方式：前端加密」一节重新加密后替换 `app.js` 的 `VAULT`。
5. **头像**：替换 `assets/img/avatar.jpg`（保持正方形，用 640×640 以上），然后 `node tools/build.mjs`
   会重新生成 `avatar-96/192.webp` 与 jpg 兜底；页面里所有头像都是 `<picture>`（1x=96 / 2x=192，
   about 大图固定 192），尺寸仍由 CSS 控制。
6. **配色**：只改 `@layer base` 里的 CSS 变量，别在各组件里写死颜色。

## 联系方式：邮箱公开，其余四项加密

**邮箱公开**：`CS@lynx.us.kg` 直接写在 HTML 上——about 区块顶部一张独立公开卡
（`class="contact-card glass--flat is-public"`，写信 `mailto:` + 复制 `data-copy-public="email"`）、
首页胶囊（`<a class="contact-pill" href="mailto:…">`）、8 页页脚的邮箱图标
（`<a class="footer-card__social-link" href="mailto:…">`），以及评论区 / 留言表单的兜底文案。
它不进密文，也不需要解锁。

**其余 4 项**（微信 / QQ / Telegram / linux.do）的值不以明文出现在任何 HTML、JS、CSS 里，
而是加密成一段密文，输入姓名才解出来。

- **为什么这么分**：邮箱是想被找到的公共入口（勘误、合作、陌生人提问都走它），
  社交账号是熟人联系方式、加一道姓名门槛才合适——公开的是「找得到我」，加密的是「加得上我」。
- **算法**：`PBKDF2-SHA256`，600000 次迭代（OWASP 对 PBKDF2-HMAC-SHA256 的建议量级），16 字节
  随机 salt，导出 256 位密钥；`AES-GCM-256` 用 12 字节随机 iv 加密 UTF-8 明文（明文是 JSON）。
  输入姓名先 `value.trim().normalize('NFC')` 再派生密钥，GCM 认证标签校验失败即判定姓名错误
  （不靠字符串比较）。本轮实测（本机 Chromium + playwright，390 / 1440 两种视口各跑一遍）：
  纯派生 + 解密 **111–128ms**，从点「解锁」到 4 张卡出现（含「解密中…」loading 与 stagger 首帧）
  **214–337ms**，都远低于 1500ms 的降档阈值，因此迭代次数保留 600000。
- **密文位置**：`assets/js/app.js` 顶部的 `VAULT` 常量，`salt` / `iv` / `ct` 三个 base64 字段，
  全站唯一一份，**明文 JSON 只有 `wechat` / `qq` / `tg` / `linuxdo` 四个键，不含 email**。
  about 的 4 张卡、首页胶囊、页脚图标都从这一份解密；`data-*` 属性只放渠道 key
  （`wechat`、`qq`、`tg`、`linuxdo`），值元素初始为空，解锁后才由 JS 写入。
  公开邮箱走另一套 `data-copy-public="email"`，与保险箱的 `data-copy` 不混用。
- **`aria-label` 不含值**：锁定态一律「微信（需解锁）」这类写法；公开邮箱的 `aria-label` 才是
  「邮箱 CS@lynx.us.kg」。
- **解锁**：about 联系区块的玻璃卡里输入姓名 →「解锁」（回车同效）。错误：卡片抖动 150ms
  （`prefers-reduced-motion` 下不抖）+ `aria-live="polite"` 提示「姓名不对，再想想」，不清空输入，
  按钮 disabled 200ms 防连点。正确：「解密中…」loading 态 → 锁定卡淡出并收起高度，
  4 张 `.contact-card` 以 55ms 步进淡入、值逐字填充，焦点落到第一张卡的「复制」；公开邮箱卡始终可见。
- **会话缓存**：解锁时把**导出的 AES 密钥**（raw → base64）写进 `sessionStorage` 的 `sc-vault-key`，
  同一标签页内跳其它页时 `importKey` 回来直接解密，不用二次输入；解密结果同时缓存在内存里，避免重复
  解密。`sessionStorage` 不可用（部分 `file://` 场景）时静默降级为「仅内存」，不报错、不弹提示。
  区块右上角「锁定」按钮清除 `sessionStorage` 并回到锁定态（公开邮箱卡不受影响）。
- **首页胶囊与页脚图标**：邮箱是普通链接，点了直接开邮件客户端；其余 4 个锁定时可点，点开同一个
  `.vault-pop` 解锁面板（实色面板，不叠新模糊层），解锁后直接复制 / 跳转。
- **诚实说明**：这是**前端门槛**，不是服务端鉴权。密文、算法、迭代次数都在客户端，拿到 `app.js`
  的人可以离线暴力尝试；它挡住的是随手 View Source 的爬虫和人，不是有备而来的攻击者。真在意隐私，
  得把值放到服务端接口后面做鉴权。

### 改值流程

1. 用同一套参数重新加密：`PBKDF2-SHA256("陈华", salt, 600000) → AES-GCM-256(iv, json)`，
   明文 JSON 只放 `wechat` / `qq` / `tg` / `linuxdo`，输出 base64 的 `salt` / `iv` / `ct`；
2. 替换 `app.js` 里的 `VAULT`（`iterations` 同步改）；
3. `grep -rn "lynx325577\|3255774340\|@lynx9011\|SinleyCooper"` 一遍，确认这 4 个值只在密文里
   （README 记的是字段名，不含字面值）；邮箱则相反，应该能在 about / index / 页脚 / 兜底文案里搜到。

## 评论区：Waline On Worker

4 篇文章页有评论区，首页 / 列表 / 关于 / 留言页没有。客户端是 Waline 3.5.7，服务端是**独立的
Waline Server（跑在 Cloudflare Workers + D1）**，跟本站静态托管解耦；所以 GitHub Pages 上也能用，
只是要自己把 Worker 部署起来。

- **按需加载**：`assets/js/comments.js`（产物 `comments.min.js`）只在 4 篇文章页引用。
  `IntersectionObserver` 的 `rootMargin: 300px`，评论区快进视口才注入 `waline.css` / `waline.js`
  （来自 `WALINE_CONFIG.cdn`），首屏不多一个第三方请求；首页等页面连这个本地脚本都不加载。
- **未配置即静态**：`WALINE_CONFIG.serverURL` 还是 `__` 开头时，不注入任何外部脚本，容器里显示
  「评论服务尚未配置（serverURL 占位符）」，`console.info` 一次，不抛错。
- **失败降级**：脚本 onerror / 初始化异常 → 容器内提示 + 邮件兜底 `CS@lynx.us.kg`。
- **主题**：`dark` 传 `html[data-theme="dark"]`，Waline 的深色变量由 CSS 选择器决定；另外用
  `MutationObserver` 盯 `<html>` 的 `data-theme` / `class` 同步容器属性（不重建实例、不改 `app.js`）。
- **只初始化一次**：`started` 标记 + 观察器加载后 disconnect。

### 人工步骤（顺序照做）

1. 另起一个仓库放服务端（别塞进本站仓库）。模板命令（可能随版本变化，以 Waline 官方 README 为准）：

   ```bash
   npm create waline@latest waline-server
   cd waline-server
   npm i
   ```

   也可以直接 clone <https://github.com/walinejs/waline> 用它的 `example/` 起步。
2. 建库拿 id：

   ```bash
   npx wrangler d1 create waline
   # 输出里的 database_id 填进 wrangler.toml 的 [[d1_databases]]
   ```
3. 建表：

   ```bash
   npx wrangler d1 execute waline --file=./schema.sql
   # 模板自带 npm script 的话等价于 npm run db:init
   ```
4. 会话密钥：

   ```bash
   npx wrangler secret put JWT_SECRET
   ```
5. 绑自定义域名。`wrangler.toml` 加：

   ```toml
   routes = [{ pattern = "comment.__DOMAIN__", custom_domain = true }]
   ```

   **不要用 `*.workers.dev` 当评论域名**：那个域在国内经常被拦，而且默认路由会被扫描。
   部署完去 Dashboard → Workers & Pages → 该 Worker → Settings → Domains & Routes，
   **把 workers.dev 路由关掉**。
6. 发布：`npx wrangler deploy`。
7. 打开 `https://comment.__DOMAIN__/ui` 注册超管——**第一个注册的账号就是管理员**，先占位再开放。
8. 后台「设置」里关闭「允许新用户注册」。
9. 开启评论审核；在 Turnstile 一栏填 site key / secret（Cloudflare Dashboard 里建一个 Turnstile
   站点，域名填 `comment.__DOMAIN__` 与博客域名）。
10. 回填本站配置并重建：

    ```js
    // assets/js/comments.js
    serverURL: "https://comment.__DOMAIN__",
    turnstileSiteKey: "__TURNSTILE_SITE_KEY__" // 换成真实 site key
    ```

    ```bash
    node tools/build.mjs
    ```

## 留言区：同源 Pages Function

`contact.html` 是独立留言页（侧栏「站点」组第 5 条）。表单字段：昵称、邮箱、主题（合作/纠错/提问/其他）、
留言（10–1000 字）、蜜罐 `company`、Turnstile 挂载点；状态区 `role="status" aria-live="polite"`。

只有一条路径——**同源端点**：

- 前端 `assets/js/contact.js` 的 `CONTACT_ENDPOINT = "./api/contact"`，同时写到
  `<form action="api/contact">`（相对路径，无 JS 时浏览器也能原生 POST）；
- 后端 `functions/api/contact.js`：校验 method / Content-Length / Origin / 蜜罐 / 字段长度；
  `env.TURNSTILE_SECRET` 存在才校验 token；发信优先 Resend HTTP API（`env.RESEND_API_KEY`），
  没有就回退 `env.EMAIL.send({to,from,subject,text})`；
- **降级**：静态托管（没有 Functions 运行时）下 `./api/contact` 返回 404 且不是 JSON，前端显示
  「留言暂时发不出去，可以直接发邮件到 CS@lynx.us.kg」，不崩、不留空状态；控制台只 `console.info` 一次。
- 环境变量模板见 `cloudflare/pages/.dev.vars.example`（Turnstile / Resend 缺失时的行为写在注释里）。
- 兜底：若需要第三方转发，把 `CONTACT_ENDPOINT` 换成 Formspree 的 `https://formspree.io/f/<id>` 即可，
  其余逻辑不用改。

## 备份与恢复

D1 里存的是评论（含用户邮箱的哈希/密文与 IP 摘要），换机器、改 schema 前先导出：

```bash
# 导出（--remote 才是线上库；输出文件带日期）
npx wrangler d1 export waline --remote --output waline-backup-$(date +%F).sql

# 恢复（先确认目标库是空的，或你清楚自己在覆盖什么）
npx wrangler d1 execute waline --remote --file=waline-backup-2026-11-28.sql
```

- 导出文件**含用户邮箱等个人信息**，只放本地可信目录，别 commit、别丢公开网盘；本站仓库的
  `.gitignore` 已经挡掉 `waline-backup-*.sql`。
- 恢复前先在 `wrangler d1 execute waline --remote --command "SELECT COUNT(*) FROM wl_Comment"` 看一眼行数。
- 部署 / 改配置后，去 Cloudflare Dashboard → **Caching → Purge Everything**，否则旧的 `sw.js` 与
  HTML 可能还在边缘缓存里。

## 与规格的两处显式取舍

- **分类 chips 比规格多一个「网络」**：`posts.js` 第 3 篇是 `network / 网络`，若列表页不给这个 chip，
  该文在筛选里就无处归属。为保证「索引 ↔ 筛选 ↔ 侧栏」三者一致，加了第 7 个 chip（全部/算法/架构/
  网络/数据库/系统设计/工具）。
- **打字机改成单行循环**：三条短语逐字打出 → 停 1.6s → 退格 → 下一条，光标跟随；容器用
  `.hero__type{min-height}` 预留固定高度，首屏不抖；移动端字号降到 `clamp(21px,5.6vw,27px)`，
  `prefers-reduced-motion` 下直接显示第一条、隐藏光标。
- **移动端顶栏搜索按钮是 44×44 图标**：≤1099px 去掉 `.glass-pill` 的白底、左右留白与 `kbd`，
  只留图标（`border-radius: 50%`），280–430px 下顶栏三件套不换行、不溢出。
- **封面不再是空渐变**：`.cover` 高 `clamp(200px,17vw,240px)`（移动 150px），内含网格纹理、
  大号半透明序号（`01`–`04`）、mono 分类·slug、右侧两团模糊光斑，全部纯 CSS，不新增图片请求。

另外修了继承样式的两个小坑（都是最小修正，没有重写）：`style.css` 里 `@layer pages` 结尾多了一个
`}`（会让后面的 `@layer utils` 错位），以及 `.post-row{display:grid}` / `.empty{display:grid}` 会压过
UA 的 `[hidden]{display:none}`，导致「隐藏行/空态」失效——补了一条 `[hidden]{display:none !important}`。

## 自检记录（本机实测）

```
python3 -m http.server 8099
  200  index/posts/about + 4 篇文章 + style.css/app.js/posts.js/avatar.jpg   全部 200
node  /tmp/bloggen/check.js    7 页标签闭合、DOCTYPE、无重复 id、无外部 URL           通过
node  /tmp/bloggen/smoke.js    jsdom 真跑本地 JS：主题切换/⌘K/Esc/抽屉/筛选/空态/
                               复制/TOC 高亮/进度条/打字机/头像属性 = 64 项断言      通过，0 运行时错误
node  /tmp/bloggen/deeplink.js ?category=algorithms → 1 篇；?category=network&q=http → 1 篇；
                               ?q=缓存 → 1 篇（chip 与计数同步）                      通过
sha256  assets/img/avatar.jpg == .recon/avatar.jpg    536273b3…9ed2e                  一致
CSS 大括号配对 0 偏差；HTML 外部 http(s) 引用 0 处（仅 SVG xmlns 命名空间）
```

### 修复轮（Playwright 实测，1440×900 + 390×844）

```
node shot.js / dark.js       浅色 11 张 + 深色 6 张，console error = 0
Playwright 复测（390×844，按文档计）
                             四态 backdrop-filter 计数：首页 4 / 文章页 3 / 搜索打开 5 /
                             抽屉打开 4（均含顶栏 1 层；侧栏面板独立 1 层，抽屉态连它为 5）
                             390px 搜索触发器 44×44、border-radius 50%、无底色无 kbd
                             抽屉：body position=fixed、main[inert]、焦点留在抽屉内、关闭后复位
                             搜索竞态：Esc 后 100ms 重开 → hidden=false / is-open / aria-expanded=true
                             Esc→80ms→⌘K→600ms：opacity=1、scrim backdrop-filter=none
5 次快速连按 ⌘K           → 终态 hidden=true、class 无 is-open、opacity=0（无残留状态）
```

- 视图过渡只保留 CSS `@view-transition { navigation: auto }`，JS 里的 `startViewTransition` 拦截已删除，
  `pageshow(persisted)` 的复位逻辑保留。
- 玻璃计数的口径：顶栏 `::before` 算 1 块；伪元素之外的 `.glass*` 元素按文档各计 1 层（含
  `.glass-pill`）；侧栏面板不带 `.glass*` 类，单独 +1，不计入四态主数字。
- 没有 git 仓库（`fatal: not a git repository`），所以这一轮没有提交记录，改动直接落在工作目录。
- 表格：4 篇文章页的 `<table>` 都外包了 `.table-wrap{overflow-x:auto}` 并补了 `sr-only` 的
  `<caption>`；移动端 `table` 仍是 `display: table`（语义不丢），只让 `th` 不换行。
- 搜索浮层多了一个可见的关闭按钮（`[data-search-close]`，32×32，图标按钮），Esc 提示只留桌面；
  触发器带 `aria-keyshortcuts="Control+K Meta+K"` 与 `aria-expanded`，开合状态由 JS 同步。

### 联系方式与开场动画轮（Playwright 实测，2026-11-27）

```
cd /root/.shots && node /tmp/verify.js        # 7 页；1440×900，另测 390 / 360 两档宽度；context 带 clipboard-read/write
node /tmp/verify-glass.js                     # backdrop-filter 计数：只算 getClientRects().length > 0 的元素
```

| # | 命令 / 断言 | 期望 | 实测 |
| --- | --- | --- | --- |
| 1 | 7 页 `#boot` 在 `load` 后 1.6s 的 display | `none` 或已移除 | 7/7 = `removed`（`removeChild` 生效，不只是 `display:none`） |
| 2 | about.html 五个联系值在 DOM / 可见文本 | 5/5 | 当时是明文渲染，5 个值 DOM + innerText 各 5/5（现已改为加密，见下一节） |
| 3 | 点首个复制按钮后 `navigator.clipboard.readText()` | 微信号 | 与卡片值一致；toast 为「已复制微信号：…」，`role=status`，1.6s 后 `is-in` 已移除 |
| 4 | 1440 首页 / 文章页 / 搜索打开、390 抽屉打开 的 `backdrop-filter` 计数 | ≤6 | **5 / 4 / 6 / 5**（元素 4/3/5/4 + 顶栏 `::before` 各 1） |
| 5 | 390 与 360 宽，7 页 `scrollWidth === clientWidth` | 7/7 × 2 | 390：7/7；360：7/7，两档 `sw == cw`，零横向溢出 |
| 6 | 全站外部请求（过滤 `127.0.0.1:8099` 与 `data:`）/ console error | 0 / 0 | 外部请求 0；console error 0；pageerror 0 |

第 4 项的明细（`verify-glass.js` 只统计有盒子的元素，被 `display:none` 祖先隐藏的搜索面板不计）：

```
1440 首页       search-trigger / #site-sidebar / .idcard / .footer-card          → 4 + 顶栏 1 = 5
1440 文章页     search-trigger / #site-sidebar / .footer-card                     → 3 + 顶栏 1 = 4
1440 搜索打开   以上三块 + .idcard + .search-panel                                → 5 + 顶栏 1 = 6
390  抽屉打开   search-trigger / #site-sidebar / .idcard / .footer-card           → 4 + 顶栏 1 = 5
```

截图（1440×900 / 390×844，deviceScaleFactor 2）：

- `/root/.shots/out/readme-1440-index.png`
- `/root/.shots/out/readme-1440-article.png`
- `/root/.shots/out/readme-1440-search.png`
- `/root/.shots/out/readme-390-drawer.png`
- `/root/.shots/out/readme-about-contact.png`（复制后 toast 在屏）
- `/root/.shots/out/readme-about-full.png`

**结论：全部通过。** 与 `## 性能取舍` 第 1 条的口径一致——元素 4/3/5/4、含顶栏 1 层后 5/4/6/5，
抽屉态那 1 层侧栏面板已在计数内，没有再叠出第 7 层。

### 联系方式加密轮（Playwright 实测，2026-11-27）

```
cd /root/.shots && node vault_verify.js      # 29 项断言，1440×900 + 390×844，深/浅双主题
# 服务：cd /sdcard/work1/blog && python3 -m http.server 8099
```

| # | 验收点 | 实测 |
| --- | --- | --- |
| 1 | about 未解锁时 `documentElement.innerHTML` / 可见文本里不得出现 5 个值 | DOM 0/5、innerText 0/5；站点 7 页 html + css + js + README 全库 `grep` 0 命中 |
| 2 | 输入「陈」 | 提示「姓名不对，再想想」，输入未被清空，值仍 0/5 命中 |
| 3 | 输入「陈华」 | 5 张卡出现，值 = 微信 / QQ / 邮箱 / Telegram（展示补 `@`）/ linux.do 均正确，焦点在首个「复制」 |
| 4 | 点微信复制 | `navigator.clipboard.readText()` = 微信值，toast 同步出现 |
| 5 | 解锁后同标签跳首页 / 新开 context | 同标签胶囊直接可用（`aria-label` 已含值，点击即复制、不弹面板）；新 context 仍是「微信（需解锁）」 |
| 6 | 未解锁点首页胶囊 / 页脚图标 | 都弹出同一个解锁面板，Esc 可关，面板内姓名错误同样提示 |
| 7 | 1440 / 390 × 深/浅 截图 | `scrollWidth === clientWidth` 四态全等；可见按钮 `offsetHeight ≥ 40`；无错位 |
| 8 | 外部请求 / console error / backdrop-filter / CLS | 外部请求 0、console error 0；四态模糊层 5（about 锁）/5（about 解）/5（首页锁）/5（面板）；解锁后 CLS total 0.0001 |
| 9 | README | 本节 + 「联系方式：前端加密」节，明文表格已删 |

截图（元素截图，deviceScaleFactor 2）：`/root/.shots/out/vault-{1440,390}-about-{locked,unlocked}-{dark,light}.png`、
`/root/.shots/out/vault-1440-index-panel-dark.png`。

两个实测口径，写下来免得下次误判：

- **本机 headless 不自发产帧**：700ms 只跑 4 帧、`document.timeline` 停在 0，`opacity` 的 transition
  会卡在 `currentTime = 0`（不是 CSS 写错——规则命中了，`getComputedStyle` 也能读到 `.is-open` 的
  `opacity: 1` 目标值）。验证脚本里先截一张图强制合成、再 `getAnimations().forEach(a => a.finish())`，
  拿到的才是真实浏览器里过渡结束后的画面。
- **`file://` 下 WebCrypto**：Chromium / Firefox 都把 `file://` 当安全上下文，`crypto.subtle` 可用；
  但 `file://` 的 `sessionStorage` 在某些实现里会抛异常，代码里 `try/catch` 后降级为「仅内存」，
  表现是「刷新或跳页要重新输入姓名」，其余功能不受影响。

### 性能优化轮（Playwright 实测，2026-11-28）

```
cd /root/.shots
node perf.js        # 7 页首访体积/请求数、限速 FCP/LCP/CLS、SW 二次访问与离线、
                    # about 解锁、Ctrl+K 搜索、390 抽屉、#boot 退场、深浅双主题截图
node drawer.js      # 抽屉 before/after 逐字段对照（排除「改造引入」的怀疑）
node overflow.js    # 7 页 × 1440/390/360 × 深/浅：横向溢出与 console error
# 服务：/root/.shots/gzip-server.mjs（gzip -9）+ 基线副本 /tmp/baseline-blog 跑 8098 做对照
```

| # | 验收点 | 实测 |
| --- | --- | --- |
| 1 | 首访 transferSize / 请求数（禁用 SW） | 92.8→32.8 KB（index）、93.7→40.5 KB（about）；请求数 5→5（about 5→6），7 页全部 console 0 |
| 2 | 限速 1.6 Mbps / 150 ms 的 FCP | 1440：1132→**904 ms**；390：848→**728 ms**，均 <2s |
| 3 | 限速下 CLS | **0.0012**（门限 0.05） |
| 4 | SW 二次访问 | `controller` 存在，4 个静态资源 `transferSize` 全 0，导航 23.7 KB 走网络；离线 about.html 200 |
| 5 | about 输入「陈华」 | 5/5 卡解锁、5/5 值已填、提示「已解锁」 |
| 6 | Ctrl+K 搜索「缓存」 | 1 条命中，Esc 后浮层 `hidden` |
| 7 | 390 抽屉 | 点开后 `aria-expanded=true`、`.sidebar.is-open`、`transform:none`、首项可见；关闭复位——与基线逐字段一致 |
| 8 | `#boot` 开场动画 | 首帧在、`is-out` 后 440 ms `removeChild`；`img.boot__avatar.currentSrc = avatar-96.webp` 且 `naturalWidth=96` |
| 9 | 页脚 build 标记 | `build 2026-11-27` 仍在 7 页 |
| 10 | 视觉回归 | 1440/390 × 深/浅 × index/about/post 共 32 张截图，与基线逐像素比对：差异 >15/255 的像素占比 ≤0.13%（只在头像缩放边缘），`read_image` 目检 index / about 联系区 / post 三页：玻璃层、间距、清晰度无损 |
| 11 | 横向溢出 / console | 7 页 × 1440、390、360 × 深/浅 = 42 态，`scrollWidth === clientWidth` 42/42，console error 0、pageerror 0 |
| 12 | `.nojekyll` / 相对路径 | 存在；`grep 'href="/\|src="/'` 唯一命中是 `//cdn.jsdelivr.net` 的协议相对写法（已白名单），绝对路径 0 |

截图：`/root/.shots/perf/v-{old,new}-{1440,390}-{dark,light}-{index,about,post-two-pointers}.png`
（about 另有 `-contact.png` 联系区），SW 二次访问与离线图 `sw-second-visit.png`、`sw-offline-about.png`。

复测时踩到的两个坑，记下来：

- **测 SW 的服务器必须发 gzip 且带 `no-store`**：`python3 -m http.server` 不压缩，`transferSize`
  会退化成 raw 体积，看起来像「优化没生效」；带长缓存又会让第二次访问测不准。基线/优化版都用
  `/root/.shots/gzip-server.mjs`。
- **点击汉堡按钮要等 `#boot` 退场**：开场动画那 0.9–2.5 s 内遮罩在最上层，`page.click` 虽然会等
  可操作性，但和动画计时器抢跑时会读到 `aria-expanded=false`，误判成「抽屉坏了」。等 2 s 再点，
  前后两版行为完全一致。

## 部署

**现状**：没有任何线上站点。GitHub Pages 已于 2026-11-28 关闭（push 只托管代码，不发布）；
Cloudflare Pages 未接入。`_headers` 是早期 CF Pages 时期的遗留文件，Pages 不读它。

**推荐路径：Cloudflare Pages（Git 集成）+ Pages Functions**

- 静态站与 `functions/api/contact.js` 同源，留言不需要任何第三方表单服务；
- 建项目：Dashboard → Workers & Pages → Create → Pages → 连接 `lynx-Cs/blog`；
  **构建命令留空**，**构建输出目录填 `/`**（产物已提交，不需要 CI 构建）；
- Functions 自动生效：仓库根的 `functions/` 会被识别，`POST /api/contact` 直接可用；
- 把 D1 绑定到 Pages 项目：Settings → Functions → D1 bindings，变量名 `DB`，选 waline 库；建表
  `npx wrangler d1 execute waline --remote --file=cloudflare/pages/contact-schema.sql`。
  没配 `RESEND_API_KEY` / `EMAIL` 时留言就写进 `contact_messages`，接口仍返回 200（`queued: true`）；
- 模板文件都在 `cloudflare/`（不参与站点构建，但会入库）：
  - `cloudflare/pages/wrangler.toml` — 只在用 wrangler 管 Pages 项目时需要；Git 集成时可选；
  - `cloudflare/pages/.dev.vars.example` — 本地 `wrangler pages dev` 的环境变量示例；
  - `cloudflare/waline/wrangler.toml` + `README.md` — 评论服务端（Worker + D1）的部署清单。

**必做的人工项只有 3 条**（其余照 `cloudflare/` 模板执行）：

1. 登录 Cloudflare，建 Pages 项目（选上面的仓库与输出目录设置）；
2. 建 D1 库拿 `database_id`（`npx wrangler d1 create waline`），并建一个 Turnstile 站点拿
   site key / secret（前端 key 填进 `assets/js/comments.js` 与 `assets/js/contact.js`）；
3. 部署 Waline 后打开 `https://comment.<你的域名>/ui` 注册首个超管，然后关公开注册、开审核与 Turnstile。

改配置 / 上线后照旧提醒：去 Cloudflare Dashboard → **Caching → Purge Everything**，否则旧的
`sw.js` 与缓存的 `*.min.*` 会继续被强缓存命中，改动看起来没生效（SW 版本号变了才会自动换）。

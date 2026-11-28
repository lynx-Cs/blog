# Waline on Cloudflare Workers + D1（部署清单）

评论服务端单独部署，和本站静态托管解耦。下面 6 步按顺序做完，评论就能用。
所有 `__XXX__` 都是占位，替换成真实值再执行。

## 1. 建 D1 库

```bash
npx wrangler login                       # 首次需要，浏览器授权
npx wrangler d1 create waline            # 名字随意，这里用 waline
```

输出里会有 `database_id = "xxxxxxxx-...."`，下一步要用。

## 2. 填 database_id

把官方 D1 模板（[walinejs/waline](https://github.com/walinejs/waline) 的 Cloudflare 示例）
连同本目录的 `wrangler.toml` 一起准备好：`name` 保持 `waline`，把

```toml
database_id = "__D1_DATABASE_ID__"
```

换成第 1 步输出的真实 id。`main` / `assets` 两行直接沿用官方模板的写法，不要自己改路径。

## 3. 建表（执行 schema）

```bash
# 官方模板一般带 schema.sql；没有就从 waline 仓库的 D1 示例里取
npx wrangler d1 execute waline --remote --file=./schema.sql
```

`--remote` 才是线上库；不带这个参数只改本地 sqlite。重复执行前先确认表已存在
（schema 里有 `DROP TABLE` 的话会清空评论，先 `d1 export` 备份）。

## 4. 写会话密钥

```bash
npx wrangler secret put JWT_SECRET        # 交互式粘贴，长度 ≥ 32
```

不要把密钥写回 `wrangler.toml` 的 `[vars]`——那里只是占位，真实值走 secret。

## 5. 改 routes 为真实域名

```toml
routes = [{ pattern = "comment.__DOMAIN__", custom_domain = true }]
```

把 `comment.__DOMAIN__` 换成真实子域（例如 `comment.example.com`），域名需已在同一
Cloudflare 账号下。**不要用 `*.workers.dev`**：国内常被拦，默认路由还会被扫描。

## 6. 部署并关掉 workers.dev

```bash
npx wrangler deploy
```

部署后立刻去 Dashboard → Workers & Pages → 该 Worker → **Settings → Domains & Routes**，
把 `*.workers.dev` 那条路由 **Disable/Remove**，只留自定义域名。

## 部署后检查清单（5 分钟）

- [ ] 打开 `https://comment.__DOMAIN__/ui`，**注册第一个账号**——第一个注册的就是超管，先占位。
- [ ] 后台「设置」→ 用户：关闭「允许新用户注册」（公开注册一开就会被灌垃圾账号）。
- [ ] 后台「设置」→ 评论：开启**审核**（评论先待审再显示，和留言页文案一致）。
- [ ] 后台「设置」→ 反垃圾：填 **Turnstile** 的 site key / secret（Dashboard 里新建一个
      Turnstile 站点，域名填 `comment.__DOMAIN__` 与博客域名）。
- [ ] 回填本站 `assets/js/comments.js` 的 `serverURL` 与 `turnstileSiteKey`，跑 `node tools/build.mjs`。
- [ ] 发一条测试评论：前台能看到「待审核」，后台能看到记录，`/ui` 里审核通过后前台出现。

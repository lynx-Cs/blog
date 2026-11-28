-- cloudflare/pages/contact-schema.sql
--
-- 留言落库表：functions/api/contact.js 在没有 RESEND_API_KEY、也没有 EMAIL 绑定时，
-- 把表单内容写进这张表并返回 { ok: true, queued: true }。
--
-- 建表（线上）：
--   npx wrangler d1 execute waline --remote --file=cloudflare/pages/contact-schema.sql
-- 本地（wrangler pages dev）：
--   npx wrangler d1 execute waline --local --file=cloudflare/pages/contact-schema.sql
--
-- 前提：Pages 项目把 D1 库 waline 以变量名 DB 绑定到 Functions
--       （Settings → Functions → D1 bindings，Variable name = DB）。

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL, topic TEXT, message TEXT NOT NULL,
  ip TEXT, ua TEXT, created_at TEXT DEFAULT (datetime('now'))
);

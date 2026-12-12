-- schema.sql：可在 D1 控制台直接执行，也可 wrangler d1 execute --file=./schema.sql
-- 注意：received_at 用 UTC 文本 'YYYY-MM-DD HH:MM:SS'（不带 T/Z），
--      所有比较都用 datetime('now', ...) 在 SQL 里算，避免时区错位。

CREATE TABLE IF NOT EXISTS sms (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  from_addr   TEXT    NOT NULL,
  text        TEXT    NOT NULL,
  received_at TEXT    NOT NULL DEFAULT (datetime('now')),
  raw_json    TEXT    NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_sms_received_at ON sms (received_at);

-- 14 天清理（幂等，可重复执行）
DELETE FROM sms WHERE received_at < datetime('now', '-14 days');

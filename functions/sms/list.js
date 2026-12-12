// functions/sms/list.js  →  路由 GET /sms/list
import { json } from '../_lib/ingest.js';

export async function onRequestGet(context) {
  const { env } = context;

  // 最近 100 条且 14 天内，按 id 倒序（id 自增 = 到达顺序）。
  // 14 天边界用 SQL 自己的 datetime('now','-14 days')，不要用 JS 传时间串，
  // 因为 SQLite 的文本格式是 'YYYY-MM-DD HH:MM:SS'（UTC 无 Z），和 toISOString 不一致。
  const SQL = `
    SELECT id, from_addr, text, received_at
      FROM sms
     WHERE received_at >= datetime('now', '-14 days')
     ORDER BY id DESC
     LIMIT 100
  `;

  let rows;
  try {
    const res = await env.DB.prepare(SQL).all();
    rows = res?.results ?? [];
  } catch (err) {
    console.error('[sms] list failed:', err && err.message);
    return json({ ok: false, error: 'query failed' }, 500);
  }

  return json({
    ok: true,
    count: rows.length,
    items: rows.map((r) => ({
      id: r.id,
      from: r.from_addr,
      text: r.text,
      // 转成带 Z 的 ISO 字符串，前端 new Date() 解析成本地时间
      received_at: r.received_at ? r.received_at.replace(' ', 'T') + 'Z' : null,
    })),
  });
}

export async function onRequest() {
  return json({ ok: false, error: 'method not allowed' }, 405, { allow: 'GET' });
}

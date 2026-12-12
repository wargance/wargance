// functions/sms.js  →  路由 POST /sms（GET/其它方法返回 405）
import { json, checkToken, readJsonLimited, pickString } from './_lib/ingest.js';

const CLEAN_SQL = "DELETE FROM sms WHERE received_at < datetime('now', '-14 days')";

export async function onRequestPost(context) {
  const { request, env } = context;

  // ① token 校验（常量时间比较；未配置 WEBHOOK_TOKEN 则一律拒绝）
  if (!checkToken(request, env)) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }

  // ② 读取并限流请求体（256KB 自限）
  const read = await readJsonLimited(request);
  if (!read.ok) return read.response;
  const body = read.data;

  // ③ 解析字段（兼容 SmsForwarder 模板与常见字段名）
  const from = pickString(body, ['from', 'from_addr', 'sender', 'phone']);
  const text = pickString(body, ['text', 'msg', 'content', 'sms']);

  const fromAddr = from ?? 'unknown';
  const smsText = text ?? '';
  if (fromAddr.length > 64 || smsText.length === 0) {
    return json({ ok: false, error: 'missing text' }, 400);
  }

  // ④ 写 D1；raw_json 保留原文便于排错，截断到 2000 字符
  let rawStr;
  try {
    rawStr = JSON.stringify(body);
  } catch {
    rawStr = '';
  }
  const rawJson = rawStr.length > 2000 ? rawStr.slice(0, 2000) : rawStr;

  let result;
  try {
    result = await env.DB
      .prepare('INSERT INTO sms (from_addr, text, raw_json) VALUES (?, ?, ?)')
      .bind(fromAddr, smsText, rawJson)
      .run();
  } catch (err) {
    console.error('[sms] insert failed:', err && err.message);
    return json({ ok: false, error: 'insert failed' }, 500);
  }

  const id = result?.meta?.last_row_id ?? null;

  // ⑤ 顺手清理 14 天以前的数据（清理失败不影响本次写入结果）
  try {
    await env.DB.prepare(CLEAN_SQL).run();
  } catch (err) {
    console.warn('[sms] cleanup failed:', err && err.message);
  }

  // ⑥ 只记录 id / 来源 / 长度，绝不记录正文
  console.log(JSON.stringify({
    tag: 'sms.ingest',
    id,
    from: fromAddr,
    bytes: read.bytes,
    len: smsText.length,
    ok: true,
  }));

  return json({ ok: true, id });
}

export async function onRequestGet() {
  return json({ ok: false, error: 'method not allowed' }, 405, { allow: 'POST' });
}

// 兜底：PUT/PATCH/DELETE 等同样 405
export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return json({ ok: false, error: 'method not allowed' }, 405, { allow: 'POST' });
}

// functions/_lib/ingest.js
// 公共工具：统一响应、常量时间 token 校验、带上限的 JSON 读取。
// 下划线目录不会被当成路由，只能被 Function 文件 import。

export const MAX_BODY_BYTES = 256 * 1024; // 256KB

/** 统一 JSON 响应（禁止缓存，避免敏感数据被 CDN 缓存） */
export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function toBytes(s) {
  return new TextEncoder().encode(s);
}

/**
 * 常量时间比较：逐字节异或累加，长度不同也走完整循环。
 * 不能用 === 比较 token（字符串比较是短路的，存在时序泄露）。
 */
export function safeEqual(a, b) {
  const x = toBytes(String(a));
  const y = toBytes(String(b));
  const len = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

/**
 * 校验 token：
 *  1) 未配置 WEBHOOK_TOKEN → 一律拒绝
 *  2) 优先 X-Webhook-Token
 *  3) 其次 Authorization: Bearer <token>
 */
export function checkToken(request, env) {
  const expected = env.WEBHOOK_TOKEN;
  if (typeof expected !== 'string' || expected.length === 0) {
    console.warn('[sms] WEBHOOK_TOKEN not configured, reject all requests');
    return false;
  }

  const direct = request.headers.get('x-webhook-token');
  if (typeof direct === 'string' && safeEqual(direct.trim(), expected)) {
    return true;
  }

  const auth = request.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (m && safeEqual(m[1].trim(), expected)) {
    return true;
  }

  return false;
}

/**
 * 读取 JSON 并做大小限制：
 *  - Content-Length 超限直接 413；
 *  - 无 Content-Length（chunked）时边读边计数，超限立即取消返回 413；
 *  - 解析失败返回 400。
 * 返回 { ok: true, data, bytes } 或 { ok: false, response }。
 */
export async function readJsonLimited(request, maxBytes = MAX_BODY_BYTES) {
  const tooLarge = () =>
    json({ ok: false, error: 'payload too large', maxBytes }, 413);
  const badJson = () => json({ ok: false, error: 'invalid json' }, 400);

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) return { ok: false, response: tooLarge() };

  if (!request.body) return { ok: false, response: badJson() };

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        return { ok: false, response: tooLarge() };
      }
      chunks.push(value);
    }
  } catch (err) {
    console.warn('[sms] read body failed:', err && err.message);
    return { ok: false, response: badJson() };
  }

  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }

  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return { ok: false, response: badJson() };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, response: badJson() };
  }
  return { ok: true, data, bytes: total };
}

/** 取第一个非空字符串字段 */
export function pickString(obj, keys) {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.length > 0) return s;
    }
  }
  return null;
}

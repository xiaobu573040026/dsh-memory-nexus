/**
 * HTTP 响应工具（零依赖，可单独单测）。
 *
 * 2026-12-14 从 lib/index.js 抽出（模块化）。三个函数都不碰业务状态：
 * 只处理「怎么把东西写回 res」，不决定「写什么」。
 */

/** 写 JSON。序列化失败时退化成 500 文本，绝不因为序列化问题让连接悬着。 */
export function json(res, code, payload) {
  try {
    const body = JSON.stringify(payload);
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(body);
  } catch (error) {
    try {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("serialize failed: " + String(error?.message ?? error));
    } catch { /* 连接已断，忽略 */ }
  }
}

/** 写 HTML。 */
export function html(res, code, body) {
  res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

/**
 * 读请求体并 JSON.parse。
 *
 * 返回三种形态：正常对象 / { __tooLarge: true } / { __badJson: true }。
 * 不用抛异常表达错误 —— 调用方永远拿到一个对象，判字段即可。
 */
export async function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        resolve({ __tooLarge: true });
        try { req.destroy(); } catch { /* noop */ }
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({ __badJson: true });
      }
    });
    req.on("error", () => resolve({ __badJson: true }));
  });
}

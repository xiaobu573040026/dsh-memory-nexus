/**
 * 最小宿主 mock：把 DSH 的 systemPrompt / tools / webServer 三个服务假装出来，
 * 起一个真 HTTP server 挂 register() 进来的路由。
 * 目的：不装进 profile 也能端到端验 16 个工具 + 11 条路由 + pre-step 注入。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { apply, getLastApplyApi } from "../lib/index.js";

function missingService(name) {
  return new Proxy({}, { get() { throw new Error("harness: 缺少服务 " + name); } });
}

/** 临时数据目录放在包内 .tmp-test/，不写项目外（AGENTS 第二十四原则）。 */
export function tempDataDir(tag = "nx") {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), ".tmp-test");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, tag + "-"));
}

export async function createHarness(rawConfig = {}) {
  const sections = [];
  const toolDefs = [];
  const handlers = new Map();
  const logs = [];
  const routes = new Map();
  const disposers = [];
  const sectionDisposals = [];   /* 2026-12-15：记录 section 的 disposer 被调用（抓「注册后立即释放」） */
  const dataDir = rawConfig.dataDir || tempDataDir();

  const services = {
    systemPrompt: {
      section(opts) { sections.push(opts); return () => { sectionDisposals.push(String((opts && opts.name) || "?")); }; },
    },
    tools: {
      /* 与真宿主签名一致（dsh-tools lib/index.js:474）：disposer 调用即注销。2026-12-18 v1.73.0 改，原来返回空函数，测不出「关掉后工具是否真的消失」。 */
      register(def) { toolDefs.push(def); return () => { const i = toolDefs.indexOf(def); if (i >= 0) toolDefs.splice(i, 1); }; },
      on(ev, h) { handlers.set(ev, h); return () => {}; },
    },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler);
        return () => routes.delete(route.path);
      },
    },
  };

  const ctx = {
    logger: {
      warn: (...a) => logs.push("WARN " + a.map(String).join(" ")),
      info: (...a) => logs.push("INFO " + a.map(String).join(" ")),
      error: (...a) => logs.push("ERR " + a.map(String).join(" ")),
      debug: () => {},
    },
    inject(deps, cb) {
      // 真实宿主里注入进来的是「服务可见性被裁剪的 ctx」，所以 tctx.tools.register
      // 与 tctx.on 同时可用。用原型继承复刻这个语义，否则一挂事件就 TypeError。
      const sctx = Object.create(ctx);
      for (const d of deps) sctx[d] = services[d] || missingService(d);
      cb(sctx);
    },
    effect(fn) {
      const d = fn();
      if (typeof d === "function") disposers.push(d);
      return d;
    },
    on(ev, h) { handlers.set(ev, h); return () => {}; },
  };

  apply(ctx, { ...rawConfig, dataDir });
  // apply 不返回值（返回对象会让宿主把插件当成子配置），句柄走模块级 getLastApplyApi。
  const core = getLastApplyApi();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://" + (req.headers.host || "127.0.0.1"));
    const handler = routes.get(url.pathname);
    if (!handler) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("no route: " + url.pathname);
      return;
    }
    Promise.resolve()
      .then(() => handler(req, res))
      .catch((err) => {
        try {
          res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          res.end("handler error: " + (err && err.stack ? err.stack : String(err)));
        } catch { /* 响应已发出 */ }
      });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;

  async function call(pathname, { method = "GET", body, headers } = {}) {
    const init = {
      method,
      headers: Object.assign(body ? { "content-type": "application/json" } : {}, headers || {}),
      body: body ? JSON.stringify(body) : undefined,
    };
    /*
     * 2026-12-15（Round 46）：全量里偶发 `fetch failed / ECONNRESET`（client.test「用真实服务端 state 渲染」）。
     * 单独跑总过、重跑全量也过 —— 随机端口 + Node fetch 连接池在 server.close 前后竞争时的 flaky。
     * 这里对网络级错误重试 3 次（80ms 间隔）；HTTP 状态码与业务断言不受影响。
     */
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await fetch(base + pathname, init);
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* 非 JSON */ }
        return { status: res.status, headers: res.headers, text, json };
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }
    throw lastError;
  }

  async function preStep(payload, decision) {
    const h = handlers.get("agent/pre-step");
    if (!h) throw new Error("harness: 没有注册 agent/pre-step");
    return h(payload, async () => decision);
  }

  async function close() {
    for (const d of disposers) { try { d(); } catch { /* noop */ } }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* noop */ }
  }

  return { core, ctx, base, dataDir, sections, sectionDisposals, toolDefs, handlers, logs, routes, call, preStep, close };
}

/**
 * 同源校验的契约测试（2026-12-13）。
 *
 * 为什么必须测：这条判据决定了**面板能不能在桌面端工作**。
 * 原来那版用 `origin.host === Host` 比较，而桌面端页面的 Origin 是 dsh-app://app，
 * 永远不等于 127.0.0.1:52731 → 所有请求被判 403，界面一片死寂但路由是好的。
 * 这种「路由在、请求被自己挡住」的故障，只有把判据的边界钉死才不会再犯。
 *
 * 判据来自宿主自带实现 dsh-plugin/lib/http/shared.js 的 isSameOrigin。
 */
import assert from "node:assert/strict";
import { sameOrigin } from "../lib/index.js";

let pass = 0;
const fails = [];
function check(name, fn) {
  try { fn(); pass += 1; }
  catch (e) { fails.push({ name, msg: String(e && e.message ? e.message : e) }); }
}

check("桌面端 dsh-app://app 必须放行（这条最重要）", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "dsh-app://app" } }), true);
});

check("无 Origin（原生客户端 / curl）放行", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731" } }), true);
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "" } }), true);
});

check("同端口同源放行", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "http://127.0.0.1:52731" } }), true);
});

check("回环别名归一化：localhost 与 127.0.0.1 同端口算同源", () => {
  assert.equal(sameOrigin({ headers: { host: "localhost:52731", origin: "http://127.0.0.1:52731" } }), true);
  assert.equal(sameOrigin({ headers: { host: "[::1]:52731", origin: "http://localhost:52731" } }), true);
});

check("端口不同要拒绝（另一个本机进程不是同一来源）", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "http://127.0.0.1:9999" } }), false);
});

check("Host 非回环一律拒绝（挡 DNS rebinding）", () => {
  assert.equal(sameOrigin({ headers: { host: "192.168.1.5:52731", origin: "http://192.168.1.5:52731" } }), false);
  assert.equal(sameOrigin({ headers: { host: "evil.example.com", origin: "http://evil.example.com" } }), false);
});

check("Host 缺失要拒绝", () => {
  assert.equal(sameOrigin({ headers: {} }), false);
});

check("Origin 解析不了要拒绝", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "://bad" } }), false);
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "null" } }), false);
});

check("跨站 Origin 要拒绝", () => {
  assert.equal(sameOrigin({ headers: { host: "127.0.0.1:52731", origin: "https://evil.example.com" } }), false);
});

if (fails.length) {
  console.error("✗ 同源校验失败 " + fails.length + "/" + (pass + fails.length));
  for (const f of fails) console.error("  · " + f.name + "\n    " + f.msg);
  process.exit(1);
}
console.log("✓ 同源校验 " + pass + "/" + pass + " 全通过（含桌面端 dsh-app:// 放行）");
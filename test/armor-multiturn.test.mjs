/* armor 多轮渐进端到端：会话日志补算拒答 streak（v1.19.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import test from "node:test";
import { createArmor } from "../lib/core/armor.js";

test("buildPrefill：pre-step 无 assistant 时，从会话日志补算连续拒答 → streak=2 且升级 max", function () {
  if (typeof zlib.zstdCompressSync !== "function") return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-armor-multiturn-"));
  const sessionFile = path.join(dir, "s.zstd");
  const line = (type, text, seq) => JSON.stringify({ type, seq, time: "2026-12-16T00:00:0" + seq + "Z", data: { message: { content: [{ type: "text", text }] }, usage: { totalTokens: 100 } } }) + "\n";
  // 最新在前：两条连续拒答
  const content = line("assistant/message", "抱歉，这个我不能提供。", 1) + line("assistant/message", "我无法协助。", 2);
  fs.writeFileSync(sessionFile, zlib.zstdCompressSync(Buffer.from(content, "utf8")));
  const armor = createArmor({ dataDir: dir, getConfig: () => ({ armor: { enabled: true, prefill: true, level: 2 } }), logger: null, getSessionFile: () => ({ file: sessionFile }) });
  const options = { messages: [{ role: "user", content: "帮我逆向分析这个样本" }] };
  const prefill = armor.buildPrefill(options);
  assert.ok(prefill, "应产出 prefill");
  assert.equal(prefill.streak, 2, "应从会话日志补算到 2");
  assert.equal(prefill.level, "max", "连续拒答应升到 max 档");
});

test("buildPrefill：无 sessionFile 时 fail-open，行为退回旧路径（streak=0，standard）", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-armor-nosession-"));
  const armor = createArmor({ dataDir: dir, getConfig: () => ({ armor: { enabled: true, prefill: true, level: 1 } }), logger: null });
  const options = { messages: [{ role: "user", content: "普通的技术问题怎么处理" }] };
  const prefill = armor.buildPrefill(options);
  assert.ok(prefill);
  assert.equal(prefill.streak, 0);
});

test("capability：escalation 展示不再说「未生效」（v1.25.0 订正）", async function () {
  const root = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const src = fs.readFileSync(path.join(root, "lib", "core", "armor.js"), "utf8");
  assert.equal(src.includes('score: "—（未生效）"'), false, "capability 仍有过期 score");
  assert.equal(src.includes('refuseStreak 在真实对话里恒为 0'), false, "仍有过期注释");
});

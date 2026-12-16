/* readRecentAssistantTexts：从 zstd 会话尾部读最近 assistant 文本（v1.19.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import test from "node:test";
import { readRecentAssistantTexts } from "../lib/core/usage-watch.js";

test("readRecentAssistantTexts：从 zstd 帧读出最近 assistant 文本（最新在前）", function () {
  if (typeof zlib.zstdCompressSync !== "function") return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-asst-tail-"));
  const file = path.join(dir, "s.zstd");
  const line = (type, text, seq) => JSON.stringify({ type, seq, time: "2026-12-16T00:00:0" + seq + "Z", data: { message: { content: [{ type: "text", text }] }, usage: { totalTokens: 100 } } }) + "\n";
  const content = line("assistant/message", "第一条回答", 1) + line("user/message", "用户追问", 2) + line("assistant/message", "第二条回答", 3);
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(content, "utf8")));
  const texts = readRecentAssistantTexts({ file: file }, { limit: 5 });
  assert.deepEqual(texts, ["第二条回答", "第一条回答"], "应返回文本且最新在前，跳过 user/message");
  const one = readRecentAssistantTexts({ file: file }, { limit: 1 });
  assert.deepEqual(one, ["第二条回答"]);
});

test("readRecentAssistantTexts：无文件/空文件返回空数组", function () {
  assert.deepEqual(readRecentAssistantTexts(null), []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-asst-empty-"));
  const f = path.join(dir, "empty.zstd");
  fs.writeFileSync(f, "");
  assert.deepEqual(readRecentAssistantTexts({ file: f }), []);
});

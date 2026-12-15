import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { readHostVersion, parseVersion, compareVersion, familyOf } from "../lib/host/version.js";
import { HOST_EVENTS, HOST_SERVICES, hasEvent, modeOf, allEventNames, eventsByPrefix, diffContract } from "../lib/host/contract.js";
import { createProbe } from "../lib/host/probe.js";

test("契约：103 个事件（102 声明 + 1 源码确认），且每条都有合法 mode", function () {
  const names = allEventNames();
  assert.equal(names.length, 103, "API 目录 102 条 + 源码确认的 agent/request");
  for (const n of names) {
    assert.ok(["waterfall", "emit", "serial"].includes(HOST_EVENTS[n]), n + " 的 mode 非法");
  }
});

test("契约：DSH 插件工具箱用的 5 个钩子全部在册，且 mode 正确", function () {
  assert.equal(modeOf("agent/pre-step"), "waterfall");
  assert.equal(modeOf("agent/request"), "waterfall");
  assert.equal(modeOf("agent/assistant-stream"), "emit");
  assert.equal(modeOf("tools/result"), "emit");
  assert.equal(modeOf("llm/stream"), "waterfall");
});

test("契约：不存在的名字必须返回 null（防止注册静默失效）", function () {
  assert.equal(hasEvent("llm/nonexistent"), false);
  assert.equal(modeOf("llm/nonexistent"), null);
  assert.equal(hasEvent("agent/preStep"), false, "大小写敏感");
});

test("契约：前缀查询与 diff", function () {
  const agent = eventsByPrefix("agent/");
  assert.ok(Object.keys(agent).length >= 8);
  const d = diffContract({ "agent/pre-step": "emit", "brand/new": "emit" });
  assert.equal(d.added.length, 1, "brand/new 应被识别为新增");
  assert.ok(d.removed.length > 0, "其余事件应被识别为移除");
  assert.equal(d.changed.length, 1, "agent/pre-step 的模式变了应被识别");
});

test("契约：服务清单包含DSH 插件工具箱用到的 5 个", function () {
  for (const s of ["systemPrompt", "tools", "commands", "sessionController", "webServer"]) {
    assert.ok(HOST_SERVICES.includes(s), s + " 不在服务清单里");
  }
});

test("版本：解析与比较", function () {
  assert.deepEqual(parseVersion("0.3.0-rc.1"), { major: 0, minor: 3, patch: 0, pre: "rc.1" });
  assert.equal(parseVersion("nope"), null);
  assert.equal(compareVersion("0.3.0-rc.1", "0.3.0"), -1, "预发布 < 正式版");
  assert.equal(compareVersion("0.2.2", "0.3.0"), -1);
  assert.equal(compareVersion("0.3.0", "0.3.0"), 0);
  assert.equal(familyOf("0.3.0-rc.1"), "0.3");
});

test("版本：读不到 runtime.json 时返回 null，不抛错", function () {
  const v = readHostVersion(path.join(os.tmpdir(), "definitely-not-here-" + Date.now()));
  assert.equal(v, null);
});

test("探针：写入/累加/强制字段/落盘", function () {
  const dir = path.join(os.tmpdir(), "toolbox-probe-" + Date.now());
  const p = createProbe({ dataDir: dir, packageRoot: ".", fileName: "probe-test.json" });
  p.write({ stage: "a", custom: 1 });
  const s1 = p.snapshot();
  assert.equal(s1.custom, 1);
  assert.equal(s1.stage, "a");
  assert.ok(s1.at, "应写入时间戳");
  assert.equal(typeof s1.pid, "number");
  p.write({ stage: "b" });
  assert.equal(p.snapshot().custom, 1, "没提到的字段必须保留（活对象语义）");
  assert.equal(p.snapshot().stage, "b");
  p.resetForBoot();
  assert.equal(p.snapshot().toolsRegistered, null, "启动时该清空的必须清空");
  assert.equal(p.snapshot().stage, "boot");
});

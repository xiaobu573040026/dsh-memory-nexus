/*
 * 配置写入的合并语义（2026-12-14 加）。
 *
 * 起因：用户报「打开开关之后点档位，开关自己关了」。
 * 根因是 POST /config 用了浅合并 { ...config, ...patch } —— 面板只发一个分组的部分字段时，
 * 整组被替换，同组其它字段回落到默认值。
 *
 * 这类 bug 单元测试抓不到（deepMerge 没导出），只能端到端打 HTTP。
 * 两条断言锁住：① 同组其它字段不被清；② 档位超界被夹到内核上限（0~3）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHarness } from "./harness.mjs";
import { HTTP_PREFIX } from "../lib/core/config.js";

const P = HTTP_PREFIX;

test("深合并：只改档位，开关与其它字段保持不变", async function () {
  const h = await createHarness();
  try {
    // 1) 先打开并设档位 2
    const a = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { enabled: true, level: 2, intensity: 70 } } } });
    assert.equal(a.status, 200, "第一次保存该成功");
    assert.equal(a.json.config.armor.enabled, true);

    // 2) 只改档位（模拟面板点按钮）
    const b = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { level: 3 } } } });
    assert.equal(b.status, 200);
    assert.equal(b.json.config.armor.level, 3, "档位应更新");
    assert.equal(b.json.config.armor.enabled, true, "开关不该被清掉（浅合并时代的 bug）");
    assert.equal(b.json.config.armor.intensity, 70, "同组其它字段也不该被重置");
  } finally {
    await h.close();
  }
});

test("档位超出内核范围时被夹到 0~3", async function () {
  const h = await createHarness();
  try {
    const r = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { level: 9 } } } });
    assert.equal(r.status, 200);
    assert.ok(r.json.config.armor.level <= 3, "level 9 应被夹到 3，实际 " + r.json.config.armor.level);
    const low = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { level: -5 } } } });
    assert.equal(low.json.config.armor.level, 0, "负数应夹到 0");
  } finally {
    await h.close();
  }
});

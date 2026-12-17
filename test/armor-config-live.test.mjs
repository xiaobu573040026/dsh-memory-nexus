/*
 * 破甲配置的「即时生效 + 重启不丢」端到端测试（2026-12-17，v1.50.0）。
 *
 * 用户实测反馈：
 *   1) 设置页打开开关没有立即响应 / 很久才打开；
 *   2) 重启 DSH 后又恢复默认。
 * 根因：
 *   · armor 的 systemPrompt 段是「注册期快照」（index.js:9 注释），启动时按 config 注册一次，改配置后不重注册；
 *   · persistConfig 写 dataDir/config.json，但启动时只 normalizeConfig(rawConfig)，全库从不读回 config.json。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createHarness, tempDataDir } from "./harness.mjs";
import { HTTP_PREFIX } from "../lib/core/config.js";

const P = HTTP_PREFIX;

/* 重启模拟：tar 出 config.json → close（会删 dataDir）→ 重建同目录并写回 → 新 harness（新 apply）。 */
test("重启 DSH 后读回 dataDir/config.json（不再恢复默认）", async function () {
  const dir = tempDataDir("cfg-live");
  const h1 = await createHarness({ dataDir: dir });
  let saved = null;
  try {
    const r = await h1.call(P + "/config", { method: "POST", body: { patch: { armor: { enabled: false, level: 3, intensity: 45 } } } });
    assert.equal(r.status, 200, "保存应成功");
    saved = fs.readFileSync(path.join(dir, "config.json"), "utf8");
  } finally {
    await h1.close();
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), saved, "utf8");
  const h2 = await createHarness({ dataDir: dir });
  try {
    const st = await h2.call(P + "/config");
    const cfg = (st.json && st.json.config) || {};
    assert.equal(cfg.armor && cfg.armor.enabled, false, "重启后应读回 enabled=false（不是默认 true）");
    assert.equal(cfg.armor && cfg.armor.level, 3, "重启后应读回 level=3（不是默认 2）");
  } finally {
    await h2.close();
  }
});

test("改 armor 配置立即重注册 systemPrompt 段（无需重启）", async function () {
  const h = await createHarness();
  try {
    const armorSections = () => h.sections.filter((s) => String((s && s.name) || "").includes(":armor:"));
    const before = armorSections().length;
    assert.ok(before > 0, "默认 enabled=true 应已注册破甲段，实际 " + before);

    const off = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { enabled: false } } } });
    assert.equal(off.status, 200);
    assert.ok(h.sectionDisposals.some((n) => n.includes(":armor:")), "关闭后旧破甲段应被释放（disposer 被调用）");

    const on = await h.call(P + "/config", { method: "POST", body: { patch: { armor: { enabled: true } } } });
    assert.equal(on.status, 200);
    assert.ok(armorSections().length > before, "重新开启后应再次注册破甲段（无需重启）");
  } finally {
    await h.close();
  }
});


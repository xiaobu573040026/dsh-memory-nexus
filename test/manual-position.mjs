
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-pos3-"));
const store = new MemoryStore(dir);

const rule = store.save({ text: "用户要求所有产物必须落在项目根目录之内，禁止写到桌面或临时目录", kind: "rule", trust: "stated", scope: "global", pinned: true });
const facts = [];
for (let i = 0; i < 6; i += 1) {
  const m = store.save({
    text: "事实" + i + "：模块 mod-" + i + " 的路径是 C:/proj/m" + i + "/f" + i + ".js，实测延迟 " + (i * 17) + " ms，阈值 " + (i * 100) + " tokens，版本 v1." + i + ".0",
    kind: "fact", trust: "stated", scope: "global",
  });
  facts.push(m.memory);
}

// 构造一个「分数都接近」的 recallResult，强制注入多条
const hits = [rule.memory, ...facts].map((m, i) => ({ id: m.id, text: m.text, kind: m.kind, trust: m.trust, score: 1.5 - i * 0.05 }));
const r = await composeInjection({
  store,
  recallResult: { hits, candidates: hits.length },
  config: { context: { windowTokens: 1000000 }, inject: { enabled: true, maxChars: 1800, budgetRatio: 0.0025, maxPinnedItems: 10 }, recall: {} },
});

console.log("注入 " + r.chars + " 字符 · density=" + (r.signal ? r.signal.density : "null") + " · 过滤 " + r.filteredCount + " 条");
console.log("末尾 140 字: ..." + String(r.text).slice(-140).replace(/\n/g, " | "));
console.log("\n位置策略触发:", /关键约束再确认/.test(String(r.text)) ? "✓ 是" : "✗ 否");

fs.rmSync(dir, { recursive: true, force: true });

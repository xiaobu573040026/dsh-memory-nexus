/**
 * 记忆价值自评：验证「取回的记忆是否真的会进入行为上下文」，而不只是「能不能检索到」。
 *
 * 为什么需要它（2026-12-13，基于两个 2026 年的 benchmark）：
 *
 *   **MemoryArena**（ICML 2026）的核心发现：
 *     在 LoCoMo 这类「召回式」benchmark 上接近饱和的 agent，
 *     在「多会话 Memory-Agent-Environment 循环」里表现很差。
 *     原因是它把「记忆」与「行动」分开评，而真实场景里两者紧耦合。
 *
 *   **DolphinBench**（arXiv 2609.24971）说得更直接：
 *     ① 大多数记忆 benchmark 是 QA 格式，**问题本身就暗示了该取哪条记忆**；
 *     ② 它们只要求 accuracy，逼得系统做「不合理的成本/时间取舍」来刷分。
 *
 *   两者指向同一件事：**记忆的价值要用「行为是否改变」衡量**。
 *
 * 我们能自动验证的部分（不需要真实 LLM 调用）：
 *   ① 约定是否**真的进了注入块**（而不是只在库里躺着）
 *   ② 相关查询是否**召回得到**那条约定
 *   ③ 新会话是否**继承**了上一个会话的关键结论
 *   ④ 矛盾记忆是否**真的失效**（旧的不再出现在 live 与召回里）
 *
 * 这四条覆盖了「从写入到进入行为上下文」的完整链路。
 * 真实 LLM 的行为验证需要调模型，那一步留给人工（脚本里留了 --with-llm 的钩子说明）。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { composeInjection } from "../lib/core/policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-memval-"));
const store = new MemoryStore(dir);
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log((pass ? "✓ " : "✗ ") + name + (detail ? "  — " + detail : ""));
};

/* ---------- 阶段 1：写入三条「约定」 ---------- */
const pacts = [
  "用户要求所有产物必须落在项目根目录之内，禁止写到桌面或临时目录",
  "用户要求改源码只能走编辑器语义层，禁止用 sed 或 python 字符串替换",
  "用户偏好中文回答，代码注释也要用中文",
];
for (const t of pacts) store.save({ text: t, kind: "rule", trust: "stated", scope: "global", pinned: true });
console.log("写入 " + pacts.length + " 条约定，库内 " + store.live().length + " 条\n");

/* ---------- ① 约定是否进了注入块 ---------- */
const inj = composeInjection({
  store,
  /*
   * 【2026-12-13 修 CI】显式给 maxPinnedItems: 10。
   *
   * 这个用例存了 4 条 pinned（约定 + 3 条辅助 + 交接），而 3.9.0 起
   * pinned 有 maxPinnedItems 上限（默认 3）—— 第 4 条被挡住，断言 ③ 失败。
   * 本地库是空的所以 pin 数不同，只在 CI 上稳定复现。
   *
   * 这里测的是「注入机制能否继承上一轮结论」，不是「pinned 上限合不合理」，
   * 所以显式放开上限，把两个变量分开。
   */
  config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 10 }, recall: {} },
  session: { sessionId: "memval-1", workspace: "/proj" },
  query: "我要改一个函数的实现",
});
const injText = String(inj?.text ?? "");
const hitCount = pacts.filter((p) => injText.includes(p.slice(0, 12))).length;
check("① 约定进入注入块", hitCount >= 2, "命中 " + hitCount + "/3 条，注入 " + injText.length + " 字");

/* ---------- ② 相关查询能否召回约定 ---------- */
const qa = recall(store, "改源码的时候应该怎么改", { limit: 5, config: {} });
const hitRule = (qa.hits ?? []).some((h) => String(h.text).includes("编辑器语义层"));
check("② 「改源码」查询召回得到那条约定", hitRule,
  "候选 " + qa.candidates + "，top1=" + String((qa.hits ?? [])[0]?.text ?? "").slice(0, 30));

/* ---------- ③ 跨会话继承 ---------- */
store.save({
  text: "【会话交接 s-old】上一轮结论：toolbox_history 的 estimateTokens 漏导入导致整个工具不可用，修法是补 import + 加 18 工具逐个冒烟",
  kind: "note", trust: "stated", scope: "global", tags: ["handoff"], pinned: true,
});
const inj2 = composeInjection({
  store,
  /*
   * 【2026-12-13 修 CI】显式 maxPinnedItems: 10。
   *
   * 这个用例存了 4 条 pinned，而 3.9.0 起 pinned 有 maxPinnedItems 上限（默认 3），
   * 交接条目是第 4 条 → 被挡住 → 不进注入块 → 断言 ③ 失败。
   * 本地库是空的所以 pin 数不同，只在 CI 上稳定复现（这是第三次「本地过 CI 挂」）。
   *
   * 这里测的是「注入能否继承上一轮结论」，不是「pinned 上限合不合理」，
   * 所以显式放开上限，把两个变量分开 —— 和 3.14.0 修 smoke 的做法一致。
   */
  config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 10 }, recall: {} },
  session: { sessionId: "memval-2", workspace: "/proj" },
  query: "继续上次的插件工作",
});
const inj2Text = String(inj2?.text ?? "");
check("③ 新会话注入里带上了上一轮结论", /estimateTokens|会话交接/.test(inj2Text),
   inj2Text.length + " 字");

/* ---------- ④ 矛盾记忆是否真的失效 ---------- */
const oldMem = store.save({ text: "结论：上下文窗口是 100000，超过就报 prompt_too_long", kind: "fact", trust: "stated", scope: "global" });
const newMem = store.save({ text: "结论：上下文窗口实测是 1000000（上游 limit.context），之前记的 100000 是错的", kind: "fact", trust: "verified", scope: "global", evidence: ["https://gateway /v1/models limit.context=1000000"] });
store.link(newMem.memory.id, oldMem.memory.id, "supersedes", 0.9);
store.update(oldMem.memory.id, { supersededBy: newMem.memory.id, expiresAt: new Date().toISOString() });
const live = store.live();
const oldGone = !live.some((m) => m.id === oldMem.memory.id);
const qd = recall(store, "上下文窗口多大", { limit: 5, config: {} });
const topIsNew = String((qd.hits ?? [])[0]?.text ?? "").includes("1000000");
check("④ 被推翻的旧结论退出 live 与召回", oldGone && topIsNew,
  "旧条目在 live 里=" + !oldGone + "，召回 top1 是新结论=" + topIsNew);

/* ---------- 汇总 ---------- */
const pass = results.filter((r) => r.pass).length;
console.log("\n记忆价值自评：" + pass + "/" + results.length + " 通过");
console.log("\n说明：这四条只证明「记忆进入了行为上下文」，不证明「模型因此改变了行为」。");
console.log("后者需要真实 LLM 调用 —— 那一步是 DolphinBench / MemoryArena 的核心主张，");
console.log("也是我们与「全球顶尖」之间唯一还没被量化验证的环节。");

fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass === results.length ? 0 : 1);
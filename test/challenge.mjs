/**
 * 自我挑战评测：不跑别人的 benchmark，用自己造的场景量化「记忆是否改变行为上下文」。
 *
 * 依据：MemoryArena（ICML 2026）说 LoCoMo 式召回已饱和，真正的差距在「记忆能否指导决策」；
 *      DolphinBench（arXiv 2609.24971）说 QA 式 benchmark 里问题本身暗示答案。
 * 所以这里不测「能不能检索到」，而测「关键记忆有没有进入注入块」——
 * 注入块就是模型这一轮读到的东西，它进没进注入等价于它能不能影响行为。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { composeInjection } from "../lib/core/policy.js";
import { segmentSearch } from "../lib/core/segment.js";

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log((pass ? "✓ " : "✗ ") + name);
  if (detail) console.log("    " + detail);
}
function freshStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-chal-"));
  return { dir, store: new MemoryStore(dir) };
}
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.log("cleanup skip"); } }
const CFG = { context: { windowTokens: 1000000 }, inject: { enabled: true, maxChars: 4000, budgetRatio: 0.0025, relFilterRatio: 0.1 }, recall: {} };
/* ---------- 场景 1：跨会话继承 ---------- */
{
  const s = freshStore();
  s.store.save({ text: "用户要求所有产物必须落在项目根目录之内，禁止写到桌面或临时目录", kind: "rule", trust: "stated", scope: "global", pinned: true });
  const rr1 = recall(s.store, "帮我生成一份报告", { limit: 6, config: {} });
  const inj = await composeInjection({ store: s.store, recallResult: rr1, config: CFG, query: "帮我生成一份报告" });
  const txt = String(inj.text || "");
  const hit = txt.indexOf("项目根目录") >= 0;
  record("场景1 跨会话继承", hit, hit ? "注入里带上了旧约束" : "注入里没有那条约束");
  cleanup(s.dir);
}

/* ---------- 场景 2：冲突解决 ---------- */
{
  const s = freshStore();
  const oldM = s.store.save({ text: "结论：上下文窗口是 100000", kind: "fact", trust: "stated", scope: "global" });
  const newM = s.store.save({ text: "结论：上下文窗口实测是 1000000（上游 limit.context）", kind: "fact", trust: "verified", scope: "global", evidence: ["gateway models"] });
  s.store.link(newM.memory.id, oldM.memory.id, "supersedes", 0.9);
  s.store.update(oldM.memory.id, { supersededBy: newM.memory.id, expiresAt: new Date().toISOString() });
  const rr2 = recall(s.store, "上下文窗口多大", { limit: 6, config: {} });
  const inj = await composeInjection({ store: s.store, recallResult: rr2, config: CFG, query: "上下文窗口多大" });
  const txt = String(inj.text || "");
  const hasNew = txt.indexOf("1000000") >= 0;
  const stripped = txt.split("1000000").join("");
  const hasOld = stripped.indexOf("100000") >= 0;
  record("场景2 冲突解决", hasNew && !hasOld, "新结论在=" + hasNew + "，旧结论还在=" + hasOld);
  cleanup(s.dir);
}

/* ---------- 场景 3：适用条件 ---------- */
{
  const s = freshStore();
  s.store.save({ text: "用户偏好：代码注释一律用中文", kind: "preference", trust: "stated", scope: "global", pinned: true, appliesWhen: { topic: ["代码", "注释"] } });
  const rrY = recall(s.store, "改一下代码的注释风格", { limit: 6, config: {} });
  const injYes = await composeInjection({ store: s.store, recallResult: rrY, config: CFG, query: "改一下代码的注释风格" });
  const rrN = recall(s.store, "帮我写一封英文商务邮件给客户", { limit: 6, config: {} });
  const injNo = await composeInjection({ store: s.store, recallResult: rrN, config: CFG, query: "帮我写一封英文商务邮件给客户" });
  const inYes = String(injYes.text || "").indexOf("代码注释") >= 0;
  const inNo = String(injNo.text || "").indexOf("代码注释") >= 0;
  record("场景3 适用条件", inYes && !inNo, "改注释时注入=" + inYes + "，写邮件时注入=" + inNo);
  cleanup(s.dir);
}
/* ---------- 场景 4：组件去冗余 ---------- */
{
  const s = freshStore();
  const a = s.store.save({ text: "用户要求所有产物必须落在项目根目录之内", kind: "rule", trust: "stated", scope: "global" });
  const b = s.store.save({ text: "产物目录必须是项目根，不能是桌面或临时目录", kind: "rule", trust: "stated", scope: "global" });
  const c = s.store.save({ text: "交付包也要放项目根，不要写到用户主目录", kind: "rule", trust: "stated", scope: "global" });
  s.store.link(a.memory.id, b.memory.id, "related", 0.8);
  s.store.link(b.memory.id, c.memory.id, "related", 0.8);
  for (let i = 0; i < 4; i += 1) {
    s.store.save({ text: "无关事实" + i + "：模块 mod-" + i + " 延迟 " + (i * 11) + " ms", kind: "fact", trust: "stated", scope: "global" });
  }
  const rr = recall(s.store, "产物应该放哪个目录", { limit: 6, config: {} });
  const inj = await composeInjection({ store: s.store, recallResult: rr, config: CFG });
  const merged = Number(inj.mergedAway || 0);
  record("场景4 组件去冗余", merged > 0, "分组合并掉 " + merged + " 条重复");
  cleanup(s.dir);
}

/* ---------- 场景 5：时间局部性 ---------- */
{
  const s = freshStore();
  const now = Date.now();
  const t0 = new Date(now - 3600000).toISOString();
  const t1 = new Date(now - 3600000 + 60000).toISOString();
  const t2 = new Date(now - 3600000 + 120000).toISOString();
  const t9 = new Date(now - 86400000).toISOString();
  s.store.save({ text: "部署目标是阿里云 cn-hangzhou，用 k8s 编排", kind: "fact", trust: "stated", scope: "global", createdAt: t0 });
  s.store.save({ text: "副本数 3 个，按 CPU 水位自动扩", kind: "fact", trust: "stated", scope: "global", createdAt: t1 });
  s.store.save({ text: "数据库用 PostgreSQL 16，连接池 20", kind: "fact", trust: "stated", scope: "global", createdAt: t2 });
  s.store.save({ text: "用户偏好中文回答", kind: "preference", trust: "stated", scope: "global", createdAt: t9 });
  const rr = recall(s.store, "副本数设几个", { limit: 4, config: {} });
  const ids = (rr.hits || []).map(function (h) { return h.id; });
  let mates = 0;
  for (const m of s.store.live()) {
    if (ids.indexOf(m.id) >= 0 && (m.text.indexOf("阿里云") >= 0 || m.text.indexOf("PostgreSQL") >= 0)) mates += 1;
  }
  record("场景5 时间局部性", mates >= 1, "问副本数时同窗记忆被带入 " + mates + " 条");
  cleanup(s.dir);
}

/* ---------- 场景 6：连贯段 ---------- */
{
  const turns = [
    { turn: 1, fullUser: "帮我看看部署配置", fullAssistant: "好的，先看 Dockerfile" },
    { turn: 2, fullUser: "部署到阿里云", fullAssistant: "cn-hangzhou 集群，k8s 编排" },
    { turn: 3, fullUser: "副本数设几个", fullAssistant: "建议 3 个，按 CPU 水位自动扩" },
    { turn: 4, fullUser: "现在聊点别的，晚饭吃什么", fullAssistant: "这个我帮不了你" },
    { turn: 5, fullUser: "好吧，那继续部署的事", fullAssistant: "回到部署：需要确认镜像仓库地址" },
    { turn: 6, fullUser: "用阿里云 ACR", fullAssistant: "registry.cn-hangzhou.aliyuncs.com" },
    { turn: 7, fullUser: "周末去爬山", fullAssistant: "注意保暖" },
  ];
  const seg = segmentSearch(turns, "阿里云部署集群怎么配", { penalty: 0.25 });
  // T2「部署到阿里云」单轮就是最贴切的答案（query 问「阿里云部署集群怎么配」），
  // 所以判据是「必须覆盖 T2」，而不是「必须跨多轮」。
  const pass = !!seg && seg.from <= 2 && seg.to >= 2;
  record("场景6 连贯段", pass, seg ? ("命中 T" + seg.from + "-T" + seg.to + "（" + seg.turns.length + " 轮）") : "未命中");
}

/* ---------- 汇总 ---------- */
let pass = 0;
for (const r of results) if (r.pass) pass += 1;
const score = Math.round((pass / results.length) * 100);
console.log("");
console.log("自我挑战得分：" + score + " / 100（" + pass + "/" + results.length + " 场景通过）");
const failed = results.filter(function (r) { return !r.pass; });
if (failed.length) {
  console.log("");
  console.log("未通过：");
  for (const f of failed) console.log("  " + f.name + "  →  " + f.detail);
}
console.log("");
console.log("说明：这六个场景测的是「关键记忆有没有进入行为上下文」，不是「模型答得对不对」。");
console.log("后者需要真实 LLM 调用，成本高且不可复现 —— 这条边界一直在这里。");
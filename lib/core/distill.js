/**
 * 分层蒸馏：L0 逐字 → L1 原子 → L2 场景 → L3 画像。
 *
 * 这里必须说清一件容易被吹过头的事：**我们不做 LLM 蒸馏**。
 * 调用模型去"总结记忆"要钱、要网络、要在宿主里再排一次队，而且失败时
 * 用户拿到的是一句"蒸馏失败"，记忆反而丢了。所以这一层是**规则式**的：
 *
 *  - L0：原样留下事件（谁在什么时候说了什么，截断到 2000 字），永不解释。
 *  - L1：用可解释的模式把句子认成「原子记忆候选」——命中「我叫/我用/不要/必须/
 *        项目在/路径是/以后都/记住」这类断言句式。候选进收件箱（inbox），**不直接入库**。
 *        理由：自动入库的脏数据比没有记忆更糟，模型会把每条都当真。
 *  - L2：同一批主题词共现到次数阈值，把散点合成一张「场景卡」（layer=L2）。
 *  - L3：偏好类记忆累积到条数阈值，提炼成画像（profile.json），注入时单独一段。
 *
 * 每一步都能在面板里看到「凭哪几句话得出这条」——这是规则式蒸馏唯一比 LLM 强的
 * 地方：它永远给得出证据链。
 */
import path from "node:path";
import { appendJsonl, pathsOf, readJson, readJsonl, writeJson } from "./store.js";
import { clip, hashOf, normText, nowIso, oneLine, tokenize } from "./text.js";
import { sniffInstructional } from "./poison.js";

/** 断言句式的模式表。每条都写清「为什么这条值得记」。 */
const CLAIM_PATTERNS = [
  { re: /(我叫|我的名字是|叫我)\s*([^\s，。,.!?；;]{1,20})/i, kind: "entity", label: "自我介绍（名字）" },
  { re: /(我是|我的身份是)\s*([^，。,.!?；;]{2,40})/i, kind: "entity", label: "自我介绍（身份）" },
  { re: /(我在|我住|我住在|我所在)\s*([^，。,.!?；;]{2,30})/i, kind: "fact", label: "所在地" },
  { re: /(我用|我在用|我习惯用|我的系统是|我的设备是)\s*([^，。,.!?；;]{2,40})/i, kind: "preference", label: "工具/环境偏好" },
  { re: /(我喜欢|我偏好|我更想|我更喜欢)\s*([^，。,.!?；;]{2,40})/i, kind: "preference", label: "明确偏好" },
  { re: /(我不喜欢|我讨厌|我受不了|别再)\s*([^，。,.!?；;]{2,40})/i, kind: "preference", label: "明确反感" },
  { re: /(以后都|以后请|以后不要|默认就|一律|始终)\s*([^。；;]{2,60})/i, kind: "rule", label: "长期约定" },
  { re: /(必须|千万不要|绝对不要|禁止|不得)\s*([^。；;]{2,60})/i, kind: "rule", label: "硬约束" },
  { re: /(记住|记一下|记下|存一下|别忘了)\s*[：:，,]?\s*([^。；;]{4,120})/i, kind: "note", label: "用户明确要求记住" },
  { re: /(项目叫|项目名|仓库在|代码在|目录在|路径是)\s*([^，。,.!?；;]{2,80})/i, kind: "fact", label: "项目/路径事实" },
  { re: /(结论是|结果证明|实测|测出来|发现)\s*([^。；;]{4,120})/i, kind: "fact", label: "结论/实测" },
  { re: /(决定|我选|就按)\s*([^。；;]{2,80})/i, kind: "decision", label: "决策" },
];

/**
 * 指令式前缀：这类句子是「对助手下达的任务」，不是「用户自己的长期规则」。
 *
 * 为什么必须挡（2026-12-12 实测事故）：我给子代理写的 prompt 里有
 * 「必须回答：1. 图 schema：节点类型…」，被 /必须/ 正则命中后以 kind=rule 入库，
 * 变成每轮注入的「用户规则」—— 记忆库被自己的调度文本污染。
 * 判据：把前缀词（必须/禁止/不得…）剥掉之后，剩下的是不是一个**祈使动作**。
 * 「必须回答/给出/输出/列出…」= 任务描述，跳过；
 * 「必须落在项目根目录内」= 约束陈述，保留。
 */
const IMPERATIVE_PREFIX = /^(回答|给出|输出|说明|列出|提供|写出|填写|返回|包含|覆盖|拆解|拆到|把|将|帮我|请你|你去|执行|完成|实现|修改|改成|检查|审查|对比|分析|调研|搜索|查|读|看|跑|做|拆)/;

/** 从一段话里抽候选。返回 [{text, kind, label, matched}]。 */
export function extractCandidates(raw, { max = 6 } = {}) {
  const text = normText(raw);
  if (!text || text.length < 4) return [];
  const out = [];
  const seen = new Set();
  for (const pattern of CLAIM_PATTERNS) {
    const m = text.match(pattern.re);
    if (!m) continue;
    const fragment = normText(m[0]).replace(/^[，。,.!?；;：:\s]+/, "");
    if (fragment.length < 4) continue;
    // 规则类额外过一道「祈使句」判定：剥掉前缀词后若以动作动词开头，说明更像任务描述而非约束。
    // 注意是**降级**不是丢弃：「必须给出可复现的证据」这种既像任务又是真约束的句子，
    // 直接跳过会把有效约束一起丢掉（实测踩过）。降级成 note 进收件箱，人一眼就能确认。
    let kind = pattern.kind;
    let label = pattern.label;
    if (pattern.kind === "rule") {
      const body = fragment.replace(/^(必须|千万不要|绝对不要|禁止|不得|以后都|以后请|以后不要|默认就|一律|始终)\s*/, "");
      if (IMPERATIVE_PREFIX.test(body) || /^[0-9]+[.、)]|^[（(][0-9]+[)）]/.test(body)) {
        kind = "note";
        label = "任务描述（待确认，不像长期规则）";
      }
    }
    const key = kind + "|" + hashOf(fragment);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text: clip(fragment, 240), kind, label, matched: m[1] });
    if (out.length >= max) break;
  }
  return out;
}

/** L0：原样留事件。截断到 2000 字，但明确标注原长。 */
export function captureEvent(dataDir, { sessionId = null, role = "user", text = "", kind = "message", agentName = null, archiveId = null } = {}) {
  const body = normText(text);
  if (!body) return null;
  const row = {
    at: nowIso(),
    kind,
    role,
    sessionId,
    chars: body.length,
    /*
     * archiveId：折叠时给这条存档起的短 id，与注入给模型看的 [[NXFOLD:<id>]] 一致。
     *
     * 为什么要这个字段（2026-12-15 修）：
     * 折叠标记一直写着「存档 id：xxxx，events.jsonl 可查」，但存档行里从来没有这个字段 ——
     * 于是那句话是**假的**：按 id 根本查不到，只能靠时间戳猜。
     * 对模型说的每句话都得是真的，否则它会以为自己能回查却查不到。
     */
    archiveId,
    // agentName：主会话为 null，子代理为它的名字。抽取时据此排除调度文本。
    agentName,
    text: clip(body, 2000),
  };
  appendJsonl(path.join(dataDir, "events.jsonl"), row);
  return row;
}

/** 把候选放进收件箱（去重：同 hash 已存在就只加权重）。 */
export function pushInbox(dataDir, candidates, { sessionId = null, scope = "global", source = null } = {}) {
  if (!candidates?.length) return { added: 0, skipped: 0 };
  const file = path.join(dataDir, "inbox.jsonl");
  const { rows } = readJsonl(file);
  const known = new Set(rows.filter((r) => !r.dismissed).map((r) => r.hash));
  let added = 0;
  let skipped = 0;
  for (const cand of candidates) {
    const hash = hashOf(cand.text);
    if (known.has(hash)) {
      skipped += 1;
      continue;
    }
    known.add(hash);
    appendJsonl(file, {
      id: "i-" + hash.slice(0, 8),
      at: nowIso(),
      hash,
      text: cand.text,
      kind: cand.kind,
      label: cand.label,
      scope,
      sessionId,
      source,
      dismissed: false,
    });
    added += 1;
  }
  return { added, skipped };
}

export function readInbox(dataDir, { limit = 50 } = {}) {
  const { rows, skipped } = readJsonl(path.join(dataDir, "inbox.jsonl"));
  const live = rows.filter((r) => !r.dismissed);
  return { rows: live.slice(-limit).reverse(), skipped, total: live.length };
}

/**
 * L2 场景整合：把带相同 tag 的 L1 记忆聚成一张场景卡。
 * 只做「同一主题词出现 ≥ minHits 次」这一件事，不做语义聚类 —— 后者没有 embedding 时
 * 只能靠猜，猜错会把无关记忆焊在一起，比不合并更糟。
 */
export function buildScenes(store, { minHits = 3, maxScenes = 40 } = {}) {
  const tagBuckets = new Map();
  for (const mem of store.all()) {
    if (mem.layer !== "L1") continue;
    for (const tag of mem.tags ?? []) {
      const bucket = tagBuckets.get(tag) ?? [];
      bucket.push(mem);
      tagBuckets.set(tag, bucket);
    }
  }
  const created = [];
  const refused = [];
  /* 2026-12-15（audit-memory P1）：existing 之前存的是 tags.join(",")（"tag,scene"），却用 existing.has(tag) 查 → 永不命中 →
     场景卡越跑越多、旧卡还 live。改为按「场景 tag」建集合（scene 标记排除）。 */
  const existing = new Set(store.all().filter((m) => m.layer === "L2").flatMap((m) => (m.tags ?? []).filter((t) => t !== "scene")));
  for (const [tag, items] of [...tagBuckets.entries()].sort((a, b) => b[1].length - a[1].length)) {
    if (items.length < minHits) continue;
    if (existing.has(tag)) continue;
    if (created.length >= maxScenes) break;
    /* 2026-12-17（v1.57.0）：巩固质量门禁（governed consolidation，arXiv 2609.33013 Phase 4）——
       poison-resistance：指令性文本条目不复制进场景卡；
       quality gate：合格（verified/stated 或有 evidence）数 ≥ minHits 才生成；
       拒绝原因挂 refused（auditability）。 */
    const eligible = [];
    let poisonSkipped = 0;
    let lowTrust = 0;
    for (const m of items) {
      if (sniffInstructional(m.text).flagged) { poisonSkipped += 1; continue; }
      const trustworthy = m.trust === "verified" || m.trust === "stated" || (Array.isArray(m.evidence) && m.evidence.length > 0);
      if (!trustworthy) { lowTrust += 1; continue; }
      eligible.push(m);
    }
    if (eligible.length < minHits) {
      refused.push({
        tag, total: items.length, eligible: eligible.length, poisonSkipped, lowTrust,
        reason: (poisonSkipped ? "poison " : "") + (lowTrust ? "low-trust " : "") + "quality gate：合格 " + eligible.length + " < " + minHits + "（共 " + items.length + "）",
      });
      continue;
    }
    const lines = eligible.slice(0, 8).map((m) => "· " + oneLine(m.text, 120));
    const text = "场景「" + tag + "」（" + eligible.length + " 条相关记忆）：\n" + lines.join("\n");
    const { memory } = store.save({
      text,
      kind: "scene",
      layer: "L2",
      scope: eligible[0].scope ?? "global",
      tags: [tag, "scene"],
      trust: "inferred",
      salience: 0.6,
      title: "场景 · " + tag,
    });
    for (const item of eligible.slice(0, 8)) store.link(memory.id, item.id, "part-of", 0.5);
    created.push(memory.id);
  }
  created.refused = refused;
  return created;
}

/**
 * L3 画像：偏好/规则类累积够条数就提炼成画像文件。
 * 画像只有一份（profile.json），每次重建都是全量重算 —— 增量合并会让
 * 「用户改主意了」永远反映不出来。
 */
export function buildProfile(store, { minItems = 3 } = {}) {
  const prefs = store.all().filter((m) => m.kind === "preference" || m.kind === "rule");
  const buckets = { preference: [], rule: [], entity: [] };
  for (const mem of store.all()) {
    if (buckets[mem.kind]) buckets[mem.kind].push(mem);
  }
  const ready = prefs.length >= minItems || buckets.rule.length + buckets.preference.length >= minItems;
  const profile = {
    at: nowIso(),
    ready,
    minItems,
    counts: { preference: buckets.preference.length, rule: buckets.rule.length, entity: buckets.entity.length },
    preferences: buckets.preference.slice(-20).map((m) => ({ id: m.id, text: oneLine(m.text, 160), trust: m.trust })),
    rules: buckets.rule.slice(-20).map((m) => ({ id: m.id, text: oneLine(m.text, 160), trust: m.trust })),
    entities: buckets.entity.slice(-20).map((m) => ({ id: m.id, text: oneLine(m.text, 160), trust: m.trust })),
  };
  writeJson(path.join(store.dataDir, "profile.json"), profile);
  return profile;
}

export function readProfile(dataDir) {
  return readJson(path.join(dataDir, "profile.json"), { at: null, ready: false, counts: {}, preferences: [], rules: [], entities: [] });
}

/** 事件流：面板「最近发生了什么」直接读它。 */
export function readEvents(dataDir, { limit = 60 } = {}) {
  const { rows, skipped } = readJsonl(path.join(dataDir, "events.jsonl"), { maxLines: Math.max(limit * 4, 400) });
  return { rows: rows.slice(-limit).reverse(), skipped, total: rows.length };
}

/** 主题词：给场景合并与标签建议用。取二元组里出现次数最多的几个。 */
export function keyTerms(text, limit = 6) {
  const counts = new Map();
  for (const t of tokenize(text)) {
    if (t.length < 2) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([t]) => t);
}

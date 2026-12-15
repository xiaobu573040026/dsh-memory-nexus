/**
 * 记忆工具（7 个）：检索、写入、修改、删除、建边、盘点、画像。
 *
 * 写入类工具是这套插件的核心防线：trust=verified 强制 evidence 非空 —— 没有证据的记忆是谣言的种子。
 *
 * 2026-12-14 从 lib/tools.js 拆出（模块化）。工具描述是给模型读的文档，改动时注意：
 * 每条 description 都要回答「什么时候该调我、调了会怎样、什么情况别调」。
 */
import path from "node:path";
import fs from "node:fs";
import { recordAudit, readAudit } from "../core/audit.js";
import { budgetOf } from "../core/context.js";
import { buildVectorScores } from "../core/embed.js";
import { buildIdf, findNearDuplicate } from "../core/dedup.js";
import { buildTurnIndex, findSessionFile, renderTurnIndexLines } from "../core/session-log.js";
import { buildPhaseTree, renderPhaseTree } from "../core/tree.js";
import { segmentSearch } from "../core/segment.js";
import { buildProfile, buildScenes, readInbox, readProfile } from "../core/distill.js";
import { exportGraph, neighbors, spread } from "../core/graph.js";
import { normalizeKind, normalizeTrust } from "../core/memory.js";
import { composeInjection, compressionPlan, planFold, TRUST_MARK } from "../core/policy.js";
import { signalGrade } from "../core/signal.js";
import { describeRoute, routeQuery } from "../core/router.js";
import { recall, renderIndexPack, renderRecallPack } from "../core/retrieve.js";
import { readJsonl } from "../core/store.js";
import { estimateTokens, nowIso, oneLine, clip } from "../core/text.js";
import { findConflicts } from "../core/conflict.js";
import { traceGroup } from "../core/trace.js";
import { findDecayCandidates } from "../core/decay.js";
import { str, num, bool, arr, ok, fail, sessionIdOf, memLine, dismissInbox, withOwner } from "./_shared.js";

/**
 * @param {object} deps  { store, dataDir, getConfig, getContextCache, requestFold }
 * @returns {Array<object>} 工具定义数组
 */
export function createMemoryTools(deps) {
  const { store, dataDir, getConfig, getContextCache, requestFold } = deps;

  const defs = [
    {
      name: "toolbox_recall",
      description:
        "从记忆库检索与当前问题相关的记忆（BM25 + 图扩散 + 时效衰减，不是关键词等于匹配）。" +
        "在回答依赖「用户以前说过什么」时先调它：偏好、约定、项目事实、上次的结论。" +
        "返回每条记忆的 id / 信任标记 / 命中理由，可直接在回答里引用 [m-xxxxxxxx]。",
      parameters: {
        type: "object",
        properties: {
          query: str("要检索的内容。可以是问题原文，也可以是你自己提炼的关键词。"),
          limit: num("返回条数，默认 6，最多 20。", { minimum: 1, maximum: 20 }),
          scope: str("限定作用域，如 global / project:xxx / session:xxx。留空=全库（会标出「作用域外」的命中数）。"),
          kinds: arr("只取这些类型：fact / preference / rule / procedure / decision / entity / note / scene / profile。"),
          includeOutside: bool("是否包含「当前作用域之外」的命中，默认 false —— 越界记忆可能来自别的项目，误用会串味。"),
          asOf: str("时间点快照（ISO 时间，如 2026-12-10T00:00:00Z）。给了就按那一刻的库状态检索 —— 用来回答「当时这个决定是什么」。不给则查当前。"),
          mode: str(
            "返回粒度。auto=按条目长度自动选（默认）；full=全文（每条最多 400 字）；index=只给索引行。" +
            "实测：条目平均 >150 字时 index 省 81%，<50 字时 index 反而多 44% —— 所以默认 auto。",
            { enum: ["auto", "full", "index"] },
          ),
        },
        required: ["query"],
      },
      execute: async (args, exec) => {
        const config = getConfig();
        const limit = Math.min(20, Math.max(1, Math.trunc(Number(args?.limit) || 6)));
        // asOf：时间点检索（bi-temporal）。给了就用那一刻的快照，而不是当前库。
        const asOf = String(args?.asOf ?? "").trim();
        let targetStore = store;
        if (asOf) {
          const snap = store.atTime(asOf);
          if (!snap) return fail("asOf 不是合法时间：" + asOf + "（要 ISO 格式，如 2026-12-10T00:00:00Z）");
          targetStore = snap;
        }
        /*
         * 语义检索：先算好「query 对每条记忆」的余弦，再让 recall 做混合打分。
         * 失败就降级为纯 BM25 并把原因带回输出 —— embedding 是增强项，
         * 不该成为单点故障，但也不能悄悄失效让人以为语义检索在工作。
         */
        let vectorScores = null;
        let vectorNote = null;
        if (config?.recall?.vectorEnabled !== false) {
          try {
            /*
             * 两段式：先用词面 + 实体拿候选，只对候选算语义分。
             *
             * 为什么（2026-12-13 实测）：全库算向量是 O(全库)。
             *   200 条 → 5.0 秒（25 ms/条）
             *   1000 条 → 约 25 秒
             * 而候选通常只有几十条 —— 先筛再算是 O(候选)，差两个数量级。
             *
             * 纯语义查询（词面 0 命中）时候选为空，退回全库，保证召回不丢。
             * 阈值取 20：候选少于此说明词面几乎没命中，这时候宁可算全库。
             */
            const wantPrefilter = config?.recall?.vectorPrefilter !== false;
            let targets = targetStore.live();
            if (wantPrefilter && targets.length > 40) {
              const pre = recall(targetStore, String(args?.query ?? ""), {
                limit: Math.max(60, limit * 4),
                scope: args?.scope || null,
                kinds: args?.kinds ?? null,
                config,
                includeOutside: args?.includeOutside === true,
                vectorScores: null,
                entityWeight: config?.recall?.entityWeight ?? 0.35,
                mmrLambda: 0,
              });
              const candIds = new Set((pre.hits ?? []).map((h) => h.id));
              const cands = targets.filter((m) => candIds.has(m.id));
              if (cands.length >= 20) targets = cands;
            }
            const vr = await buildVectorScores(dataDir, String(args?.query ?? ""), targets, { limit: 80 });
            if (vr.scores) vectorScores = vr.scores;
            else vectorNote = vr.error;
          } catch (error) {
            vectorNote = String(error?.message ?? error).slice(0, 120);
          }
        }
        /*
         * 按 query 路由检索旋钮（2026-12-13，来自 MemRx 论文）。
         *
         * 《Different Strokes for Different Folks》(arXiv 2612.10320) 指出：
         *   每种记忆变换都改善一些查询、损害另一些，没有一个始终占优。
         * 所以按 query 形状选 fusion / vectorWeight / entityWeight，
         * 而不是用一个固定配置打所有查询。
         *
         * 用户显式传参优先于路由（args 上的同名字段）。
         */
        const route = config?.recall?.autoRoute === false
          ? null
          : routeQuery(String(args?.query ?? ""));
        const effVectorWeight = Number(args?.vectorWeight ?? route?.vectorWeight ?? config?.recall?.vectorWeight ?? 0.45);
        const effEntityWeight = Number(args?.entityWeight ?? route?.entityWeight ?? config?.recall?.entityWeight ?? 0.35);

        const result = recall(targetStore, String(args?.query ?? ""), {
          limit,
          scope: args?.scope || null,
          kinds: args?.kinds ?? null,
          config,
          includeOutside: args?.includeOutside === true,
          vectorScores,
          vectorWeight: effVectorWeight,
          entityWeight: effEntityWeight,
          fusion: config?.recall?.fusion ?? "weighted",
          mmrLambda: config?.recall?.mmrLambda ?? 0.5,
        });
        const routeNote = route ? " · 路由 " + route.shape + "（向量 " + effVectorWeight + " / 实体 " + effEntityWeight + "）" : "";
        if (!result.hits.length) {
          return ok(
            "没有匹配的记忆（扫描候选 " + result.candidates + " 条，耗时 " + result.took + "ms）。\n" +
            "如果这条信息本应被记住，用 toolbox_remember 写入；不要凭印象编造用户没说过的事。"
          );
        }
        store.markUsed(result.hits.map((h) => h.id));
        recordAudit(dataDir, {
          action: "save", actor: "agent", target: result.hits[0].id,
          detail: { op: "recall", query: clip(String(args?.query ?? ""), 80), hits: result.hits.length },
          sessionId: sessionIdOf(exec),
        });
        /*
         * 粒度选择：auto 按平均条目长度决定，不让人猜。
         *
         * 实测（test/manual-index.mjs）：
         *   短记忆 20~40 字  → full 57 token / index 82 token（index 反而多 44%）
         *   长记忆 300~600 字 → full 918 token / index 173 token（index 省 81%）
         * 所以「三跳检索」不是无条件更省 —— 对手 claude-mem 的 observations 每条 500~1000 token，
         * 它用三跳才划算；我们的短记忆用三跳是亏的。默认 auto 才是对的。
         */
        let mode = String(args?.mode ?? "auto").toLowerCase();
        if (mode === "auto") {
          const hits = result.hits ?? [];
          const avgLen = hits.length ? hits.reduce((s, h) => s + String(h.text ?? "").length, 0) / hits.length : 0;
          mode = avgLen > 150 ? "index" : "full";
        }
        const degrade = vectorNote ? "\n（语义检索不可用，已降级为词面检索：" + vectorNote + "）" : "";
        if (mode === "index") return ok(renderIndexPack(result).text + degrade);
        return ok(renderRecallPack(result).text + degrade);
      },
    },
    {
      name: "toolbox_remember",
      description:
        "写入一条记忆。trust=verified 时**必须**给 evidence（原话、文件路径、命令），否则拒绝 —— " +
        "没有证据的记忆会把猜测固化成事实。默认 trust=stated（用户明说但未验证）。" +
        "同样内容重复写入会被合并（tags 相加、计数 +1），不会产生两条。",
      parameters: {
        type: "object",
        properties: {
          text: str("记忆正文。用完整陈述句，不要写「探索过 X」这种没有信息量的句子。"),
          kind: str("类型，默认 fact。", { enum: ["fact", "preference", "rule", "procedure", "decision", "entity", "note"] }),
          trust: str("信任级别：verified（有证据）/ stated（用户明说）/ inferred（你自己推断）。默认 stated。", { enum: ["verified", "stated", "inferred"] }),
          evidence: arr("证据列表：用户原话、文件:行号、可复现命令。trust=verified 时至少一条。"),
          tags: arr("标签，用于场景合并与检索加权，建议 1~4 个。"),
          scope: str("作用域：global / project:<名> / session:<id> / custom:<名>。默认 global。"),
          pinned: bool("置顶：置顶记忆每回合都会注入，只用于「绝对不许忘」的硬约束。"),
          title: str("短标题，留空自动取正文首句。"),
          skipDedup: bool("跳过近重复检查，强制新建（默认 false）。只有明确要保留两条措辞不同的版本时才用。"),
          decisionCritical: bool(
            "改变这条记忆的值，会改变「正确的下一步动作」吗？默认从 kind 推断（rule/decision 为 true）。" +
            "依据 DC-Bench (arXiv 2612.01503)：能找回（L1）和能据此选对动作（L2）是两件事。"
          ),
          expiresAt: str("过期时间（ISO 字符串）。过期后不再出现在召回与 live() 里，但记录仍在文件中。留空=不过期。"),
          ttlDays: num("相对过期：N 天后过期（比写 ISO 时间戳容易）。给了它就忽略 expiresAt。典型场景：「今天要修 X」这类临时状态。"),
          appliesWhen: {
            type: "object",
            description:
              "这条记忆「在什么条件下才适用」。四维全部可选：" +
              "setting（场景）/ topic（话题）/ target（对象）/ goal（目标）。" +
              "给了之后，检索时若声明的维度与 query 都不匹配，会降权 30% 并标注「可能不适用」。" +
              "不传 = 无条件适用（旧行为）。" +
              "依据：arXiv 2612.10557 —— 一条偏好即使仍然有效，在 recipient/task/goal 变化时也需要不同处理。",
            properties: {
              setting: { type: "array", items: { type: "string" }, description: "场景，如 [\"部署\", \"本地开发\"]" },
              topic: { type: "array", items: { type: "string" }, description: "话题，如 [\"代码\", \"文档\"]" },
              target: { type: "array", items: { type: "string" }, description: "对象，如 [\"前端\", \"数据库\"]" },
              goal: { type: "array", items: { type: "string" }, description: "目标，如 [\"性能优化\", \"修 bug\"]" },
            },
          },
        },
        required: ["text"],
      },
      execute: async (args, exec) => {
        const text = String(args?.text ?? "").trim();
        if (text.length < 4) return fail("text 太短（至少 4 个字符）。要记的东西写清楚，不要只写一个词。");
        /*
         * 写侧强制隔离（2026-12-12 加，对应 mem0 的 VALIDATION_001）。
         *
         * 原来 normalizeScope 会把任何不认识的字符串静默转成 "custom:<原文>"，
         * 于是 scope 写错（"projcet:foo"、全角冒号、拼错的 project）也能存进去，
         * 只是进了另一个谁也搜不到的桶 —— 数据没丢，但等于丢了，而且不报错。
         * 现在格式不对直接拒绝，并告诉调用方正确写法。
         *
         * 允许四种：global / project:<名> / session:<id> / custom:<名>
         */
        const scopeRaw = String(args?.scope ?? "").trim();
        if (scopeRaw && !/^(global|project|session|custom)(:\s*.+|\s*$)/i.test(scopeRaw)) {
          return fail(
            "scope 格式不对：" + scopeRaw + "\n" +
            "要用 global / project:<名> / session:<id> / custom:<名> 之一。\n" +
            "（写错作用域不会报错但会进一个搜不到的桶，比直接报错更麻烦）",
          );
        }
        const trust = normalizeTrust(args?.trust ?? "stated");
        const evidence = (Array.isArray(args?.evidence) ? args.evidence : []).map((e) => oneLine(e, 300)).filter(Boolean);
        if (trust === "verified" && evidence.length === 0) {
          return fail(
            "trust=verified 但没有 evidence。两条路：\n" +
            "  · 补 evidence（用户原话 / 文件:行号 / 命令输出），或\n" +
            "  · 把 trust 降成 stated（用户明说）或 inferred（你的推断）—— 降级不丢人，冒充才丢人。"
          );
        }
        /*
         * 写前近重复检查（2026-12-12 加，对应 claude-mem 的 idfVeto）。
         *
         * 精确 hash 去重挡得住「一字不差」，挡不住「换了说法说同一件事」。
         * 而后者是记忆库膨胀的主因 —— 反复对话会把同一条记成七八份。
         *
         * 判重后不直接丢弃：
         *   · 新文本明显更详细（长度 >1.2 倍）→ 更新原条目
         *   · 否则跳过并告知原条目 id
         * 这样「用户补充了细节」不会被当成噪声丢掉。
         */
        if (args?.skipDedup !== true) {
          try {
            const idx = buildIdf(store);
            const near = findNearDuplicate(store, idx, text);
            if (near) {
              const oldText = String(near.memory.text ?? "");
              if (text.length > oldText.length * 1.2) {
                const next = store.update(near.memory.id, {
                  text, trust, evidence, tags: args?.tags,
                });
                recordAudit(dataDir, { action: "update", actor: "agent", target: near.memory.id, detail: { op: "near-dup-replace", why: near.why } });
                return ok("✓ 已合并到 " + near.memory.id + "（近重复：" + near.why + "；新文本更详细，已更新）\n" + memLine(next));
              }
              return ok("✓ 已存在类似记忆 " + near.memory.id + "（" + near.why + "），未重复写入\n" + memLine(near.memory) + "\n要强制新建：加 skipDedup=true");
            }
          } catch { /* 查重失败不阻断写入 */ }
        }
        /*
         * 写入前查矛盾（2026-12-13 加）。
         *
         * 依据《Temporal Validity in Retrieval Memory》(arXiv 2606.26511)：RAG 没有时间模型，
         * 事实变了之后旧的仍会被检索出来，agent 拿过期事实做决策。
         * 我们已有 supersedes（人手标）与 expiresAt（人手设），缺的是「没人发现这两条矛盾」。
         *
         * **只警告，不自动推翻** —— 自动 supersede 的代价太大（误判一次就把对的记忆废了）。
         * 局限：只对「共享英文标识符 + 数字不同」或「版本号不同」有效；
         * 纯中文主体抽不到实体（entity.js 自己写了「纯中文专名规则抓不到」）。
         */
        const conflicts = findConflicts(text, store.live().slice(-300), { limit: 3 });

        /*
         * 过期时间（2026-12-13 补）。
         *
         * 原来 expiresAt 只在 toolbox_update 里能设 —— 新建时不能设，得建完再 update，
         * 多一步就没人用：实测 36 条记忆里 0 条设过期时间。
         * ttlDays 是更好写的形式：「这条 3 天后过期」比算 ISO 时间戳容易。
         */
        let expiresAt = null;
        const ttl = Number(args?.ttlDays);
        if (Number.isFinite(ttl) && ttl > 0) {
          expiresAt = new Date(Date.now() + ttl * 86400000).toISOString();
        } else if (args?.expiresAt) {
          const raw = String(args.expiresAt);
          /* 必须是可解析的时间，否则 live() 里的日期比较会出错 */
          if (Number.isFinite(Date.parse(raw))) expiresAt = new Date(Date.parse(raw)).toISOString();
        }

        const { memory, created } = store.save({
          text,
          title: args?.title,
          appliesWhen: args?.appliesWhen ?? null,
          kind: normalizeKind(args?.kind ?? "fact"),
          trust,
          evidence,
          tags: args?.tags,
          scope: args?.scope,
          pinned: args?.pinned === true,
          expiresAt,
          // 传 undefined 时让 makeMemory 按 kind 推断（rule/decision → true）
          decisionCritical: args?.decisionCritical,
          layer: "L1",
          source: { kind: "tool", tool: "toolbox_remember", sessionId: sessionIdOf(exec) },
        });
        recordAudit(dataDir, {
          action: created ? "save" : "update", actor: "agent", target: memory.id,
          detail: { kind: memory.kind, trust: memory.trust, chars: memory.text.length },
          sessionId: sessionIdOf(exec),
        });
        return ok(
          (created ? "✓ 已记住" : "✓ 已合并到同一条（内容重复，tags 已合并、计数 +1）") +
          "\n" + memLine(memory) +
          (created ? "" : "\n  重复命中次数：" + (memory.duplicateHits ?? 0)) +
          (conflicts.length
            ? "\n\n⚠ 可能和这些旧记忆矛盾（只提醒，没有自动推翻）：\n" +
              conflicts.map((c) => "  · " + c.id + " — " + c.why).join("\n") +
              "\n  如果新的对，用 toolbox_update 给它传 supersedes 让旧的失效；如果旧的对，就别存这条。"
            : "")
        );
      },
    },
    {
      name: "toolbox_update",
      description: "修改一条已有记忆：改正文、改信任级别、打标签、置顶/取消置顶、设置过期时间。改正文会重算哈希。",
      parameters: {
        type: "object",
        properties: {
          id: str("记忆 id，形如 m-1a2b3c4d5e。"),
          text: str("新正文。留空表示不改。"),
          trust: str("新信任级别。", { enum: ["verified", "stated", "inferred", "stale"] }),
          kind: str("新类型。", { enum: ["fact", "preference", "rule", "procedure", "decision", "entity", "note", "scene", "profile"] }),
          tags: arr("新标签（整体替换）。"),
          pinned: bool("置顶或取消置顶。"),
          salience: num("重要度 0~1。", { minimum: 0, maximum: 1 }),
          expiresAt: str("过期时间 ISO 字符串；传空字符串表示永不过期。"),
        },
        required: ["id"],
      },
      execute: async (args) => {
        const id = String(args?.id ?? "").trim();
        const cur = store.get(id);
        if (!cur) return fail("找不到记忆 " + id + "。用 toolbox_scan_memories 列出现有 id。");
        const patch = {};
        if (args?.text !== undefined && String(args.text).trim()) patch.text = String(args.text);
        if (args?.trust) patch.trust = normalizeTrust(args.trust);
        if (args?.kind) patch.kind = normalizeKind(args.kind);
        if (Array.isArray(args?.tags)) patch.tags = args.tags;
        if (args?.pinned !== undefined) patch.pinned = args.pinned === true;
        if (args?.salience !== undefined) {
          patch.salience = Math.min(1, Math.max(0, Number(args.salience) || 0));
          patch.salienceSource = "manual";   // 人的意志优先，decay 不再覆盖
        }
        if (args?.expiresAt !== undefined) patch.expiresAt = args.expiresAt ? String(args.expiresAt) : null;
        if (Object.keys(patch).length === 0) return fail("没有任何要改的字段。");
        const next = store.update(id, patch);
        recordAudit(dataDir, { action: "update", actor: "agent", target: id, detail: { fields: Object.keys(patch) } });
        return ok("✓ 已更新\n" + memLine(next));
      },
    },
    {
      name: "toolbox_forget",
      description:
        "删除记忆。默认软删（审计里可追溯到删了什么），hard=true 会同时清掉它的所有关系边。" +
        "删之前先想一遍：这条是真的错，还是只是暂时不相关？暂时不相关请用 toolbox_update 打 stale 或降 salience。",
      parameters: {
        type: "object",
        properties: {
          id: str("要删的记忆 id。"),
          reason: str("为什么删。写清楚，会进审计 —— 三个星期后你会想知道当时怎么想的。"),
          hard: bool("硬删：同时清掉关系边。默认 false。"),
        },
        required: ["id", "reason"],
      },
      execute: async (args, exec) => {
        const id = String(args?.id ?? "").trim();
        const reason = String(args?.reason ?? "").trim();
        if (reason.length < 4) return fail("必须写 reason（至少 4 字）。删记忆是不可逆判断，留个理由。");
        const row = store.forget(id, { hard: args?.hard === true });
        if (!row) return fail("找不到记忆 " + id + "。");
        recordAudit(dataDir, { action: "forget", actor: "agent", target: id, detail: { reason, hard: row.hard }, sessionId: sessionIdOf(exec) });
        return ok("✓ 已删除 " + id + (row.hard ? "（硬删，关系边已清）" : "（软删，审计里可追溯）") + "\n  原内容：" + oneLine(row.text, 200));
      },
    },
    {
      name: "toolbox_link",
      description:
        "给两条记忆建关系。rel 含义：related（相关）/ supersedes（新的推翻旧的）/ depends（依赖）/ part-of（属于某个场景）/ contradicts（互相矛盾）。" +
        "contradicts 尤其有用：与其偷偷相信新的那条，不如把矛盾标出来，让下一轮看到两个版本。",
      parameters: {
        type: "object",
        properties: {
          from: str("起点记忆 id。"),
          to: str("终点记忆 id。"),
          rel: str("关系类型，默认 related。", { enum: ["related", "supersedes", "depends", "part-of", "contradicts"] }),
          weight: num("关系强度 0~1，默认 0.6。扩散检索按它加权。", { minimum: 0, maximum: 1 }),
        },
        required: ["from", "to"],
      },
      execute: async (args) => {
        const from = String(args?.from ?? "").trim();
        const to = String(args?.to ?? "").trim();
        if (!store.get(from)) return fail("找不到起点记忆 " + from + "。");
        if (!store.get(to)) return fail("找不到终点记忆 " + to + "。");
        if (from === to) return fail("不能自己连自己。");
        const edge = store.link(from, to, args?.rel ?? "related", args?.weight ?? 0.6);
        recordAudit(dataDir, { action: "link", actor: "agent", target: from + "→" + to, detail: { rel: edge.rel, weight: edge.weight } });
        /*
         * supersedes 必须真的改状态，不能只建一条边。
         *
         * 2026-12-12 审计发现的硬 bug：supersededBy 这个字段只在 live() 里被读
         * （core/memory.js:157 的 if (mem.supersededBy) continue），全仓**没有任何地方写它**。
         * 于是「新结论推翻旧结论」在本机等于没发生：旧记忆照样 live()、照样被召回，
         * 两段互相矛盾的文本永远并存。用户看到的不是「记忆更新了」，而是「两个版本都在」。
         *
         * 对照 Zep/Graphiti：它们的边自带 valid_at / invalid_at，失效是**状态**而不是关系；
         * 我们只有关系类型，所以这里必须补上状态写入这一步。
         */
        if (edge.rel === "supersedes") {
          const at = new Date().toISOString();
          store.update(to, { supersededBy: from, expiresAt: at });
          store.update(from, { supersedes: to });
          return ok(
            "✓ 已建边 " + from + " —supersedes→ " + to + "（权重 " + edge.weight + "）" +
            "\n· " + to + " 已标记为被取代（supersededBy=" + from + "，expiresAt=" + at + "），不再出现在 live() 与召回里",
          );
        }
        return ok("✓ 已建边 " + from + " —" + edge.rel + "→ " + to + "（权重 " + edge.weight + "）");
      },
    },
    {
      name: "toolbox_scan_memories",
      description: "按条件列记忆（不做相关性检索，适合「我到底记了些什么」这种盘点）。按更新时间倒序，每条截断显示。",
      parameters: {
        type: "object",
        properties: {
          kind: str("只看某个类型。"),
          scope: str("只看某个作用域。"),
          trust: str("只看某个信任级别。"),
          pinnedOnly: bool("只看置顶。"),
          tag: str("只看带某标签的。"),
          limit: num("返回条数，默认 20，最多 100。", { minimum: 1, maximum: 100 }),
          offset: num("跳过前 N 条，用于翻页。", { minimum: 0 }),
        },
        required: [],
      },
      execute: async (args) => {
        let rows = store.all();
        if (args?.kind) rows = rows.filter((m) => m.kind === args.kind);
        if (args?.scope) rows = rows.filter((m) => m.scope === args.scope);
        if (args?.trust) rows = rows.filter((m) => m.trust === args.trust);
        if (args?.pinnedOnly) rows = rows.filter((m) => m.pinned);
        if (args?.tag) rows = rows.filter((m) => (m.tags ?? []).includes(String(args.tag).toLowerCase()));
        rows = rows.slice().sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
        const total = rows.length;
        const limit = Math.min(100, Math.max(1, Math.trunc(Number(args?.limit) || 20)));
        const offset = Math.max(0, Math.trunc(Number(args?.offset) || 0));
        const page = rows.slice(offset, offset + limit);
        if (!page.length) return ok("没有符合条件的记忆（总数 " + total + "）。");
        return ok(
          "共 " + total + " 条，显示第 " + (offset + 1) + "~" + (offset + page.length) + " 条：\n\n" +
          page.map(memLine).join("\n\n") +
          (offset + page.length < total ? "\n\n…还有 " + (total - offset - page.length) + " 条，用 offset 翻页。" : "")
        );
      },
    },
    {
      name: "toolbox_profile",
      description: "查看用户画像（L3）：从偏好与规则类记忆提炼出的「这个人是谁、要什么、不要什么」。回答风格与默认行为前值得看一眼。",
      parameters: { type: "object", properties: {}, required: [] },
      execute: async () => {
        const profile = readProfile(dataDir);
        if (!profile.ready) {
          return ok(
            "画像尚未就绪（阈值 " + (profile.minItems ?? 3) + " 条偏好/规则）。\n现有：偏好 " +
            (profile.counts?.preference ?? 0) + " / 规则 " + (profile.counts?.rule ?? 0) + " / 实体 " + (profile.counts?.entity ?? 0) +
            "。\n用 toolbox_remember 记录用户的明确偏好，或让对话自然积累后跑 toolbox_distill。"
          );
        }
        const block = (label, rows) => (rows.length ? label + "：\n" + rows.map((r) => "· " + (TRUST_MARK[r.trust] ?? "?") + " " + r.text).join("\n") : "");
        return ok(
          [block("规则（硬约束，优先遵守）", profile.rules), block("偏好", profile.preferences), block("身份/实体", profile.entities), "生成时间：" + profile.at]
            .filter(Boolean).join("\n\n")
        );
      },
    }
  ];
  return withOwner(defs, "memory");
}

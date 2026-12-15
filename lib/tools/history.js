/**
 * 历史工具（3 个）：会话轮次索引、会话交接、记忆组追踪。
 *
 * 这三个都读磁盘上的会话日志，不碰实时上下文 —— 所以它们能在上下文快满时救场。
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
import { composeInjection, compressionPlan, planFold } from "../core/policy.js";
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
export function createHistoryTools(deps) {
  const { store, dataDir, getConfig, getContextCache, requestFold } = deps;

  const defs = [
    {
      name: "toolbox_history",
      description:
        "查本会话的历史（读到的是磁盘上的完整会话日志，不是上下文里的窗口）。" +
        "什么时候用：需要回忆「前面某一轮到底说了什么」时；或者上下文快满、你想确认更早的内容还在不在。" +
        "返回粒度：index=每轮一行索引（约 30 token/轮）；turn=某一轮的全文；search=在索引里按关键词找。" +
        "为什么需要它：DSH 的 agent/pre-step 只把「本步新增」的消息交给插件，看不到历史；" +
        "但完整对话写在 ~/.dsh/sessions 下，可以按需读 —— 这就是「从整理好的空间调用」而不是塞进上下文。",
      parameters: {
        type: "object",
        properties: {
          action: str("index（默认）/ tree / segment / turn / search", { enum: ["index", "tree", "segment", "turn", "search"] }),
          turn: num("action=turn 时必填，轮次号（索引行里 T 后面的数字）。"),
          query: str("action=search 时填关键词，会在每轮的提问与回答预览里找。"),
          limit: num("返回条数，默认 40。", { minimum: 1, maximum: 200 }),
        },
      },
      execute: async (args, exec) => {
        try {
          // 注意：箭头函数没有 arguments，必须用第二个形参 exec
          const sessionFile = findSessionFile({ cwd: process.cwd(), sessionId: sessionIdOf(exec) });
          if (!sessionFile) return fail("找不到当前工作区的会话日志（~/.dsh/sessions 下没有对应目录）。");
          const idx = buildTurnIndex(sessionFile);
          if (idx.error) return fail("会话日志解析失败：" + idx.error);

          const action = String(args?.action ?? "index").toLowerCase();
          /*
           * tree：阶段树。轮次多时用它替代扁平索引 ——
           * 实测 84 轮：扁平索引 2086 token，8 段阶段树约 1000 token。
           * 代价是丢掉逐轮细节，但保留了「前期/中期/后期各在做什么」。
           */
          if (action === "tree") {
            const phases = buildPhaseTree(idx.allTurns);
            const lines = renderPhaseTree(phases);
            if (!lines.length) return ok("没有可用的阶段（会话轮次太少）。");
            return ok(
              "【阶段树】" + idx.allTurns.length + " 轮 → " + phases.length + " 段 · 约 " +
              estimateTokens(lines.join("\n")) + " token\n" +
              lines.join("\n") +
              "\n\n（要某段的逐轮细节：action=index；要某一轮全文：action=turn turn=<T序号>）",
            );
          }
          /*
           * segment：连贯段检索（2026-12-13，来自 D-ACR 论文）。
           *
           * 《D-ACR: Dialogue-Aware Context Retrieval》(arXiv 2612.01976, EACL 2027 Findings)：
           *   对话历史是连贯序列，一句话的意思依赖周围上下文；
           *   而现有方法都离线切分，无法适应当前 query。
           *   它在查询时用 Kadane 最大子数组找相关段，
           *   在 4 个 benchmark × 4 个 LLM 上命中与召回都最高，且检索轮数更少。
           *
           * 我们的 turn 是按单轮取，回答「那段关于 X 的讨论」时模型可能拿到断章。
           * segment 返回一段连续区间，这是差别。
           */
          if (action === "segment") {
            const q = String(args?.query ?? "").trim();
            if (!q) return fail("action=segment 要给 query（要找回哪段讨论）。");
            const seg = segmentSearch(idx.allTurns, q, {
              penalty: Number(args?.penalty ?? 0.25),
              maxLen: Number(args?.maxLen ?? 20),
              expand: args?.expand === true,
            });
            if (!seg) return ok("没有找到与「" + q + "」连贯相关的段落（试过 " + idx.allTurns.length + " 轮）。");
            const segLines = [];
            for (const turn of seg.turns) {
              segLines.push("T" + turn.turn + " 用户：" + oneLine(String(turn.fullUser ?? turn.userPreview ?? ""), 150));
              const a = oneLine(String(turn.fullAssistant ?? ""), 150);
              if (a) segLines.push("     助手：" + a);
            }
            const head = "【连贯段 T" + seg.from + "-T" + seg.to + "】" + seg.turns.length + " 轮 · 相关度 " + seg.score +
              "（Kadane 最大子数组，penalty=" + Number(args?.penalty ?? 0.25) + "）";
            const tail = "（要某一轮全文：action=turn turn=<T序号>；要整段原文：直接读会话文件）";
            return ok(head + String.fromCharCode(10) + segLines.join(String.fromCharCode(10)) + String.fromCharCode(10, 10) + tail);
          }

          if (action === "turn") {
            const n = Math.trunc(Number(args?.turn) || 0);
            const t = idx.allTurns.find((x) => x.turn === n);
            if (!t) return fail("没有第 " + n + " 轮。用 action=index 看有哪些（现有 " + idx.allTurns.length + " 轮）。");
            const lines = [];
            lines.push("【第 " + n + " 轮全文】" + (t.time ? new Date(t.time).toISOString().slice(0, 16).replace("T", " ") : ""));
            if (t.fullUser) lines.push("\n— 用户 —\n" + clip(t.fullUser, 6000));
            if (t.fullAssistant) lines.push("\n— 助手 —\n" + clip(t.fullAssistant, 6000));
            if (t.tools.length) lines.push("\n— 工具 —\n" + t.tools.map((x) => x.name + "(" + x.argsPreview.slice(0, 60) + ")").join("\n"));
            return ok(lines.join("\n"));
          }

          if (action === "search") {
            const q = String(args?.query ?? "").trim().toLowerCase();
            if (!q) return fail("action=search 要给 query。");
            const terms = q.split(/\s+/).filter(Boolean);
            const hits = idx.allTurns.filter((t) => {
              const hay = (t.userPreview + " " + t.assistantPreview + " " + t.tools.map((x) => x.name).join(" ")).toLowerCase();
              return terms.some((w) => hay.includes(w));
            });
            if (!hits.length) return ok("没找到匹配的轮次（共 " + idx.allTurns.length + " 轮）。");
            return ok("【命中 " + hits.length + " 轮】\n" + renderTurnIndexLines(hits).join("\n") + "\n\n要全文：toolbox_history action=turn turn=<T序号>");
          }

          const limit = Math.min(200, Math.max(1, Math.trunc(Number(args?.limit) || 40)));
          const lines = renderTurnIndexLines(idx.allTurns.slice(-limit));
          return ok(
            "【本会话历史索引】" + idx.allTurns.length + " 轮 · 磁盘全文 " + (idx.chars / 1024 / 1024).toFixed(1) + " MB · 这里只给索引（约 " + estimateTokens(lines.join("\n")) + " token）\n" +
            lines.join("\n") +
            "\n\n要某一轮全文：toolbox_history action=turn turn=<T序号>；按关键词找：action=search query=<词>",
          );
        } catch (error) {
          return fail("读会话历史失败：" + String(error?.message ?? error));
        }
      },
    },
    {
      name: "toolbox_handoff",
      description:
        "会话交接：把某个老会话的摘要取出来，或列出所有可用交接。" +
        "用途：老会话因为上下文撞坏（prompt_too_long）没法继续时，在新会话里继承它 —— " +
        "摘要只有几百 token，但带着它几十轮的决策与结论。" +
        "摘要已存在全局记忆库里（tags 含 handoff），所以 toolbox_recall 也能搜到。",
      parameters: {
        type: "object",
        properties: {
          action: str("list（默认）/ get", { enum: ["list", "get"] }),
          session: str("action=get 时填会话 id 的前缀（如 session-51afb18a）。"),
        },
      },
      execute: async (args) => {
        try {
          const all = store.live().filter((m) => (m.tags ?? []).some((t) => String(t).toLowerCase() === "handoff"));
          const action = String(args?.action ?? "list").toLowerCase();
          if (action === "list") {
            if (!all.length) {
              return ok("还没有任何交接。生成方式：node bin/handoff.mjs --all（在插件目录下跑）。");
            }
            const lines = ["【会话交接 " + all.length + " 份】（用 toolbox_handoff action=get session=<id前缀> 取全文）"];
            for (const m of all) {
              const tag = (m.tags ?? []).find((t) => String(t).toLowerCase().startsWith("handoff:")) ?? "";
              const sid = String(tag).split(":")[1] ?? "?";
              const pin = m.pinned ? "[置顶] " : "";
              lines.push("  " + pin + sid + "  " + String(m.title ?? "").slice(0, 40));
            }
            return ok(lines.join("\n"));
          }
          const want = String(args?.session ?? "").trim();
          if (!want) return fail("action=get 要给 session（可以只给前缀）。");
          const hit = all.find((m) => (m.tags ?? []).some((t) => String(t).toLowerCase().includes(want.toLowerCase())));
          if (!hit) return fail("没有匹配「" + want + "」的交接。用 action=list 看有哪些。");
          return ok("【已继承】下面这个老会话的全部上下文:\n\n" + String(hit.text ?? "") + "\n\n（细节原文: toolbox_history 需要那个会话，或直接读 ~/.dsh/sessions 下对应的 session.v4.jsonl.zstd）");
        } catch (error) {
          return fail("读交接失败：" + String(error?.message ?? error));
        }
      },
    },
    {
      name: "toolbox_trace",
      description:
        "从一条记忆出发，沿关系边追踪整组，评估整组的可信度。" +
        "为什么需要它：投毒往往横跨一组条目（副本、碎片、派生条目共同支撑一次攻击），" +
        "所以逐条判断会漏掉伪装或冗余的投毒 —— 要从一个起点追整组。" +
        "依据 arXiv 2612.13381 (MemSurgeon)：它靠组追踪把攻击成功率降到 0%，良性条目只删 0.3%。" +
        "判据只用已有字段：inferred 且无证据=高险(3)，stale=中险(2)，stated 无证据=常态(1)，verified 有证据=0。" +
        "边界：关系边稀疏时它退化成单条检查，那时结论只是「这一条可不可疑」。",
      parameters: {
        type: "object",
        properties: {
          id: str("起始记忆 id（形如 m-1a2b3c4d5e）。从哪条开始追。"),
          hops: num("扩散几跳，默认 2，上限 4。再远就不算「一组」了。"),
        },
        required: ["id"],
      },
      execute: async (args) => {
        const id = String(args?.id ?? "").trim();
        if (!id) return fail("缺 id：要给出起始记忆 id。");
        const r = traceGroup(store, id, { hops: Number(args?.hops) || 2 });
        if (!r.ok) return fail(r.error);

        const head =
          "起始 " + r.start + " · 组内 " + r.size + " 条 · 最深 " + r.maxDepth + " 跳" +
          " · 可疑 " + r.riskyCount + " 条（占比 " + r.groupRisk + "）";

        const lines = r.rows.map((row) => {
          const indent = "  ".repeat(row.depth);
          const trust = String(row.trust ?? "?").padEnd(9);
          const riskMark = row.risk >= 3 ? "▲高" : row.risk === 2 ? "◐中" : row.risk === 0 ? "●安全" : "○低";
          return indent + riskMark + " " + row.id + " · " + trust + " · ev=" + row.evidenceCount + " · " + row.text;
        }).join("\n");

        return ok(
          head + "\n" + r.verdict + "\n\n" + lines +
          (r.size === 1 ? "\n\n（没有关系边：这条记忆是孤立的，组追踪退化成单条检查）" : "")
        );
      },
    }
  ];
  return withOwner(defs, "memory");
}

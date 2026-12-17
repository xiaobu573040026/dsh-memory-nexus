/**
 * 收件箱与图工具（4 个）：候选管理、分层蒸馏、记忆图、使用反馈。
 *
 * 自动入库的脏数据比没有记忆更糟 —— 所以候选默认只列不写，accept 才真入库。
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
export function createInboxTools(deps) {
  const { store, dataDir, getConfig, getContextCache, requestFold } = deps;

  const defs = [
    {
      name: "toolbox_feedback",
      description:
        "给一条记忆记使用反馈：这次它帮上忙了吗？" +
        "为什么需要它：DejaVuBench (arXiv 2612.10884) 指出记忆驱动的自我改进「not guaranteed」，" +
        "收益取决于 verifier 反馈的细节与频率 —— 没有反馈，「记忆让人变好」就永远无法证伪。" +
        "机制：有用的升 salience、没用的降（retrieve 里 salience 权重 0.12），所以反馈通过排序间接生效，" +
        "不引入第二个隐式加分项。一次反馈不会翻盘，惩罚比奖励稍大（负面证据更可靠）。",
      parameters: {
        type: "object",
        properties: {
          id: str("记忆 id，形如 m-1a2b3c4d5e。"),
          useful: bool("true=这次帮上忙了；false=没帮上（或误导了）。"),
          why: str("可选：为什么算有用/没用。会存进 feedbackLog 最近 5 条，用于回溯判断变化。"),
        },
        required: ["id", "useful"],
      },
      execute: async (args, exec) => {
        const id = String(args?.id ?? "").trim();
        if (!id) return fail("缺 id。");
        if (typeof args?.useful !== "boolean") return fail("useful 必须是 true 或 false（不许省略）。");

        const cur = store.get(id);
        if (!cur) return fail("没有这条记忆：" + id);

        const useful = args.useful === true;
        const why = String(args?.why ?? "").trim().slice(0, 200);
        const prevSalience = Number.isFinite(Number(cur.salience)) ? Number(cur.salience) : 0.5;

        /*
         * salience 调整幅度：
         *   有用 +0.06，没用 -0.10（下限 0.05，上限 1）
         * 惩罚比奖励大 1.67 倍 —— 负面证据比正面证据可靠（一次误导的代价高于一次顺手）。
         * 幅度小是刻意的：单次反馈不该翻盘，要多次才能改变排序。
         */
        const delta = useful ? 0.06 : -0.10;
        const nextSalience = Number(Math.max(0.05, Math.min(1, prevSalience + delta)).toFixed(3));

        const log = Array.isArray(cur.feedbackLog) ? cur.feedbackLog.slice(-4) : [];
        log.push({ at: nowIso(), useful, why, salienceBefore: prevSalience, salienceAfter: nextSalience });

        const next = store.update(id, {
          usefulCount: (Number(cur.usefulCount) || 0) + (useful ? 1 : 0),
          unusefulCount: (Number(cur.unusefulCount) || 0) + (useful ? 0 : 1),
          lastFeedbackAt: nowIso(),
          feedbackLog: log,
          salience: nextSalience, salienceSource: "feedback",
        });

        try {
          recordAudit(dataDir, {
            action: "feedback", actor: "model", target: id,
            detail: { useful, why, salienceBefore: prevSalience, salienceAfter: nextSalience },
          });
        } catch { /* 审计失败不影响反馈 */ }

        const u = Number(next?.usefulCount) || 0;
        const n = Number(next?.unusefulCount) || 0;
        return ok(
          (useful ? "✓ 记为有用" : "✓ 记为没用") + "：" + id +
          "\n累计：有用 " + u + " · 没用 " + n +
          "\nsalience：" + prevSalience + " → " + nextSalience + (Math.abs(delta) < 0.001 ? "" : "（" + (delta > 0 ? "+" : "") + delta + "）") +
          (why ? "\n理由：" + why : "") +
          "\n（反馈通过 salience 影响检索排序，权重 0.12；单次不改判，多次才见效）"
        );
      },
    },
    {
      name: "toolbox_inbox",
      description:
        "收件箱：从对话里自动认出来的「值得记的句子」候选。默认只是候选，不入库 —— " +
        "action=list 查看，action=accept 把某条确认入库（可改 kind/trust），action=dismiss 丢弃。" +
        "为什么要有这一步：自动入库的脏数据比没有记忆更糟。",
      parameters: {
        type: "object",
        properties: {
          action: str("list（默认）/ accept / dismiss", { enum: ["list", "accept", "dismiss"] }),
          id: str("accept / dismiss 时必填，收件箱条目 id，形如 i-1a2b3c4d。"),
          kind: str("accept 时可覆盖类型。"),
          trust: str("accept 时可覆盖信任级别。"),
          limit: num("list 返回条数，默认 20。", { minimum: 1, maximum: 100 }),
        },
        required: [],
      },
      execute: async (args, exec) => {
        const action = args?.action ?? "list";
        const file = path.join(dataDir, "inbox.jsonl");
        if (action === "list") {
          const { rows, total, skipped } = readInbox(dataDir, { limit: Math.min(100, Math.trunc(Number(args?.limit) || 20)) });
          if (!rows.length) return ok("收件箱空（累计 0 条" + (skipped ? "，坏行 " + skipped : "") + "）。");
          return ok(
            "收件箱 " + total + " 条：\n" +
            rows.map((r) => "[" + r.id + "] " + (r.label ?? r.kind) + " · " + String(r.at ?? "").slice(0, 16) + "\n  " + oneLine(r.text, 260)).join("\n\n")
          );
        }
        if (action === "accept" || action === "dismiss") {
          const id = String(args?.id ?? "").trim();
          if (!id) return fail("要给 id。用 action=list 看有哪些。");
          const { rows } = readJsonl(file);
          const row = rows.find((r) => r.id === id && !r.dismissed);
          if (!row) return fail("收件箱里没有 " + id + "（可能已处理）。");
          if (action === "dismiss") {
            dismissInbox(file, row);
            recordAudit(dataDir, { action: "clean", actor: "agent", target: id, detail: { inbox: "dismiss" } });
            return ok("✓ 已丢弃 " + id + "（原始事件仍在 events 里，不丢历史）");
          }
          const { memory, created } = store.save({
            text: row.text,
            kind: normalizeKind(args?.kind ?? row.kind ?? "fact"),
            trust: normalizeTrust(args?.trust ?? "stated"),
            scope: row.scope ?? "global",
            layer: "L1",
            source: { kind: "inbox", inboxId: id, sessionId: row.sessionId ?? sessionIdOf(exec) },
          });
          dismissInbox(file, row, { acceptedAs: memory.id });
          recordAudit(dataDir, { action: "save", actor: "agent", target: memory.id, detail: { from: "inbox:" + id } });
          return ok((created ? "✓ 已入库" : "✓ 已合并到已有记忆") + "\n" + memLine(memory));
        }
        return fail("未知 action：" + action);
      },
    },
    {
      name: "toolbox_distill",
      description:
        "手动触发分层蒸馏：L2 场景整合（同一主题词的记忆 ≥ 阈值 → 合成场景卡）/ L3 画像提炼（偏好与规则累积 → profile.json）。" +
        "什么都没发生的话说明阈值没到 —— 返回里会写清还差多少。",
      parameters: {
        type: "object",
        properties: {
          level: str("L2 / L3 / all（默认 all）", { enum: ["L2", "L3", "all"] }),
        },
        required: [],
      },
      execute: async (args) => {
        const config = getConfig();
        const level = args?.level ?? "all";
        const lines = [];
        const minHits = config?.distill?.sceneMinHits ?? 3;
        const minItems = config?.distill?.profileMinItems ?? 3;
        if (level === "L2" || level === "all") {
          const created = buildScenes(store, { minHits });
          const after = store.all().filter((m) => m.layer === "L2").length;
          const refused = created.refused ?? [];
          lines.push(
            "L2 场景：" + (created.length
              ? "新建 " + created.length + " 张（" + created.join(", ") + "），现有 " + after + " 张"
              : "无新增；现有 " + after + " 张（同一标签出现次数需 ≥ " + minHits + "）") +
            (refused.length ? " · 质量门禁跳过 " + refused.length + " 个标签：" + refused.map((r) => r.tag + "（" + r.reason + "）").join("；") : "")
          );
        }
        if (level === "L3" || level === "all") {
          const profile = buildProfile(store, { minItems });
          lines.push(
            "L3 画像：" + (profile.ready
              ? "已就绪 —— 偏好 " + profile.counts.preference + " 条 / 规则 " + profile.counts.rule + " 条 / 实体 " + profile.counts.entity + " 条"
              : "未就绪 —— 偏好+规则只有 " + (profile.counts.preference + profile.counts.rule) + " 条，阈值 " + minItems)
          );
        }
        recordAudit(dataDir, { action: "distill", actor: "agent", target: level, detail: { lines } });
        return ok(lines.join("\n"));
      },
    },
    {
      name: "toolbox_graph",
      description:
        "记忆图：action=neighbors 看某条记忆连着谁（及关系类型）；action=spread 从一条出发 N 跳扩散看联想链；" +
        "action=export 看整张图概况（节点+边）。联动检索用的是同一套扩散权重。",
      parameters: {
        type: "object",
        properties: {
          action: str("neighbors / spread / export（默认 neighbors）", { enum: ["neighbors", "spread", "export"] }),
          id: str("neighbors / spread 时的起点记忆 id。"),
          hops: num("spread 的跳数，默认 2，最多 4。", { minimum: 1, maximum: 4 }),
          limit: num("export 的节点上限，默认 60，最多 240。", { minimum: 1, maximum: 240 }),
        },
        required: [],
      },
      execute: async (args) => {
        const action = args?.action ?? "neighbors";
        if (action === "export") {
          const graph = exportGraph(store, { limit: Math.min(240, Math.trunc(Number(args?.limit) || 60)) });
          const head =
            "图：节点 " + graph.stats.nodes + " / 边 " + graph.stats.edges + " / 孤立 " + graph.stats.isolated +
            (graph.stats.truncated ? "（已截断，总记忆 " + graph.stats.total + "）" : "");
          return ok(
            head + "\n\n节点（按连接数）：\n" +
            graph.nodes.slice(0, 30).map((n) => "· " + n.id + " " + n.degree + " 连接 · " + n.kind + " · " + n.label).join("\n") +
            "\n\n完整交互图请看DSH 插件工具箱控制台的「图谱」页。"
          );
        }
        const id = String(args?.id ?? "").trim();
        if (!id) return fail("要给 id（用 toolbox_recall 或 toolbox_scan_memories 拿到）。");
        if (!store.get(id)) return fail("找不到记忆 " + id + "。");
        if (action === "neighbors") {
          const list = neighbors(store, id);
          if (!list.length) return ok(id + " 没有任何关系边（孤立记忆）。可以用 toolbox_link 把它接上。");
          return ok(
            id + " 的邻居 " + list.length + " 条：\n" +
            list.map((nb) => {
              const m = store.get(nb.id);
              return "· " + nb.id + " " + (nb.dir === "outgoing" ? "→" : "←") + nb.rel + "（权重 " + nb.weight + "）" +
                (m ? " " + oneLine(m.title || m.text, 80) : "（已删除）");
            }).join("\n")
          );
        }
        const hops = Math.min(4, Math.max(1, Math.trunc(Number(args?.hops) || 2)));
        const map = spread(store, [id], { hops });
        const rows = [...map.entries()].filter(([k]) => k !== id).sort((a, b) => b[1].score - a[1].score);
        if (!rows.length) return ok("从 " + id + " 出发 " + hops + " 跳内没有扩散到别的记忆。");
        return ok(
          "从 " + id + " 出发 " + hops + " 跳扩散 " + rows.length + " 条：\n" +
          rows.slice(0, 20).map(([k, v]) => {
            const m = store.get(k);
            return "· " + k + " 分 " + v.score.toFixed(3) + " · " + v.depth + " 跳 · 路径 " + v.via.join("→") +
              (m ? "\n    " + oneLine(m.text, 100) : "");
          }).join("\n")
        );
      },
    }
  ];
  return withOwner(defs, "memory", { toolbox_graph: "graph" });
}

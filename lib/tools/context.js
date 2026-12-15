/**
 * 上下文工具（4 个）：水位观测、遗忘候选、注入预览、工具输出折叠。
 *
 * 共同点：都回答「我的上下文现在怎么样」。fold 是唯一有副作用的（登记折叠请求）。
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
export function createContextTools(deps) {
  const { store, dataDir, getConfig, getContextCache, requestFold } = deps;

  const defs = [
    {
      name: "toolbox_context",
      description:
        "看当前会话的上下文占用（逐条消息的 token 估算、按角色分段、水位级别），并给出压缩建议（按收益与风险排序）。" +
        "上下文接近上限、或回答前想确认「我这一步会收到多少东西」时用它。" +
        "注意：token 是估算值；未配置窗口大小时不显示百分比。",
      parameters: {
        type: "object",
        properties: {
          detail: str("summary（默认，只看数字与前三建议）/ full（逐条消息列表）/ plan（完整压缩计划）", { enum: ["summary", "full", "plan"] }),
        },
        required: [],
      },
      execute: async (args) => {
        const cache = getContextCache();
        if (!cache?.summary?.available) {
          return ok(
            "还没有观测到上下文数据。\n" +
            "DSH 插件工具箱在每次 agent/pre-step 时读「这一步将要发送的消息数组」，第一条消息发出后这里才有数字。"
          );
        }
        const config = getConfig();
        const budget = budgetOf(cache.summary, config);
        const detail = args?.detail ?? "summary";
        const head =
          "观测时间：" + cache.summary.at + "\n" +
          "总量：" + budget.used + " token（估算） · " + cache.summary.totals.count + " 条消息" +
          (budget.windowTokens
            ? " · 窗口 " + budget.windowTokens + " · 占用 " + (budget.ratio * 100).toFixed(1) + "% · 级别 " + budget.level
            : " · 未配置窗口，故不给百分比") +
          "\n分段：" + cache.summary.segments.map((s) => s.label + " " + s.tokens).join(" / ");
        if (detail === "summary") {
          const plan = compressionPlan({ summary: cache.summary, budget });
          return ok(
            head + "\n\n可省的（前 3 条，共约 " + plan.saving + " token）：\n" +
            (plan.plan.slice(0, 3).map((p) => "· [" + p.risk + "] 第 " + (p.index + 1) + " 条 " + p.action + "（" + p.tokens + " token）：" + p.preview).join("\n") ||
              "· 没有值得动的条目")
          );
        }
        if (detail === "full") {
          return ok(
            head + "\n\n逐条：" +
            cache.summary.messages.map((m) =>
              "\n" + String(m.index + 1).padStart(3) + " " + m.roleZh.padEnd(4) + " " + String(m.tokens).padStart(6) + "t  " + m.preview
            ).join("")
          );
        }
        const plan = compressionPlan({ summary: cache.summary, budget });
        return ok(
          head + "\n\n压缩计划（收益 " + plan.saving + " token）：\n" +
          plan.plan.map((p) => "· [" + p.risk + "] #" + (p.index + 1) + " " + p.tokens + "t " + p.action + "\n    " + p.preview).join("\n") +
          "\n\n" + plan.note
        );
      },
    },
    {
      name: "toolbox_decay",
      description:
        "列出「该忘的忘了没」的候选：长期未被召回、低 salience、无证据、非置顶的记忆。" +
        "为什么需要它：只会积累不会清理的库，会让检索变慢、注入被稀释。" +
        "依据 ACL 2026《From Recall to Forgetting》—— 长期记忆的评测不只问「能不能找回」，还要问「该忘的有没有忘」。" +
        "**只列候选，不删任何东西**：一条「从没被召回」的记忆，可能只是还没遇到需要它的场景。" +
        "判据保守：默认要求创建满 7 天、useCount=0、salience<=0.5，且跳过有证据的和置顶的。" +
        "实测本机 34 条记忆 minAgeDays=7 时 0 候选（28 条太新）—— 这是正常的，不是功能没生效。",
      parameters: {
        type: "object",
        properties: {
          minAgeDays: num("候选至少创建多少天，默认 7。调小会看到更多（更激进的）候选。"),
          maxSalience: num("候选的 salience 上限，默认 0.5。低于它才算「没被提权过」。"),
          includeEvidence: bool("是否把「有证据」的也纳入候选，默认 false（证据是硬凭据，不该因没用过就忘）。"),
          limit: num("最多返回几条，默认 20。"),
          action: { type: "string", enum: ["list", "soften"], description: "list（默认）只列；soften 把候选的 salience 降到 0.25（不删除，需 confirm=true）。" },
          confirm: bool("soften 时必须为 true —— 这是写操作。"),
        },
        required: [],
      },
      execute: async (args) => {
        const r = findDecayCandidates(store, {
          minAgeDays: Number(args?.minAgeDays) || 7,
          maxSalience: Number(args?.maxSalience) || 0.5,
          skipWithEvidence: args?.includeEvidence !== true,
          limit: Number(args?.limit) || 20,
        });

        const head = "库内 " + r.total + " 条 · 遗忘候选 " + r.candidateCount + " 条\n" + r.suggestion;
        const stats =
          "\n跳过：太新 " + r.stats.skippedYoung + " · 有证据 " + r.stats.skippedEvidence + " · 置顶 " + r.stats.skippedPinned;

        if (!r.candidateCount) return ok(head + stats);

        if (String(args?.action ?? "list") === "soften") {
          if (args?.confirm !== true) return ok(head + stats + "\n\n（soften 是写操作，需 confirm=true）");
          const at = nowIso();
          let changed = 0;
          for (const c of r.candidates) {
            const cur = store.get(c.id);
            if (!cur) continue;
            if (cur.salienceSource === "manual") continue;   // 人手动设过的不动
            const next = Math.min(Number(cur.salience ?? 0.5), 0.25);
            store.update(c.id, { salience: next, salienceSource: "decay" });
            changed += 1;
          }
          try {
            recordAudit(dataDir, { action: "decay-soften", actor: "model", at, target: "memories", detail: { count: changed, floor: 0.25 } });
          } catch { /* 审计失败不影响结果 */ }
          return ok(head + stats + "\n\n已降权 " + changed + " 条（salience → 0.25，未删除）。" +
            "它们仍可被检索到，只是排序靠后；想恢复就 toolbox_update 把 salience 调回 0.5。");
        }

        const rows = r.candidates.map((c) =>
          "  · " + c.id + " · " + c.kind + " · " + c.trust + "\n    " + c.reason + "\n    " + c.text
        ).join("\n");

        return ok(
          head + stats + "\n\n候选：\n" + rows +
          "\n\n（要删用 toolbox_forget，必须给 reason；想保留就什么都不做）"
        );
      },
    },
    {
      name: "toolbox_injection_preview",
      description:
        "预览「如果现在这一步要注入记忆，会给模型看什么」（含预算裁剪结果）。用户问「你到底往我上下文里塞了什么」时用它 —— 这一条能省掉大量互相猜疑。",
      parameters: {
        type: "object",
        properties: { query: str("用哪句话当检索探针。留空=用最近一条记忆。") },
        required: [],
      },
      execute: async (args) => {
        const config = getConfig();
        const query = String(args?.query ?? "").trim() || (store.all().slice(-1)[0]?.text ?? "");
        if (!query) return ok("库里还没有记忆，注入结果为空。");
        const rr = recall(store, query, { limit: config?.inject?.maxItems ?? 6, config });
        const pack = composeInjection({ recallResult: rr, store, profile: readProfile(dataDir), config });
        if (!pack.text) return ok("当前配置下注入为空（inject.enabled=false 或 maxItems=0）。");
        const sig = pack.signal ?? null;
        const grade = sig ? signalGrade(sig.density) : null;
        const sigLine = sig
          ? "\n【信噪比】density=" + sig.density + " 等级 " + grade.grade + "（" + grade.note + "）" +
            "\n  去重率 " + sig.uniqRatio + " · 具体性 " + sig.concreteRatio +
            (sig.highIdfRatio === null ? "" : " · 罕见词 " + sig.highIdfRatio)
          : "";
        const filtLine = (pack.filteredCount ?? 0) > 0
          ? "\n【过滤】按相对分数剔掉 " + pack.filteredCount + " 条低相关（低于 top1 的 40%）"
          : "";
        return ok(
          "注入预览（探针：" + oneLine(query, 60) + "）\n" +
          "字符 " + pack.chars + " · token 估算 " + pack.tokens + " · 条目 " + pack.items.length + " · 裁剪 " + pack.dropped + "\n\n" +
          pack.text + sigLine + filtLine
        );
      },
    },
    {
      name: "toolbox_fold",
      description:
        "折叠上下文里最大的旧工具输出：把 role=tool 的消息内容换成一句摘要，原文写进 events.jsonl 可回溯。" +
        "默认只给候选，confirm:true 才登记；登记后在你下一次发消息（pre-step）时生效 —— 工具跑在两步之间，改不了已经发出的那一步。",
      parameters: {
        type: "object",
        properties: {
          max: { type: "number", description: "折几条，默认 1，最多 5" },
          minTokens: { type: "number", description: "只折超过这个 token 的条目，默认 400" },
          confirm: { type: "boolean", description: "true 才登记折叠；默认 false 只给候选" },
        },
      },
      execute: async (args) => {
        const cache = getContextCache();
        if (!cache || !cache.summary) return fail("还没观测到上下文：本回合尚未走过 pre-step，先发一句话再试。");
        const max = Math.max(1, Math.min(5, Math.trunc(Number(args?.max) || 1)));
        const minTokens = Math.max(100, Math.trunc(Number(args?.minTokens) || 400));
        const picks = planFold(cache.summary, { max: max, minTokens: minTokens });
        if (!picks.length) return "没有符合条件的工具输出（阈值 " + minTokens + " token，最多 " + max + " 条）。";
        const lines = picks.map((p) => "  #" + p.index + "  " + p.tokens + "t / 可省 " + p.saving + "t  " + String(p.preview || "").slice(0, 70));
        const total = picks.reduce((s, p) => s + p.saving, 0);
        if (args?.confirm !== true) {
          return "折叠候选（未执行）：\n" + lines.join("\n") + "\n合计可省约 " + total + " token。加 confirm:true 我在你下一步发消息时执行。";
        }
        if (typeof requestFold !== "function") return fail("宿主没有接上折叠入口（requestFold 缺失），无法登记。");
        requestFold({ max: max, minTokens: minTokens, at: nowIso() });
        recordAudit(dataDir, { action: "fold-request", actor: "agent", target: "context", detail: { count: picks.length, saving: total } });
        return "✓ 已登记折叠 " + picks.length + " 条，预计省 " + total + " token。\n" + lines.join("\n") + "\n生效时机：你下一次发消息（pre-step）时；原文已存档可查。";
      },
    }
  ];
  return withOwner(defs, "contextObserve", { toolbox_decay: "memory", toolbox_injection_preview: "inject" });
}

/**
 * 元工具（3 个）：作用域权限、写操作审计、导出。
 *
 * 这三个回答「我记的东西归谁管、谁改过、怎么带走」。
 *
 * 2026-12-14 从 lib/tools.js 拆出（模块化）。工具描述是给模型读的文档，改动时注意：
 * 每条 description 都要回答「什么时候该调我、调了会怎样、什么情况别调」。
 */
import path from "node:path";
import fs from "node:fs";
import { recordAudit, readAudit, verifyAuditChain } from "../core/audit.js";
import { budgetOf } from "../core/context.js";
import { buildVectorScores } from "../core/embed.js";
import { buildIdf, findNearDuplicate } from "../core/dedup.js";
import { buildTurnIndex, findSessionFile, renderTurnIndexLines } from "../core/session-log.js";
import { buildPhaseTree, renderPhaseTree } from "../core/tree.js";
import { segmentSearch } from "../core/segment.js";
import { buildProfile, buildScenes, readInbox, readProfile } from "../core/distill.js";
import { exportGraph, neighbors, spread } from "../core/graph.js";
import { normalizeKind, normalizeTrust, scopeLabel } from "../core/memory.js";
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
export function createMetaTools(deps) {
  const { store, dataDir, getConfig, getContextCache, requestFold } = deps;

  const defs = [
    {
      name: "toolbox_scope",
      description:
        "作用域与权限：查看各作用域的读写规则（action=list）、查某个作用域当前权限（action=check）、写规则模板（action=init）。" +
        "restriction 三档：absolute（只能读写当前作用域）/ normal（可读全局+当前项目）/ unrestricted（全库，慎用）。",
      parameters: {
        type: "object",
        properties: {
          action: str("list / check / init（默认 list）", { enum: ["list", "check", "init"] }),
          scope: str("check 时的作用域名。"),
          mode: str("check 时的动作：read / write。", { enum: ["read", "write"] }),
        },
        required: [],
      },
      execute: async (args) => {
        const config = getConfig();
        const action = args?.action ?? "list";
        if (action === "init") {
          store.writeScopesTemplate();
          return ok("✓ 已写入作用域规则模板（dataDir/scopes.json）。改完规则后重启或等下一次 reload 生效。");
        }
        if (action === "check") {
          const scope = String(args?.scope ?? "global");
          const mode = args?.mode === "write" ? "write" : "read";
          const access = store.accessOf(scope, mode);
          /*
           * 【2026-12-13 修】accessOf 返回的是 { visible, writable, restriction, bound, access }，
           * 而这里原来读 access.allowed / access.reason —— 字段名不匹配，
           * 于是 `access.allowed` 恒为 undefined（falsy）→ 永远显示「拒绝」，
           * `access.reason` 恒为 undefined → 显示「原因：undefined」。
           * 实测症状：查 global 的读权限也返回「拒绝」，而 global 明明是默认可读的。
           */
          const allowed = mode === "write" ? access.writable === true : access.visible === true;
          const why = allowed
            ? "该作用域在当前限制档下可" + (mode === "write" ? "写" : "读") +
              "（bound=" + String(access.bound) + " · access=" + String(access.access ?? "-") + "）"
            : "未绑定到当前限制档允许的范围（bound=" + String(access.bound) +
              " · 允许的域：" + String((store.scopesFile?.defaults?.bind ?? ["global", "project"]).join("/")) + "）";
          return ok(
            "作用域 " + scopeLabel(scope) + " · " + mode + " → " + (allowed ? "允许" : "拒绝") +
            "\n原因：" + why +
            "\n全局限制档：" + (access.restriction ?? config?.scopes?.restriction ?? "normal")
          );
        }
        const byScope = {};
        for (const m of store.all()) byScope[m.scope] = (byScope[m.scope] ?? 0) + 1;
        return ok(
          "全局限制档：" + (config?.scopes?.restriction ?? "normal") +
          "（absolute=只当前作用域 / normal=全局+当前项目 / unrestricted=全库）\n\n" +
          "各作用域记忆数：\n" +
          Object.entries(byScope).sort((a, b) => b[1] - a[1]).map(([s, n]) => "· " + scopeLabel(s) + " — " + n + " 条").join("\n") +
          "\n\n用 action=check 查具体权限。"
        );
      },
    },
    {
      name: "toolbox_audit",
      description: "查写操作审计（谁在什么时候改了什么、删了什么、为什么删）。排查「这条记忆怎么变了」时用。",
      parameters: {
        type: "object",
        properties: {
          action: str("只看某种动作：save / update / forget / link / distill / clean / config。"),
          limit: num("返回条数，默认 20，最多 100。", { minimum: 1, maximum: 100 }),
          verify: { type: "boolean", description: "true 时只校验审计链完整性（seq/prev/hash 是否连续、有无删行或篡改），返回 ok/条数/断裂位置；不列记录。" },
        },
        required: [],
      },
      execute: async (args) => {
        /* v1.33.0：verify 模式让审计链校验可被用户/模型实际触发。 */
        if (args?.verify === true) {
          const v = verifyAuditChain(dataDir);
          return ok(v.ok
            ? "审计链完整：" + v.count + " 条，seq/prev/hash 全部连续可验证。"
            : "审计链不完整（" + v.reason + "）：共 " + v.count + " 条，断裂于 seq " + v.brokenAt + "。");
        }
        const { rows, total } = readAudit(dataDir, {
          limit: Math.min(100, Math.trunc(Number(args?.limit) || 20)),
          action: args?.action || null,
        });
        if (!rows.length) return ok("没有匹配的审计记录（共 " + total + " 条）。");
        return ok(
          "审计 " + total + " 条，显示最近 " + rows.length + " 条：\n" +
          rows.map((r) =>
            "· " + String(r.at ?? "").slice(0, 19) + " " + r.actor + " " + r.action + (r.target ? " → " + r.target : "") +
            (r.ok ? "" : "（失败：" + (r.error ?? "") + "）") +
            (r.detail ? "\n    " + oneLine(JSON.stringify(r.detail), 160) : "")
          ).join("\n")
        );
      },
    },
    {
      name: "toolbox_export",
      description:
        "导出记忆：format=json（结构化，可再导入）/ markdown（人读，适合塞进 AGENTS.md 或项目笔记）/ pack（紧凑注入包，直接能贴进对话）。" +
        "写到 dataDir/exports/ 下并返回路径，不把整库倒进上下文。",
      parameters: {
        type: "object",
        properties: {
          format: str("json / markdown / pack（默认 markdown）", { enum: ["json", "markdown", "pack"] }),
          scope: str("只导某个作用域。"),
          limit: num("最多导出多少条，默认 500。", { minimum: 1, maximum: 10000 }),
        },
        required: [],
      },
      execute: async (args) => {
        const fmt = args?.format ?? "markdown";
        let rows = store.all();
        if (args?.scope) rows = rows.filter((m) => m.scope === args.scope);
        rows = rows.slice(0, Math.max(1, Math.trunc(Number(args?.limit) || 500)));
        if (!rows.length) return fail("没有可导出的记忆。");
        const dir = path.join(dataDir, "exports");
        fs.mkdirSync(dir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        let body = "";
        let ext = "md";
        if (fmt === "json") {
          ext = "json";
          body = JSON.stringify({ at: new Date().toISOString(), count: rows.length, memories: rows, edges: store.edgeList }, null, 2);
        } else if (fmt === "pack") {
          ext = "txt";
          body = rows.map((m) => "[" + m.id + "] " + (TRUST_MARK[m.trust] ?? "?") + "(" + m.kind + ") " + oneLine(m.text, 240)).join("\n");
        } else {
          const byKind = {};
          for (const m of rows) {
            byKind[m.kind] ??= [];
            byKind[m.kind].push(m);
          }
          body = "# DSH 插件工具箱记忆导出 " + new Date().toISOString().slice(0, 10) + "\n\n共 " + rows.length + " 条\n\n" +
            Object.entries(byKind).map(([kind, list]) =>
              "## " + kind + "（" + list.length + "）\n\n" + list.map((m) =>
                "- " + (m.pinned ? "[置顶] " : "") + (TRUST_MARK[m.trust] ?? "?") + " " + oneLine(m.text, 240) +
                "\n  - id: " + m.id + " · 作用域: " + scopeLabel(m.scope) + " · 更新: " + String(m.updatedAt ?? "").slice(0, 10) +
                ((m.evidence ?? []).length ? "\n  - 证据: " + (m.evidence ?? []).map((e) => oneLine(e, 100)).join("；") : "")
              ).join("\n")
            ).join("\n\n");
        }
        const file = path.join(dir, "memory-" + stamp + "." + ext);
        fs.writeFileSync(file, body, "utf8");
        recordAudit(dataDir, { action: "export", actor: "agent", target: file, detail: { format: fmt, count: rows.length } });
        return ok(
          "✓ 已导出 " + rows.length + " 条 → " + file + "\n大小 " + body.length + " 字符" +
          (fmt === "pack" ? "\n\n（pack 前 800 字符）\n" + clip(body, 800) : "")
        );
      },
    }
  ];
  return withOwner(defs, "memory");
}

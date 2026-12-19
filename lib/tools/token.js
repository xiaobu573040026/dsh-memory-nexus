/**
 * 省 Token 工具（1 个）：省 token 报告 / 按 archiveId 回读折叠原文。
 *
 * 为什么是「一个工具两个动作」而不是两个工具：
 *   工具面每加一个名字，模型的选择成本与注册面都涨；这两个动作共享同一批数据
 *   （events.jsonl 的 fold-archive 行 + audit.jsonl 的折叠节省），模型看到 report 时
 *   自然会知道可以 archive 回读 —— 两个名字只会让它在名字之间猜。
 *
 * owner = tokenSaver：关掉本子插件 → 工具注销（index.js 的 applyToolRegistrationSection 负责）。
 */
import { readAudit } from "../core/audit.js";
import { buildTokenReport, readFoldArchive } from "../core/token-saver.js";
import { nowIso } from "../core/text.js";
import { str, num, ok, fail, withOwner } from "./_shared.js";

/**
 * @param {object} deps { store, dataDir, getConfig, getContextCache }
 * @returns {Array<object>} 工具定义数组（1 个）
 */
export function createTokenTools(deps) {
  const { store, dataDir, getConfig, getContextCache } = deps;
  const defs = [
    {
      name: "toolbox_token_report",
      description:
        "省 token 报告与折叠原文回读。" +
        "action=report（默认）：按子插件分账（折叠/清理/归档各省了多少 token）+ 各子插件的省 token 建议（只读建议，不改它们的配置与行为）。" +
        "action=archive：按 archiveId 回读折叠前的原文（折叠是可逆的，原文在 events.jsonl 里）。" +
        "想知道「上下文为什么这么大、还能怎么省」或「折叠丢了什么」时用它。",
      parameters: {
        type: "object",
        properties: {
          action: str("report（默认）| archive（按 archiveId 回读原文）", { enum: ["report", "archive"] }),
          archiveId: str("折叠标记里的 archiveId（形如 [[NXFOLD:<id>]] 里的 id）"),
          maxChars: num("archive 回读时最多返回多少字符（默认 4000，上限 20000）"),
        },
        required: [],
      },
      execute: async (args) => {
        const action = args?.action === "archive" ? "archive" : "report";
        if (action === "archive") {
          const id = String(args?.archiveId ?? "").trim();
          if (!id) return fail("缺少 archiveId：折叠摘要里会写「存档 id：xxxx」，把它填进来。");
          const hit = readFoldArchive(dataDir, id);
          if (!hit.ok) return fail(hit.error || "查不到这个 archiveId");
          const cap = Math.max(200, Math.min(20000, Math.trunc(Number(args?.maxChars) || 4000)));
          const text = String(hit.text || "");
          const body = text.length > cap ? text.slice(0, cap) + "\n…（原文 " + text.length + " 字符，已截断到 " + cap + "）" : text;
          return ok("archiveId=" + id + "（" + (hit.chars || text.length) + " 字符，写于 " + (hit.at || "?") + "）\n" + body);
        }
        const cfg = getConfig();
        let auditRows = [];
        try { auditRows = readAudit(dataDir, { limit: 500 }).rows; } catch { /* 审计读不到就只给建议 */ }
        const rep = buildTokenReport({ config: cfg, auditRows, contextCache: getContextCache(), memoryCount: store.all().length, at: nowIso() });
        const t = rep.totals;
        const lines = [
          "省 token 报告（" + rep.at + "）",
          "累计节省：" + t.saving + " token（折叠 " + t.foldSaving + " · 清理注入 " + t.cleanupSaving + " · 归档 " + t.archiveSaving + "）",
          "上下文水位：" + (t.windowTokens ? (t.contextTokens + " / " + t.windowTokens + "（" + t.level + "）") : "未观测到窗口"),
          "真实 usage：" + (rep.usage ? (rep.usage.totalTokens + " token（输入 " + rep.usage.inputTokens + " · 输出 " + rep.usage.outputTokens + (rep.usage.cacheHitRatio != null ? " · 缓存命中 " + Math.round(rep.usage.cacheHitRatio * 100) + "%" : "") + "）") : "未观测到（发一条消息后会话日志才有 usage 记录）"),
          "",
          "按子插件分账：",
        ];
        for (const row of rep.byOwner) lines.push("  · " + row.name + "（" + row.owner + "）：" + row.rows + " 次 · 省 " + row.saving + "t —— " + row.note);
        { const rc2 = rep.requestCompress || {}; if (rc2.events) lines.push("  · 请求层压缩（" + rc2.events + " 次）：省 " + rc2.savedChars + " 字符 ≈ " + rc2.savedTokens + "t · 省率 " + rc2.savedPct + "% · 过期 instructions " + (rc2.staleCount || 0) + " 条（" + (rc2.staleChars || 0) + " 字符）" + (rc2.perRequest && rc2.perRequest.n ? " · 每请求实际压缩 " + rc2.perRequest.savedPct + "%（" + rc2.perRequest.n + " 条）" : "")); }
        lines.push("");
        if (rep.suggestions.length) {
          lines.push("建议（只读，不改任何子插件配置）：");
          for (const s of rep.suggestions) lines.push("  · [" + s.risk + "风险] " + s.title + " —— " + s.detail + "（预估省 " + s.estSaving + "t）");
        } else lines.push("建议：当前配置没有明显可省项。");
        lines.push("", "想回读折叠原文：action=archive, archiveId=<id>。");
        return ok(lines.join("\n"));
      },
    },
  ];
  return withOwner(defs, "tokenSaver");
}

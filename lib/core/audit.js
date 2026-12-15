/**
 * 审计：所有写操作留一条记录。
 *
 * 为什么一个记忆插件要审计：记忆的写和删都是**不可逆的判断**（删掉的是用户说过的话）。
 * 出了「模型把推断当事实写进去」「手误删了一条走了三个月」这类事，没有账本就只能靠回忆。
 * 账本本身不参与任何决策 —— 它只负责在事后能回答问题。
 */
import path from "node:path";
import { appendJsonl, readJsonl } from "./store.js";
import { nowIso, oneLine } from "./text.js";

export const ACTIONS = {
  save: "save", update: "update", forget: "forget", link: "link", unlink: "unlink",
  import: "import", export: "export", scope: "scope", prune: "prune", inject: "inject",
  distill: "distill", config: "config", clean: "clean",
};

/*
 * 审计开关（2026-12-15 接上 config.audit）。
 * 之前 recordAudit 从不看 config.audit —— 设置页关掉审计，audit.jsonl 照写。
 * 默认 true；由 index.js 在 refreshCaps 里同步。
 */
let auditEnabled = true;
export function setAuditEnabled(v) { auditEnabled = v !== false; }
export function isAuditEnabled() { return auditEnabled; }

export function recordAudit(dataDir, row = {}) {
  if (!auditEnabled) return false;
  try {
    appendJsonl(path.join(dataDir, "audit.jsonl"), {
      at: nowIso(),
      action: String(row.action ?? "unknown"),
      actor: String(row.actor ?? "agent"),
      target: row.target ? oneLine(row.target, 200) : null,
      detail: row.detail ?? null,
      sessionId: row.sessionId ?? null,
      ok: row.ok !== false,
      error: row.error ? oneLine(row.error, 300) : null,
    });
    return true;
  } catch {
    return false;
  }
}

export function readAudit(dataDir, { limit = 100, action = null } = {}) {
  const { rows, skipped } = readJsonl(path.join(dataDir, "audit.jsonl"), { maxLines: Math.max(limit * 3, 300) });
  let out = rows;
  if (action) out = out.filter((r) => r.action === action);
  return { rows: out.slice(-limit).reverse(), skipped, total: rows.length };
}

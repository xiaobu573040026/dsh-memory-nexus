/**
 * 审计：所有写操作留一条记录。
 *
 * 为什么一个记忆插件要审计：记忆的写和删都是**不可逆的判断**（删掉的是用户说过的话）。
 * 出了「模型把推断当事实写进去」「手误删了一条走了三个月」这类事，没有账本就只能靠回忆。
 * 账本本身不参与任何决策 —— 它只负责在事后能回答问题。
 */
import path from "node:path";
import { createHash } from "node:crypto";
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


/** 审计链哈希：覆盖除 hash 外的全部字段 + 前序 hash。纯函数。 */
function rowHash(row, prev) {
  const core = { ...row };
  delete core.hash;
  return createHash("sha256").update(JSON.stringify(core) + "|" + String(prev || "")).digest("hex").slice(0, 32);
}
export function recordAudit(dataDir, row = {}) {
  if (!auditEnabled) return false;
  try {
    const file = path.join(dataDir, "audit.jsonl");
    /* 熵链：从上一条的 hash 续；旧行无 hash 视为 legacy（prev=空）。 */
    let seq = 1;
    let prev = "";
    try {
      const last = readJsonl(file, { maxLines: 1 }); // 只读最后一行取 prev，避免每次写读全文件
      const rows = last.rows || [];
      if (rows.length) {
        const t = rows[rows.length - 1];
        seq = (Number(t.seq) || 0) + 1;
        prev = typeof t.hash === "string" ? t.hash : "";
      }
    } catch { /* 首次写入 */ }
    const entry = {
      seq: seq,
      prev: prev,
      at: nowIso(),
      action: String(row.action ?? "unknown"),
      actor: String(row.actor ?? "agent"),
      target: row.target ? oneLine(row.target, 200) : null,
      detail: row.detail ?? null,
      sessionId: row.sessionId ?? null,
      ok: row.ok !== false,
      error: row.error ? oneLine(row.error, 300) : null,
    };
    entry.hash = rowHash(entry, prev);
    appendJsonl(file, entry);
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

/**
 * 校验审计链完整性（只读）：seq 连续、prev 衔接、hash 重算一致。
 * 旧行无 hash（legacy）跳过其 hash 校验但仍参与 seq 连续性。
 * @returns {{ok:boolean, count:number, brokenAt:number|null, reason:string}}
 */
export function verifyAuditChain(dataDir) {
  const file = path.join(dataDir, "audit.jsonl");
  const { rows } = readJsonl(file);
  let prev = "";
  let expectSeq = 1;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const seq = Number(r.seq);
    if (Number.isFinite(seq) && seq !== expectSeq) return { ok: false, count: rows.length, brokenAt: seq, reason: "seq-not-contiguous" };
    if (Number.isFinite(seq)) expectSeq = seq + 1;
    if (typeof r.hash === "string") {
      if (String(r.prev || "") !== prev) return { ok: false, count: rows.length, brokenAt: seq || i + 1, reason: "prev-mismatch" };
      if (rowHash(r, prev) !== r.hash) return { ok: false, count: rows.length, brokenAt: seq || i + 1, reason: "hash-mismatch" };
      prev = r.hash;
    }
  }
  return { ok: true, count: rows.length, brokenAt: null, reason: "" };
}

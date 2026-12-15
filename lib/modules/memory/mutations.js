/**
 * 面板写入入口（2026-12-14 从 lib/index.js 抽出）。
 *
 * 三个函数都是「HTTP 路由调用的动作」，不是工具定义：
 *   exportGraphSafe  记忆图导出（包一层 try，导出失败不炸路由）
 *   mutate           记忆的增删改（面板入口，与工具入口行为必须一致）
 *   inboxAct         收件箱候选的 accept / dismiss
 *
 * 为什么要单独成文件：mutate 里的「面板写入也走冲突检测」是一条容易在重构中丢失的纪律 ——
 * 之前只有 toolbox_remember（工具路径）会提示矛盾，面板直接存不会。放在这里更显眼。
 */
import path from "node:path";
import fs from "node:fs";
import { recordAudit } from "../../core/audit.js";
import { findConflicts } from "../../core/conflict.js";
import { exportGraph } from "../../core/graph.js";
import { readJsonl } from "../../core/store.js";
import { nowIso } from "../../core/text.js";

/**
 * @param {object} d
 * @param {object} d.store
 * @param {string} d.dataDir
 * @param {function} d.maintain   index.js 的维护函数（mutate 改完记忆后调用）
 */
export function createMutations(d) {
  const { store, dataDir, maintain } = d;

  function exportGraphSafe(limit) {
    try {
      return { ok: true, ...exportGraph(store, { limit }) };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }

  function mutate(body) {
    const action = String(body?.action ?? "");
    const id = String(body?.id ?? "");
    try {
      if (action === "save") {
        /*
         * 面板写入也走冲突检测（2026-12-13 补）。
         *
         * 之前只有 toolbox_remember（工具路径）会提示矛盾，面板上直接存记忆不会 ——
         * 同一件事两条入口行为不一致，用户从面板存了矛盾记忆也不会被提醒。
         * 这里复用同一个 findConflicts，返回里多一个 conflicts 字段（只提示，不阻断）。
         */
        const uiConflicts = findConflicts(String(body?.text ?? ""), store.live().slice(-300), { limit: 3 });
        const { memory, created } = store.save({
          text: body?.text, title: body?.title, kind: body?.kind, trust: body?.trust,
          scope: body?.scope, tags: body?.tags, pinned: body?.pinned === true,
          evidence: body?.evidence, layer: "L1", source: { kind: "ui" },
        });
        recordAudit(dataDir, { action: created ? "save" : "update", actor: "ui", target: memory.id, detail: { via: "panel" } });
        return { ok: true, created, memory, conflicts: uiConflicts };
      }
      if (action === "update") {
        const next = store.update(id, body?.patch ?? {});
        if (!next) return { ok: false, error: "找不到 " + id };
        recordAudit(dataDir, { action: "update", actor: "ui", target: id, detail: { fields: Object.keys(body?.patch ?? {}) } });
        return { ok: true, memory: next };
      }
      if (action === "forget") {
        const row = store.forget(id, { hard: body?.hard === true });
        if (!row) return { ok: false, error: "找不到 " + id };
        recordAudit(dataDir, { action: "forget", actor: "ui", target: id, detail: { reason: String(body?.reason ?? "（未填）"), hard: row.hard } });
        return { ok: true, deleted: id, hard: row.hard };
      }
      if (action === "link") {
        const from = String(body?.from ?? "");
        const to = String(body?.to ?? "");
        if (!store.get(from) || !store.get(to)) return { ok: false, error: "端点不存在" };
        const edge = store.link(from, to, body?.rel ?? "related", Number(body?.weight) || 0.6);
        recordAudit(dataDir, { action: "link", actor: "ui", target: from + "→" + to, detail: { rel: edge.rel } });
        return { ok: true, edge };
      }
      if (action === "unlink") {
        const okDel = store.unlink(String(body?.edgeId ?? ""));
        return { ok: okDel, deleted: String(body?.edgeId ?? "") };
      }
      if (action === "reload") {
        store.reload();
        maintain(true);
        return { ok: true, memories: store.live().length };
      }
      return { ok: false, error: "未知 action：" + action };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }

  function inboxAct(body) {
    const action = String(body?.action ?? "");
    const id = String(body?.id ?? "");
    const file = path.join(dataDir, "inbox.jsonl");
    try {
      const { rows } = readJsonl(file);
      const row = rows.find((r) => r.id === id && !r.dismissed);
      if (!row) return { ok: false, error: "收件箱里没有 " + id };
      if (action === "dismiss") {
        fs.appendFileSync(file, JSON.stringify({ ...row, dismissed: true, dismissedAt: nowIso() }) + "\n", "utf8");
        recordAudit(dataDir, { action: "clean", actor: "ui", target: id, detail: { inbox: "dismiss" } });
        return { ok: true, dismissed: id };
      }
      if (action === "accept") {
        /* 收件箱确认同样走冲突检测（2026-12-13 补）—— 候选可能和库里已有记忆矛盾。 */
        const inboxConflicts = findConflicts(String(row.text ?? ""), store.live().slice(-300), { limit: 3 });
        const { memory, created } = store.save({
          text: row.text, kind: body?.kind ?? row.kind, trust: body?.trust ?? "stated",
          scope: row.scope ?? "global", layer: "L1",
          source: { kind: "inbox", inboxId: id },
        });
        fs.appendFileSync(file, JSON.stringify({ ...row, dismissed: true, acceptedAs: memory.id, dismissedAt: nowIso() }) + "\n", "utf8");
        recordAudit(dataDir, { action: "save", actor: "ui", target: memory.id, detail: { from: "inbox:" + id } });
        return { ok: true, created, memory };
      }
      return { ok: false, error: "未知 action：" + action };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }

  return { exportGraphSafe, mutate, inboxAct };
}

/**
 * 检查点：把「进行中的工作状态」从 dsh-autonomy 同步成一条跨平台可读的记忆。
 *
 * 为什么要有这个文件（这是「上下文无限」的真正落点）：
 *
 * 实测事实：82 个会话日志共 150 MB，最大单会话 35 MB（zstd 压缩后）。
 * 而模型窗口只有 100000 token（≈300 KB 文本）。这两件事不可能靠「把窗口撑大」调和 ——
 * 会话可以无限长，请求永远只能带一个固定窗口。
 *
 * 所以「上下文无限」只有一种工程解：**把工作状态与窗口解耦**。
 * 窗口爆掉、换会话、换宿主（Cursor / Claude Code / 别的 agent）之后，
 * 第一轮就该能从磁盘读到「上次做到哪、下一步是什么」，而不是靠模型记住。
 * 这也是 Letta/MemGPT 分页、claude-mem 压缩存档的同一个思路。
 *
 * 本机其实已经有 80% 的零件：dsh-autonomy 维护着 objectives.jsonl（跨会话目标 +
 * nextStep + progress），但那份状态只有 autonomy 自己看得见 —— 别的平台读不到。
 * 这个文件补的就是最后一段：把 active goal 同步成记忆库里一条 pinned note，
 * 于是 DSH 内 toolbox_recall、MCP 客户端 memory_recall、CLI 三边都能读到同一份进度。
 *
 * 设计约束：
 *  - **单向、只读 autonomy**：不改它的状态文件，读不到就跳过（绝不因此让 turn 失败）。
 *  - **幂等**：同一个 goal 只维护一条记忆（用 tag checkpoint:<id> 认领），
 *    nextStep 变了就更新那一条，不是每次追加一条 —— 否则「检查点」自己会变成噪声源。
 *  - **不引入新工具**：工具 schema 本身就在吃上下文，多一个工具就多一份开销。
 *    这件事必须自动发生，不能指望模型记得调。
 */
import fs from "node:fs";
import path from "node:path";

/** 全局库根。与 config.resolveDataDir 的兜底保持同一套规则，避免两处算出不同路径。 */
export function omnimemRoot() {
  const root = String(process.env.DSH_OMNIMEM_ROOT ?? "").trim();
  if (root) return path.resolve(root);
  const home = String(process.env.USERPROFILE || process.env.HOME || "").trim();
  return home ? path.join(home, ".dsh", "omnimem") : "";
}

/** 追加式 JSONL：同一个 id 的后写行覆盖先写行。 */
function readLatestJsonl(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const latest = new Map();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // 坏行跳过：一行写坏不该让整个检查点失效
    }
    if (!row || typeof row.id !== "string") continue;
    latest.set(row.id, row);
  }
  return [...latest.values()];
}

/** 读 autonomy 里还在进行的目标，最近更新的排前面。 */
export function readActiveGoals(root, { limit = 3 } = {}) {
  if (!root) return [];
  const rows = readLatestJsonl(path.join(root, "autonomy", "objectives.jsonl"));
  return rows
    .filter((g) => String(g.status ?? "") === "active")
    .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
    .slice(0, Math.max(1, limit));
}

export function checkpointTag(goalId) {
  return "checkpoint:" + String(goalId);
}

/**
 * 空白归一化后的比较键。
 *
 * 为什么需要它：MemoryStore.save/makeMemory 会用 normText 把正文压成单行
 * （记忆正文里不留换行 —— 否则注入上下文时会撑出几十行空行）。
 * 于是「刚生成的 body（多行）」与「库里的 text（单行）」永远不相等，
 * 幂等判断失效，每次同步都写一条新版本，检查点自己变成噪声源。
 * 实测：不修这条，第二次 sync 的 written 仍是 1。
 */
function flatKey(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

/** 把 goal 压成一段可注入的正文。带「下一步」——那才是续跑时真正要用的字段。 */
function renderCheckpoint(goal) {
  const lines = [];
  lines.push("【检查点 " + goal.id + "】" + String(goal.title ?? "").trim());
  const next = String(goal.nextStep ?? "").trim();
  if (next) lines.push("下一步：" + next);
  const acc = String(goal.acceptance ?? "").trim();
  if (acc) lines.push("验收：" + acc);
  const progress = Array.isArray(goal.progress) ? goal.progress : [];
  const last = progress[progress.length - 1];
  if (last && last.note) {
    // 只留最后一条进展的摘要：progress 可能有几十条，全带上就是拿检查点当上下文炸弹。
    lines.push("最近进展：" + String(last.note).replace(/\s+/g, " ").slice(0, 600));
  }
  if (goal.updatedAt) lines.push("更新于：" + goal.updatedAt);
  return lines.join("\n");
}

/**
 * 同步一次。返回实际新增/更新了几条。
 *
 * 调用点：toolbox 的 pre-step（每 turn 最多一次，见 index.js）。
 * 失败必须静默 —— 检查点是为了抗故障，它自己不能成为故障源。
 */
export function syncCheckpoints(store, { root = omnimemRoot(), limit = 3 } = {}) {
  const goals = readActiveGoals(root, { limit });
  if (!goals.length) return { goals: 0, written: 0 };

  let written = 0;
  for (const goal of goals) {
    try {
      const tag = checkpointTag(goal.id);
      const body = renderCheckpoint(goal);
      const live = store.live();
      // 必须用大小写不敏感匹配：makeMemory 会把 tags 统一 toLowerCase()，
      // 而这里的 tag 带着 goal id 的原始大小写（checkpoint:O-012）。
      // 用 includes(tag) 直比的结果是「永远找不到已存在的那条」→ 每次同步都新增一条，
      // 检查点从「一条稳定快照」退化成「每轮追加一条噪声」。
      const tagLc = tag.toLowerCase();
      const existing = live.find(
        (m) => Array.isArray(m.tags) && m.tags.some((t) => String(t).toLowerCase() === tagLc),
      );
      if (existing) {
        if (flatKey(existing.text) === flatKey(body)) continue; // 没变化就不写
        store.update(existing.id, { text: body, pinned: true, trust: "stated" });
        written += 1;
      } else {
        store.save({
          text: body,
          title: "检查点 " + goal.id + " · " + String(goal.title ?? "").slice(0, 40),
          kind: "note",
          trust: "stated",
          scope: "global",
          layer: "L2",
          tags: [tag, "checkpoint"],
          pinned: true,
          source: { kind: "autonomy-sync", goalId: goal.id },
        });
        written += 1;
      }
    } catch {
      /* 单条失败不影响其它目标 */
    }
  }
  return { goals: goals.length, written };
}

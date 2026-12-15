/**
 * 注入预算仲裁（Injection Budget Arbitration）—— 纯函数分配器。
 *
 * 为什么需要它（2026-12-15，v3.85「注入预算仲裁」）：
 *   现阶段 7 个注入源（memory:rules / zh:static / armor:policy / memory:recall /
 *   zh:preStep / armor:prefill / context:critical）各自决定自己写多少字，
 *   只有 memory:recall 一条在 policy.js 里自带裁剪（maxChars 800~4000）。
 *   也就是：**每个源都只看自己，没人看全局**。谁先注册谁占得多，某一档变长时
 *   其它源既不会被通知，也没有让位的余地。
 *
 * 外部先例（AGENTS.md 第二原则：外部先例优先，不闭门造车）：
 *   ① GreedyDual-Size（Cao & Irani, 1997，缓存置换）—— 按「价值 / 体积」比排序，
 *      而不是只看价值或只看体积。对应本函数「同档内小条目优先」：体积小的先放行，
 *      单位预算换到的条数最多，也就最不容易把整档挤成 1 条巨无霸。
 *   ② Kubernetes QoS 三档（Guaranteed / Burstable / BestEffort）—— 资源不足时按档位
 *      决定先保谁，而不是按申请先后。对应 pinned / normal / optional。
 *   ③ DRF（Ghodsi et al., 2011）与 Google SRE 的 graceful degradation —— 分配规则必须
 *      显式、可复算、可解释。对应本函数的两个硬性质：纯函数（同输入同输出）、
 *      每条决策都在 report 里给出可读理由。
 *
 * 设计取舍：**只算账，不写文案**。
 *   分配器只回答「这一轮谁进、各占多少字、为什么」，不拼注入文本、不读配置、
 *   不碰磁盘、不依赖 lib/ 里任何别的模块。这样它能被单测穷举，也能整体被
 *   别的策略替换而不牵动注入代码。
 *
 * fail-open（宁可超一点预算，也不静默吞内容）：
 *   字段缺失 / 类型不对 / totalChars 不可用 → 本轮不做任何裁剪，全部放行，
 *   并置 degraded=true 让上层看得见。理由：裁剪的前提是「我知道每条多大」；
 *   体积不可信时裁剪等于随机丢信息，而静默丢信息比超预算危险得多 ——
 *   这是 policy.js 里「至少保留一条、不许削成零」同一原则的上一级推广。
 */

/** 三个优先级档位，按「先保谁」排序。新增档位只改这里 + 调用方的映射。 */
export const PRIORITY_ORDER = ["pinned", "normal", "optional"];

/** 档位的中文简称，只为 report 可读。 */
const TIER_LABEL = { pinned: "必保", normal: "常规", optional: "可选" };

/** 只认真正的有限数字。字符串 "1200" 视为类型错误（不猜、不隐式转换）。 */
function finite(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 截断到 n 字符，用于把异常消息塞进一行报告。 */
function clip(s, n) {
  const t = String(s === undefined || s === null ? "" : s);
  return t.length <= n ? t : t.slice(0, n - 1) + "…";
}

/** 对外暴露的条目形状（内部字段 tier / index 不外泄）。 */
function publicItem(it) {
  return {
    id: it.id,
    owner: it.owner,
    kind: it.kind,
    chars: it.chars,
    priority: it.priority,
    over: it.over === true,
  };
}

function tierLabel(p) {
  return (TIER_LABEL[p] || p) + "档";
}

/** 放行行：说清「凭什么轮到它」与「池内还剩多少」。 */
function grantLine(it, why, used, budget) {
  return "✓ 放行 " + it.id + "（" + it.owner + " · " + tierLabel(it.priority) + "，本条 "
    + it.chars + " 字）—— " + why + "；池内已用 " + used + " / " + budget + " 字";
}

/** 裁掉行：说清「谁把它挤掉的」。 */
function denyLine(it, why) {
  return "✗ 裁掉 " + it.id + "（" + it.owner + " · " + tierLabel(it.priority) + "，本条 "
    + it.chars + " 字）—— " + why;
}

/**
 * 算「被谁挤掉的」：列出已放行条目里体积最大的 3 条。
 * 只按体积列，不按档位列 —— 因为「占了多少字」是用户唯一能核对的数。
 */
function squeezedBy(it, granted, used, budget) {
  const remain = Math.max(0, budget - used);
  const rivals = granted.slice().sort((a, b) => b.chars - a.chars).slice(0, 3);
  if (!rivals.length) {
    return {
      reason: "整池 " + budget + " 字小于本条 " + it.chars + " 字",
      ids: [],
      detail: "池内没有条目被放行，但单条就超池，无法放入",
    };
  }
  const sum = rivals.reduce((s, g) => s + g.chars, 0);
  return {
    reason: "余 " + remain + " 字放不下本条 " + it.chars + " 字",
    ids: rivals.map((g) => g.id),
    detail: "被先放行的 " + rivals.map((g) => g.id + "（" + g.chars + " 字）").join("、")
      + " 占掉 " + sum + " 字",
  };
}

/**
 * 退化路径：全部放行、一条不裁。
 * 进到这里说明「这个池子的体积账算不准」，此时唯一的正确动作是不裁。
 */
function degradeAll(reqs, notes) {
  const list = Array.isArray(reqs) ? reqs : [];
  const granted = [];
  const lines = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    const r = raw && typeof raw === "object" ? raw : {};
    const c = finite(r.chars);
    const it = {
      id: typeof r.id === "string" && r.id ? r.id : "req#" + i,
      owner: typeof r.owner === "string" && r.owner ? r.owner : "unknown",
      kind: typeof r.kind === "string" ? r.kind : "",
      chars: c !== null && c >= 0 ? Math.round(c) : 0,
      priority: PRIORITY_ORDER.indexOf(r.priority) >= 0 ? r.priority : "normal",
      over: false,
    };
    granted.push(publicItem(it));
    const sizeText = c === null || c < 0 ? "体积未知，按 0 字计" : it.chars + " 字";
    lines.push("✓ 放行 " + it.id + "（" + it.owner + " · " + tierLabel(it.priority) + "，"
      + sizeText + "）—— 本轮未做裁剪，原样放行");
  }
  const head = "⚠ 本轮不做预算裁剪（fail-open）：" + notes.join("；");
  return {
    granted,
    denied: [],
    report: [head].concat(lines.length ? lines : ["（没有可放行的请求）"]),
    degraded: true,
    notes: notes.slice(),
  };
}

/**
 * 仲裁主流程（唯一入口的外部包装见 allocate）。
 */
function arbitrate(requests, opts) {
  if (!Array.isArray(requests)) {
    return degradeAll([], ["requests 不是数组（实际是 " + typeof requests + "），无法枚举注入源"]);
  }
  if (!requests.length) {
    return {
      granted: [],
      denied: [],
      report: ["（本轮没有注入请求，预算池未动用）"],
      degraded: false,
      notes: [],
    };
  }

  /* ---------- ① 体检：字段齐全才敢裁 ---------- */
  const items = [];
  const defects = [];
  for (let i = 0; i < requests.length; i += 1) {
    const raw = requests[i];
    const r = raw && typeof raw === "object" ? raw : {};
    const bad = [];
    const id = typeof r.id === "string" && r.id ? r.id : "";
    const owner = typeof r.owner === "string" && r.owner ? r.owner : "";
    const chars = finite(r.chars);
    const priority = typeof r.priority === "string" && PRIORITY_ORDER.indexOf(r.priority) >= 0
      ? r.priority
      : "";
    if (!id) bad.push("缺 id");
    if (!owner) bad.push("缺 owner");
    if (chars === null) bad.push("chars 不是有限数字");
    else if (chars < 0) bad.push("chars 为负数");
    if (!priority) bad.push("priority 不在 " + PRIORITY_ORDER.join(" / ") + " 内");
    if (bad.length) {
      defects.push("#" + i + (id ? "（" + id + "）" : "") + "：" + bad.join("、"));
    }
    items.push({
      id: id || "req#" + i,
      owner: owner || "unknown",
      kind: typeof r.kind === "string" ? r.kind : "",
      chars: chars === null || chars < 0 ? 0 : Math.round(chars),
      priority: priority || "normal",
      index: i,
      /* 显式次序（可选）。归一化这关必须带上，否则排序处永远读到 undefined —— 第一版就漏在这里。 */
      order: Number.isFinite(r.order) ? Number(r.order) : null,
    });
  }

  const budgetRaw = finite(opts.totalChars);
  if (budgetRaw === null || budgetRaw < 0) {
    return degradeAll(requests, [
      "totalChars 不可用（" + String(opts.totalChars) + "），无法判定预算",
    ]);
  }
  if (defects.length) {
    return degradeAll(requests, ["请求字段不合格：" + defects.join("；")]);
  }

  /* ---------- ② 策略 ---------- */
  const budget = Math.round(budgetRaw);
  const policy = opts.policy && typeof opts.policy === "object" ? opts.policy : {};
  const tierOrder = Array.isArray(policy.tierOrder) && policy.tierOrder.length
    ? policy.tierOrder.map(String)
    : PRIORITY_ORDER.slice();
  // 自定义 tierOrder 漏写的档位补到末尾：否则 tier = -1，排序会把它当成最高优先级。
  for (const p of PRIORITY_ORDER) {
    if (tierOrder.indexOf(p) < 0) tierOrder.push(p);
  }
  /*
   * strictTier（可选，默认关）：高档位一旦「因余额不足」被裁，低档位不再放行。
   *
   * 为什么留这个开关：同档小者优先会带来一个反直觉的结果 ——
   * 1500 字的必保条目被裁掉，而剩下的 700 字给了两条可选条目（各 300 字）。
   * 从「不浪费预算」看是对的，从「语义优先级」看是错的：必保的东西缺了，
   * 可选的东西进来了。两种都对，取决于调用方把 priority 当「钱」还是当「命」。
   * 所以做成策略，而不是替调用方选。
   */
  const strictTier = policy.strictTier === true;
  const minKeepRaw = finite(policy.minKeep);
  const minKeep = minKeepRaw !== null && minKeepRaw > 0 ? Math.floor(minKeepRaw) : 0;
  const caps = new Map();
  const capCfg = policy.tierCap && typeof policy.tierCap === "object" ? policy.tierCap : {};
  for (const key of Object.keys(capCfg)) {
    const ratio = finite(capCfg[key]);
    if (ratio !== null && ratio > 0 && ratio <= 1) caps.set(key, Math.round(budget * ratio));
  }

  /* ---------- ③ 排序：先档位，再体积升序（同体积按登记顺序，保证可复算） ---------- */
  const ranked = items
    .map((it) => ({
      id: it.id,
      owner: it.owner,
      kind: it.kind,
      chars: it.chars,
      priority: it.priority,
      index: it.index,
      tier: tierOrder.indexOf(it.priority),
    /* 显式次序（可缺省）。只影响同档内的先后，不改变档位语义。 */
    order: Number.isFinite(it.order) ? Number(it.order) : null,
      over: false,
    }))
    /*
     * 档内排序：显式 order 优先，其次小者优先，最后按输入顺序。
     *
     * 为什么加 order（2026-12-15，接线时发现）：
     * 「同档小者优先」能减少预算碎片，代价是可能**砍掉主载荷**。
     * 实测：池 1800 字，memory:recall 1800 字 vs armor:prefill 260 字同属 normal ——
     * 小者优先会先给 prefill，剩余 1540 放不下 recall → 记忆注入整条消失，
     * 而它是这个插件的主功能。为了「不浪费 260 字」砍掉主功能，方向错了。
     *
     * 所以 caller 可以用 order 明确「谁先」。不填 order 的行为完全不变（向后兼容）。
     */
    .sort((a, b) => (a.tier - b.tier)
      || ((Number.isFinite(a.order) ? a.order : 1e9) - (Number.isFinite(b.order) ? b.order : 1e9))
      || (a.chars - b.chars)
      || (a.index - b.index));

  /* ---------- ④ 逐个分配 ---------- */
  let used = 0;
  let overdraft = 0;
  /* 出现「余额不足」拒绝的最高档位；strictTier 用它挡住后面的低档位。 */
  let blockedTier = null;
  const granted = [];
  const denied = [];
  const report = [];
  const tierUsed = new Map();

  for (const it of ranked) {
    const cap = caps.has(it.priority) ? caps.get(it.priority) : null;
    const tu = tierUsed.get(it.priority) || 0;
    const remain = budget - used;
    const capNote = cap === null ? "" : "（本档上限 " + cap + " 字）";

    if (budget <= 0) {
      denied.push(Object.assign(publicItem(it), { reason: "预算池为 0 字", squeezedBy: [] }));
      report.push(denyLine(it, "预算池为 0 字，注入整体关闭"));
      continue;
    }
    if (strictTier && blockedTier !== null && it.tier > blockedTier) {
      denied.push(Object.assign(publicItem(it), {
        reason: "严格优先：更高档位已有条目因余额不足被裁，本档让位",
        squeezedBy: [],
      }));
      report.push(denyLine(it, "严格优先（policy.strictTier）：更高档位已有条目被裁，本档不再占用余额"));
      continue;
    }
    if (cap !== null && tu + it.chars > cap) {
      denied.push(Object.assign(publicItem(it), {
        reason: "超出 " + tierLabel(it.priority) + "上限 " + cap + " 字",
        squeezedBy: [],
      }));
      report.push(denyLine(it, "超出本档上限" + capNote + "，本档已用 " + tu + " 字"));
      continue;
    }
    if (it.chars <= remain) {
      granted.push(it);
      used += it.chars;
      tierUsed.set(it.priority, tu + it.chars);
      report.push(grantLine(it, "档内小者优先，轮到它时余 " + remain + " 字 ≥ 本条 "
        + it.chars + " 字" + capNote, used, budget));
      continue;
    }
    if (granted.length < minKeep) {
      /* 兜底：宁可超支也不给空注入（policy.js 同一原则）。默认 minKeep=0，即不启用。 */
      const over = it.chars - Math.max(0, remain);
      it.over = true;
      granted.push(it);
      used += it.chars;
      tierUsed.set(it.priority, tu + it.chars);
      overdraft += over;
      report.push(grantLine(it, "兜底至少放行 " + minKeep + " 条：整池 " + budget
        + " 字放不下本条 " + it.chars + " 字，仍放行，超支 " + over + " 字", used, budget));
      continue;
    }
    const sq = squeezedBy(it, granted, used, budget);
    if (blockedTier === null || it.tier < blockedTier) blockedTier = it.tier;
    denied.push(Object.assign(publicItem(it), { reason: sq.reason, squeezedBy: sq.ids }));
    report.push(denyLine(it, sq.reason + "；" + sq.detail));
  }

  /* ---------- ⑤ 汇总 ---------- */
  const deniedChars = denied.reduce((s, d) => s + d.chars, 0);
  const notes = [];
  if (!granted.length) {
    notes.push("本轮 0 注入：预算 " + budget + " 字下没有任何请求被放行（策略未开兜底 minKeep）");
  }
  if (overdraft > 0) notes.push("已超支 " + overdraft + " 字（由 minKeep 兜底主动放行）");
  report.push("合计：池 " + budget + " 字 · 放行 " + granted.length + " 条 " + used + " 字 · 裁掉 "
    + denied.length + " 条 " + deniedChars + " 字 · 余 " + (budget - used) + " 字"
    + (overdraft > 0 ? " · 超支 " + overdraft + " 字" : ""));

  return {
    granted: granted.map(publicItem),
    denied: denied.map((d) => ({
      id: d.id,
      owner: d.owner,
      kind: d.kind,
      chars: d.chars,
      priority: d.priority,
      over: d.over === true,
      reason: d.reason,
      squeezedBy: d.squeezedBy.slice(),
    })),
    report,
    degraded: false,
    notes,
  };
}

/**
 * 注入预算仲裁：决定这一轮哪些注入源能进、各占多少字符。
 *
 * @param {Array<{id: string, owner: string, chars: number, priority: string, kind?: string}>} requests
 *        本轮所有想注入的源。chars = 它打算写多少字符（调用方算好，本函数不复算内容）。
 *        priority: "pinned" | "normal" | "optional"。
 * @param {{totalChars?: number, policy?: object}} options
 *        totalChars: 本轮注入总预算（字符）。
 *        policy.tierOrder?: string[]        档位先后（默认 PRIORITY_ORDER）
 *        policy.tierCap?: {[档位]: 0~1}     单档占整池的上限比例（默认不限）
 *        policy.minKeep?: number            兜底至少放行几条、允许超支（默认 0 = 不兜底）
 *        policy.strictTier?: boolean        高档位因余额不足被裁时，低档位一律让位（默认 false）
 * @returns {{granted: Array, denied: Array, report: string[], degraded: boolean, notes: string[]}}
 *          report 是逐条中文理由 + 一行合计，可直接贴给用户看。
 *          degraded=true 表示输入没通过体检、本轮一条都没裁（全部放行）。
 *
 * 硬性质（单测盯着）：
 *   ① 绝不抛错；② 同输入同输出；③ minKeep=0 时放行总字符 ≤ totalChars。
 */
export function allocate(requests, options) {
  const opts = options && typeof options === "object" ? options : {};
  try {
    return arbitrate(requests, opts);
  } catch (err) {
    const why = err && err.message ? clip(err.message, 60) : clip(err, 60);
    return degradeAll(Array.isArray(requests) ? requests : [], [
      "仲裁器内部异常（" + why + "），本轮全部放行",
    ]);
  }
}

export default allocate;

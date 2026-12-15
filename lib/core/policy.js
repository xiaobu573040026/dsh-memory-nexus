/**
 * 注入策略：这一步到底给模型看什么，给多少，按什么顺序。
 *
 * 三条纪律：
 *  1. **预算先于内容**。先算能放多少字，再往里塞；反过来写会把「注入」变成
 *     「上下文膨胀」—— 一个本来要省 token 的插件把上下文撑爆，是最讽刺的失败。
 *  2. **顺序有优先级**：硬约束（rule）> 用户明说（stated/verified）> 画像 > 检索命中 > 场景。
 *     模型对越靠前的内容越当真，把推断放在最前面等于教它把猜测当事实。
 *  3. **每条都带 id 与信任标记**。模型引用时能写 [m-xxxx]，用户能点回原条 ——
 *     这是「可追溯」和「看起来很专业」的分界。
 */
import { clip, estimateTokens, oneLine } from "./text.js";
import { measureSignal, signalGrade } from "./signal.js";
import { buildComponents, groupByComponent } from "./component.js";
import { applicabilityScore } from "./applicability.js";
import { poisonMark } from "./poison.js";
import { originPenalty, provenanceMark } from "./provenance.js";

export const TRUST_MARK = { verified: "✓", stated: "•", inferred: "~", stale: "!" };

function rank(mem) {
  const kindRank = { rule: 0, preference: 1, decision: 2, fact: 3, entity: 4, procedure: 5, note: 6, scene: 8, profile: 9 };
  const trustRank = { verified: 0, stated: 1, inferred: 3, stale: 5 };
  /* v1.13.0：来源权威进 pinned 排序 —— 同级同信任时，inbox/autonomy-sync 排在用户/工具写入之后。 */
  return (kindRank[mem.kind] ?? 6) * 10 + (trustRank[mem.trust] ?? 3) + originPenalty(mem) - (mem.pinned ? 100 : 0);
}

/**
 * 组装本回合的注入包。
 * @returns {{ text: string, items: Array, chars: number, tokens: number, dropped: number, forms: object }}
 */
export function composeInjection({ recallResult, store, profile, config, query }) {
  const injectCfg = config?.inject ?? {};
  const maxItems = Math.max(0, Math.trunc(Number(injectCfg.maxItems ?? 6)));
  /*
   * 无关内容过滤（2026-12-13，对应 Confusion 机制）。
   *
   * 依据：《Context Poisoning as Extreme-Value Attention Interference》(arXiv 2609.22101)：
   *   「无关或混淆的上下文会让模型找不到决定性证据」。
   *
   * 做法：用**相对分数**而不是绝对阈值 —— 不同 query 的分数尺度差异很大
   * （短 query 的 BM25 归一后普遍偏高），固定的 0.3 在某些查询上会全部通过、
   * 在另一些上会全部被删。改成「低于 top1 的 40% 就不注入」。
   *
   * 保护：至少保留 1 条，否则等于把注入整块关掉。
   */
  let filtered = recallResult;
  if (recallResult && Array.isArray(recallResult.hits) && recallResult.hits.length > 1 && injectCfg?.relFilter !== false) {
    const ratio = Math.max(0.1, Math.min(0.9, Number(injectCfg?.relFilterRatio ?? 0.4)));
    const top = Math.max(...recallResult.hits.map((h) => Number(h?.score) || 0));
    if (top > 0) {
      const kept = recallResult.hits.filter((h) => (Number(h?.score) || 0) >= top * ratio);
      filtered = { ...recallResult, hits: kept.length ? kept : recallResult.hits.slice(0, 1) };
    }
  }

  /*
   * 组件分组（2026-12-13，来自 xMemory 论文的 decoupling to aggregation）：
   *
   * 三条记忆讲同一件事时，按条数取 top-6 会让它们占满 3 个名额，
   * 说的却是同一件事 —— 这是 dilution 的一种具体形态。
   * 按「关系边连通分量」分组后，同组只让最高分那条占名额，
   * 其余压成一行「同组还有 N 条」，于是「不冗余」是**结构性保证**而不是事后去重。
   *
   * 开关：inject.componentGrouping（默认 true）
   */
  let grouped = filtered;
  let mergedAway = 0;
  try {
    if (injectCfg?.componentGrouping !== false && Array.isArray(filtered?.hits) && filtered.hits.length > 1) {
      const comp = buildComponents(store.live(), store.edgeList ?? store.edges ?? []);
      const g = groupByComponent(filtered.hits, comp, { maxGroups: Math.max(1, maxItems) });
      grouped = { ...filtered, hits: g.representatives };
      mergedAway = g.mergedAway;
    }
  } catch { /* 分组失败退回原 hits */ }

  let maxChars = Math.max(200, Math.trunc(Number(injectCfg.maxChars ?? 1800)));
  if (maxItems === 0) return { text: "", items: [], chars: 0, tokens: 0, dropped: 0, forms: {} };

  const picked = [];
  const pickedIds = new Set();
  const push = (mem, source) => {
    if (!mem || pickedIds.has(mem.id)) return;
    if (picked.length >= maxItems) return;
    pickedIds.add(mem.id);
    picked.push({ mem, source });
  };

  /*
   * 【2026-12-13 修作用域】applies 原来定义在 alwaysPinned 的 if **内部**，
   * 而 recall 命中的 push 在外面调它 → ReferenceError: applies is not defined。
   *
   * 这个错误 node --check 查不出来（只查语法，不查作用域），
   * 是 smoke 抓到的一行 WARN：「组装注入包失败：ReferenceError: applies is not defined」。
   *
   * 提到函数体顶部后，pinned 与 recall 两条路径共用同一个判定 —— 这才是「一致地应用」。
   */
  const applies = (mem) => {
    if (!query) return true;
    const a = applicabilityScore(mem.appliesWhen, query);
    /*
     * 三档语义（2026-12-13 补严格档）：
     *   · 没声明 appliesWhen（a.total === 0）→ 无条件适用
     *   · 宽松档（默认）：**任一维度命中**就适用
     *   · 严格档（inject.appliesWhenStrict）：**所有已声明维度都要命中**
     *
     * 为什么加严格档：ACL 2026《LoCoMo-Plus》提出潜在约束应被**一致地应用**。
     * 「声明了 topic=代码 + target=源码文件，但只在 topic 命中就放行」不算一致 ——
     * 那条记忆说的是「改源码文件时」，而 query 可能只是在聊代码。
     *
     * 【2026-12-13 补记】这个分支曾经丢过一次：我用 git checkout 回滚 policy.js 修作用域问题时，
     * 把严格分支一起回滚掉了 —— 于是严格模式「看起来接了但没生效」，查了很久。
     * 教训：回滚前先确认要保留哪些改动。
     */
    if (a.total === 0) return true;
    if (injectCfg.appliesWhenStrict === true) return a.matched === a.total;
    /* 2026-12-15（audit-memory P1-2）：宽松档 = 不匹配降权 30% 仍注入（降权已乘在 retrieve 的 score 上），
       不再把「一个维度都不命中」直接丢 —— 那与 config / applicability 的承诺不符。 */
    return true;
  };

  if (injectCfg.alwaysPinned !== false) {
    /*
     * 【2026-12-13 修】pinned 记忆也要过适用条件。
     *
     * 实测（自我挑战场景3）：一条声明了 appliesWhen={topic:["代码"]} 的偏好，
     * 因为 pinned=true 被无条件注入 —— 于是「帮我写英文邮件」时也带上了「代码注释用中文」。
     * pinned 的含义是「优先展示」，不是「无视适用条件」。
     *
     * 没有 query 时（老调用方）保持旧行为：不检查。
     */
    /*
     * pinned 名额上限（2026-12-13）。
     *
     * 实测：库里 5 条 pinned、maxItems=6 → 无关 query 也注入 1552 字同样内容。
     * 上限默认 3，保证至少一半名额留给召回命中 —— 否则 pinned 会变成「无论问什么都带的东西」。
     */
    const pinnedCap = Math.min(maxItems, Math.max(0, Math.trunc(Number(injectCfg?.maxPinnedItems ?? 3))));
    let pinnedUsed = 0;
    for (const mem of store.all().filter((m) => m.pinned && applies(m)).sort((a, b) => rank(a) - rank(b))) {
      if (pinnedUsed >= pinnedCap) break;
      const before = picked.length;
      push(mem, "pinned");
      if (picked.length > before) pinnedUsed += 1;
    }
  }
  // 画像不占记忆条数上限，单独成段（见下面 sections 的 profile 分支）。
  // 这里曾经是一个空的 if 块：只有注释没有代码，画像逻辑实际写在后面 ——
  // 读代码的人会以为画像已经在这里被 push 过，从而漏看真正的实现。2026-12-12 清掉。
  /*
   * decision-critical 优先占名额（2026-12-13 加）。
   *
   * 依据 DC-Bench (arXiv 2612.01503)：能把信息找回（L1）和能据此选对动作（L2）是两件事，
   * 该基准实测 12 种方法 L1 57.5% / L2 27.9% —— 中间那 30 个百分点就是「找回了但没用上」。
   * 所以名额有限时，先给「改了它会改变下一步动作」的条目。
   *
   * 注意：这不是改排序算法，只是把同一批 hits 分两轮 push —— 分数仍然是 recall 算的，
   * 我们只是让 decision-critical 的那几条不至于被高分但无关的条目挤掉。
   */
  /*
   * 【2026-12-13 修】recall 路径也要过 applies()。
   *
   * 实测发现的真 bug：applies 只被 pinned 路径调用，
   * 而 recall 命中的两轮 push **从没调过 applies** ——
   * 于是「声明了 appliesWhen 的记忆」只要被召回命中，就无视适用条件照注。
   *
   * 这也解释了为什么「严格模式」开了没反应：严格分支在 applies 里，而 recall 路径不走 applies。
   * 与「半接上」同类：字段声明了、函数写了，但**有一条路径没接**。
   */
  const hits = grouped?.hits ?? [];
  for (const hit of hits) {
    const mem = store.get(hit.id);
    if (mem && mem.decisionCritical && applies(mem)) push(mem, "recall");
  }
  for (const hit of hits) {
    const mem = store.get(hit.id);
    if (mem && !mem.decisionCritical && applies(mem)) push(mem, "recall");
  }

  const sections = [];
  if (injectCfg.alwaysProfile !== false && profile?.ready) {
    const rules = (profile.rules ?? []).slice(0, 2).map((r) => "· " + oneLine(r.text, 100));
    const prefs = (profile.preferences ?? []).slice(0, 2).map((r) => "· " + oneLine(r.text, 100));
    if (rules.length || prefs.length) {
      sections.push({ form: "profile", text: "【DSH 插件工具箱·用户画像（规则优先）】\n" + [...rules, ...prefs].join("\n") });
    }
  }
  const body = [];
  for (const row of picked) {
    /* v1.8.0：指令性文本打标（不改内容、不删记忆）—— 记忆投毒的第一道可见性。 */
    body.push("[" + row.mem.id + "] " + (TRUST_MARK[row.mem.trust] ?? "?") + " (" + row.mem.kind + ") " + oneLine(row.mem.text, 220) + poisonMark(row.mem) + provenanceMark(row.mem));
  }
  if (body.length) {
    sections.push({ form: "recall", text: "【DSH 插件工具箱·相关记忆（✓=有证据 •=用户明说 ~=推断 !=可能过期）】\n" + body.join("\n") });
  }

  /*
   * 按窗口比例算预算（2026-12-13 修位置）。
   *
   * 【为什么移动】这段原来在**裁剪之后**（原 201-208 行，裁剪在 159 行）。
   * 于是它算完 clamped 并改了 maxChars，但 sections 已经裁完了 —— 改了不起任何作用。
   * 表现：窗口从 1M 缩到 32K，注入内容**一个字符都不变**（实测都是 902）。
   *
   * 这是「加了一半」的第 6 个配置键：budgetRatio 在 v3.3.0 就有值了（0.0025），
   * 归一化也对，但计算位置错，所以从未真正影响注入。
   * 前 5 个是 normalizeConfig 忘了带出来（见 CHANGELOG 3.3.0）；
   * 这一个值有了、代码也有，只是顺序不对 —— 更隐蔽，因为「看起来接了」。
   *
   * 定位方式：manual-budget 重写后加了真断言，立刻报「窗口 200000 内容 902 超过预算 800」。
   * 之前那个版本只有 console.log 没有 assert，所以这个问题一直没被发现。
   */
  const winTokens = Number(config?.context?.windowTokens) || 0;
  const ratio = Number(config?.inject?.budgetRatio);
  if (winTokens > 0 && Number.isFinite(ratio) && ratio > 0) {
    // token → 字符的粗略换算：中文约 1.5 字符/token，取 1.6 保守些
    const budgetChars = Math.round(winTokens * ratio * 1.6);
    const clamped = Math.max(800, Math.min(4000, budgetChars));
    if (clamped < maxChars) maxChars = clamped;
  }

  // 预算裁剪：从最后一段（检索命中）往前砍行，而不是整段丢
  let total = sections.reduce((s, sec) => s + sec.text.length, 0);
  let prevTotal = Number.POSITIVE_INFINITY;
  let dropped = 0;
  /*
   * 【2026-12-13 修无限循环】这里是本插件最严重的一个 bug。
   *
   * 原写法：
   *   const lines = target.text.split("\n");
   *   lines.pop();
   *   target.text = lines.join("\n") + "\n…（已按预算裁剪）";
   *
   * 问题：**下一轮的 lines.pop() 砍掉的正是上一轮追加的标记行**。
   * 于是内容一个字没少，长度先减后加回到原样，total 永远 > maxChars → 死循环。
   *
   * 触发条件：**预算比内容小**就会进循环。也就是说 maxChars=200、或者
   * budgetRatio 算出 800 而内容 900+ 时，整个插件会卡死在同步循环里 ——
   * 事件循环不转，watchdog 都不触发。实测 90 秒不返回。
   *
   * 这解释了为什么最近几轮改小预算后插件不稳定：不是热加载的后遗症，是这个死循环。
   *
   * 修法：每轮**先剥掉上一轮的标记**再 split，保证 pop 掉的是真实内容行。
   */
  const TRIM_MARK = "\n…（已按预算裁剪）";
  while (total > maxChars && sections.length > 0) {
    const target = sections[sections.length - 1];
    const raw = target.text.endsWith(TRIM_MARK) ? target.text.slice(0, -TRIM_MARK.length) : target.text;
    const lines = raw.split("\n");
    if (lines.length <= 2) {
      sections.pop();
      total = sections.reduce((s, sec) => s + sec.text.length, 0);
      dropped += 1;
      continue;
    }
    lines.pop();
    target.text = lines.join("\n") + TRIM_MARK;
    total = sections.reduce((s, sec) => s + sec.text.length, 0);
    dropped += 1;
    /*
     * 兜底：即使逻辑再出错也不许死循环。
     * 每砍掉一行，total 至少要下降 1；否则说明这次砍的没有净收益，直接退出。
     */
    if (total >= prevTotal) break;
    prevTotal = total;
  }
  /*
   * 至少保留一条（2026-12-13 加）。
   *
   * 裁剪循环在预算极小时会把所有 section 都 pop 掉 → 注入变成空字符串。
   * 那是**静默失败**：调用方以为注入成功，模型什么也没收到。
   * 比「超一点预算」危险得多 —— 超预算是可见的，空注入是看不见的。
   *
   * 这和 relFilterRatio 的「至少保留 1 条」是同一个原则：
   * 过滤/裁剪可以有，但不许把结果削成零。
   */
  if (!sections.length && picked.length) {
    const first = picked[0];
    const room = Math.max(40, maxChars - 20);
    sections.push({
      form: "recall",
      text: "【DSH 插件工具箱·相关记忆】\n" + oneLine(String(first.mem.text ?? ""), room),
    });
    dropped += 1;
  }

  let text = sections.map((s) => s.text).join("\n\n");
  /*
   * 宿主注入的硬上限：10,000 字符（2026-12-12 从 claude-mem 的实现里学到的教训）。
   *
   * 它源码里写着（ContextBudget.ts）：
   *   "Claude Code delivers a hook's stdout verbatim up to 10,000 characters.
   *    One character more and the whole block is written to disk and replaced by
   *    a ~2KB preview stub, so the model receives no context at all — and the
   *    hook still reports success, which is why this failed silently
   *    (#3802, #1899)."
   *
   * 也就是说：超一点点 = 整块注入被丢掉 + 调用方以为成功。
   * 这是「静默失败」，比报错危险得多 —— 我们的 maxChars 默认才 1800，
   * 但用户可以把它调到很大（配置无上限校验），所以这里补一道硬闸。
   */
  /*
   * 注入量按「窗口百分比」控制，而不是固定字符数。
   *
   * 依据（2026-11 的三篇研究）：
   *   ① 《Length Is Cheap, Competition Is Not》—— 长度本身不是问题，**竞争**才是；
   *   ② 《Breaking Down Context Rot》—— 现有评测混淆了 accumulation 与 **dilution**（答案 token
   *      在输入里占比变小、距离变远），dilution 才是根本；
   *   ③ 《The First Drop of Ink》(ICML 2026) —— 干扰信息的影响是**非线性**的。
   *
   * 三条合起来的工程结论：注入越多，稀释越重；而固定 1800 字符在 1M 窗口里是 0.18%、
   * 在 128K 窗口里是 1.4% —— 同一个数字在两种窗口下差别 8 倍。
   * 所以改成按比例：默认 0.25% 窗口，最少 800 字符、最多 4000 字符。
   */


  /*
   * 信噪比：算出来放进返回值，供面板与 toolbox_injection_preview 显示。
   * 它不影响注入内容本身（已经不靠它做决策），只提供「这块内容水不水」的可观测性。
   */
  let signal = null;
  try { signal = measureSignal(text); } catch { /* 度量失败不影响注入 */ }

  const HARD_LIMIT = 10000;
  if (text.length > HARD_LIMIT) {
    const cut = text.slice(0, HARD_LIMIT - 40);
    text = cut + "\n…（注入超 10000 字符，已按宿主硬上限截断）";
    dropped += 1;
  }
  /*
   * 位置策略：把最关键的一条约束在**末尾**再说一遍。
   *
   * 依据：Lost in the Middle（Liu et al.）与 Attention Basin 都表明，
   *   模型对「开头」和「结尾」的注意力显著高于「中间」（U 形曲线）。
   *   而我们能控制的只有**自己这一块注入的内部顺序** —— 整块在上下文里的位置由宿主决定。
   *   所以做法是：块首按优先级排（primacy），块尾把最关键的那条再点一次（recency）。
   *
   * 只重复**一条**（rule 类、最高的那条），不重复整个块：
   *   重复越多越是稀释（dilution），那就本末倒置了。
   */
  try {
    const keyRule = picked.find((row) => String(row.mem.kind) === "rule");
    if (keyRule && text.length > 400) {
      const echo = "\n\n— 关键约束再确认：" + oneLine(String(keyRule.mem.text ?? ""), 90) + " [" + keyRule.mem.id + "]";
      if (!text.includes(echo)) text += echo;
    }
  } catch { /* 位置策略失败不影响注入 */ }

  const forms = {};
  for (const sec of sections) forms[sec.form] = (forms[sec.form] ?? 0) + 1;
  return {
    text,
    items: picked.map((row) => ({ id: row.mem.id, kind: row.mem.kind, trust: row.mem.trust, source: row.source, chars: row.mem.text.length })),
    chars: text.length,
    tokens: estimateTokens(text),
    dropped,
    forms,
    signal,                                        // 信噪比（可能为 null）
    filteredCount: (recallResult?.hits?.length ?? 0) - (filtered?.hits?.length ?? 0),  // 被相对分数过滤掉的条数
    mergedAway,                                    // 被组件分组合并掉的条数
  };
}

/**
 * 压缩建议：给面板用，按「收益 / 风险」排序。
 * 风险的定义要写死，否则建议会变成「把什么都删掉」：
 *  - 工具输出 = 低风险（原始输出通常还能重跑）
 *  - 插件注入 = 中风险（删掉模型就没了上下文线索，但它本来可以缩）
 *  - 用户消息 = 高风险（那是需求本身，删了就丢了意图）
 */
export function compressionPlan({ summary, budget }) {
  const rows = summary?.messages ?? [];
  const plan = [];
  for (const row of rows) {
    if (row.tokens < 200) continue;
    if (row.role === "tool") plan.push({ risk: "low", index: row.index, tokens: row.tokens, action: "折叠为结论", preview: row.preview });
    else if (row.injected) plan.push({ risk: "medium", index: row.index, tokens: row.tokens, action: "压缩注入块", preview: row.preview });
    else if (row.role === "user" && row.tokens > 800) plan.push({ risk: "high", index: row.index, tokens: row.tokens, action: "提炼后替换（保留结论与约束）", preview: row.preview });
  }
  plan.sort((a, b) => ({ low: 0, medium: 1, high: 2 }[a.risk] - { low: 0, medium: 1, high: 2 }[b.risk]) || b.tokens - a.tokens);
  return {
    plan,
    saving: plan.reduce((s, p) => s + Math.max(0, p.tokens - 80), 0),
    budget: budget ?? null,
    note: "折叠默认只动 role=tool 的旧工具输出（原文先落盘可回溯）；用户消息与助手结论不在自动折叠范围。",
  };
}

export { rank as memoryRank };


/* ------------------------------------------------------------ 折叠执行 */

/**
 * 从任意消息里取出纯文本（content 可能是字符串、数组、或带 text 字段的对象）。
 * 与 core/context.js 的口径保持一致：宁可少取，不可把结构当成文本。
 */
export function messageTextOf(msg) {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const part of msg.content) {
      if (typeof part === "string") parts.push(part);
      else if (part && typeof part === "object" && typeof part.text === "string") parts.push(part.text);
    }
    return parts.join("\n");
  }
  if (typeof msg.text === "string") return msg.text;
  return "";
}

/**
 * 选出这一轮该折叠哪几条。
 *
 * 只挑 role=tool（原始工具输出）——它们是纯消耗品，重跑一条命令就能拿回来；
 * 用户消息是需求本身，助手消息是结论，自动折它们等于删证据。
 */
export function planFold(summary, { max = 1, minTokens = 400, roles = ["tool"] } = {}) {
  const rows = (summary && Array.isArray(summary.messages)) ? summary.messages : [];
  const picked = rows
    .filter(function (r) { return r && roles.indexOf(r.role) >= 0 && !r.folded && Number(r.tokens) >= minTokens; })
    .sort(function (a, b) { return b.tokens - a.tokens; })
    .slice(0, Math.max(0, max));
  return picked.map(function (r) {
    return {
      index: r.index,
      tokens: r.tokens,
      preview: String(r.preview || "").slice(0, 120),
      saving: Math.max(0, r.tokens - 80),
    };
  });
}

/**
 * 执行折叠：把 targets 指定的消息内容替换成一句摘要，其余字段原样保留。
 *
 * 只替换 content，不动 role / tool_call_id / id 等结构字段 —— tool 消息靠 id 与前面
 * 的调用配对，把整个对象换掉会让宿主解析失败。这是折叠能不能安全落地的关键。
 */
export function foldMessages(messages, targets, { keepChars = 260, tag = "DSH 插件工具箱折叠" } = {}) {
  if (!Array.isArray(messages) || !Array.isArray(targets) || targets.length === 0) {
    return { messages, folded: [] };
  }
  const out = messages.slice();
  const folded = [];
  for (const target of targets) {
    const index = Number(target && target.index);
    if (!Number.isInteger(index) || index < 0 || index >= out.length) continue;
    const msg = out[index];
    const text = messageTextOf(msg);
    if (!text.trim()) continue;
    if (msg && msg.folded) continue;
    const head = text.slice(0, Math.max(40, keepChars)).replace(/\s+$/g, "");
    const summary = target.summary || head;
    /*
     * marker 里必须明说「这里被折叠过」。
     * 照 Claude Code 的 PTL_RETRY_MARKER 思路（"[earlier conversation truncated
     * for compaction retry]"）—— 不能假装完整，要让模型知道前面有东西被拿走了，
     * 否则它会以「这就是全部历史」为前提继续推理。
     * 我们比它多给一样东西：存档位置（events.jsonl + archiveId），
     * 所以模型能自己取回原文，不是单向有损。
     */
    const marker = "[[NXFOLD:" + (target.archiveId || "x") + "]]【" + tag + "】原文 " + text.length + " 字已存档（events.jsonl 可查）。" +
      (target.archiveId ? "存档 id：" + target.archiveId + "。" : "") +
      "\n摘要：" + summary;
    out[index] = Object.assign({}, msg, {
      /*
       * 换掉 id —— 这是 2026-12-12 找到的根因。
       *
       * 现象：折叠改写后，下一步的 messages 里看不到 [[NXFOLD:]] 标记
       * （boot-probe 记 fold-ignored），而 toolbox 自己注入的新消息却能看到。
       * 差别只有一个：注入是**新 id 的新消息**，折叠是**保留原 id 改内容**。
       * 宿主显然按 id 取自己那份原文，所以我们改的那份被丢掉了。
       *
       * 所以折叠也必须变成「新消息」：换 id，原 id 留在 originalId 里备查。
       * 这不是猜测 —— 是同一次自证实验里两种结果的对照得出的。
       */
      id: "fold-" + (target.archiveId || index) + "-" + Math.random().toString(36).slice(2, 8),
      originalId: (msg && msg.id) ?? null,
      content: [{ type: "text", text: marker }],
      folded: true,
      foldedAt: new Date().toISOString(),
      foldedFrom: text.length,
    });
    folded.push({ index: index, from: text.length, to: marker.length, archiveId: target.archiveId || null });
  }
  return { messages: out, folded: folded };
}

/* ---------------------------------------------------- 旧注入清理（整理会话） */

/**
 * 找出「之前几轮」的注入块，把它们折成一行。
 *
 * 为什么必须做：runtime-context / time-context / dsh-autonomy / DSH 插件工具箱自己，
 * 每轮都往消息数组里插一段注入。这些注入**会留在历史里**，一轮一段，越积越多。
 * 真实事故：prompt_too_long 100001 > 100000 —— 大头正是注入块，不是对话本身。
 * 而折叠原先只折 role=tool，注入块是 role=user（带 source.kind），永远不会被折。
 *
 * 边界：只折「最后一个真实 user 消息之前」的注入，且保留最近 keepRecent 条，
 * 当前轮刚插进来的绝不动 —— 否则模型会失去这一轮该看到的提醒。
 */
export function planInjectionCleanup(summary, { keepRecent = 2, minTokens = 8 } = {}) {
  const rows = (summary && Array.isArray(summary.messages)) ? summary.messages : [];
  if (rows.length === 0) return [];
  let lastRealUser = -1;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i] && rows[i].role === "user" && !rows[i].injected) { lastRealUser = rows[i].index; break; }
  }
  const stale = rows.filter(function (r) {
    return r && r.injected && !r.folded && Number(r.tokens) >= minTokens &&
      (lastRealUser > 0 && r.index < lastRealUser);   /* 2026-12-15（audit-context P2）：无真实 user 时没有「之前」可折，不该把当前轮注入当 stale */
  });
  if (stale.length <= keepRecent) return [];
  const keep = new Set(stale.slice(-keepRecent).map(function (r) { return r.index; }));
  return stale.filter(function (r) { return !keep.has(r.index); }).map(function (r) {
    return { index: r.index, tokens: r.tokens, preview: r.preview, saving: Math.max(0, Number(r.tokens) - 40) };
  });
}
/* ---------------------------------------------------- 旧轮次归档 */

/**
 * 归档「较早轮次的助手消息」：水位到 warn 之后，把它们的正文换成一行归档标记。
 *
 * 为什么是助手消息而不是用户消息：用户消息是需求本身（通常也短），删了就看不懂在干什么；
 * 助手消息是过程与结论（往往最长），而且结论本来就该沉淀进记忆库，不该靠历史上下文承载。
 * 原文照例写 events.jsonl，需要时能查回来。
 *
 * 为什么需要它：注入清理只压住「注入块」这一条增长线。30 轮模拟里注入清干净了，
 * used 仍从 572 涨到 15306 —— 涨的是真实问答。200 轮照样会撞 100k。
 */
export function planTurnArchival(summary, { keepTurns = 8, minTokens = 200 } = {}) {
  const rows = (summary && Array.isArray(summary.messages)) ? summary.messages : [];
  if (rows.length === 0) return [];
  const realUsers = rows.filter(function (r) { return r && r.role === "user" && !r.injected && !r.folded; });
  if (realUsers.length <= keepTurns) return [];
  const cutoff = realUsers[realUsers.length - keepTurns].index;
  return rows
    .filter(function (r) {
      return r && r.role === "assistant" && !r.folded && r.index < cutoff && Number(r.tokens) >= minTokens;
    })
    .map(function (r) {
      return { index: r.index, tokens: r.tokens, preview: r.preview, saving: Math.max(0, Number(r.tokens) - 30) };
    });
}
# 审计欠账表（跨插件 ROI 汇总 · v3.102.0）

> 来源：6 份只读审计（audit-memory / audit-context / audit-zh / audit-armor / audit-perf / audit-main）。
> 状态标记：✅ 已修并已发版 · 🟡 部分（有标记/有护栏，但缺行为或 UI）· ⬜ 未做。
> 用法：下一轮从这里按 ROI 取项，不再凭记忆挑。

## 1. 已修并在 CHANGELOG 留下版本号的

| 插件 | 项 | 状态 |
|---|---|---|
| 记忆 | P1-1 `markUsed` 改 `updatedAt` → 衰减被污染 | ✅ 3.99.1（+3.101.1 行为测试） |
| 记忆 | P1-2 `applicabilityScore` 未接线（appliesWhen 不匹配被丢） | ✅ 3.99.2（+3.101.1 行为测试） |
| 记忆 | P1-3 L2 场景去重 key 用 `tags.join(",")` | ✅ 3.99.1 |
| 上下文 | P0-1 `function step()` 遮蔽宿主步号（历史索引/续跑点从未执行） | ✅ 3.96.0 |
| 上下文 | 连带 P0 `injectedKeys`/`reminders` 未声明（修好遮蔽后注入为 0） | ✅ 3.96.0 |
| 上下文 | P0-2 `buildTurnIndex` 每轮 605ms 全量解压 | ✅ 3.96.0（30s 时间窗缓存） |
| 上下文 | P1-1 水位分母硬编码 1,000,000 | ✅ 3.101.0（`realContextWindow` + effWindow） |
| 上下文 | P1-2 `foldSelfHealed` 连带关 `hardArmed` | ✅ 3.100.0 |
| 上下文 | P1-3 `readSessionFacts` 每次全量解压 | ✅ 3.100.0（mtime+size 缓存） |
| 中文思考 | P1 `state.cjk` 把 none/exhausted 算成中文 | ✅ 3.98.0（unjudged 分列） |
| 中文思考 | P1 `maxAttempts=0` 仍重采样 | ✅ 3.98.0（allowRetry） |
| 中文思考 | P1 zh-monitor `unknownChunks` 43%（tool-call-delta） | ✅ 3.98.0 |
| 中文思考 | P2 `lastSample` 冻结 | ✅ 3.101.3 |
| 中文思考 | P2 A/B `zhRatio` 把 answer 当 reasoning | ✅ 3.101.3（answerZhRatio 单列） |
| 中文思考 | P2 legacy 配置标记 | 🟡 3.101.3（/zh/status legacy；面板提示未做） |
| 破甲 | P0 `armor-selftest` 查 index.js（已搬家）→ 自检永远失败 | ✅ 3.95.2 |
| 破甲 | P0 `level=0` 设置页写关闭但 systemPrompt 仍注 3 层 | ✅ 3.95.2 |
| 性能 | P0 事件/内存探针未接线、面板字段不对（永远 0） | ✅ 3.97.0 |
| 性能 | P1 `scanBundle` 每次重读重跑正则 | ✅ 3.101.2 |
| 性能 | P1 `recentEvents` 整读 2MB | ✅ 3.101.2（尾部 256KB） |
| 主体 | P0-1 ci.yml 同 step 连写 8 个 run 被 YAML 吞 | ✅ 3.96.0（+check-ci-coverage 判据） |
| 主体 | P0-2 check-field-chain 读 index.js（/memories 已搬 routes） | ✅ 3.98.0 |
| 主体 | P0-3 check-ui-wiring 读已删 lib/panel.html | ✅ 3.98.0 |
| 主体 | P1-4 `/zh/status` zhEventsFile 未注入（events 恒 []） | ✅ 3.99.0 |
| 主体 | P1-5 ctx.effect 立即执行（定时器注册瞬间被清） | ✅ 3.99.0 |
| 主体 | P1-6 `lastFailures` 无人读 | ✅ 3.102.0 |
| 主体 | P1-7 engines vs CI matrix（node 20 必挂） | ✅ 3.96.0（matrix → [22]） |
| 主体 | P2-8 system-prompt 空 catch | ✅ 3.102.0 |
| 记忆 | P1-4 蒸馏不自动（仅手动/HTTP） | ✅ 3.103.0（distill.auto + 10 分钟定时器） |
| 破甲 | P1 `armor.prefill` 配置键缺失 | ✅ 3.104.0（prefill:true；键 85→86） |
| 破甲 | P1 只读路径写 events 副作用（snapshot→record） | ✅ 3.104.0（policyText silent） |
| 破甲 | P1 `profile` 选项 default/strict/minimal 与 BUILTIN 不符 | ✅ 3.104.1（选项改为 default/terse/engineer/redteam/research） |
| 性能 | P1 `/state` 每 6s 携带 `perf.snapshot()`（memSeries 180 点） | ✅ 3.104.2（snapshot({light:true}) 去 memSeries；perf-host 3→4） |
| 主体 | P2-12 CI 有 check-imports/dead-exports/lint 而 npm test 无；反向也有 | ✅ 3.104.3（双向补齐各 50 条 + check-ci-coverage 反向判据） |
| 主体 | P2-10 `18-register.js` 注释与实际不符 | ✅ 3.104.3（注释改：input.dock 已注册） |
| 上下文 | P2 `estimateOnly` 恒 true；`planInjectionCleanup` 的 `lastRealUser=-1` | ✅ 3.104.4（跟随 totals.source；无真实 user 不折） |
| 破甲 | P1 `hcotOnly`/`profile` 与 buildLayers 脱节（预览≠真实注入） | 🟡 3.105.0（snapshot 增 injectedBytes/injectedLayers；文本仍两套） |
| 中文思考 | 实机 zh-monitor unknown 44%（空 text-delta / tool-call-delta） | ✅ 3.105.1（无文本控制帧归 events + lastUnknownShapes；测试 45→46） |
| 主体 | P2-9 harness `section()` 返回 `() => {}` 与真实 dispose 语义不符（host 返回 disposer；`ctx.effect(disposer)` 立即调用 → **zh 静态段/破甲层注册即释放**） | ✅ 3.107.0（host 源码核实；index 两处改 `ctx.effect(() => handle, …)`；harness 记 sectionDisposals + 新测试 51→52） |
| 主体 | P2-13 routes.js 死变量 `layered`；build-client 断行注释 | ✅ 3.107.1（`/armor/policy` 返回 injectedBytes/injectedLayers；注释改对） |
| 主体 | 实机验收无固化工具 | ✅ 3.106.0（`scripts/verify-live.mjs`：6 检查 + `--json`；测试 +3） |

## 2. 未做 / 外部阻塞（2026-12-15 收口后，v3.111.5）

| 项 | 状态 | 证据 / 说明 |
|---|---|---|
| 中文思考 A/B 真数据 | ⛔ **blocked-on-external** | 缺 `WORKBUDDY_CN_API_KEY`（网关 401）；`scripts/zh-ab-bench.mjs` 有端到端测试（本地 HTTP 桩）与示例题集，有 key 一条命令即可出表 |
| 上下文「历史折叠」真入口 | 🟡 **待查（已查明本仓路径全部无效）** | `agent/pre-step` 的 messages 不是历史（3.110.0 finding + 3.111.1/3.111.2 守卫）；宿主 `SurfaceOp replace` / `SessionMessageProjection` 是线索（3.110.1）；`ctx.sessions` 探测已就位（3.111.0，`session-probe.json`），**等一次重启/重载**继续 |
| 中文思考两套 verdict 命名 | ✅ done-by-annotation | 3.109.3：`zh-monitor.snapshot().verdictsScope = "passed-only"` + `zh-gate.judgeReasoning` 注释；面板当前不显示 verdicts，纯改名无收益（不做） |
| 破甲升档自检「假绿」 | ✅ done-by-annotation | 3.109.2：selftest 输出明确「人工含 assistant（buildPrefill 逻辑层）/ 真实 payload 无 assistant（跨轮升档走不到，firstStrike 补偿）」 |

> 结论：**代码可推进的审计项已清空**。剩余 = 1 个外部凭据（A/B key）+ 1 个等重启才能继续的宿主入口调查（`ctx.sessions` → `surfaceOp replace`）。
## 2.1 本轮全面复核：从「未做」移入「已修」的（此前已发版但未回填）

| 项 | 状态 |
|---|---|
| 上下文：改写历史三条路径（planInjectionCleanup/planTurnArchival/foldMessages）补回归测试 | ✅ 3.102.2（8 条） |
| 上下文：仲裁池 maxChars+400 与 policy clamp 不联动 | ✅ 3.105.3（laneBase 夹 [800,4000] + 信封计入） |
| 破甲：hcotOnly / profile 对真实注入无影响 | 🟡 3.109.0（`armor.injectSource=policy` 可选生效；默认 layers 不变） |
| 性能：渲染侧观测缺失（LoAF/longtask） | ✅ 3.108.0（PerformanceObserver longtask/event/LCP + 页面显示） |
| 主体：harness `section()` dispose 语义与真实不符（导致 zh 静态段/破甲层注册即释放） | ✅ 3.107.0（host 源码核实 + 两处 effect 修复 + 新测试） |
| 主体：routes.js 死变量 layered / build-client 注释断行 | ✅ 3.107.1 |
| 主体/实机：旧 apply 实例写 zh-monitor.json（3.95.1 vs boot 3.106.0） | ✅ 3.107.2（apply 令牌 guard + verify-live 版本一致性检查）；3.107.3（timer 进程级登记 + 新 apply 清理） |
| 主体：实机验收无固化工具 | ✅ 3.106.0（scripts/verify-live.mjs） |
## 2.2 3.106.0–3.111.3 已修（流水，按版本）

| 版本 | 项 |
|---|---|
| 3.106.0 | `scripts/verify-live.mjs` 实机验收（6 检查 + `--json`） |
| 3.107.0 | **section 句柄被 ctx.effect 立即释放** —— 中文思考静态段 / 破甲层此前实际未生效（宿主源码核实） |
| 3.107.1 | `/armor/policy` 返回 injectedBytes/injectedLayers（死变量 `layered` 接上）+ build-client 注释 |
| 3.107.2 | 旧 apply 实例写 zh-monitor.json（3.95.1 vs 3.106.0）→ apply 令牌 guard + `pid`/`applyAt` + verify-live 版本一致性检查 |
| 3.107.3 | 热重载 timer 泄漏：4 个 setInterval 进程级登记（`__TOOLBOX_APPLY_TIMERS__`）+ 新 apply 清上一批 |
| 3.108.0 | 性能页渲染侧观测（PerformanceObserver longtask/event/LCP） |
| 3.109.0 | `armor.injectSource`（layers 默认 / policy 让 profile、hcotOnly 真正生效） |
| 3.109.1 | 欠账表全面复核（未做→已修 8 条） |
| 3.109.2 | 升档自检假绿诚实化（人工含 assistant vs 真实 payload 无 assistant） |
| 3.109.3 | zh-monitor `verdicts` 口径标注（`verdictsScope: passed-only`） |
| 3.110.0 | 查清 `agent/pre-step` 的 messages 不是历史（`docs/finding-pre-step-messages.md`） |
| 3.110.1–3.110.2 | finding 追加：`SurfaceOp replace`（compaction 用）/ `ctx.sessions` / Session 方法清单 |
| 3.111.0 | `ctx.sessions` 只读探测（`session-probe.json`，等重启后可看） |
| 3.111.1 | `foldArmed` 守卫（pre-step 无 assistant/tool 不折历史） |
| 3.111.2 | `preStepHasHistory` 守卫扩到 `planInjectionCleanup` / `planTurnArchival` |
| 3.111.3 | `harness.call` 网络级错误重试 3 次（修 client.test ECONNRESET flaky） |
## 3. 硬约束（不许越的线）

- 破甲方向只做工程缺陷修复，**不做**增强绕过安全对齐的文本或路线（audit-armor 已划）。
- 外部先例只做证据，不当指令（宿主已标记外部内容）。
- 每条发版走 GitHub 交付模板 v2 的 12 步；`scripts/release.mjs` 幂等。

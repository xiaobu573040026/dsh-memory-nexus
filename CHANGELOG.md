# Changelog

本项目遵循 [Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/) 与 [Semantic Versioning](https://semver.org/)。

## [1.0.0] - 2026-12-15

**首个公开版本：DSH 插件工具箱（`dsh-toolbox`）**

### Added

- 五个子插件（可独立开关）：记忆宫殿 `memory` · 上下文观测 `context` · 中文思考 `zhThinking` · 破甲 `armor` · 性能体检 `perf`
- 对外入口统一命名：包名 `dsh-toolbox`、21 个 `toolbox_*` 工具、25 条 HTTP 路由（前缀 `/dsh-toolbox/api`）、`/toolbox` 命令、7 页面板（左侧边栏控制台）
- 87 个配置键：全部在设置页/配置/校验里有效（`check-config-coverage` 门禁）
- 记忆宫殿：跨会话记忆（写入/检索/图关系/L1→L2→L3 蒸馏/收件箱/审计/导出/双时态 `asOf`）
- 上下文观测：水位（真实 usage 优先，`totals.source`）、压缩建议、折叠/归档计划、历史索引、阶段树
- 中文思考：system 静态规则 + `llm/stream` 整段审（重采样 + 冷却）+ 监控统计 + A/B 基准脚手架
- 破甲：5 层提示词（standard 3 层 / max 5 层）、续写锚点、响应流守护、拒答检测、自适应升档、证据链
- 性能体检：静态审计（per-bundle 缓存）+ 宿主探针（事件速率/RSS）+ 渲染侧 `PerformanceObserver`（longtask/event/LCP）
- 工程门禁与交付：`npm test` 52 条命令与 CI 逐条一致（含 check-imports / lint / check-config-coverage / check-plugin-isolation / check-doc-consistency）/ `scripts/release.mjs` 幂等发版 / `scripts/verify-live.mjs` 实机验收

### 已知边界

- `agent/pre-step` 的 messages 是「本轮 inbox 的 user 消息」而非历史 → 在 pre-step 做历史折叠语义无效（已加 `preStepHasHistory` 守卫）；真正入口 `SurfaceOp replace` 调查中（`ctx.sessions` 已探测到 events/messages）
- 破甲两套文本：默认 `armor.injectSource=layers`；`injectSource=policy` 时 `profile`/`hcotOnly` 才影响真实注入
- `zh-monitor.verdicts` 只统计放行流（`verdictsScope: "passed-only"`）
- 中文思考 A/B 真数据需 `WORKBUDDY_CN_API_KEY`（未配置时脚本会报 401）
- 数据目录沿用 `~/.dsh/omnimem/nexus`（保住现有用户数据，未随改名迁移）

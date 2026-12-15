# 配置命名空间契约

> 目的：回答一个三个月后必须能回答的问题 —— **「改这个键，会不会影响别的子插件？」**

## 一、为什么需要这份契约

`config` 有 **9 棵子树、75 个键**（另有 `enabled` / `dataDir` / `audit` 三个标量）。
它们在全仓库被 20 多个文件读取，但此前**没有任何地方写清哪个键归谁**。

这不是理论风险。同一个「没人写清归属」的问题，2026-12-14 已经造成两处真故障：

| 事故 | 本质 |
|---|---|
| 关掉中文思考，pre-step 仍在注入 | 没人说清 `zhThinking` 归谁管开关 |
| 关掉记忆，systemPrompt 仍在教模型调工具 | 没人说清 `rules` 段归谁 |

## 二、三种角色

| 角色 | 含义 | 谁 |
|---|---|---|
| **owner** | 独占读写。这个子树的语义只由它决定 | memory / contextObserve / zh / armor / perf / core |
| **composition** | 装配层。职责就是「把各子树拼起来」，读全部是本职 | `lib/index.js`、`lib/modules/context/step.js`、`lib/http/routes.js`、`lib/core/state.js`、`lib/core/capabilities.js` |
| **ui** | 渲染层。只读展示 | `lib/client*`、`lib/panel*`、`lib/zh-gate.js` |

**其它文件读别人的子树 = 违规**，除非在门禁的 `POLICY.readers` 里显式登记并写清理由。

## 三、归属表

| 子树 | 键数 | owner | 语义 | 已登记的跨读 |
|---|---|---|---|---|
| `inject` | 10 | memory | 注入包形状与预算（条数/字数/相对分数过滤/置顶） | `state.js`（注入预览）、`step.js`（每轮组装）、`tools/context.js`（预览） |
| `recall` | 15 | memory | 检索参数（半衰期/信任加权/图扩散/向量/融合/MMR） | `step.js`（续写锚点开关） |
| `distill` | 6 | memory | 巩固与收件箱自动接受 | `step.js`（每轮捕获事件） |
| `scopes` | 1 | memory | 作用域读写限制 | — |
| `context` | 8 | contextObserve | 窗口/水位/自动折叠/surface 折叠 | `policy.js`（**按窗口算注入预算**） |
| `zhThinking` | 10 | zh | 中文思考约束参数 | `step.js`（pre-step 兜底注入） |
| `armor` | 14 | armor | 档位/强度/守护/日志 | — |
| `perf` | 4 | perf | 性能观测 | — |
| `modules` | 8 | core | 五个子插件总开关 | 全部只读（共享开关，见下） |

标量 `enabled` / `dataDir` / `audit` 归 core。

## 四、一条重要发现：`step.js` 是隐形的装配层

扫真实读取时发现 `lib/modules/context/step.js` 读了 **6 棵子树**：
`inject` / `recall` / `distill` / `context` / `zhThinking` / `modules`。

它名义上属于「上下文观测」，实际是**每轮 turn 的组装点** —— 注入记忆、算折叠、挂锚点、兜底中文思考。
这就是「子插件隔离」一直很脆的真正原因：

> **隔离不是靠「各自独立」，是靠「只有一个地方把它们拼起来」。**
> 如果拼装逻辑散落在各自的注册回调里，任何人改一处都要同时想五处。

现在把它**显式登记为 composition**，不是给它开后门，是承认它的职责并让这份职责可见。
配套纪律：

- 新的拼装逻辑**只许**加在 composition 层，不许加进 owner 文件的注册回调；
- composition 层每读一棵子树，代码里要有一句注释说明「为什么这里需要它」。

## 五、`modules` 为什么算共享只读

`modules.*` 是五个子插件的总开关，几乎每个模块都要读它判断「我开着吗」。

把它归给 core 并标 `shared: true`，含义是：

- **读**：所有模块都可以读（判断自己是否启用）
- **写**：只有 core（`lib/index.js` 的 `on()` 与配置面板）

这与 `inject` / `recall` 这类「只归一个子插件」的子树不同，别混为一谈。

## 六、门禁

```bash
node scripts/check-config-namespaces.mjs
# ✓ 配置命名空间通过（9 棵子树有归属，101 个文件里无未登记跨读）
```

它查三件事：

| 检查 | 防什么 |
|---|---|
| 每个子树都有归属 | 新增子树忘了登记（比如以后加 `graph` 子树） |
| 登记的子树真实存在 | 陈旧条目（删了子树但没删登记） |
| 无未登记跨读 | **新增一个 core 文件顺手读了别人的 config** —— 两个子插件在没人察觉的地方耦合上 |

### 一个踩过的坑：注释不算读取

第一版门禁直接扫全文，`lib/core/config.js` 立刻报违规 ——
因为它的注释里有一行解释「之前忘了让 normalizeConfig 带出来」的 `cfg.inject.budgetRatio`。

现在按行剥掉注释（行首是 `//` / `*` / `/*`）再匹配。
**教训：静态检查的假阳性会直接毁掉门禁的可信度** —— 一旦有人因为假阳性绕过它一次，这条门禁就废了。

## 七、新增配置键时怎么做

1. 加进 `DEFAULT_CONFIG`（`lib/core/config.js`）**和** `normalizeConfig`（两处都要，否则运行时是 `undefined` —— 这个坑踩过）；
2. 决定归属哪棵子树。**不要新开一棵子树**，除非它真的是一个新子插件；
3. 跑 `node scripts/check-config-namespaces.mjs`；
4. 跑 `node scripts/check-config-coverage.mjs`（要求每个键在 UI 里有对应控件）；
5. 若是跨读，在门禁 `POLICY.readers` 加一行并写理由。

## 八、还没做的

| 项 | 状态 |
|---|---|
| 键名带 namespace 前缀（`memory.inject.maxChars`） | **不做** —— 会破坏用户已有配置，收益不抵成本 |
| 运行时校验「owner 之外有人写了 config」 | 目前只有读的静态检查；写路径只有 `applyPatch`，且只由面板触发 |
| `graph` / `panel` 子树的独立归属 | 现在挂在 `modules` 下，等它们有独立配置项再拆 |


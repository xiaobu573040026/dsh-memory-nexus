# DSH 插件工具箱插件模块化架构

> 2026-12-14 完成重建。目标：**DSH 升级时只改 `lib/host/` 一层，其余代码不动。**

## 一、重建前后对比

| 指标 | 重建前 | 重建后 |
|---|---|---|
| `lib/index.js` | 2693 行（apply 单函数 2367 行） | **1216 行** |
| `lib/tools.js` | 1317 行（21 个工具平铺） | **删除** → `lib/tools/` 7 文件 |
| `lib/panel.html` | 2333 行（单文件内联） | **删除** → `lib/panel/` 5 文件 |
| `lib/client.js` | 3404 行（单体 bundle） | 产物 → 源码 `lib/client/` 19 片段 |
| 宿主 API 调用 | 散落 index.js 与 core/ | **全部收口 `lib/host/`** |
| lint 问题 | 50 处 | **0** |
| 测试文件 | 15 | **22**（新增 7 个模块级） |
| 质量门禁 | 7 | **12** |

## 二、目录结构

```
lib/
  index.js              1216   装配（原 2693）
  host/                  665   ← 唯一允许碰 DSH API 的层
    version.js            51     版本探测（读 runtime.json）
    contract.js          168     103 个事件目录 + mode + diffContract
    probe.js              97     探针工厂
    hooks/                 5 个   pre-step / request / assistant-stream / tools-result / llm-stream
    services/              5 个   systemPrompt / tools / commands / sessionController / webServer
  modules/               965   业务逻辑（不碰宿主 API）
    context/step.js      839     每步钩子主体（记忆注入核心，原在 apply 里 800 行）
    memory/mutations.js  126     面板写入（exportGraphSafe / mutate / inboxAct）
  http/                  704   HTTP 层
    respond.js            58     json / html / readBody
    routes.js            646     25 条路由
  tools/                1512   21 个工具定义
    _shared.js            46     参数构造器 + 输出格式
    memory.js            508     7 个记忆工具
    history.js           234     3 个历史工具
    context.js           225     4 个上下文工具
    inbox.js             259     4 个收件箱/图工具
    meta.js              179     3 个元工具
    index.js              61     聚合 + 统一附加 output
  panel/                1490   控制台页面源码
    shell.html                    骨架（占位符）
    style.css                     434 行样式
    script-1..5.js                5 个脚本块
  client/               3404   客户端 bundle 源码
    00-head.js ... 18-register.js   19 个片段
  client.js             3404   **构建产物**（由 client/ 拼接，勿手改）
  core/                10224   纯逻辑（48 文件，无宿主依赖）
```

### 依赖方向（单向，禁止反向）

```
index.js  →  host/  →  core/
    ↓                    ↑
  modules/  ─────────────┘
    ↓
  http/ · tools/ · commands/
```

规则：

1. `modules/` **不得**出现 `ctx.on(` / `ctx.inject(` / 事件名字符串 —— 只能调 `host/` 暴露的函数
2. `core/` 不得 import 任何 `host/` 或 `modules/`（保持纯函数，可单测）
3. `host/` 可 import `core/`，不得 import `modules/`
4. `index.js` 只做装配与顺序控制

## 三、宿主适配层契约

每个钩子导出统一形状：

```js
export function mount(ctx, handlers) {
  // 内部完成 ctx.on(...)，把宿主签名适配成业务签名
  return { ok: boolean, error?: string };
}
```

业务侧拿到语义化回调，不是宿主原始参数。例如三参数适配：

```js
// host/hooks/assistant-stream.js
ctx.on("agent/assistant-stream", function () {
  const payload = arguments.length >= 3 ? arguments[2] : arguments[0];
  return onChunk(payload);
});
```

宿主改参数位置？只改这一行。

## 四、兼容性收益（实测）

| 场景 | 重建前 | 重建后 |
|---|---|---|
| 某钩子签名变了 | 全文搜 `ctx.on` 逐个判断 | 只改 `host/hooks/<name>.js` |
| 某钩子不触发 | 不知道影响哪些功能 | `host/contract.js` + 能力矩阵直接算出 |
| 升级前预检 | 无 | `diffContract(新版本事件表)` 一眼看出增删 |
| 新增钩子 | 塞进 apply() 继续膨胀 | 加一个 `host/hooks/<name>.js` |

## 五、构建产物与源码的一致性

两个文件是**构建产物**，不手改：

| 产物 | 源码 | 构建 | 校验 |
|---|---|---|---|
| `lib/client.js` | `lib/client/*.js`（19） | `node scripts/build-client.mjs` | `check-client-build.mjs`（npm test 第一步） |
| `lib/panel.html` 已删除 | `lib/panel/*` | 运行时拼接（`lib/panel.js`） | 拼接结果字节级一致 |

`lint.mjs` 里 `BUILD_ARTIFACTS` 白名单只放过 `lib/client.js` 的行数限制，理由写在代码里。

## 六、拆分中固化的坑（都写进代码注释）

| # | 坑 | 后果 / 修法 |
|---|---|---|
| 1 | `agent/assistant-stream` 是 `(carrier, name, payload)` **三参数** | 按 `(payload)` 取会拿到 carrier，`payload.frame` 恒 undefined（历史 bug：frames 恒 0） |
| 2 | 字符串里的标识符被批量替换 | `path: P + "/config"` → `"/shared.config"`。修法：先提取字符串换占位符 |
| 3 | 对象简写 | `{ dataDir, config, at }` → `{ dataDir, shared.config, at }` 非法 |
| 4 | 动态 import 相对路径 | 文件移动后 `./core/x.js` 要改 `../core/x.js` |
| 5 | **API 目录 ≠ 全部事件** | `agent/request` 不在 102 条公开声明里，但宿主源码在用它 |
| 6 | 循环 replace 匹配到自己生成的占位符 | 面板拆分时 `%%SCRIPT1%%` 被第二轮替换掉，只剩 SCRIPT5。修法：单次遍历 |
| 7 | 声明顺序导致 TDZ | `mutate` 在 `createRoutes` 之后定义 → `Cannot access 'mutate' before initialization` |
| 8 | 闭包变量搬迁后变未定义 | step 搬出去后 `ctx` / `config` / `projectScope` / `maintain` / `zhState` 等 11 个逐个补 |

## 七、测试与门禁

**22 个测试文件**（新增 7 个模块级）：

```
host.test.mjs           8   契约 103 事件 / 版本比较 / 探针活对象
host-hooks.test.mjs    12   5 个钩子的签名适配与 fail-open
host-services.test.mjs  7   5 个服务注入 + order 探测四态
smoke.mjs              38   逐个调用全部 21 个工具
zh 24 · armor 7 · hcot 6 · capabilities 7 · facts 4 · refusal 5 · perf 4
routes · conflict · applies · decay 5 · config-merge 2 · client 5 · cli 7
section-order 7 · command 8 · same-origin 9 · manual-budget 3
```

**12 个质量门禁**：

```
check-eol            全部 LF
check-syntax         547 文件（跳过 client 片段，它们不是独立模块）
lint                 230 文件 7 类规则 —— 0 问题
check-client-build   产物 === 源码拼接
check-panel-script   5 个面板脚本 vm 编译
check-config-coverage 85 个配置键 UI 覆盖 100%
check-ui-colors      视觉规则
check-ui-wiring      25 路由 ↔ 37 前端调用，无死链
check-ci-coverage    npm test 34 项全在 CI
check-doc-consistency CHANGELOG / package / smoke 一致
check-dead-exports   导出后零引用
check-field-chain    字段链完整性
```

## 八、角色分层：owner / composition / ui（2026-12-15 补）

把代码拆成文件不等于拆成模块。真正决定「能不能各自迭代」的是**谁有权拼装**。

| 角色 | 谁 | 权力 | 约束 |
|---|---|---|---|
| **owner** | 五个子插件各自的实现文件 | 独占读写自己的 config 子树与数据文件；决定自己什么时候注册 | 不许读别人的子树（除登记过的跨读） |
| **composition** | `lib/index.js`、`lib/modules/context/step.js`、`lib/http/routes.js`、`lib/core/state.js`、`lib/core/capabilities.js` | 把各子树拼起来，读全部合法 | 每读一棵别人的子树，代码里要有一句「为什么这里需要它」 |
| **ui** | `lib/client*`、`lib/panel*`、`lib/zh-gate.js` | 只读展示 | 不写服务端状态 |

### 这条分层是从事故里长出来的

2026-12-14 查出两处「关掉子插件它还在干活」，结构上的共同原因是：
**注册逻辑散落在各自模块的回调里，而拼装点（`step.js`）同时承担了 6 棵子树的读取**。

所以不是「每个模块管好自己」就够了，而是要说清：**谁在拼、拼的时候可以看谁。**

### 三个强制点

| 机制 | 门禁 | 文档 |
|---|---|---|
| 谁占了哪块地（prompt 段/工具/路由/钩子/数据文件） | `check-plugin-isolation.mjs` + `claims.js` | `docs/injection-matrix.md` §九 |
| 谁拥有哪个 config 子树 | `check-config-namespaces.mjs` | `docs/config-namespaces.md` |
| 关掉之后是否真没痕迹 | `check-plugin-isolation.mjs`（7 组开关 × 4 类断言） | `docs/injection-matrix.md` §八 |

## 九、文档地图（先看哪份）

| 你想知道 | 看这份 |
|---|---|
| 整体机制有哪些、闭环了没 | `docs/mechanism-map.md` |
| 注入会不会重复、关掉会不会残留 | `docs/injection-matrix.md` |
| 改某个 config 键会不会影响别的子插件 | `docs/config-namespaces.md` |
| 为什么某个设计「看起来像没做完」 | `docs/adr/` |
| 技术路径与外部先例 | `docs/tech-paths.md` |
| 宿主契约与兼容 | `docs/host-capabilities.md`、`docs/host-hooks-0.3.0.md` |
| 界面规范 | `docs/style.md`、`docs/ui-rules.md` |

**读的顺序建议**：mechanism-map（为什么）→ injection-matrix（怎么保证不互相踩）→ ADR（为什么这样而不是那样）。


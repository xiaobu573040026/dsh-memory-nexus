# 宿主提供了什么：基于真实源码的能力清单

> **2026-12-14 修订（重要）**：
>
> 本文件第一版写错了版本 —— 我用的是 `dsh-purge` 的 fixture，那份 dump 来自
> `@deepseek-ai/dsh-agent-loop` **0.2.2-rc.1**。而本机实际运行的是 **`0.3.0-rc.1`**
> （证据：`~/.dsh/dsh-runtimes/dsh-primary-runtime/runtime.json` 的 `desktopVersion`）。
>
> **我一直在对 0.2.x 分析 0.3.x 的行为。** 现在换成真实 0.3.0-rc.1 的包重做：
> `npm pack @deepseek-ai/dsh-agent-loop@0.3.0-rc.1`（38 个文件，含 `lib/index.js` 完整实现）。

## 零、真实钩子清单（0.3.0-rc.1，从 dist 提取）

**三种分发方式，能力完全不同**：

| 方式 | 钩子 | 能力 |
|---|---|---|
| `waterfall` | `agent/pre-step` | **能改返回值**（messages） |
| `waterfall` | `agent/request` | **能改返回值**（请求配置；provider/model/reasoningEffort 不许改，改了抛错） |
| `waterfall` | `agent/request-error` | 能改错误处理 |
| `serial` | `agent/turn-stopping` | 串行介入轮结束 |
| `emit` | **`agent/assistant-stream`** | **能看每个 chunk（回调签名 3 参数！），不能改** |
| `emit` | `agent/error` / `agent/status` | 只读通知 |

另有会话/工具侧事件：`turn/start`、`turn/end`、`session/event`、`session/end-seed`、`tool/result`。

### 这一条推翻了我之前的结论

第一版写着「宿主只给一个钩子」——**错的**。当时我只看到一个 fixture 片段里出现过 `agent/pre-step`。
真实 0.3.0-rc.1 有 **3 个 waterfall + 1 个 serial + 多个 emit**。

### `agent/assistant-stream` 的帧结构（源码）

```js
start: { type: "start", attemptId, revision, turn, step }
chunk: { type: "chunk", attemptId, revision, index, time, chunk }   // ← token 级
end:   { type: "end", attemptId, revision, index, outcome: { kind: "committed", eventType, seq } }
```

**所以「监控思考语言」是能做的** —— 已实现为 `lib/core/zh-monitor.js`：
统计 `reasoning` 与 `answer` 各自的中英文比例，落盘到 boot-probe 的 `zh-monitor` 阶段。

**但仍然不能「当场纠正」**：`emit` 是单向广播，没有返回值可改。

---

## 以下为第一版内容（基于 0.2.2-rc.1），钩子清单以第零节为准

> 2026-12-14 写。**这份文档的依据是宿主源码，不是探测结果。**
>
> 之前我一直在运行时挂 12 个候选钩子名去试探（`llm/stream`、`llm/complete`、…），
> 探到哪个算哪个。这是猜，不是查。
>
> 现在有源码了：`kingcharleslzy-ai/dsh-purge`（17,684★）的 `NOTICE.md` 说明它把
> `@deepseek-ai/dsh-agent-loop` 0.2.2-rc.1 的方法体 dump 成了契约测试 fixture
> （`test/fixtures/agent-loop-022-native.json`，MIT，5,630 字节）。
> 里面含 `turn()` 与 `preStep()` 两个方法的完整实现。


## 零之一、`agent/assistant-stream`：**不是宿主不投递，是我读错了参数位置**（2026-12-14 更正）

> **这一节原来写错了，留档说明为什么错。**
> 原文结论是「挂上了，宿主不投递」，并据此判定「中文思考监控不可实现」。
> 后来去读 `@deepseek-ai/dsh-agent@0.3.0-rc.1` 的 `lib/types/dispatch.js`，发现真相。

### 真正的实现（源码）

```js
emit(name, payload) {
  const args = [carrier, name, fused(payload)];
  const callbacks = ctx.events.dispatch('emit', args);
  for (const callback of callbacks) {
    const returned = callback(...args);        // ← 三个位置参数
  }
}
```

**两类事件的回调签名不一样**：

| 类型 | 签名 | 例子 |
|---|---|---|
| `waterfall` | `(payload, next)` ← cordis 包装好 | `agent/pre-step`，一直能用 |
| `emit` | **`(carrier, name, payload)`** ← 手工展开 | `agent/assistant-stream` |

我按 `(payload) => payload.frame` 写的 → **`payload` 实际是 `carrier`** → `carrier.frame` 恒 `undefined`
→ 每一帧都被当空帧丢掉 → `frames: 0`。

**所以「host 不投递」和「我读错参数」在现象上完全一样**（都是 frames=0）。
区分它们只能读源码 —— 这正是我一直在推的那件事。

### 修法

```js
function onEmitArgs(...args) {
  const payload = args.length >= 3 ? args[2] : args[0];   // 兼容两种
  onFrame(payload && payload.frame);
}
```

离线验证：三参数签名取到 `chunk`（cjk 6 / sample 中文），单参数签名也能取到。

### 结论更正

| 需求 | 更正前 | **更正后** |
|---|---|---|
| 统计思考语言比例 | ❌ 「宿主不投递」 | **✅ 可以**（前提是签名对） |
| 发现英文当场纠正 | ❌ | **仍然 ❌**（emit 无返回值，改不了） |

**「监控」能做，「纠正」仍然做不到。** 这条界线没变，变的只是前半句。
## 一、`turn()` —— agent 的主循环（真实源码）

```js
async turn() {
  if (this.phase.kind !== "running") throw ...;
  const turn = phase.turn + 1;
  this.session.append("turn/start", { turn });
  let turnEnds = null;
  let target = "next-turn";
  while (true) {
    const step = phase.step + 1;
    const decision = await this.preStep(target, { turn, step });
    if (decision.kind === "reject") { turnEnds = { kind: "blocked" }; return false; }
    try {
      if (turnEnds && decision.messages.length === 0) break;
      if (phase.step === 0 && decision.messages.length === 0) { turnEnds = { kind: "completed" }; ... }
      ...
    }
  }
}
```

**三条硬事实**：

1. **`preStep` 在 `while (true)` 里** —— 一个 turn 有多个 step（工具调用后继续），**每步都调一次**。
   所以注入不是「每轮一次」，是「每步一次」。
2. **`decision.kind === "reject"` 会中止整轮**（`turnEnds = blocked`）—— 这是插件唯一能「拦」的动作。
3. **`turn/start` 是宿主自己写的会话事件** —— 插件不经手。

## 二、`preStep()` —— 唯一的注入点（真实源码）

```js
async preStep(target, position) {
  const signal = this.phase.abort.signal;
  const claimed = this.inbox.claim(target, position.turn);      // ← messages 的来源
  const selection = this.model.current();
  const toolSet = await this.loopCtx.tools.resolve({ ... });
  try {
    const assembly = await this.loopCtx.systemPrompt.assemble({ ... });   // ← systemPrompt 在这里组装
    const decision = await this.dispatch.waterfall("agent/pre-step", {
      messages: claimed, ...position, signal, modelSelection: selection
    }, () => {
      const sections = renderContextSections(assembly);
      const context = this.runtimeContext.project(joinContextSections(sections), sections);
      return Promise.resolve({
        kind: "enter",
        messages: context === void 0 ? claimed : [...claimed, context]
      });
    });
    if (decision.kind === "reject") { toolSet.dispose(); return decision; }
    return { ...decision, assembly, selection, toolSet };   // ← decision 被原样采用
  } catch (error) { toolSet.dispose(); throw error; }
}
```

**四条硬事实**：

1. **`messages: claimed`** = `inbox.claim(target, turn)` —— **只有本轮 claim 到的消息，不含上一轮 assistant**。
2. **`return { ...decision, ... }`** —— `decision.messages` **被原样采用，没有 role 白名单校验**。
3. **`systemPrompt.assemble(...)` 在 waterfall 之前** —— section 里的文本**必定进入**最终请求。
4. **`waterfall` 只有一个** —— `agent/pre-step`。**没有 `llm/stream`，没有第二个钩子。**

## 三、能力清单（可查证）

| 想要做的事 | 能不能 | 依据 |
|---|---|---|
| 往系统提示里加常驻规则 | ✅ | `systemPrompt.assemble` 在 waterfall 前 |
| 每步改 messages（注入消息） | ✅ | `decision.messages` 被原样采用 |
| 每步一次（不是每轮） | ✅ | `preStep` 在 `while (true)` 里 |
| 中止整轮 | ✅ | `kind: "reject"` → `turnEnds = blocked` |
| **看到模型正在生成的内容** | ❌ | `preStep` 在**生成之前**，之后没有钩子 |
| **看到 reasoning（思考）** | ❌ | reasoning 不进 messages；preStep 拿不到 |
| **拦流、丢弃英文重发** | ❌ | 没有 `llm/stream`；**这是 `zh-gate` 死掉的原因** |
| **拿上一轮的 assistant 输出** | ❌ | `inbox.claim(target, turn)` 只给本轮 |
| 拿会话历史 | ⚠️ 绕路 | 只能读 `~/.dsh/sessions/*/session.v4.jsonl.zstd`（zstd，全量解压 7.9MB/2.6MB） |

## 四、这份清单直接判死了三件事

### 1. 「实时发现英文思考并纠正」不可实现

要「发现英文」必须能看到生成的 token；要「纠正」必须能丢弃重发。
两件事都依赖 `llm/stream`，**宿主没有**。

**能做的上限**：`systemPrompt` 常驻约束（每步都在请求里），影响**模型选择用哪种语言推理**。
效果未知，但这是唯一路径。

### 2. 拒答升档 / 多轮渐进不可实现（不付代价的话）

需要「上一轮被拒」这个信息，`preStep` 拿不到。
唯一绕路是解压会话日志：实测一个会话 **2.6MB 压缩 → 7.9MB 明文 → 3,319 行**，
而且**不能缓存**（要的正是上一轮刚写进去的）。每步多 150ms+，不可接受。

### 3. `role: "assistant"` 注入会写坏会话

宿主把注入落成 `type="user/message"` 事件，该事件不变量是 `data.role === "user"`。
一条违规让整份会话判 corrupt（实测报错：`session event at seq 18491 message must have role "user"`）。

**所以 assistant 预填这条路在本宿主上是关的** —— 不是没试过，是试过并且知道后果。

## 五、还剩哪些没查

| 项 | 状态 |
|---|---|
| `dispatch.waterfall` 支持哪些钩子名（完整注册表） | **未知** —— 我只看到 `agent/pre-step` 一处调用 |
| `decision` 接受哪些 `kind` 值 | 已知 `enter` / `reject`；有无第三种未知 |
| `systemPrompt.assemble` 的 section 去重/排序规则 | 只知 `order` 数值，冲突行为未测 |
| 宿主是否在别的包（非 agent-loop）里挂了别的钩子 | **未知** —— 需要读 `@deepseek-ai/dsh-*` 全量源码 |

**要继续深入，需要拿到完整的 `@deepseek-ai/dsh-agent-loop` 包**。
npm 上只有 0.1.x / 0.3.x 系列，**没有 0.2.2-rc.x**（内嵌版本，未公开）。
本机 `AppData\Local\Programs\DeepSeekRuntime` 在运行时读不到（ENOENT，疑似 ACL/沙箱限制）。

## 六、结论一句话

**宿主只给一个钩子：`agent/pre-step`，每步一次，可改 messages、可中止，看不到生成过程。**
所有「实时干预生成」的能力（中文思考闸门、流守护、编码绕检）**在这个宿主上都没有载体**。

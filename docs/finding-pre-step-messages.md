# 发现：`agent/pre-step` 的 messages 不是「历史」，是**本轮待追加的 user 消息**

日期：2026-12-15 · 版本：v3.110.0 · 证据来源：宿主 `dsh-agent-loop` 源码 `src/agent.ts`

## 源码证据

```ts
private async preStep(target: InboxTarget, position: { turn: number; step: number }): Promise<PreparedStep> {
  const claimed = this.inbox.claim(target, position.turn)         // ← 本轮 inbox 里要投递的消息
  ...
  const decision = await this.dispatch.waterfall(
    'agent/pre-step',
    { messages: claimed, ...position, signal, modelSelection: selection },
    () => Promise.resolve({ kind: 'enter', messages: context === undefined ? claimed : [...claimed, context] }),
  )
  ...
}
```

再看 `decision.messages` 怎么被消费（agent.ts 约 446 行）：

```ts
if (firstAttempt) {
  for (const message of decision.messages) {
    if (message.source.kind === 'runtime-context') { ... this.session.append('user/message', context, ...) }
    else { this.session.append('user/message', message, { surfaceOp: 'append' }) }
  }
}
```

**两条事实**：
1. `payload.messages` 是 `inbox.claim()` 的返回值 —— 本轮新投递的消息（不是模型上下文历史）。实测 `boot-probe.roles = ["user","user","user"]`、`messageCount 3`、`hasToolboxInject 0` 与之吻合。
2. `decision.messages` 的每一条都会被 `session.append('user/message', …)` **追加**到会话 —— 它是「本轮要写入的 user 消息」，不是「历史数组」。

## 因此（对DSH 插件工具箱的影响）

- 我们原来假设「pre-step 的 messages = 模型历史」，于是在里面做 `planInjectionCleanup` / `planTurnArchival` / `foldMessages` 改写 —— **语义无效**：宿主只是把改过的对象当作新的 user 消息 append，模型看到的会话历史（由 session 维护）不会因此改变。
- `boot-probe` 里的 `foldApplied: false / note: 宿主没采用我们改写的数组` 的**真正原因不是宿主拒绝**，而是这条路本身不是历史入口。
- 我们 add 的「改写后换 id（fold-<archiveId>-）」「[[NXFOLD:]] 标记」如果被 append，反而可能作为正常 user 消息进入会话历史（只在真的 fold 触发时发生；目前 foldApplied=false 所以未发生）。

## 待办（下一轮）

- 找真正的「历史」入口：`session` 的 compaction/surface API（例如 `surfaceOp` 的语义、`session.append` 以外的方法）或宿主是否暴露 compaction 钩子。
- 在找到之前：把 pre-step 里的历史折叠路径标注为「不生效（不是历史入口）」，避免面板/日志误报「已折叠」。

## 追加（同日）：真正的「历史改写」入口线索 —— `SurfaceOp replace`

读 `dsh-session/src/types.ts`：

```ts
export type SurfaceOp =
  | 'append'
  | { op: 'replace'; startSeq: SessionSeq; endSeq: SessionSeq }
```

注释原文：「`{ op: 'replace', startSeq, endSeq }`: replaces surface nodes from `startSeq` (inclusive) through `endSeq` (inclusive) with this node. … **Used by compaction**; any surface-replacing producer may use it.」

以及 `surface.ts` 里的 `SessionMessageProjection`：「Pure interpretation of one plugin-owned event that changes existing message content.」

→ 宿主**确实有**「替换/改写已有消息」的机制：`Session.append(type, payload, { surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs })`。
下一步（下一轮）：确认插件能否拿到 `session` 句柄（`ctx.session`？服务名？）以及 `startSeq/endSeq` 从哪取得（可能 `session.surface()` / `SessionLogOffset`）。

## 追加 2（同日）：`ctx.sessions` 是可用服务名 —— 实现路径已成型

- `dsh-session/src/index.ts` 开头：「This package provides no service: the Session Store plugin provides `ctx.sessions`.」
- `SessionStore` 方法（store.ts）：`registerMessageProjection` / `enter` / `announce` / `flush` / `get` / `list`
- `Session` 方法（session.ts）：`eventAt` / `snapshotEvents` / `readEvents` / `ownEvents` / `isOwnSeq` / `append` / `requestHeader` / `requestContext` / `toolHistory` / `deriveMessages` / `deriveEventMessage`

→ 下一轮实现路径：`ctx.sessions.get(sessionId)` → `snapshotEvents()` / `deriveMessages()` 拿 seq → `session.append([{ …, intent: { surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs } }])`；
或注册 `registerMessageProjection(projection)`（plugin-owned event 改变已有消息）。

## 验证（2026-12-15 20:52 重启之后）

`v1.3.1` 修了 `sessionIdFromPayload`（加 `payload.agent.id` 候选）。重启后第一次 pre-step 写出的 `~/.dsh/omnimem/toolbox/session-probe.json`：

- `sessionId: session-6f155358-e378-4c89-942d-a125a9c5bcbf`，`sessionFound: true`
- `events: 17827`，`seqRange: [0, 17826]`
- `messages: 90`（`deriveMessages()` 的条数）
- `eventTypes` 全表（assistant/message 1754 · tool/result 1682 · tool/call 1668 · user/message 807 · compaction/* 共 37 条 …）
- `surfaceSamples`：user / assistant / tool 的 seq 与 dataKeys（user: content/source/role/id；assistant: turn/step/message/usage/stream）

→ 「`payload.agent.id` 就是 session id」被验证；`ctx.sessions.get(sid)` + `snapshotEvents()` + `deriveMessages()` 全部跑通。
**下一步**：用这个句柄做 `surfaceOp: { op: 'replace', startSeq, endSeq }` 的**只读预演**（不改历史）→ 再做一个最小的「真折叠」开关。

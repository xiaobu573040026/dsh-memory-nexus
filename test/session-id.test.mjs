/*
 * sessionIdFromPayload 的候选来源（v1.3.1，2026-12-15）。
 *
 * 背景：12-15 的 session-probe-step.json 恒为 phase=no-sid ——
 * 宿主 agent-loop 的 preStep waterfall payload 是
 *   { messages, turn, step, signal, modelSelection, agent }
 * （dsh-agent-loop src/agent.js preStep：dispatch.waterfall("agent/pre-step", { messages: claimed, ...position, signal, modelSelection }) + 派发器补的 agent）
 * 没有 payload.sessionId；而 payload.agent 是 ReactLoopAgent 实例，字段是 id / session / options…
 * 它与 session 同身份（agent 与 session 共用同一个 id）→ payload.agent.id 就是 session id。
 * 旧候选数组（agent.sessionId / session.id / turn.sessionId / payload.sessionId）全部 undefined → 恒 no-sid。
 * 这条测试锁住新候选的顺序与格式校验。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { sessionIdFromPayload } from "../lib/index.js";

test("payload.agent.id 是 session id（2026-12-15 主路径）", function () {
  assert.equal(sessionIdFromPayload({ agent: { id: "session-abc123" } }), "session-abc123");
});

test("payload.agent.session.id / sessionId 也认", function () {
  assert.equal(sessionIdFromPayload({ agent: { session: { id: "session-via-session" } } }), "session-via-session");
  assert.equal(sessionIdFromPayload({ agent: { session: { sessionId: "session-via-sid" } } }), "session-via-sid");
});

test("旧候选不回归：payload.sessionId / turn.sessionId / session.id", function () {
  assert.equal(sessionIdFromPayload({ sessionId: "session-1" }), "session-1");
  assert.equal(sessionIdFromPayload({ turn: { sessionId: "session-2" } }), "session-2");
  assert.equal(sessionIdFromPayload({ session: { id: "session-3" } }), "session-3");
});

test("优先级：agent.session.id 先于 agent.id", function () {
  assert.equal(sessionIdFromPayload({ agent: { id: "session-agent", session: { id: "session-inner" } } }), "session-inner");
});

test("格式校验：不以 session- 开头的值一律丢弃", function () {
  assert.equal(sessionIdFromPayload({ agent: { id: "agent-xyz" } }), null);
  assert.equal(sessionIdFromPayload({ sessionId: "nope" }), null);
  assert.equal(sessionIdFromPayload(null), null);
  assert.equal(sessionIdFromPayload({}), null);
});

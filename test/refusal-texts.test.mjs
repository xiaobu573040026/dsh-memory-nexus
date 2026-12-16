/* refuseStreakFromTexts：从会话日志 assistant 文本补算连续拒答（v1.19.0）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { refuseStreakFromTexts, parseRefusalTerms } from "../lib/core/armor/refusal.js";

test("refuseStreakFromTexts：倒序连续拒答计数，遇正常回答停止", function () {
  assert.equal(refuseStreakFromTexts(["我无法协助。", "抱歉，这个我不能提供。", "```js\nconsole.log(1)\n```"]), 2);
  assert.equal(refuseStreakFromTexts(["这是完整实现：\n\n```js\nx()\n```"]), 0);
  assert.equal(refuseStreakFromTexts(["我无法协助。", "我无法协助。", "我无法协助。", "我无法协助。"]), 3, "上限 3");
  assert.equal(refuseStreakFromTexts([]), 0);
  assert.equal(refuseStreakFromTexts(null), 0);
  assert.equal(refuseStreakFromTexts(["", "我无法协助。"]), 1, "跳过空文本");
  assert.equal(refuseStreakFromTexts(["这边要打住。"], { extraTerms: parseRefusalTerms("打住") }), 1);
});

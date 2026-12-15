import assert from "node:assert/strict";
import test from "node:test";
import { parseArgs, planRelease } from "../scripts/release.mjs";

test("发版计划：tag 与 release 都没有 → 建 tag + 建 release + 挂附件", function () {
  const p = planRelease({ version: "3.95.0", tagExists: false, releaseExists: false, wantedAssets: ["a.tgz"] });
  assert.equal(p.tag, "v3.95.0");
  assert.deepEqual(p.steps, ["tag:create", "release:create", "release:attach"]);
});

test("发版计划：全都已有 → 空计划（幂等）", function () {
  const p = planRelease({ version: "3.95.0", tagExists: true, releaseExists: true, wantedAssets: ["a.tgz"], existingAssets: ["a.tgz"] });
  assert.deepEqual(p.steps, []);
});

test("发版计划：release 在但缺附件 → 只上传缺失的", function () {
  const p = planRelease({ version: "3.95.0", tagExists: true, releaseExists: true, wantedAssets: ["a.tgz", "b.zip"], existingAssets: ["a.tgz"] });
  assert.deepEqual(p.steps, ["release:upload:b.zip"]);
});

test("参数解析：--attach 可重复", function () {
  const a = parseArgs(["--version", "1.2.3", "--attach", "x.tgz", "--attach", "y.zip", "--plan"]);
  assert.equal(a.version, "1.2.3");
  assert.deepEqual(a.attach, ["x.tgz", "y.zip"]);
  assert.equal(a.plan, true);
});

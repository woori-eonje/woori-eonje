import test from "node:test";
import assert from "node:assert/strict";
import { markSubmission, recentlySubmitted } from "../app/invite/[token]/submission.ts";

test("직접 접근이나 다른 모임은 저장 성공으로 표시하지 않고 성공 직후의 링크만 구별한다", t => {
  let now = 100;
  t.mock.method(Date, "now", () => now);
  assert.equal(recentlySubmitted("first"), false);
  markSubmission("first");
  assert.ok(recentlySubmitted("first"));
  assert.equal(recentlySubmitted("second"), false);
  now += 60_000;
  assert.equal(recentlySubmitted("first"), false);
});

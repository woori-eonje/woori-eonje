import test from "node:test";
import assert from "node:assert/strict";
import { parseDraft, encodeDraft } from "../lib/meetingDraft.ts";

const data = {
  name: "금요일", desc: "모임", kind: "friend", duration: 2, range: "evening",
  from: new Date(2027, 2, 8), to: new Date(2027, 2, 10), due: new Date(2027, 2, 8),
  customStart: "09:00", customEnd: "22:00", useSpecificDates: true, selectedDates: ["2027-03-08"],
};

test("작성 단계, 날짜와 당일 마감 시각을 복원하고 다른 세션에서는 무시한다", () => {
  const raw = encodeDraft(data, 3, "17:30", "session");
  assert.deepEqual(parseDraft(raw, "session"), { data, step: 3, dueTime: "17:30" });
  assert.equal(parseDraft(raw, "next"), null);
  assert.equal(parseDraft("invalid", "session"), null);
  assert.equal(parseDraft(encodeDraft(data, 4, "", "session"), "session"), null);
});

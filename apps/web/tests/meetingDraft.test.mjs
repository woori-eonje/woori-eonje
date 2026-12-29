import test from "node:test";
import assert from "node:assert/strict";
import { parseDraft, encodeDraft } from "../lib/meetingDraft.ts";

const data = {
  joinAsParticipant: false, name: "금요일", desc: "모임", kind: "friend", duration: 2, range: "evening",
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

test("참여 선택을 그대로 복원하고 예전 임시 저장은 참여를 기본으로 한다", () => {
  for (const joinAsParticipant of [true, false, undefined, "false"]) {
    const raw = encodeDraft({ ...data, joinAsParticipant }, 1, "", "session");
    const draft = parseDraft(raw, "session");
    if (typeof joinAsParticipant === "string") assert.equal(draft, null);
    else assert.equal(draft.data.joinAsParticipant, joinAsParticipant ?? true);
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { meetingInfoChanges } from "../lib/meetingInfo.ts";

const meeting = { title: "저녁 모임", description: "강남역", responseDeadline: "2026-12-19T08:30:59.000Z" };
const deadline = "2026-12-19T17:30:00+09:00";

test("같은 마감 분은 시간대와 초가 달라도 변경하지 않는다", () => {
  assert.deepEqual(meetingInfoChanges(meeting, " 저녁 모임 ", "강남역", deadline), {});
  assert.deepEqual(meetingInfoChanges(meeting, " 새 제목 ", "강남역", deadline), { title: "새 제목" });
});

test("설명을 지우면 null을 보내고, 변경한 마감만 전송한다", () => {
  const next = "2026-12-19T17:31:00+09:00";
  assert.deepEqual(meetingInfoChanges(meeting, meeting.title, " ", deadline), { description: null });
  assert.deepEqual(meetingInfoChanges(meeting, meeting.title, meeting.description, next), { responseDeadline: next });
});

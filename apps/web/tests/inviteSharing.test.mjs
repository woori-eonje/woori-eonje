import assert from "node:assert/strict";
import test from "node:test";
import { shareCard } from "../lib/inviteSharing.ts";

const meeting = { title: "저녁 모임", status: "COLLECTING", participantCount: 3, respondedCount: 1,
  inviteUrl: "https://example.com/invite/test", responseDeadline: "2027-01-12T08:00:00Z",
  description: "private", participants: ["nickname"] };
const now = Date.parse(meeting.responseDeadline) - 1;

test("마감 전 미응답자 수와 링크를 공유하고 참여자와 설명은 제외한다", () => {
  const card = shareCard(meeting, "reminder", now);
  assert.match(card.text, /2명이/);
  assert.match(card.text, /17:00/);
  assert.equal(card.link.mobileWebUrl, meeting.inviteUrl);
  assert.doesNotMatch(JSON.stringify(card), /private|nickname/);
  assert.equal(shareCard(meeting, "reminder", now + 1), null);
  assert.equal(shareCard({ ...meeting, respondedCount: 3 }, "reminder", now), null);
});

test("확정 카드에는 한국 시간과 재발급된 링크를 포함한다", () => {
  assert.equal(shareCard(meeting, "result", now), null);
  const confirmed = { ...meeting, status: "CONFIRMED", inviteUrl: "https://example.com/invite/fresh",
    confirmedStartAt: "2027-01-15T09:00:00Z", confirmedEndAt: "2027-01-15T10:00:00Z" };
  const result = shareCard(confirmed, "result", now);
  assert.match(result.text, /18:00 – 19:00/);
  assert.equal(result.buttons[0].link.webUrl, confirmed.inviteUrl);
  assert.equal(shareCard(confirmed, "reminder", now), null);
});

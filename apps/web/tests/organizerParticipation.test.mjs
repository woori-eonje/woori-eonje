import test from "node:test";
import assert from "node:assert/strict";
import { organizerResponse, memberResponse, participationFields, responsePath, canOpenResponse } from "../lib/organizerParticipation.ts";

test("배포 전에는 사용자의 선택과 관계없이 기존 요청 형식을 유지한다", () => {
  for (const join of [true, false]) {
    assert.deepEqual(participationFields(false, join), {});
    assert.deepEqual(participationFields(true, join), { joinAsParticipant: join });
  }
});

test("생성·상세의 본인 참여 필드만 사용하고 미참여·구버전·불완전한 응답은 제외한다", () => {
  const participant = { participantId: 18, guestName: "달", hasResponded: false };
  for (const myParticipation of [null, undefined, {}, { ...participant, hasResponded: "false" }]) {
    assert.equal(organizerResponse({ myParticipation, participantCount: 10, respondedCount: 3 }), null);
  }
  assert.equal(organizerResponse({}), null);
  const input = organizerResponse({ myParticipation: participant, respondedCount: 5 });
  assert.equal(input.label, "내 시간 입력하기");
  assert.deepEqual(input.participant, { participantId: 18, guestName: "달", editToken: null });
  assert.equal(organizerResponse({ myParticipation: { ...participant, hasResponded: true } }).label, "내 응답 수정");
});

const member = { participantId: 41, guestName: "별", version: 0, items: [] };

test("다른 기기에서도 서버가 확인한 회원 ID와 이름으로 시간 선택을 연다", () => {
  assert.deepEqual(memberResponse(member), {
    participant: { participantId: 41, guestName: "별", editToken: null },
    responded: false,
    label: "내 시간 입력하기",
  });
});

test("불가 응답만 있어도 수정으로 안내하고 30자 닉네임을 보존한다", () => {
  const guestName = "가".repeat(30);
  const result = memberResponse({ ...member, guestName, items: [{ slotId: 3, status: "UNAVAILABLE" }] });
  assert.equal(result.participant.guestName, guestName);
  assert.equal(result.responded, true);
  assert.equal(result.label, "내 응답 수정");
});

test("잘못된 본인 응답을 참여 정보로 저장하지 않는다", () => {
  for (const invalid of [{ participantId: 0 }, { participantId: 1.1 }, { guestName: " " }, { items: null }]) {
    assert.throws(() => memberResponse({ ...member, ...invalid }));
  }
});

test("초대 토큰만 추출해 현재 웹의 시간 선택으로 이동한다", () => {
  assert.equal(responsePath("https://woori-eonje.app/invite/abc-123?ref=share"), "/invite/abc-123/time-select");
  assert.equal(responsePath("/invite/new_token/"), "/invite/new_token/time-select");
  for (const bad of ["/invite/", "/invite/abc/other", "/meetings/1", "/invite/%2Fbad"]) {
    assert.equal(responsePath(bad), null);
  }
});

test("응답 마감 시각부터 진입을 차단하고 잘못된 마감값도 거부한다", () => {
  assert.equal(canOpenResponse(101, 100), true);
  assert.equal(canOpenResponse(100, 100), false);
  assert.equal(canOpenResponse(99, 100), false);
  assert.equal(canOpenResponse(NaN, 100), false);
});

// node --experimental-strip-types --test tests/meetingTime.test.mjs (Node 22.6+)
import assert from "node:assert/strict";
import test from "node:test";
import { canConfirm, deadlineError, deadlineISO, firstCandidate, slotIds, timeRangeError, toYMD } from "../lib/meetingTime.ts";

const first = new Date(2026, 11, 19);
const now = Date.parse("2026-12-19T10:00:00+09:00");

test("특정 날짜는 선택 순서와 무관하게 가장 이른 날을 사용한다", () => {
  const dates = ["2026-12-21", "2026-12-19"];
  assert.equal(toYMD(firstCandidate(new Date(2026, 11, 16), dates)), "2026-12-19");
  assert.equal(dates[0], "2026-12-21");
  assert.equal(firstCandidate(first, []), undefined);
  assert.equal(firstCandidate(first), first);
});

test("당일 마감은 현재보다 늦고 첫 후보 시작보다 빨라야 한다", () => {
  const error = (time) => deadlineError(deadlineISO(first, time), first, "18:00", now);
  for (const time of ["", "09:59", "10:00", "18:00", "18:01", "23:59"]) assert.ok(error(time));
  for (const time of ["10:01", "17:59"]) assert.equal(error(time), null);
  assert.ok(deadlineError(deadlineISO(first, "17:59"), first, "18:00", now + 479 * 60_000));
});

test("분 단위 마감이 가능한 마지막 순간을 구분한다", () => {
  const cutoff = deadlineISO(first, "17:59");
  assert.equal(deadlineError(cutoff, first, "18:00", Date.parse(cutoff) - 1), null);
  assert.ok(deadlineError(cutoff, first, "18:00", Date.parse(cutoff)));
});

test("마감일 상한은 첫 후보 기준이며 전날 23:59 KST는 허용한다", () => {
  const before = deadlineISO(new Date(2026, 11, 18), "23:59");
  assert.equal(before, "2026-12-18T23:59:00+09:00");
  assert.equal(deadlineError(before, first, "00:00", Date.parse(before) - 1), null);
  assert.ok(deadlineError(deadlineISO(new Date(2026, 11, 20), "23:59"), first, "18:00", now));
});

test("시작 시각과 같거나 이미 시작했거나 시각을 알 수 없는 추천은 확정할 수 없다", () => {
  const start = "2026-12-19T01:00:00Z";
  assert.equal(canConfirm(start, now - 1), true);
  assert.equal(canConfirm(start, now), false);
  assert.equal(canConfirm(start, now + 1), false);
  assert.equal(canConfirm("invalid", now), false);
});

test("자정 넘김과 같은 날의 길이 부족을 구분한다", () => {
  assert.match(timeRangeError("22:00", "01:00", 2), /자정/);
  assert.match(timeRangeError("22:00", "00:00", 2), /자정/);
  for (const end of ["", "18:00", "19:00"]) {
    assert.match(timeRangeError("18:00", end, 2), /2시간 이상/);
  }
  assert.equal(timeRangeError("18:00", "20:00", 2), null);
});

test("기간이 같아도 후보 날짜나 슬롯이 달라지면 감지한다", () => {
  const days = [1, 2, 3].map(slotId => ({ slots: [{ slotId }] }));
  assert.equal(slotIds(days), slotIds(structuredClone(days)));
  assert.notEqual(slotIds(days), slotIds([days[0], days[2]]));
  assert.notEqual(slotIds(days), slotIds([{ slots: [{ slotId: 12 }, { slotId: 3 }] }]));
});

import assert from "node:assert/strict";
import test from "node:test";
import { comparePicks, copyDay } from "../components/time-select/picks.ts";

const days = [1, 4, 7].map(id => ({
  dateKey: String(id), weekend: id === 7,
  slots: [0, 1, 2].map(i => ({ slotId: id + i, timeLabel: String(i) })),
}));
const saved = { 1: "available", 5: "unavail", 7: "maybe", 9: "maybe" };

test("일괄 적용 기본값은 다른 날짜의 기존 응답을 유지한다", () => {
  assert.deepEqual(copyDay(days, days[0], saved, "copy-all", false),
    { next: { ...saved, 4: "available" }, changed: 0, removed: 0 });
});

test("덮어쓰기 전 변경과 삭제 건수를 따로 세고 취소할 수 있도록 원본을 보존한다", () => {
  assert.deepEqual(copyDay(days, days[0], saved, "copy-weekends", true),
    { next: { 1: "available", 5: "unavail", 7: "available" }, changed: 1, removed: 1 });
  assert.equal(saved[9], "maybe");
  assert.equal(copyDay(days, days[0], saved, "copy-weekdays", true).removed, 1);
});

test("두 탭에서 각각 추가한 선택을 모두 보존한다", () => {
  assert.deepEqual(comparePicks({}, { 2: "maybe" }, { 1: "available" }), {
    combined: { 1: "available", 2: "maybe" }, remoteChanges: [1], conflicts: [],
  });
});

test("선택 해제와 같은 칸의 충돌을 구분하고 변경한 칸만 합친다", () => {
  const latest = { 1: "maybe", 5: "unavail", 9: "available" };
  const result = comparePicks(saved, { 1: "available", 7: "maybe", 9: "unavail" }, latest);
  assert.deepEqual(result.conflicts, [9]);
  assert.deepEqual(result.combined, { 1: "maybe", 9: "unavail" });
  assert.deepEqual(comparePicks(saved, {}, saved).remoteChanges, []);
  assert.deepEqual(comparePicks(saved, {}, latest).conflicts, [1, 9]);
});

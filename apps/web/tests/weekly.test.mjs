import assert from "node:assert/strict";
import test from "node:test";
import { applyWeek, presetWeek, weeklyCells } from "../components/time-select/weekly.ts";

const day = (dateKey, id, hours) => ({ dateKey, slots: hours.map((hour, i) => ({ slotId: id + i, hour })) });
const { cells } = weeklyCells([
  day("2026-12-21", 1, [17, 18]), day("2026-12-23", 3, [18]),
  day("2026-12-26", 4, [17]), day("2026-12-28", 5, [18]),
], 17);

test("주간 패턴은 존재하는 요일과 시각만 반복하고 날짜별 예외를 분리한다", () => {
  const result = applyWeek(cells, { 126: "available", 128: "maybe" }, {}, false);
  assert.deepEqual(result.next, { 2: "available", 3: "maybe", 5: "available" });
  result.next[5] = "unavail";
  assert.equal(result.next[2], "available");
});

test("모임 시간 안의 평일 저녁, 주말, 모든 후보만 채운다", () => {
  const ids = preset => Object.keys(applyWeek(cells, presetWeek(cells, preset), {}, false).next);
  assert.deepEqual(ids("evening"), ["2","3","5"]);
  assert.deepEqual(ids("weekend"), ["4"]);
  assert.deepEqual(ids("any"), ["1","2","3","4","5"]);
});

test("자정이 지나도 시작 요일로 묶고 시간 순서를 유지한다", () => {
  const overnight = weeklyCells([day("2026-12-25", 1, [23]), day("2026-12-26", 2, [0,1])], 23);
  assert.deepEqual(overnight.hours, [23,0,1]);
  assert.deepEqual(overnight.cells.get(4), [2]);
  assert.deepEqual(presetWeek(overnight.cells, "weekend"), {});
});

test("덮어쓰기를 켜야 기존 응답을 변경하며 확인 전 원본과 패턴의 빈칸은 유지한다", () => {
  const picks = { 2: "maybe", 1: "unavail" };
  const week = { 126: "available" };
  assert.equal(applyWeek(cells, week, picks, false).skipped, 1);
  const result = applyWeek(cells, week, picks, true);
  assert.equal(result.changed, 1);
  assert.deepEqual(result.next, { 1: "unavail", 2: "available", 5: "available" });
  assert.equal(picks[2], "maybe");
});

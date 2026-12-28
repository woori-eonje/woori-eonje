import test from "node:test";
import assert from "node:assert/strict";
import { busySlots, applyBusy } from "./busy.ts";
import { scenarios, sample } from "./scenarios.ts";
import { weeklyCells, applyWeek, presetWeek } from "../../components/time-select/weekly.ts";

const { slots } = sample(scenarios[0]);
const range = (start, end) => ({
  start: "2027-01-04T" + start + ":00+09:00",
  end: "2027-01-04T" + end + ":00+09:00",
});
test("경계에서 끝나는 구간, 비어 있거나 역전된 구간은 제외", () => {
  assert.deepEqual(
    busySlots(slots, [
      range("17:00", "18:00"),
      range("18:10", "18:10"),
      range("20:00", "19:00"),
      range("23:00", "23:30"),
      range("xx", "yy"),
    ]),
    [],
  );
});
test("부분 겹침, 중복 일정과 주차별 예외", () => {
  assert.deepEqual(busySlots(slots, [range("18:30", "19:15"), range("19:00", "20:00")]), [1, 2]);
});
test("자정과 연말을 넘는 UTC 일정은 실제 후보 슬롯에만 적용", () => {
  const night = [
    { slotId: 10, startAt: "2026-12-31T23:00:00+09:00", endAt: "2027-01-01T00:00:00+09:00" },
    { slotId: 12, startAt: "2027-01-01T00:00:00+09:00", endAt: "2027-01-01T01:00:00+09:00" },
  ];
  assert.deepEqual(
    busySlots(night, [{ start: "2026-12-31T14:45:00Z", end: "2026-12-31T15:15:00Z" }]),
    [10, 12],
  );
});
test("종일 일정, 모임 외 날짜는 제외", () => {
  assert.deepEqual(
    busySlots(slots, [{ start: "2027-01-03T00:00:00+09:00", end: "2027-01-05T00:00:00+09:00" }]),
    [1, 2, 3, 4, 5],
  );
});
test("주간 패턴과 원본 응답은 보존하고, 적용 뒤 수동 수정 가능", () => {
  const { cells } = weeklyCells(
    [
      {
        dateKey: "2027-01-04",
        slots: [
          { slotId: 1, hour: 18 },
          { slotId: 2, hour: 19 },
        ],
      },
    ],
    18,
  );
  const saved = applyWeek(cells, presetWeek(cells, "any"), { 2: "maybe" }, false).next;
  const changed = applyBusy(saved, [1, 3]);
  assert.deepEqual(changed, { 1: "unavail", 2: "maybe", 3: "unavail" });
  changed[1] = "maybe";
  assert.deepEqual(saved, { 1: "available", 2: "maybe" });
  assert.deepEqual(applyBusy(changed, []), changed);
});
for (const scenario of scenarios)
  test(scenario.label, () => {
    const { slots, busy } = sample(scenario);
    const expected = scenario.hours.flatMap((hour, d) => (hour ? [5 * d + hour - 17] : []));
    assert.deepEqual(busySlots(slots, busy), expected);
  });

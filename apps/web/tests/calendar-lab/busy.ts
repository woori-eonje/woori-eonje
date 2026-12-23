import type { Slot } from "@whenwe/types";
import type { Picks } from "../../components/time-select/picks";

// 캘린더에는 일정 제목과 참가자 정보가 필요 없다. 모든 구간은 [시작, 종료).
export type Busy = { start: string; end: string };

export function busySlots(slots: Slot[], busy: Busy[]) {
  const ranges = busy.map(({ start, end }) => [Date.parse(start), Date.parse(end)]).filter(([a, b]) => a < b);
  return slots
    .filter(({ startAt, endAt }) => {
      const a = Date.parse(startAt),
        b = Date.parse(endAt);
      return a < b && ranges.some(([from, until]) => a < until && from < b);
    })
    .map((s) => s.slotId);
}

export function applyBusy(picks: Picks, ids: number[]) {
  const next = { ...picks };
  for (const id of ids) next[id] = "unavail";
  return next;
}

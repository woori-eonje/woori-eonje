import type { DayGroup } from "@/lib/availability";
import type { SlotState } from "@/types/meeting";
import type { Picks } from "./picks";

export type Week = Partial<Record<number, SlotState>>;
export type Preset = "evening" | "weekend" | "any";
export const weekdays = ["월", "화", "수", "목", "금", "토", "일"];

// 한 셀에 대응하는 실제 슬롯만 묶는다. 자정 뒤 칸도 모임 시작 요일에 귀속한다.
export function weeklyCells(days: DayGroup[], startHour: number) {
  const cells = new Map<number, number[]>();
  const hours = new Set<number>();
  for (const day of days) {
    const weekday = (new Date(day.dateKey + "T00:00:00Z").getUTCDay() + 6) % 7;
    for (const { hour, slotId } of day.slots) {
      const column = hour < startHour ? (weekday + 6) % 7 : weekday;
      const key = hour * 7 + column;
      const ids = cells.get(key) ?? [];
      ids.push(slotId);
      cells.set(key, ids);
      hours.add(hour);
    }
  }
  const offset = (h: number) => (h + 24 - startHour) % 24;
  return { cells, hours: [...hours].sort((a, b) => offset(a) - offset(b)) };
}

export function presetWeek(cells: Map<number, number[]>, preset: Preset): Week {
  const week: Week = {};
  for (const key of cells.keys()) {
    const weekend = key % 7 >= 5;
    if (preset === "any" || (preset === "weekend" ? weekend : !weekend && Math.floor(key / 7) >= 18)) {
      week[key] = "available";
    }
  }
  return week;
}

export function applyWeek(cells: Map<number, number[]>, week: Week, picks: Picks, overwrite: boolean) {
  const next = { ...picks };
  let added = 0, changed = 0, skipped = 0;
  for (const [key, ids] of cells) {
    const state = week[key];
    if (!state) continue;
    for (const id of ids) {
      if (picks[id] === state) continue;
      if (picks[id] && !overwrite) { skipped++; continue; }
      if (picks[id]) changed++;
      else added++;
      next[id] = state;
    }
  }
  return { next, added, changed, skipped };
}

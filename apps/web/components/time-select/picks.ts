import type { DayGroup } from "@/lib/availability";
import type { SlotState } from "@/types/meeting";

export type Picks = Record<number, SlotState>;
export type CopyScope = "copy-all" | "copy-weekdays" | "copy-weekends";

export function copyDay(days: DayGroup[], active: DayGroup, picks: Picks, scope: CopyScope, overwrite: boolean) {
  const pattern = new Map(active.slots.map(slot => [slot.timeLabel, picks[slot.slotId]]));
  const next = { ...picks };
  let changed = 0, removed = 0;
  for (const day of days) {
    if (day.dateKey === active.dateKey || (scope === "copy-weekdays" && day.weekend) ||
        (scope === "copy-weekends" && !day.weekend)) continue;
    for (const { slotId, timeLabel } of day.slots) {
      const before = picks[slotId];
      const after = pattern.get(timeLabel);
      if ((before && !overwrite) || before === after || !pattern.has(timeLabel)) continue;
      if (after) {
        if (before) changed++;
        next[slotId] = after;
      } else {
        removed++;
        delete next[slotId];
      }
    }
  }
  return { next, changed, removed };
}

// 최신 응답 위에 이 탭에서 직접 변경한 칸만 반영한다. 선택 해제도 변경이다.
export function comparePicks(saved: Picks, local: Picks, latest: Picks) {
  const combined = { ...latest };
  const remoteChanges: number[] = [];
  const conflicts: number[] = [];
  const ids = new Set([...Object.keys(saved), ...Object.keys(local), ...Object.keys(latest)]);
  for (const id of Array.from(ids, Number)) {
    const remoteChanged = saved[id] !== latest[id];
    if (remoteChanged) remoteChanges.push(id);
    if (saved[id] === local[id]) continue;
    if (remoteChanged && local[id] !== latest[id]) conflicts.push(id);
    if (local[id]) combined[id] = local[id];
    else delete combined[id];
  }
  return { combined, remoteChanges, conflicts };
}

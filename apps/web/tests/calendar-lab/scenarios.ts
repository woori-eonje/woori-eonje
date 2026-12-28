import type { Slot } from "@whenwe/types";
import type { Busy } from "./busy";

export const scenarios = [
  {
    label: "2주 · 날짜마다 다른 일정",
    days: 14,
    hours: [18, 20, 19, 21, 18, 22, 19, 21, 18, 22, 19, 20, 18, 21],
  },
  {
    label: "2주 · 매주 같은 일정",
    days: 14,
    hours: [18, 20, 19, 21, 18, 22, 19, 18, 20, 19, 21, 18, 22, 19],
  },
  { label: "1주 · 저녁 일정 5개", days: 7, hours: [19, 21, 0, 22, 18, 0, 20] },
  { label: "1주 · 저녁 일정 1개", days: 7, hours: [0, 0, 19] },
  { label: "1주 · 겹치는 일정 없음", days: 7, hours: [] },
];

export function sample({ days, hours }: (typeof scenarios)[number]) {
  const slots: Slot[] = [],
    busy: Busy[] = [];
  const iso = (day: number, hour: number) => new Date(Date.UTC(2027, 0, 4 + day, hour - 9)).toISOString();
  for (let d = 0; d < days; d++) {
    for (let h = 18; h < 23; h++) {
      slots.push({ slotId: slots.length + 1, startAt: iso(d, h), endAt: iso(d, h + 1) });
    }
    const h = hours[d];
    if (h) busy.push({ start: iso(d, h), end: iso(d, h + 1) });
  }
  return { slots, busy };
}

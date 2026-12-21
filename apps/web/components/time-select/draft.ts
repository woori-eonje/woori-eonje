import type { DayGroup } from "@/lib/availability";
import type { SlotState } from "@/types/meeting";

type Picks = Record<number, SlotState>;

export interface DraftSource {
  key: string;
  saved: Picks;
  version: number;
}

// 같은 탭의 임시 응답을 복구한다. 다른 기기에서 이미 응답을 수정했거나
// 모임 일정이 바뀌었다면 서버 응답을 우선한다.
export function restoreDraft({ key, saved }: DraftSource, days: DayGroup[]): Picks {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return saved;
    const draft = JSON.parse(raw);
    if (!draft?.picks || typeof draft.picks !== "object" || Array.isArray(draft.picks)) return saved;
    if (JSON.stringify(draft.saved) !== JSON.stringify(saved)) return saved;
    const validIds = new Set(days.flatMap(day => day.slots.map(slot => String(slot.slotId))));
    if (Object.entries(draft.picks).every(([id, value]) =>
      validIds.has(id) && (value === "available" || value === "maybe" || value === "unavail")
    )) return draft.picks;
  } catch {
    // 저장소 접근이 제한되거나 손상된 임시 응답이면 기존 응답으로 시작한다.
  }
  return saved;
}

export function persistDraft({ key, saved }: DraftSource, picks: Picks) {
  const unchanged = JSON.stringify(saved) === JSON.stringify(picks);
  try {
    if (unchanged) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({ saved, picks }));
  } catch {
    if (unchanged) return;
    // 임시 저장이 불가능한 기기에서는 페이지를 떠나기 전에 경고한다.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }
}

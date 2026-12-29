// 가능시간 슬롯/제출 데이터 계층 — 슬롯을 화면용으로 묶고, 상태를 계약 ↔ 화면으로 변환(2층 reconcile).
import { formatInTimeZone } from "date-fns-tz";
import { ko } from "date-fns/locale";
import type {
  Slot,
  SlotWindow,
  SlotsResponse,
  AvailabilityItem,
  AvailabilityStatus,
  MyAvailability,
  SubmitAvailabilityRequest,
  SubmitAvailabilityResponse,
} from "@whenwe/types";
import type { SlotState } from "@/types/meeting";
import { ApiError, apiGet, apiPost, authGet, authPost } from "./api";

import { removeStoredGuest } from "./participantStorage";

// 다른 탭에서 PIN 복구나 참여자 전환을 마쳤다면 새 세션은 유지한다.
async function guestRequest<T>(request: Promise<T>, meetingId: number, editToken: string, participantId?: number) {
  try {
    return await request;
  } catch (error) {
    if (participantId && error instanceof ApiError && error.code === "PARTICIPANT_EDIT_TOKEN_INVALID") {
      try { removeStoredGuest(meetingId, { participantId, editToken }); } catch { /* 원래 인증 오류를 전달한다. */ }
    }
    throw error;
  }
}

const TZ = "Asia/Seoul";

// 화면(SlotState 소문자) ↔ 계약(AvailabilityStatus 대문자)
const TO_API: Record<SlotState, AvailabilityStatus> = {
  available: "AVAILABLE",
  maybe: "MAYBE",
  unavail: "UNAVAILABLE",
};
const FROM_API: Record<AvailabilityStatus, SlotState> = {
  AVAILABLE: "available",
  MAYBE: "maybe",
  UNAVAILABLE: "unavail",
};

export interface DaySlot {
  slotId: number;
  hour: number;
  /** "오후 6–7시" */
  timeLabel: string;
}
export interface DayGroup {
  /** "2026-06-01" (KST 기준 날짜) — 탭 식별/활성 키 */
  dateKey: string;
  /** "6.1" */
  label: string;
  /** "목" */
  weekday: string;
  /** 주말 여부 (빠른 선택용) */
  weekend: boolean;
  slots: DaySlot[];
}

/** 슬롯(ISO)을 KST 날짜별로 묶어 화면 구조로. */
export function groupSlotsByDay(slots: Slot[]): DayGroup[] {
  const ordered = [...slots].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const map = new Map<string, DayGroup>();
  for (const s of ordered) {
    const dateKey = formatInTimeZone(s.startAt, TZ, "yyyy-MM-dd");
    let g = map.get(dateKey);
    if (!g) {
      const dow = formatInTimeZone(s.startAt, TZ, "i"); // 1(월)~7(일)
      g = {
        dateKey,
        label: formatInTimeZone(s.startAt, TZ, "M.d"),
        weekday: formatInTimeZone(s.startAt, TZ, "EEE", { locale: ko }),
        weekend: dow === "6" || dow === "7",
        slots: [],
      };
      map.set(dateKey, g);
    }
    const start = formatInTimeZone(s.startAt, TZ, "a h", { locale: ko });
    const end = formatInTimeZone(s.endAt, TZ, "a h", { locale: ko });
    const [period] = start.split(" ");
    const [endPeriod, endHour] = end.split(" ");
    g.slots.push({
      slotId: s.slotId,
      hour: Number(formatInTimeZone(s.startAt, TZ, "H")),
      timeLabel: period === endPeriod ? `${start}–${endHour}시` : `${start}시 – ${end}시`,
    });
  }
  return [...map.values()];
}

export async function fetchSlots(meetingId: number): Promise<DayGroup[]> {
  const res = await apiGet<SlotsResponse>(`/api/meetings/${meetingId}/slots`);
  return groupSlotsByDay(res.slots);
}

// ── 소요시간 블록(windows) — 참여자 선택 단위 ──
export interface WindowItem {
  /** 블록 식별 키(첫 슬롯 시작 ISO) */
  key: string;
  /** 이 블록을 구성하는 1시간 슬롯 id들 — 제출은 이 단위로 */
  slotIds: number[];
  /** "오후 6:00 – 8:00" */
  label: string;
}
export interface WindowDayGroup {
  dateKey: string;
  label: string;
  weekday: string;
  weekend: boolean;
  windows: WindowItem[];
}

/** windows(ISO)를 KST 날짜별로 묶어 화면 구조로. 블록 라벨은 시작–끝 시각. */
export function groupWindowsByDay(windows: SlotWindow[]): WindowDayGroup[] {
  const ordered = [...windows].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const map = new Map<string, WindowDayGroup>();
  for (const w of ordered) {
    const dateKey = formatInTimeZone(w.startAt, TZ, "yyyy-MM-dd");
    let g = map.get(dateKey);
    if (!g) {
      const dow = formatInTimeZone(w.startAt, TZ, "i");
      g = {
        dateKey,
        label: formatInTimeZone(w.startAt, TZ, "M.d"),
        weekday: formatInTimeZone(w.startAt, TZ, "EEE", { locale: ko }),
        weekend: dow === "6" || dow === "7",
        windows: [],
      };
      map.set(dateKey, g);
    }
    const start = formatInTimeZone(w.startAt, TZ, "a h:mm", { locale: ko });
    const end = formatInTimeZone(w.endAt, TZ, "h:mm", { locale: ko });
    g.windows.push({ key: w.startAt, slotIds: w.slotIds, label: `${start} – ${end}` });
  }
  return [...map.values()];
}

export async function fetchSlotWindows(
  meetingId: number,
): Promise<WindowDayGroup[]> {
  const res = await apiGet<SlotsResponse>(`/api/meetings/${meetingId}/slots`);
  return groupWindowsByDay(res.windows);
}

export function fetchMemberAvailability(meetingId: number) {
  return authGet<MyAvailability>(`/api/meetings/${meetingId}/availability/me`);
}

/**
 * 내 기존 응답을 화면 picks 로. editToken 이 있으면 비회원(헤더), null 이면 회원(JWT).
 */
export async function fetchMyPicks(
  meetingId: number,
  editToken: string | null,
  participantId?: number,
) {
  const path = `/api/meetings/${meetingId}/availability/me`;
  const me = editToken !== null
    ? await guestRequest(apiGet<MyAvailability>(path, {
        "X-Participant-Edit-Token": editToken,
      }), meetingId, editToken, participantId)
    : await fetchMemberAvailability(meetingId);
  if (participantId !== undefined && me.participantId !== participantId) {
    throw new ApiError("PARTICIPANT_EDIT_TOKEN_INVALID", "참여 정보가 바뀌었어요. 초대 링크에서 다시 참여해 주세요.", 401);
  }
  const picks: Record<number, SlotState> = {};
  for (const it of me.items) picks[it.slotId] = FROM_API[it.status];
  if (!Number.isSafeInteger(me.version)) throw new ApiError("BAD_RESPONSE", "응답 버전이 없어요.", 500);
  return { picks, version: me.version, guestName: me.guestName };
}

export function submitAvailability(
  meetingId: number,
  editToken: string | null,
  participantId: number,
  picks: Record<number, SlotState>,
  expectedVersion: number,
): Promise<SubmitAvailabilityResponse> {
  const items: AvailabilityItem[] = Object.entries(picks).map(
    ([slotId, state]) => ({ slotId: Number(slotId), status: TO_API[state] }),
  );
  const body: SubmitAvailabilityRequest = { participantId, items, expectedVersion };
  const path = `/api/meetings/${meetingId}/availability`;
  // 회원(editToken null)은 JWT, 비회원은 edit_token 헤더.
  return editToken !== null
    ? guestRequest(apiPost<SubmitAvailabilityResponse>(path, body, {
        "X-Participant-Edit-Token": editToken,
      }), meetingId, editToken, participantId)
    : authPost<SubmitAvailabilityResponse>(path, body);
}

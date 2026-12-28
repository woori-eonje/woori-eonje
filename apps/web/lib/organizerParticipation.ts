import type { MeetingCreated, MeetingDetail, MyAvailability } from "@whenwe/types";

// 백엔드가 생성 시 참여자 등록을 지원하는 환경에서만 켠다.
export const organizerParticipationEnabled = process.env.NEXT_PUBLIC_ORGANIZER_PARTICIPATION === "true";

export function participationFields(enabled: boolean, join: boolean) {
  return enabled ? { joinAsParticipant: join } : {};
}

export function canOpenResponse(deadline: number, now: number) {
  return Number.isFinite(deadline) && now < deadline;
}

export function responsePath(inviteUrl: string) {
  try {
    const { pathname } = new URL(inviteUrl, "https://localhost");
    const match = /^\/invite\/([a-zA-Z0-9_-]+)\/?$/.exec(pathname);
    return match ? `/invite/${match[1]}/time-select` : null;
  } catch {
    return null;
  }
}

// #103의 공유 타입이 통합되기 전에도 이전 응답은 미참여로 안전하게 처리한다.
export function organizerResponse(meeting: MeetingCreated | MeetingDetail) {
  const mine = "myParticipation" in meeting ? meeting.myParticipation : null;
  if (!mine || typeof mine !== "object" ||
      !("participantId" in mine) || !("guestName" in mine) || !("hasResponded" in mine) ||
      typeof mine.participantId !== "number" || !Number.isSafeInteger(mine.participantId) ||
      mine.participantId <= 0 || typeof mine.guestName !== "string" || !mine.guestName.trim() ||
      typeof mine.hasResponded !== "boolean") return null;
  return responseEntry(mine.participantId, mine.guestName, mine.hasResponded);
}

export function memberResponse({ participantId, guestName, items }: MyAvailability) {
  if (!Number.isSafeInteger(participantId) || participantId <= 0 ||
      typeof guestName !== "string" || !guestName.trim() || !Array.isArray(items)) {
    throw new Error("Invalid member response");
  }
  return responseEntry(participantId, guestName, items.length > 0);
}

function responseEntry(participantId: number, guestName: string, responded: boolean) {
  return {
    participant: { participantId, guestName, editToken: null },
    responded,
    label: responded ? "내 응답 수정" : "내 시간 입력하기",
  };
}

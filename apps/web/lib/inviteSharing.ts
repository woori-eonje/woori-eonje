import type { MeetingDetail } from "@whenwe/types";

export const inviteSharingNotice =
  "링크가 있으면 응답 마감 후에도 모임 정보와 확정 일정을 볼 수 있어요. 초대할 분에게만 공유해 주세요.";

export type ShareKind = "reminder" | "result";

export function shareCard(meeting: MeetingDetail, kind: ShareKind, now = Date.now()) {
  const url = meeting.inviteUrl;
  if (!url || !/^https?:\/\//.test(url)) return null;
  const link = { webUrl: url, mobileWebUrl: url };
  const date = (value: string) => new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
  let text: string;
  if (kind === "result") {
    const { confirmedStartAt: start, confirmedEndAt: end } = meeting;
    if (meeting.status !== "CONFIRMED" || !start || !end || !(Date.parse(start) < Date.parse(end))) return null;
    const until = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(end));
    text = "📅 " + meeting.title + " 일정이 확정됐어요!\n" + date(start) + " – " + until + " (한국 시간)";
  } else {
    const remaining = meeting.participantCount - meeting.respondedCount;
    if (meeting.status !== "COLLECTING" || !(Date.parse(meeting.responseDeadline) > now) || remaining <= 0) return null;
    text = "⏰ " + meeting.title + "\n아직 " + remaining + "명이 응답하지 않았어요. 가능한 시간을 알려 주세요!\n마감 " + date(meeting.responseDeadline) + " (한국 시간)";
  }
  return { objectType: "text" as const, text, link,
    buttons: [{ title: kind === "result" ? "일정 보기" : "시간 선택하기", link }] };
}

import type { MeetingDetail } from "@whenwe/types";

const channelName = (id: number) => `whenwe:participants:${id}`;

// 참여자 이름, 응답, 토큰을 다른 탭에 전달하지 않는다.
export function notifyParticipantDeletion(meetingId: number) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName(meetingId));
  channel.postMessage("deleted");
  channel.close();
}

export function watchParticipants(
  meetingId: number,
  meeting: MeetingDetail | null,
  readMeeting: () => Promise<MeetingDetail>,
  refresh: () => void,
  setCheckFailed: (failed: boolean) => void,
) {
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName(meetingId));
  let request = 0;
  let timer: number | undefined;
  const invalidate = () => {
    request++;
    window.clearTimeout(timer);
    refresh();
  };
  if (channel) channel.onmessage = ({ data }) => {
    if (data === "deleted") invalidate();
  };

  // 다른 기기에서 삭제했거나 백그라운드에서 알림을 놓쳤을 때도 복귀 시 확인한다.
  // 인원이 같으면 열어 둔 모달과 선택한 추천을 유지한다.
  const check = () => {
    if (!meeting || document.hidden) return;
    const current = ++request;
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      try {
        const latest = await readMeeting();
        if (current !== request) return;
        setCheckFailed(false);
        if (latest.respondedCount !== meeting.respondedCount ||
            latest.participantCount !== meeting.participantCount ||
            latest.inviteUrl !== meeting.inviteUrl ||
            latest.responseDeadline !== meeting.responseDeadline ||
            latest.title !== meeting.title || latest.description !== meeting.description ||
            latest.startDate !== meeting.startDate || latest.endDate !== meeting.endDate ||
            latest.availableStartTime !== meeting.availableStartTime || latest.availableEndTime !== meeting.availableEndTime ||
            latest.durationHours !== meeting.durationHours || latest.category !== meeting.category ||
            (latest.status !== meeting.status && (latest.status === "CONFIRMED" || latest.status === "CLOSED"))) {
          invalidate();
        }
      } catch {
        // 일시적인 조회 실패만으로 편집 중인 내용을 버리지 않는다.
        if (current === request) setCheckFailed(true);
      }
    }, 100);
  };
  const restore = (event: PageTransitionEvent) => { if (event.persisted) check(); };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", restore);
  return () => {
    request++;
    window.clearTimeout(timer);
    channel?.close();
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("focus", check);
    window.removeEventListener("pageshow", restore);
  };
}

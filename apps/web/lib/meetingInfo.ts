import type { MeetingDetail, UpdateMeetingInfoRequest } from "@whenwe/types";

export function meetingInfoChanges(
  meeting: Pick<MeetingDetail, "title" | "description" | "responseDeadline">,
  title: string,
  desc: string,
  deadline: string,
): UpdateMeetingInfoRequest {
  // 기존 마감의 초 단위나 과거 정책으로 등록된 마감은 텍스트 수정 시 그대로 둔다.
  const changes: UpdateMeetingInfoRequest = {};
  if (title.trim() !== meeting.title) changes.title = title.trim();
  const description = desc.trim() || null;
  if (description !== (meeting.description ?? null)) changes.description = description;
  if (Date.parse(deadline) !== Math.floor(Date.parse(meeting.responseDeadline) / 60000) * 60000) {
    changes.responseDeadline = deadline;
  }
  return changes;
}

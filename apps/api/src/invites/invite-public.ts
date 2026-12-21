import type { InvitePublic } from '@whenwe/types';
import type { Meeting } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

// 참여자에게 보여 주는 모임 공개 정보 — 초대 링크 조회(#33)와 로그인 참여자 상세(#71)가 공유.
// 초대 토큰·수정 토큰·다른 참여자의 개별 응답 같은 관리 정보는 담지 않는다.
export async function buildInvitePublic(
  prisma: PrismaService,
  meeting: Meeting & { owner: { nickname: string } },
): Promise<InvitePublic> {
  // 등록 인원 + 응답 인원(가능 시간을 1개라도 제출한 참여자, 대시보드 respondedCount 와 같은 기준).
  // 조회가 잦으므로 응답 행을 가져오지 않고 COUNT 로 센다.
  const [participantCount, respondedCount] = await Promise.all([
    prisma.participant.count({ where: { meetingId: meeting.id } }),
    prisma.participant.count({
      where: { meetingId: meeting.id, availabilities: { some: {} } },
    }),
  ]);

  return {
    meetingId: meeting.id,
    title: meeting.title,
    description: meeting.description,
    category: meeting.category,
    status: meeting.status,
    startDate: meeting.startDate.toISOString().slice(0, 10),
    endDate: meeting.endDate.toISOString().slice(0, 10),
    durationHours: meeting.durationHours,
    availableStartTime: meeting.availableStartTime,
    availableEndTime: meeting.availableEndTime,
    responseDeadline: meeting.responseDeadline.toISOString(),
    confirmedStartAt: meeting.confirmedStartAt
      ? meeting.confirmedStartAt.toISOString()
      : null,
    confirmedEndAt: meeting.confirmedEndAt
      ? meeting.confirmedEndAt.toISOString()
      : null,
    organizerName: meeting.owner.nickname,
    participantCount,
    respondedCount,
  };
}

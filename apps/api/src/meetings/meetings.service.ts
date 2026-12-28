import { randomUUID } from 'node:crypto';
import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  type AggregateResponse,
  AvailabilityStatus,
  type ConfirmResult,
  type CreateMeetingRequest,
  ErrorCode,
  type InvitePublic,
  MeetingCategory,
  type MeetingCreated,
  type MeetingDetail,
  MeetingRole,
  MeetingStatus,
  type MeetingSummary,
  type Participant,
  type ParticipantsResponse,
  ParticipantType,
  type UpdateMeetingInfoRequest,
  type UpdateMeetingRequest,
  ParticipantWindowStatus,
  type RecommendationParticipantDetail,
  type SlotVoteDetail,
  type VoteDetailsResponse,
} from '@whenwe/types';
import { DomainException } from '../common/domain-exception';
import {
  assertMeetingOwner,
  meetingNotFound,
  participantNotFound,
} from '../common/meeting-access';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildStatusMap,
  classifyParticipant,
  type EngineSlot,
  type IntervalClass,
} from '../recommendations/recommendation.engine';
import { RecommendationsService } from '../recommendations/recommendations.service';
import { parseExpectedVersion } from '../common/expected-version';
import { buildInvitePublic } from '../invites/invite-public';
import { buildICS } from './ics';
import { expandDateRange, generateSlots } from './slot-generation';

// 엔진의 소문자 IntervalClass → API 계약의 대문자 ParticipantWindowStatus.
const INTERVAL_CLASS_TO_WINDOW_STATUS: Record<
  IntervalClass,
  ParticipantWindowStatus
> = {
  available: ParticipantWindowStatus.AVAILABLE,
  maybe: ParticipantWindowStatus.MAYBE,
  unavailable: ParticipantWindowStatus.UNAVAILABLE,
  no_response: ParticipantWindowStatus.NO_RESPONSE,
};

const MAX_PERIOD_DAYS = 30;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// ── 생성·전체 수정(validate)과 기본 정보 수정(updateMeetingInfo)이 공유하는 필드 검증 ──

function parseTitle(raw: unknown): string {
  const title = typeof raw === 'string' ? raw.trim() : '';
  if (title.length < 1 || title.length > 100) {
    throw new BadRequestException('제목은 1~100자여야 합니다.');
  }
  return title;
}

function parseDescription(raw: unknown): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new BadRequestException('설명 형식이 올바르지 않습니다.');
  }
  if (raw.length > 500) {
    throw new BadRequestException('설명은 500자 이하여야 합니다.');
  }
  return raw;
}

// 마감: 타임존 오프셋 포함 ISO date-time, 현재 < 마감 < 첫 후보 시작(#49). epoch ms 반환.
function parseDeadline(raw: unknown, firstSlotStartMs: number): number {
  // 오프셋이 없으면 서버 로컬 TZ로 해석돼 KST 기준 상·하한과 어긋나므로 거부한다.
  if (
    typeof raw !== 'string' ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(raw) ||
    Number.isNaN(Date.parse(raw))
  ) {
    throw new BadRequestException(
      '응답 마감 시각은 타임존 오프셋을 포함한 ISO date-time 이어야 합니다.',
    );
  }
  const deadlineMs = Date.parse(raw);
  // 하한: 마감은 미래여야 한다(이미 지난 마감이면 응답을 받을 수 없는 무의미한 모임).
  if (deadlineMs <= Date.now()) {
    throw new BadRequestException('응답 마감은 현재 시각 이후여야 합니다.');
  }
  // 상한: 마감은 첫 후보 시작 전이어야 한다(이미 지난 후보에 응답이 들어오지 않게).
  if (deadlineMs >= firstSlotStartMs) {
    throw new BadRequestException(
      '응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.',
    );
  }
  return deadlineMs;
}

@Injectable()
export class MeetingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recommendationsService: RecommendationsService,
  ) {}

  // POST /api/meetings — JWT 필요. 모임 + 슬롯 + invite_token 을 한 트랜잭션으로 생성.
  // joinAsParticipant 면 모임장도 같은 트랜잭션에서 참여자로 등록한다(#93).
  async createMeeting(
    ownerId: number,
    body: CreateMeetingRequest,
  ): Promise<MeetingCreated> {
    const input = this.validate(body);
    const joinAsParticipant: unknown = body.joinAsParticipant ?? false;
    if (typeof joinAsParticipant !== 'boolean') {
      throw new BadRequestException(
        'joinAsParticipant 는 true 또는 false 여야 합니다.',
      );
    }

    const [startHour] = input.availableStartTime.split(':').map(Number);
    const [endHour] = input.availableEndTime.split(':').map(Number);
    // 특정 날짜가 주어지면 그 날짜들만, 아니면 전체 범위를 펼쳐 슬롯 생성.
    const dates =
      input.dates ?? expandDateRange(input.startDate, input.endDate);
    const slots = generateSlots(dates, startHour, endHour);

    const inviteToken = randomUUID();
    const responseDeadline = new Date(input.responseDeadline);

    const { meeting, me } = await this.prisma.$transaction(async (tx) => {
      const created = await tx.meeting.create({
        data: {
          ownerId,
          title: input.title,
          description: input.description,
          category: input.category,
          status: MeetingStatus.COLLECTING,
          // @db.Date 컬럼 — 날짜만 저장. UTC 자정으로 넣어야 toISOString().slice(0,10)
          // 으로 읽을 때 같은 날짜가 나온다(seed/invites 읽기 경로와 일관).
          startDate: new Date(`${input.startDate}T00:00:00Z`),
          endDate: new Date(`${input.endDate}T00:00:00Z`),
          availableStartTime: input.availableStartTime,
          availableEndTime: input.availableEndTime,
          durationHours: input.durationHours,
          responseDeadline,
          inviteToken,
          inviteTokenExpiresAt: responseDeadline,
        },
      });

      await tx.availabilitySlot.createMany({
        data: slots.map((slot) => ({
          meetingId: created.id,
          slotStartAt: slot.slotStartAt,
          slotEndAt: slot.slotEndAt,
        })),
      });

      await tx.meetingStateLog.create({
        data: {
          meetingId: created.id,
          previousStatus: null,
          nextStatus: MeetingStatus.COLLECTING,
          reason: 'created',
        },
      });

      if (!joinAsParticipant) {
        return { meeting: created, me: null };
      }
      // 계정 닉네임(1~30자)을 그대로 쓴다 — 초대 링크 등록의 2~12자 규칙은 적용하지 않는다.
      const { nickname } = await tx.user.findUniqueOrThrow({
        where: { id: ownerId },
        select: { nickname: true },
      });
      const me = await tx.participant.create({
        data: {
          meetingId: created.id,
          userId: ownerId,
          guestName: nickname,
          participantType: ParticipantType.MEMBER,
        },
      });
      return { meeting: created, me };
    });

    const webBaseUrl = process.env.WEB_BASE_URL ?? 'http://localhost:3000';

    return {
      meetingId: meeting.id,
      title: meeting.title,
      status: meeting.status,
      inviteUrl: `${webBaseUrl}/invite/${meeting.inviteToken}`,
      myParticipation: me && {
        participantId: me.id,
        guestName: me.guestName,
        hasResponded: false,
      },
    };
  }

  // GET /api/meetings/:meetingId/participant-view — 로그인한 참여자(회원)용 읽기 전용 상세(#71).
  // 초대 링크를 잃어도 내 모임 목록에서 들어올 수 있게 한다. 초대 링크 조회와 같은 공개 정보만
  // 주고(초대 링크·토큰·관리 기능·다른 참여자 응답 없음), 본인 응답은 GET .../availability/me(Bearer).
  // 참여자가 아니면(삭제된 참여자 포함) 없는 모임과 같은 404 — 비참여자에게 추가 정보를 주지 않는다.
  async getMeetingForParticipant(
    meetingId: number,
    userId: number,
  ): Promise<InvitePublic> {
    const meeting = await this.prisma.meeting.findFirst({
      where: { id: meetingId, participants: { some: { userId } } },
      include: { owner: { select: { nickname: true } } },
    });
    if (!meeting) {
      throw meetingNotFound();
    }
    return buildInvitePublic(this.prisma, meeting);
  }

  // POST /api/meetings/:meetingId/invite-token — JWT + 모임장 소유. 초대 링크 재발급(#63).
  // 초대 토큰만 새로 만들어 이전 링크(조회·참여·PIN 재접속·캘린더 — 모두 토큰으로 모임을 찾음)를
  // 끊는다. 참여자·응답·수정 토큰은 그대로 둔다: 유출 위험은 링크이고 수정 토큰은 링크에 없는
  // 기기별 비밀이라서. 다른 기기의 비회원은 새 링크에서 닉네임+PIN, 회원은 로그인으로 다시 찾는다.
  // 상태와 무관하게 허용(마감·확정 후에도 링크로 결과를 볼 수 있어서, ADR 0004), 만료 시각은 그대로.
  // 모임 내용 수정이 아니므로 version 은 올리지 않는다(수정 화면이 거짓 충돌을 받지 않게).
  async reissueInviteToken(
    meetingId: number,
    userId: number,
  ): Promise<MeetingDetail> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    // 소유자 조건부 UPDATE — 사전 검증 뒤 모임이 삭제됐으면 0건 → 404(500 대신).
    const { count } = await this.prisma.meeting.updateMany({
      where: { id: meetingId, ownerId: userId },
      data: { inviteToken: randomUUID() },
    });
    if (count === 0) {
      throw meetingNotFound();
    }

    return this.getMeeting(meetingId, userId);
  }

  // PATCH /api/meetings/:meetingId — JWT + 모임장 소유. 응답자 0명일 때만 수정 허용.
  // 생성과 동일 필드를 전체 교체하고, 슬롯을 재생성한다(응답자 0명이라 보존할 가용성 없음).
  // 스테일 추천결과도 정리. validate()/generateSlots 를 createMeeting 과 그대로 공유.
  async updateMeeting(
    meetingId: number,
    userId: number,
    body: UpdateMeetingRequest,
  ): Promise<MeetingDetail> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true, status: true, responseDeadline: true },
    });
    assertMeetingOwner(meeting, userId);

    // 수정은 수집 중(COLLECTING)이고 마감 전일 때만 — 도메인의 "상태별 액션 강제 제한".
    // 마감이 지났거나(스케줄러 전환 전 포함) 확정/마감된 모임은 응답자 0명이어도
    // 수정 불가(종료된 모임을 미래 마감으로 재오픈하는 것을 막는다). /info 와 같은 사전 체크이며,
    // 원자적 보장은 아래 조건부 UPDATE 가 맡는다(여기는 응답 코드를 정확히 하기 위함).
    if (
      meeting.status !== MeetingStatus.COLLECTING ||
      meeting.responseDeadline.getTime() <= Date.now()
    ) {
      throw this.meetingInfoNotEditable();
    }

    const expectedVersion = parseExpectedVersion(body?.expectedVersion);
    const input = this.validate(body);
    const [startHour] = input.availableStartTime.split(':').map(Number);
    const [endHour] = input.availableEndTime.split(':').map(Number);
    const dates =
      input.dates ?? expandDateRange(input.startDate, input.endDate);
    const slots = generateSlots(dates, startHour, endHour);
    const responseDeadline = new Date(input.responseDeadline);

    // 응답 존재 검사를 트랜잭션 안에서 재확인한다 — 가드와 슬롯 재생성 사이에 응답이
    // 들어오면 deleteMany 의 cascade 로 그 응답이 소리 없이 삭제될 수 있어, 같은
    // 트랜잭션에서 다시 확인하고 있으면 롤백한다(confirmMeeting 의 경합 방어와 정합).
    await this.prisma.$transaction(async (tx) => {
      const existingResponse = await tx.participantAvailability.findFirst({
        where: { meetingId },
        select: { id: true },
      });
      if (existingResponse) {
        throw new DomainException(
          ErrorCode.RESPONSE_ALREADY_EXISTS,
          HttpStatus.CONFLICT,
          '이미 응답한 참여자가 있어 모임을 수정할 수 없습니다.',
        );
      }

      // 상태·마감·버전 조건부 UPDATE(#69) — 확인과 갱신이 한 문장이라 원자적이다. 다른 기기의
      // 수정(전체·부분)이 먼저 커밋됐거나, 마감이 지났거나(스케줄러 전환 전이라도) 확정됐으면
      // 0건 → 롤백 + 409. 마감 조건은 지난 모임을 미래 마감으로 되살리는 재오픈도 막는다.
      const { count } = await tx.meeting.updateMany({
        where: this.editableWhere(meetingId, expectedVersion),
        data: {
          version: { increment: 1 },
          title: input.title,
          description: input.description,
          category: input.category,
          startDate: new Date(`${input.startDate}T00:00:00Z`),
          endDate: new Date(`${input.endDate}T00:00:00Z`),
          availableStartTime: input.availableStartTime,
          availableEndTime: input.availableEndTime,
          durationHours: input.durationHours,
          responseDeadline,
          // 초대 토큰 만료는 마감과 동기화(생성 로직과 동일 정책).
          inviteTokenExpiresAt: responseDeadline,
        },
      });
      if (count === 0) {
        throw await this.editRejection(tx, meetingId, expectedVersion);
      }
      // 슬롯 전면 재생성(응답자 0명이라 cascade 로 지워질 가용성 행이 없음).
      await tx.availabilitySlot.deleteMany({ where: { meetingId } });
      await tx.availabilitySlot.createMany({
        data: slots.map((slot) => ({
          meetingId,
          slotStartAt: slot.slotStartAt,
          slotEndAt: slot.slotEndAt,
        })),
      });
      // 슬롯이 바뀌면 기존 추천결과는 스테일 — 정리(다음 응답 제출 시 재계산).
      await tx.recommendationResult.deleteMany({ where: { meetingId } });
    });

    return this.getMeeting(meetingId, userId);
  }

  // PATCH /api/meetings/:meetingId/info — JWT + 모임장 소유. 슬롯과 무관한 필드
  // (제목·설명·응답 마감)만 수정하므로 응답이 있어도 허용한다(#30, Discussion #36).
  // 수집 중이고 아직 마감 전인 모임만 — 마감이 지난 모임을 미래 마감으로 되살리는
  // 재오픈은 막는다. 보낸 필드만 바꾸며, 마감을 바꾸면 초대 링크 만료도 같이 맞춘다.
  async updateMeetingInfo(
    meetingId: number,
    userId: number,
    body: UpdateMeetingInfoRequest,
  ): Promise<MeetingDetail> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true, status: true, responseDeadline: true },
    });
    assertMeetingOwner(meeting, userId);
    if (
      meeting.status !== MeetingStatus.COLLECTING ||
      meeting.responseDeadline.getTime() <= Date.now()
    ) {
      throw this.meetingInfoNotEditable();
    }
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('요청 본문이 올바르지 않습니다.');
    }
    const expectedVersion = parseExpectedVersion(body.expectedVersion);

    const data: {
      title?: string;
      description?: string | null;
      responseDeadline?: Date;
      inviteTokenExpiresAt?: Date;
    } = {};
    if (body.title !== undefined) {
      data.title = parseTitle(body.title);
    }
    if (body.description !== undefined) {
      data.description = parseDescription(body.description);
    }
    if (body.responseDeadline !== undefined) {
      const firstSlot = await this.prisma.availabilitySlot.findFirst({
        where: { meetingId },
        orderBy: { slotStartAt: 'asc' },
        select: { slotStartAt: true },
      });
      // 슬롯 없는 모임은 생성 검증상 생기지 않는다. 있더라도 0 이면 모든 마감이 거부된다.
      const deadline = new Date(
        parseDeadline(
          body.responseDeadline,
          firstSlot?.slotStartAt.getTime() ?? 0,
        ),
      );
      data.responseDeadline = deadline;
      // 초대 토큰 만료는 마감과 동기화(생성·전체 수정과 동일 정책).
      data.inviteTokenExpiresAt = deadline;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException(
        '수정할 항목이 없습니다. title, description, responseDeadline 중 하나 이상을 보내 주세요.',
      );
    }

    // 상태·마감·버전 조건부 UPDATE — 사전 체크 이후 스케줄러가 READY_TO_CONFIRM 으로
    // 바꿨거나 마감이 이미 지났으면(스케줄러 전환 전이라도) 0건 → 409. 다른 기기의
    // 수정이 먼저 커밋돼 버전이 달라진 경우도 0건(#69).
    const { count } = await this.prisma.meeting.updateMany({
      where: this.editableWhere(meetingId, expectedVersion),
      data: { ...data, version: { increment: 1 } },
    });
    if (count === 0) {
      throw await this.editRejection(this.prisma, meetingId, expectedVersion);
    }

    return this.getMeeting(meetingId, userId);
  }

  private meetingInfoNotEditable(): DomainException {
    return new DomainException(
      ErrorCode.MEETING_NOT_EDITABLE,
      HttpStatus.CONFLICT,
      '수집 중이고 응답 마감 전인 모임만 수정할 수 있습니다.',
    );
  }

  // 모임 수정(전체·부분) 공통 조건: 수집 중 + 마감 전 + 같은 버전.
  private editableWhere(meetingId: number, expectedVersion: number) {
    return {
      id: meetingId,
      status: MeetingStatus.COLLECTING,
      responseDeadline: { gt: new Date() },
      version: expectedVersion,
    };
  }

  // 조건부 UPDATE 가 0건일 때 이유를 가린다. 아직 수정 가능한 상태인데 버전만 다르면 다른
  // 기기의 수정이 먼저 저장된 것(409 MEETING_EDIT_CONFLICT → FE 가 최신 상세를 다시 불러옴).
  // 그 외(마감·확정 등)는 기존과 같은 MEETING_NOT_EDITABLE. 분류용 재조회라 원자성은 필요 없다.
  private async editRejection(
    db: Pick<PrismaService, 'meeting'>,
    meetingId: number,
    expectedVersion: number,
  ): Promise<DomainException> {
    const current = await db.meeting.findUnique({
      where: { id: meetingId },
      select: { status: true, responseDeadline: true, version: true },
    });
    if (
      current &&
      current.status === MeetingStatus.COLLECTING &&
      current.responseDeadline.getTime() > Date.now() &&
      current.version !== expectedVersion
    ) {
      return new DomainException(
        ErrorCode.MEETING_EDIT_CONFLICT,
        HttpStatus.CONFLICT,
        '다른 기기에서 모임이 먼저 수정되었습니다. 최신 내용을 확인한 뒤 다시 저장해 주세요.',
      );
    }
    return this.meetingInfoNotEditable();
  }

  // GET /api/meetings — JWT 필요. 내가 만든 모임(ORGANIZER) + 회원으로 참여한 모임(PARTICIPANT).
  async listMyMeetings(userId: number): Promise<MeetingSummary[]> {
    const meetings = await this.prisma.meeting.findMany({
      where: {
        OR: [
          { ownerId: userId },
          // 참여자(MEMBER)로 등록된 모임 — userId 가 채워진 participant 만 매칭(게스트 제외).
          { participants: { some: { userId } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        status: true,
        category: true,
        startDate: true,
        endDate: true,
        responseDeadline: true,
        ownerId: true,
        confirmedStartAt: true,
        confirmedEndAt: true,
        _count: { select: { participants: true } },
      },
    });

    // respondedCount(가능시간을 1개라도 제출한 참여자 수)는 모임별 distinct 참여자 집계.
    // N+1 을 피해 한 번의 쿼리로 모든 모임의 (meetingId, participantId) distinct 를 받아 JS 에서 센다.
    const meetingIds = meetings.map((m) => m.id);
    const respondedRows =
      meetingIds.length === 0
        ? []
        : await this.prisma.participantAvailability.findMany({
            where: { meetingId: { in: meetingIds } },
            distinct: ['meetingId', 'participantId'],
            select: { meetingId: true },
          });
    const respondedByMeeting = new Map<number, number>();
    for (const r of respondedRows) {
      respondedByMeeting.set(
        r.meetingId,
        (respondedByMeeting.get(r.meetingId) ?? 0) + 1,
      );
    }

    return meetings.map((m) => ({
      meetingId: m.id,
      title: m.title,
      status: m.status,
      category: m.category,
      startDate: m.startDate.toISOString().slice(0, 10),
      endDate: m.endDate.toISOString().slice(0, 10),
      responseDeadline: m.responseDeadline.toISOString(),
      participantCount: m._count.participants,
      respondedCount: respondedByMeeting.get(m.id) ?? 0,
      // 내가 owner 면 ORGANIZER, 아니면 참여자(PARTICIPANT). 둘 다면 owner 우선.
      role:
        m.ownerId === userId ? MeetingRole.ORGANIZER : MeetingRole.PARTICIPANT,
      confirmedStartAt: m.confirmedStartAt
        ? m.confirmedStartAt.toISOString()
        : null,
      confirmedEndAt: m.confirmedEndAt ? m.confirmedEndAt.toISOString() : null,
    }));
  }

  // GET /api/meetings/:meetingId — JWT 필요 + 모임장 소유 검증(공유 assertMeetingOwner).
  async getMeeting(meetingId: number, userId: number): Promise<MeetingDetail> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      include: {
        _count: { select: { participants: true } },
        participants: {
          where: { userId },
          select: { id: true, guestName: true },
        },
      },
    });
    assertMeetingOwner(meeting, userId);
    // 회원은 한 모임에 한 번만 참여하므로(unique) 많아야 1건.
    const me = meeting.participants.at(0);

    // respondedCount: 가능시간을 1개라도 제출한 distinct 참여자 수.
    const responded = await this.prisma.participantAvailability.findMany({
      where: { meetingId },
      distinct: ['participantId'],
      select: { participantId: true },
    });

    const webBaseUrl = process.env.WEB_BASE_URL ?? 'http://localhost:3000';

    return {
      meetingId: meeting.id,
      title: meeting.title,
      status: meeting.status,
      category: meeting.category,
      startDate: meeting.startDate.toISOString().slice(0, 10),
      endDate: meeting.endDate.toISOString().slice(0, 10),
      responseDeadline: meeting.responseDeadline.toISOString(),
      description: meeting.description,
      availableStartTime: meeting.availableStartTime,
      availableEndTime: meeting.availableEndTime,
      durationHours: meeting.durationHours,
      inviteUrl: `${webBaseUrl}/invite/${meeting.inviteToken}`,
      version: meeting.version,
      confirmedStartAt: meeting.confirmedStartAt
        ? meeting.confirmedStartAt.toISOString()
        : null,
      confirmedEndAt: meeting.confirmedEndAt
        ? meeting.confirmedEndAt.toISOString()
        : null,
      participantCount: meeting._count.participants,
      respondedCount: responded.length,
      // 모임장 전용 엔드포인트(assertMeetingOwner 통과) — 항상 ORGANIZER.
      role: MeetingRole.ORGANIZER,
      myParticipation: me
        ? {
            participantId: me.id,
            guestName: me.guestName,
            hasResponded: responded.some((r) => r.participantId === me.id),
          }
        : null,
    };
  }

  // GET /api/meetings/:meetingId/participants — JWT + 모임장 소유. 필수참석자 지정 화면용.
  async listParticipants(
    meetingId: number,
    userId: number,
  ): Promise<ParticipantsResponse> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    const participants = await this.prisma.participant.findMany({
      where: { meetingId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        guestName: true,
        participantType: true,
        isRequired: true,
      },
    });

    // 응답(가능시간 1개라도 제출)한 participantId 집합 — 단일 distinct 쿼리.
    const responded = await this.prisma.participantAvailability.findMany({
      where: { meetingId },
      distinct: ['participantId'],
      select: { participantId: true },
    });
    const respondedSet = new Set(responded.map((r) => r.participantId));

    return {
      participants: participants.map((p) => ({
        participantId: p.id,
        guestName: p.guestName,
        participantType: p.participantType,
        isRequired: p.isRequired,
        hasResponded: respondedSet.has(p.id),
      })),
    };
  }

  // DELETE /api/meetings/:meetingId — JWT + 모임장 소유. 상태 무관 언제든 삭제.
  // 참여자·슬롯·가능시간·추천결과·상태로그는 스키마 onDelete Cascade 로 연쇄 삭제된다.
  async deleteMeeting(
    meetingId: number,
    userId: number,
  ): Promise<Record<string, never>> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    // findUnique 와 delete 사이에 다른 요청이 먼저 삭제하면 Prisma 가 P2025(행 없음)를
    // 던진다 — 계약 외 500 대신 404 로 변환(경합 idempotent 처리). auth 의 P2002 판별과 동일 방식.
    try {
      await this.prisma.meeting.delete({ where: { id: meetingId } });
    } catch (e) {
      if (this.isRecordNotFound(e)) {
        throw meetingNotFound();
      }
      throw e;
    }

    return {};
  }

  // Prisma 레코드 부재(P2025) 판별 — auth.service 의 isUniqueViolation 과 같은 duck-typing.
  private isRecordNotFound(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2025'
    );
  }

  // GET /api/meetings/:meetingId/aggregate — JWT + 모임장 소유. 응답 현황 히트맵용.
  // 슬롯별 가능/애매/불가 카운트. 추천 엔진의 window 단위 집계와 달리 개별 1시간 슬롯
  // 단위라 엔진 로직을 재사용하지 않고 (slotId, status) groupBy 로 직접 집계한다.
  async getAggregate(
    meetingId: number,
    userId: number,
  ): Promise<AggregateResponse> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    const [slots, grouped] = await Promise.all([
      this.prisma.availabilitySlot.findMany({
        where: { meetingId },
        orderBy: { slotStartAt: 'asc' },
        select: { id: true, slotStartAt: true },
      }),
      this.prisma.participantAvailability.groupBy({
        by: ['slotId', 'availabilityStatus'],
        where: { meetingId },
        _count: { _all: true },
      }),
    ]);

    // (slotId -> 상태별 카운트) 누적. 응답 없는 슬롯은 아래 map 에서 0 으로 채워진다.
    const countsBySlot = new Map<
      number,
      { available: number; maybe: number; unavailable: number }
    >();
    for (const g of grouped) {
      const entry = countsBySlot.get(g.slotId) ?? {
        available: 0,
        maybe: 0,
        unavailable: 0,
      };
      const count = g._count._all;
      if (g.availabilityStatus === AvailabilityStatus.AVAILABLE) {
        entry.available = count;
      } else if (g.availabilityStatus === AvailabilityStatus.MAYBE) {
        entry.maybe = count;
      } else {
        entry.unavailable = count;
      }
      countsBySlot.set(g.slotId, entry);
    }

    return {
      meetingId,
      slots: slots.map((s) => {
        const c = countsBySlot.get(s.id);
        return {
          slotId: s.id,
          startAt: s.slotStartAt.toISOString(),
          availableCount: c?.available ?? 0,
          maybeCount: c?.maybe ?? 0,
          unavailableCount: c?.unavailable ?? 0,
        };
      }),
    };
  }

  // GET /api/meetings/:meetingId/vote-details — JWT + 모임장 소유. 공개 초대 API에는 없음.
  // "누가 어떤 시간에 무엇을 선택했는지" 전체 상세 — 슬롯별 투표 + 추천 구간별 참여자 상태.
  // 추천 구간 상태는 recommendation.engine 의 classifyParticipant 를 그대로 재사용해,
  // 프론트가 규칙을 별도 재구현할 때 생길 수 있는 추천 인원수와의 불일치를 막는다.
  async getVoteDetails(
    meetingId: number,
    userId: number,
  ): Promise<VoteDetailsResponse> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    const [participants, slots, responses, recommendations] = await Promise.all(
      [
        this.prisma.participant.findMany({
          where: { meetingId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            guestName: true,
            participantType: true,
            isRequired: true,
          },
        }),
        this.prisma.availabilitySlot.findMany({
          where: { meetingId },
          orderBy: { slotStartAt: 'asc' },
          select: { id: true, slotStartAt: true, slotEndAt: true },
        }),
        this.prisma.participantAvailability.findMany({
          where: { meetingId },
          select: {
            participantId: true,
            slotId: true,
            availabilityStatus: true,
          },
        }),
        this.prisma.recommendationResult.findMany({
          where: { meetingId },
          orderBy: { rank: 'asc' },
          select: { id: true, startAt: true, endAt: true },
        }),
      ],
    );

    // hasResponded: 응답 목록에 한 번이라도 등장하는지로 판정(별도 distinct 쿼리 불필요 —
    // 이미 전체 응답을 메모리에 들고 있어 listParticipants 와 달리 재조회하지 않는다).
    const respondedParticipantIds = new Set(
      responses.map((r) => r.participantId),
    );
    const participantsOut = participants.map((p) => ({
      participantId: p.id,
      guestName: p.guestName,
      participantType: p.participantType,
      isRequired: p.isRequired,
      hasResponded: respondedParticipantIds.has(p.id),
    }));

    // 슬롯별 투표 — 미응답 참여자는 votes 에 없음(aggregate 카운트와 합이 일치해야 함).
    const votesBySlot = new Map<
      number,
      Array<{ participantId: number; status: AvailabilityStatus }>
    >();
    for (const r of responses) {
      const list = votesBySlot.get(r.slotId) ?? [];
      list.push({
        participantId: r.participantId,
        status: r.availabilityStatus,
      });
      votesBySlot.set(r.slotId, list);
    }
    const slotsOut: SlotVoteDetail[] = slots.map((s) => ({
      slotId: s.id,
      startAt: s.slotStartAt.toISOString(),
      endAt: s.slotEndAt.toISOString(),
      votes: votesBySlot.get(s.id) ?? [],
    }));

    // 추천 구간별 참여자 상태 — 저장된 추천 행은 slotId 목록을 갖고 있지 않으므로
    // (startAt~endAt) 범위로 해당 구간의 슬롯들을 다시 골라 classifyParticipant 에 넣는다.
    // ISO 문자열은 사전식 비교가 시간 순서와 일치해 그대로 범위 비교에 쓸 수 있다.
    const engineSlots: EngineSlot[] = slots.map((s) => ({
      id: s.id,
      slotStartAt: s.slotStartAt.toISOString(),
      slotEndAt: s.slotEndAt.toISOString(),
    }));
    const statusByKey = buildStatusMap(responses);
    const recommendationsOut: RecommendationParticipantDetail[] =
      recommendations.map((rec) => {
        const rangeStart = rec.startAt.toISOString();
        const rangeEnd = rec.endAt.toISOString();
        const window = engineSlots.filter(
          (s) => s.slotStartAt >= rangeStart && s.slotEndAt <= rangeEnd,
        );
        return {
          recommendationId: rec.id,
          // 전체 참여자 포함 — 미응답자도 NO_RESPONSE 로 명시(완료조건).
          participantStatuses: participants.map((p) => ({
            participantId: p.id,
            status:
              INTERVAL_CLASS_TO_WINDOW_STATUS[
                classifyParticipant(p.id, window, statusByKey)
              ],
          })),
        };
      });

    return {
      meetingId,
      participants: participantsOut,
      slots: slotsOut,
      recommendations: recommendationsOut,
    };
  }

  // PATCH /api/meetings/:meetingId/participants/:participantId — JWT + 모임장 소유.
  // is_required 변경 후 추천 재계산(8단계 ①에 영향).
  async setParticipantRequired(
    meetingId: number,
    participantId: number,
    userId: number,
    isRequired: boolean,
  ): Promise<Participant> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true },
    });
    assertMeetingOwner(meeting, userId);

    const participant = await this.prisma.participant.findUnique({
      where: { id: participantId },
      select: { id: true, meetingId: true },
    });
    // 존재하지 않거나, 이 모임 소속이 아니면 404.
    if (!participant || participant.meetingId !== meetingId) {
      throw meetingNotFound();
    }

    const updated = await this.prisma.participant.update({
      where: { id: participantId },
      data: { isRequired },
      select: {
        id: true,
        guestName: true,
        participantType: true,
        isRequired: true,
      },
    });

    // 필수참석자 변경 → 추천 결과 재계산.
    await this.recommendationsService.recompute(meetingId);

    return {
      participantId: updated.id,
      guestName: updated.guestName,
      participantType: updated.participantType,
      isRequired: updated.isRequired,
    };
  }

  // DELETE /api/meetings/:meetingId/participants/:participantId — JWT + 모임장 소유.
  // COLLECTING/READY_TO_CONFIRM 에서만 허용(확정된 모임은 결과 보존을 위해 거부).
  // availability는 Participant.availabilities 의 onDelete: Cascade(schema)로 함께 삭제된다.
  async deleteParticipant(
    meetingId: number,
    participantId: number,
    userId: number,
  ): Promise<Record<string, never>> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true, status: true },
    });
    assertMeetingOwner(meeting, userId);

    // 사전 status 체크 — 흔한 "이미 확정된 모임" 케이스를 빠르게 거부(confirmMeeting 과 동일 패턴).
    if (
      meeting.status !== MeetingStatus.COLLECTING &&
      meeting.status !== MeetingStatus.READY_TO_CONFIRM
    ) {
      throw this.participantMeetingNotEditable();
    }

    // 존재+소속+상태를 where 절에 모두 넣어 원자적으로 확인 — 이 체크와 삭제 사이에
    // 다른 요청이 모임을 확정해도(경합) 확정된 모임에서 삭제가 새어나가지 않는다
    // (confirmMeeting 의 조건부 updateMany 경합 방어와 정합).
    const { count } = await this.prisma.participant.deleteMany({
      where: {
        id: participantId,
        meetingId,
        meeting: {
          status: {
            in: [MeetingStatus.COLLECTING, MeetingStatus.READY_TO_CONFIRM],
          },
        },
      },
    });
    if (count === 0) {
      // count===0 인 이유가 "참여자 없음/다른 모임 소속" 인지 "그 사이 확정됨" 인지 구분.
      const stillExists = await this.prisma.participant.findFirst({
        where: { id: participantId, meetingId },
        select: { id: true },
      });
      if (stillExists) {
        throw this.participantMeetingNotEditable();
      }
      throw participantNotFound();
    }

    // 참여자 삭제 → 추천 결과 재계산(8단계 ①~⑥에 영향).
    await this.recommendationsService.recompute(meetingId);

    return {};
  }

  private participantMeetingNotEditable(): DomainException {
    return new DomainException(
      ErrorCode.MEETING_NOT_EDITABLE,
      HttpStatus.CONFLICT,
      '확정된 모임의 참여자는 삭제할 수 없습니다.',
    );
  }

  // POST /api/meetings/:meetingId/confirm — JWT + 모임장 소유.
  // 추천 결과 1개를 골라 모임을 CONFIRMED 로 확정한다. 확정 시각은 추천 행의
  // start/end 를 스냅샷으로 복사(이후 추천 재계산돼도 불변). 중복 확정 방지는
  // 상태 조건부 updateMany(count) 로 보장. 2~4 를 한 트랜잭션으로 원자 처리.
  async confirmMeeting(
    meetingId: number,
    userId: number,
    recommendationId: number,
  ): Promise<ConfirmResult> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, ownerId: true, status: true },
    });
    assertMeetingOwner(meeting, userId);

    // 사전 status 체크 — 흔한 재확정 케이스를 트랜잭션 전에 409 로 빠르게 거부.
    if (
      meeting.status !== MeetingStatus.COLLECTING &&
      meeting.status !== MeetingStatus.READY_TO_CONFIRM
    ) {
      throw this.meetingAlreadyConfirmed();
    }
    const previousStatus = meeting.status;

    return this.prisma.$transaction(async (tx) => {
      // 응답 0건이면 확정할 근거가 없다(#29). 남아 있는 과거 추천 행으로 확정되는 것도 막는다.
      const responseCount = await tx.participantAvailability.count({
        where: { meetingId },
      });
      if (responseCount === 0) {
        throw new DomainException(
          ErrorCode.NO_RESPONSES,
          HttpStatus.CONFLICT,
          '응답이 없어 일정을 확정할 수 없습니다.',
        );
      }

      const recommendation = await tx.recommendationResult.findUnique({
        where: { id: recommendationId },
        select: { id: true, meetingId: true, startAt: true, endAt: true },
      });
      // 없거나 이 모임의 추천이 아니면 404.
      if (!recommendation || recommendation.meetingId !== meetingId) {
        throw meetingNotFound();
      }
      // 이미 시작한 시간으로는 확정할 수 없다(프론트 canConfirm 과 같은 기준).
      if (recommendation.startAt.getTime() <= Date.now()) {
        throw new DomainException(
          ErrorCode.RECOMMENDATION_ALREADY_STARTED,
          HttpStatus.CONFLICT,
          '이미 시작한 시간은 확정할 수 없습니다.',
        );
      }

      // 상태 조건부 UPDATE — COLLECTING/READY_TO_CONFIRM 일 때만 CONFIRMED 로.
      // count===0 이면 그 사이 이미 확정/마감됐다는 뜻(경합) → 409.
      const { count } = await tx.meeting.updateMany({
        where: {
          id: meetingId,
          status: {
            in: [MeetingStatus.COLLECTING, MeetingStatus.READY_TO_CONFIRM],
          },
        },
        data: {
          status: MeetingStatus.CONFIRMED,
          confirmedStartAt: recommendation.startAt,
          confirmedEndAt: recommendation.endAt,
        },
      });
      if (count === 0) {
        throw this.meetingAlreadyConfirmed();
      }

      await tx.meetingStateLog.create({
        data: {
          meetingId,
          previousStatus,
          nextStatus: MeetingStatus.CONFIRMED,
          reason: 'confirmed',
        },
      });

      return {
        meetingId,
        status: MeetingStatus.CONFIRMED,
        confirmedStartAt: recommendation.startAt.toISOString(),
        confirmedEndAt: recommendation.endAt.toISOString(),
      };
    });
  }

  // GET /api/meetings/:meetingId/calendar.ics — JWT + 모임장 소유.
  // 확정(CONFIRMED 또는 종료된 CLOSED + confirmed* 존재)된 모임만 .ics 텍스트를 반환한다. 미확정이면 409.
  async downloadCalendar(meetingId: number, userId: number): Promise<string> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
      select: {
        id: true,
        ownerId: true,
        status: true,
        title: true,
        description: true,
        confirmedStartAt: true,
        confirmedEndAt: true,
      },
    });
    assertMeetingOwner(meeting, userId);

    if (
      (meeting.status !== MeetingStatus.CONFIRMED &&
        meeting.status !== MeetingStatus.CLOSED) ||
      !meeting.confirmedStartAt ||
      !meeting.confirmedEndAt
    ) {
      throw new DomainException(
        ErrorCode.MEETING_NOT_CONFIRMED,
        HttpStatus.CONFLICT,
        '아직 확정되지 않은 모임입니다.',
      );
    }

    return buildICS({
      meetingId: meeting.id,
      title: meeting.title,
      description: meeting.description,
      startAt: meeting.confirmedStartAt,
      endAt: meeting.confirmedEndAt,
    });
  }

  private meetingAlreadyConfirmed(): DomainException {
    return new DomainException(
      ErrorCode.MEETING_ALREADY_CONFIRMED,
      HttpStatus.CONFLICT,
      '이미 확정된 모임입니다.',
    );
  }

  // ── 수동 검증 (invites/auth 선례처럼 서비스 내에서 BadRequestException) ──
  private validate(body: CreateMeetingRequest): {
    title: string;
    description: string | null;
    category: MeetingCategory;
    startDate: string;
    endDate: string;
    availableStartTime: string;
    availableEndTime: string;
    durationHours: number;
    responseDeadline: string;
    dates?: string[];
  } {
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('요청 본문이 올바르지 않습니다.');
    }

    const title = parseTitle(body.title);
    const description = parseDescription(body.description);

    if (!Object.values(MeetingCategory).includes(body.category)) {
      throw new BadRequestException('모임 성격(category)이 올바르지 않습니다.');
    }

    if (
      typeof body.startDate !== 'string' ||
      !DATE_PATTERN.test(body.startDate) ||
      Number.isNaN(Date.parse(`${body.startDate}T00:00:00+09:00`))
    ) {
      throw new BadRequestException(
        '시작일 형식(YYYY-MM-DD)이 올바르지 않습니다.',
      );
    }
    if (
      typeof body.endDate !== 'string' ||
      !DATE_PATTERN.test(body.endDate) ||
      Number.isNaN(Date.parse(`${body.endDate}T00:00:00+09:00`))
    ) {
      throw new BadRequestException(
        '종료일 형식(YYYY-MM-DD)이 올바르지 않습니다.',
      );
    }

    const startMs = Date.parse(`${body.startDate}T00:00:00+09:00`);
    const endMs = Date.parse(`${body.endDate}T00:00:00+09:00`);
    if (startMs > endMs) {
      throw new BadRequestException('시작일은 종료일보다 늦을 수 없습니다.');
    }
    // 양끝 포함 일수.
    const periodDays = Math.round((endMs - startMs) / MS_PER_DAY) + 1;
    if (periodDays > MAX_PERIOD_DAYS) {
      throw new BadRequestException(
        `조율 기간은 최대 ${MAX_PERIOD_DAYS}일입니다.`,
      );
    }

    // 특정 날짜 목록(선택). 있으면 범위 안의 부분집합이어야 하고 형식·중복을 검증한다.
    let dates: string[] | undefined;
    if (body.dates !== undefined && body.dates !== null) {
      if (!Array.isArray(body.dates) || body.dates.length === 0) {
        throw new BadRequestException(
          'dates 는 비어 있지 않은 날짜 배열이어야 합니다.',
        );
      }
      const seen = new Set<string>();
      for (const d of body.dates) {
        if (
          typeof d !== 'string' ||
          !DATE_PATTERN.test(d) ||
          Number.isNaN(Date.parse(`${d}T00:00:00+09:00`))
        ) {
          throw new BadRequestException(
            'dates 항목 형식(YYYY-MM-DD)이 올바르지 않습니다.',
          );
        }
        const dMs = Date.parse(`${d}T00:00:00+09:00`);
        if (dMs < startMs || dMs > endMs) {
          throw new BadRequestException(
            'dates 는 시작일~종료일 범위 안이어야 합니다.',
          );
        }
        if (seen.has(d)) {
          throw new BadRequestException('dates 에 중복된 날짜가 있습니다.');
        }
        seen.add(d);
      }
      dates = body.dates;
    }

    if (
      typeof body.availableStartTime !== 'string' ||
      !TIME_PATTERN.test(body.availableStartTime)
    ) {
      throw new BadRequestException(
        '가능 시작 시각(HH:mm)이 올바르지 않습니다.',
      );
    }
    if (
      typeof body.availableEndTime !== 'string' ||
      !TIME_PATTERN.test(body.availableEndTime)
    ) {
      throw new BadRequestException(
        '가능 종료 시각(HH:mm)이 올바르지 않습니다.',
      );
    }

    const [startHour, startMin] = body.availableStartTime
      .split(':')
      .map(Number);
    const [endHour, endMin] = body.availableEndTime.split(':').map(Number);
    if (startMin !== 0 || endMin !== 0) {
      throw new BadRequestException('가능 시각은 정시(분=00)여야 합니다.');
    }
    if (startHour >= endHour) {
      throw new BadRequestException(
        '가능 시작 시각은 종료 시각보다 빨라야 합니다.',
      );
    }

    if (
      typeof body.durationHours !== 'number' ||
      !Number.isInteger(body.durationHours) ||
      body.durationHours < 1 ||
      body.durationHours > 12
    ) {
      throw new BadRequestException(
        '예상 소요 시간은 1~12시간 정수여야 합니다.',
      );
    }
    const windowHours = endHour - startHour;
    if (body.durationHours > windowHours) {
      throw new BadRequestException(
        '예상 소요 시간이 하루 가능시간 창보다 길어 후보 구간이 만들어지지 않습니다.',
      );
    }

    // 첫 후보 = dates 중 가장 이른 날짜(없으면 시작일)의 가능 시작 시각, KST.
    const firstDate = dates ? [...dates].sort()[0] : body.startDate;
    parseDeadline(
      body.responseDeadline,
      Date.parse(`${firstDate}T${body.availableStartTime}:00+09:00`),
    );

    return {
      title,
      description,
      category: body.category,
      startDate: body.startDate,
      endDate: body.endDate,
      availableStartTime: body.availableStartTime,
      availableEndTime: body.availableEndTime,
      durationHours: body.durationHours,
      responseDeadline: body.responseDeadline,
      dates,
    };
  }
}

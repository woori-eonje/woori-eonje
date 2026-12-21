import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  AvailabilityStatus,
  ErrorCode,
  type MyAvailability,
  type SlotsResponse,
  type SubmitAvailabilityRequest,
  type SubmitAvailabilityResponse,
} from '@whenwe/types';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { DomainException } from '../common/domain-exception';
import { RecommendationsService } from '../recommendations/recommendations.service';
import { buildWindows } from '../meetings/slot-generation';
import { resolveOptionalUserId } from '../auth/optional-bearer';

const MAX_INT4 = 2147483647; // PostgreSQL INTEGER 최대값

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recommendations: RecommendationsService,
    private readonly jwtService: JwtService,
  ) {}

  // GET /api/meetings/:meetingId/slots — 인증 불필요
  async listSlots(meetingId: number): Promise<SlotsResponse> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
    });
    if (!meeting) {
      throw this.meetingNotFound();
    }

    const slots = await this.prisma.availabilitySlot.findMany({
      where: { meetingId },
      orderBy: { slotStartAt: 'asc' },
    });

    const mapped = slots.map((slot) => ({
      slotId: slot.id,
      startAt: slot.slotStartAt.toISOString(),
      endAt: slot.slotEndAt.toISOString(),
    }));

    return {
      meetingId,
      durationHours: meeting.durationHours,
      slots: mapped,
      // 소요시간 길이 블록(연속 슬롯 묶음) — FE 블록 선택 UX 용. 1h 슬롯은 그대로 유지.
      windows: buildWindows(mapped, meeting.durationHours),
    };
  }

  // POST /api/meetings/:meetingId/availability — X-Participant-Edit-Token 인증
  async submitAvailability(
    meetingId: number,
    editToken: string | undefined,
    authHeader: string | undefined,
    body: SubmitAvailabilityRequest,
  ): Promise<SubmitAvailabilityResponse> {
    const participant = await this.authenticateParticipant(
      meetingId,
      editToken,
      authHeader,
    );

    // body.participantId 는 토큰의 participant 와 일치해야 한다.
    if (body?.participantId !== participant.id) {
      throw this.tokenInvalid();
    }

    const meeting = await this.prisma.meeting.findUnique({
      where: { id: meetingId },
    });
    if (!meeting) {
      throw this.meetingNotFound();
    }

    // 응답 수집(COLLECTING) 중이고 마감 전일 때만 제출 가능. 마감/확정 이후는 거부.
    // 마감 시각도 직접 본다 — 스케줄러(5분 주기)가 READY_TO_CONFIRM 으로 바꾸기 전 틈에 수정되지 않게(#33).
    if (
      meeting.status !== 'COLLECTING' ||
      meeting.responseDeadline.getTime() <= Date.now()
    ) {
      throw new DomainException(
        ErrorCode.RESPONSE_DEADLINE_PASSED,
        HttpStatus.CONFLICT,
        '응답을 받을 수 있는 기간이 아닙니다.',
      );
    }

    // 요청 본문 검증 (잘못된 status/slotId 가 Prisma 까지 새어 5xx 되는 것을 막는다).
    const expectedVersion = body?.expectedVersion;
    if (
      expectedVersion !== undefined &&
      !(
        Number.isInteger(expectedVersion) &&
        expectedVersion >= 0 &&
        expectedVersion <= MAX_INT4 // DB INTEGER 범위 밖이면 500 대신 400
      )
    ) {
      throw new BadRequestException(
        'expectedVersion 형식이 올바르지 않습니다.',
      );
    }
    const items = body?.items;
    if (!Array.isArray(items)) {
      throw new BadRequestException('items 형식이 올바르지 않습니다.');
    }
    // 빈 배열 제출 차단 — 프론트 검증과 무관하게 서버에서 강제한다. 이 체크를
    // 아래 트랜잭션(삭제+upsert) 이전에 둬서, 빈 제출이 기존 응답을 지우거나
    // 추천을 재계산하지 않고 즉시 거부되게 한다.
    if (items.length < 1) {
      throw new DomainException(
        ErrorCode.AVAILABILITY_REQUIRED,
        HttpStatus.BAD_REQUEST,
        '시간을 하나 이상 선택해 주세요.',
      );
    }
    const validStatuses = new Set<string>(Object.values(AvailabilityStatus));
    for (const item of items) {
      if (!Number.isInteger(item?.slotId) || !validStatuses.has(item?.status)) {
        throw new BadRequestException(
          '가능시간 항목 형식이 올바르지 않습니다.',
        );
      }
    }

    // 제출된 slotId 들이 모두 이 모임의 슬롯인지 검증. 화면을 연 뒤 모임장이 후보를 바꿨으면
    // (전체 수정 시 슬롯 재생성) 옛 slotId 가 섞여 온다 → 후보 새로고침 안내용 409.
    const submittedSlotIds = [...new Set(items.map((item) => item.slotId))];
    if (submittedSlotIds.length > 0) {
      const validSlots = await this.prisma.availabilitySlot.findMany({
        where: { id: { in: submittedSlotIds }, meetingId },
        select: { id: true },
      });
      if (validSlots.length !== submittedSlotIds.length) {
        throw new DomainException(
          ErrorCode.SLOTS_CHANGED,
          HttpStatus.CONFLICT,
          '모임의 후보 시간이 바뀌었습니다. 새로고침 후 다시 선택해 주세요.',
        );
      }
    }

    // 제출 = 이 참여자 응답의 스냅샷 교체. 한 트랜잭션에서:
    //  ⓪ 버전 확인 + 증가(낙관적 락, #68) → ① 이번에 빠진 기존 슬롯 삭제 → ② 제출분 upsert.
    // ⓪ 은 조건부 UPDATE 한 번이라 확인과 증가가 원자적이고, 조건이 안 맞으면 P2025 로 배치 전체가
    // 롤백된다. 같은 참여자의 동시 제출은 이 행의 잠금에서 줄을 서고, 뒤 요청은 바뀐 버전으로 조건을
    // 다시 평가해 거절된다 — 먼저 저장된 응답을 덮어쓰지 않는다. expectedVersion 이 없으면
    // (FE 연동 전) 확인 없이 증가만 한다(같은 참여자 제출은 여전히 행 잠금으로 직렬화).
    let version: number;
    try {
      const [bumped] = await this.prisma.$transaction([
        this.prisma.participant.update({
          where: {
            id: participant.id,
            ...(expectedVersion !== undefined && {
              availabilityVersion: expectedVersion,
            }),
          },
          data: { availabilityVersion: { increment: 1 } },
          select: { availabilityVersion: true },
        }),
        this.prisma.participantAvailability.deleteMany({
          where: {
            participantId: participant.id,
            slotId: { notIn: submittedSlotIds },
          },
        }),
        ...items.map((item) =>
          this.prisma.participantAvailability.upsert({
            where: {
              participantId_slotId: {
                participantId: participant.id,
                slotId: item.slotId,
              },
            },
            create: {
              meetingId,
              participantId: participant.id,
              slotId: item.slotId,
              availabilityStatus: item.status,
            },
            update: {
              availabilityStatus: item.status,
            },
          }),
        ),
      ]);
      version = bumped.availabilityVersion;
    } catch (e) {
      // P2025: 버전 불일치(다른 기기가 먼저 저장). 인증 직후 모임장이 이 참여자를 삭제한
      // 극히 드문 경합도 여기로 오며, 재조회 시 401 로 이어진다.
      if (this.isRecordNotFound(e)) {
        throw new DomainException(
          ErrorCode.AVAILABILITY_CONFLICT,
          HttpStatus.CONFLICT,
          '다른 기기에서 응답이 먼저 저장되었습니다. 최신 응답을 확인한 뒤 다시 제출해 주세요.',
        );
      }
      throw e;
    }

    // 응답 저장 성공 후 추천 재계산 → recommendation_results 갱신.
    await this.recommendations.recompute(meetingId);

    return { saved: true, updatedRecommendation: true, version };
  }

  // GET /api/meetings/:meetingId/availability/me — X-Participant-Edit-Token 인증
  async getMyAvailability(
    meetingId: number,
    editToken: string | undefined,
    authHeader: string | undefined,
  ): Promise<MyAvailability> {
    const participant = await this.authenticateParticipant(
      meetingId,
      editToken,
      authHeader,
    );

    // 버전(participant 행, 인증 시 읽음) → 응답 행 순서로 읽는다. 사이에 저장이 끼면 '옛 버전 + 새
    // 응답'이 나가 다음 제출이 거짓 409 가 될 뿐(안전). 순서를 뒤집으면 유실 쪽이 되니 유지할 것.
    const availabilities = await this.prisma.participantAvailability.findMany({
      where: { participantId: participant.id },
      orderBy: { slotId: 'asc' },
    });

    return {
      participantId: participant.id,
      guestName: participant.guestName,
      version: participant.availabilityVersion,
      items: availabilities.map((row) => ({
        slotId: row.slotId,
        status: row.availabilityStatus,
      })),
    };
  }

  // 참여자 인증: 회원은 Bearer(JWT)→userId, 비회원은 X-Participant-Edit-Token.
  // Bearer 가 있으면 그 경로를 우선하고, 없으면 edit_token 으로 식별한다.
  private async authenticateParticipant(
    meetingId: number,
    editToken: string | undefined,
    authHeader: string | undefined,
  ) {
    // 회원 경로: Bearer 가 유효하면 (userId, meetingId) 로 참여자 조회.
    const userId = await resolveOptionalUserId(
      this.jwtService,
      this.prisma,
      authHeader,
    );
    if (userId !== null) {
      const member = await this.prisma.participant.findUnique({
        where: { userId_meetingId: { userId, meetingId } },
      });
      // 로그인했으나 이 모임의 참여자가 아니면 401(먼저 참여 등록 필요).
      if (!member) {
        throw this.tokenInvalid();
      }
      return member;
    }

    // 비회원 경로: edit_token.
    const token = editToken?.trim();
    if (!token) {
      throw this.tokenInvalid();
    }

    const participant = await this.prisma.participant.findUnique({
      where: { editToken: token },
    });
    // 토큰 무효 또는 다른 모임의 참여자면 동일하게 401 취급.
    if (!participant || participant.meetingId !== meetingId) {
      throw this.tokenInvalid();
    }

    return participant;
  }

  private meetingNotFound(): DomainException {
    return new DomainException(
      ErrorCode.MEETING_NOT_FOUND,
      HttpStatus.NOT_FOUND,
      '모임을 찾을 수 없습니다.',
    );
  }

  // Prisma update 대상 없음(P2025) 판별 — invites/auth 서비스와 같은 duck-typing.
  private isRecordNotFound(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2025'
    );
  }

  private tokenInvalid(): DomainException {
    return new DomainException(
      ErrorCode.PARTICIPANT_EDIT_TOKEN_INVALID,
      HttpStatus.UNAUTHORIZED,
      '유효하지 않은 참여자 토큰입니다.',
    );
  }
}

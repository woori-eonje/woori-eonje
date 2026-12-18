import { randomUUID } from 'node:crypto';
import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash, hashSync } from 'bcryptjs';
import {
  ErrorCode,
  type InvitePublic,
  type ParticipantRegistered,
  type ParticipantSessionRequest,
  type ParticipantSessionResult,
  type RegisterParticipantRequest,
} from '@whenwe/types';
import { PrismaService } from '../prisma/prisma.service';
import { DomainException } from '../common/domain-exception';
import { resolveOptionalUserId } from '../auth/optional-bearer';
import { normalizeNickname } from './nickname';
import { buildICS } from '../meetings/ics';

const PIN_PATTERN = /^\d{4}$/;
const PIN_BCRYPT_ROUNDS = 10; // auth.service.ts 의 BCRYPT_ROUNDS 와 동일 정책.
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCK_DURATION_MS = 10 * 60 * 1000; // 10분
// 존재하지 않는 닉네임/PIN 미설정 참여자에 대해서도 동일 시간이 걸리도록 더미 비교를 수행
// (auth.service.ts 의 DUMMY_PASSWORD_HASH 와 같은 타이밍 사이드채널 방지 패턴).
const DUMMY_PIN_HASH = hashSync('0000', PIN_BCRYPT_ROUNDS);

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async getInvite(inviteToken: string): Promise<InvitePublic> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { inviteToken },
      include: { owner: { select: { nickname: true } } },
    });

    if (!meeting) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_INVALID,
        HttpStatus.NOT_FOUND,
        '유효하지 않은 초대 링크입니다.',
      );
    }

    // 만료(inviteTokenExpiresAt)는 검사하지 않는다 — 만료는 '참여 마감'(등록·PIN 재접속)에만
    // 적용하고, 결과 조회(상태·확정 일정·인원)는 마감 후에도 링크로 계속 볼 수 있게 한다(#33).

    // 등록 인원 + 응답 인원(가능 시간을 1개라도 제출한 참여자, 대시보드 respondedCount 와 같은 기준).
    // 인증 없는 공개 링크라 조회가 잦으므로 응답 행을 가져오지 않고 COUNT 로 센다.
    const [participantCount, respondedCount] = await Promise.all([
      this.prisma.participant.count({ where: { meetingId: meeting.id } }),
      this.prisma.participant.count({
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

  // GET /api/invites/:inviteToken/calendar.ics — 비회원도 확정 일정을 캘린더에 넣을 수 있게
  // 공개 제공(#33). 결과 조회와 같이 참여 마감과 무관하다. 내용은 모임장용 ics 와 같다.
  async getInviteCalendar(inviteToken: string): Promise<string> {
    const meeting = await this.prisma.meeting.findUnique({
      where: { inviteToken },
      select: {
        id: true,
        status: true,
        title: true,
        description: true,
        confirmedStartAt: true,
        confirmedEndAt: true,
      },
    });
    if (!meeting) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_INVALID,
        HttpStatus.NOT_FOUND,
        '유효하지 않은 초대 링크입니다.',
      );
    }
    if (
      meeting.status !== 'CONFIRMED' ||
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

  async registerParticipant(
    inviteToken: string,
    body: RegisterParticipantRequest,
    authHeader?: string,
  ): Promise<ParticipantRegistered> {
    const guestName = body?.guestName?.trim();
    if (!guestName || guestName.length < 2 || guestName.length > 12) {
      throw new BadRequestException('닉네임은 2~12자여야 합니다.');
    }

    const meeting = await this.prisma.meeting.findUnique({
      where: { inviteToken },
    });

    if (!meeting) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_INVALID,
        HttpStatus.NOT_FOUND,
        '유효하지 않은 초대 링크입니다.',
      );
    }

    if (
      meeting.inviteTokenExpiresAt &&
      meeting.inviteTokenExpiresAt.getTime() <= Date.now()
    ) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_EXPIRED,
        HttpStatus.GONE,
        '만료된 초대 링크입니다.',
      );
    }

    // 응답 수집 중(COLLECTING)일 때만 등록 가능. 그 외 상태는 마감 처리.
    if (meeting.status !== 'COLLECTING') {
      throw new DomainException(
        ErrorCode.RESPONSE_DEADLINE_PASSED,
        HttpStatus.GONE,
        '응답을 받을 수 있는 기간이 아닙니다.',
      );
    }

    // Bearer 가 있으면 로그인 사용자를 회원(MEMBER)으로 연동. 없으면 기존 비회원(GUEST).
    const userId = await resolveOptionalUserId(
      this.jwtService,
      this.prisma,
      authHeader,
    );

    if (userId !== null) {
      // 회원은 한 모임 1회 — 이미 참여했으면 기존 참여자를 그대로 반환(멱등).
      // 그러면 FE 가 응답 화면으로 보내 기존 응답을 보거나 변경할 수 있다.
      const existing = await this.prisma.participant.findUnique({
        where: { userId_meetingId: { userId, meetingId: meeting.id } },
      });
      if (existing) {
        return {
          participantId: existing.id,
          guestName: existing.guestName,
          participantEditToken: existing.editToken,
        };
      }

      try {
        const member = await this.prisma.participant.create({
          data: {
            meetingId: meeting.id,
            userId,
            guestName,
            participantType: 'MEMBER',
            // 회원은 JWT 로 응답을 식별하므로 edit_token 을 발급하지 않는다.
            editToken: null,
          },
        });
        return {
          participantId: member.id,
          guestName: member.guestName,
          participantEditToken: null,
        };
      } catch (e) {
        // 경합: findUnique 와 create 사이에 같은 회원이 먼저 등록되면 unique(P2002)
        // 위반 → 멱등 복구로 기존 참여자를 다시 조회해 반환(500 노출 방지).
        if (this.isUniqueViolation(e)) {
          const created = await this.prisma.participant.findUnique({
            where: { userId_meetingId: { userId, meetingId: meeting.id } },
          });
          if (created) {
            return {
              participantId: created.id,
              guestName: created.guestName,
              participantEditToken: created.editToken,
            };
          }
        }
        throw e;
      }
    }

    // 비회원 참여자는 기존 participantId + editToken 식별에 더해, 신규 등록부터는
    // 닉네임(정규화 기준 유일) + 참여 PIN 으로도 재접속할 수 있다(POST .../participants/session).
    // ADR: docs/decisions/0001-guest-participant-pin-reauth.md
    const pin = body?.pin;
    if (!pin || !PIN_PATTERN.test(pin)) {
      throw new BadRequestException('참여 PIN은 숫자 4자리여야 합니다.');
    }

    const normalizedGuestName = normalizeNickname(guestName);
    const duplicate = await this.prisma.participant.findFirst({
      where: { meetingId: meeting.id, normalizedGuestName },
      select: { id: true },
    });
    if (duplicate) {
      throw this.nicknameTaken();
    }

    const pinHash = await hash(pin, PIN_BCRYPT_ROUNDS);
    try {
      const participant = await this.prisma.participant.create({
        data: {
          meetingId: meeting.id,
          userId: null,
          guestName,
          normalizedGuestName,
          participantType: 'GUEST',
          editToken: randomUUID(),
          pinHash,
        },
      });

      return {
        participantId: participant.id,
        guestName: participant.guestName,
        participantEditToken: participant.editToken!,
      };
    } catch (e) {
      // 경합: 중복 확인과 create 사이에 같은 닉네임이 먼저 등록되면 unique(P2002) 위반.
      if (this.isUniqueViolation(e)) {
        throw this.nicknameTaken();
      }
      throw e;
    }
  }

  // POST /api/invites/:inviteToken/participants/session — 비회원 닉네임+PIN 재접속.
  // 신규 비회원(PIN 설정됨)만 대상 — 레거시 비회원(pinHash=null)은 기존 edit token 으로만 접근.
  // 브루트포스 방어: (1) 이 메서드의 실패 카운터+잠금(초대+닉네임 단위),
  // (2) 컨트롤러의 ParticipantSessionThrottlerGuard(IP 단위) — 둘 다 필수.
  async participantSession(
    inviteToken: string,
    body: ParticipantSessionRequest,
  ): Promise<ParticipantSessionResult> {
    const guestName = body?.guestName?.trim();
    const pin = body?.pin;
    if (!guestName || typeof pin !== 'string') {
      throw this.invalidParticipantCredentials();
    }

    const meeting = await this.prisma.meeting.findUnique({
      where: { inviteToken },
    });
    if (!meeting) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_INVALID,
        HttpStatus.NOT_FOUND,
        '유효하지 않은 초대 링크입니다.',
      );
    }
    if (
      meeting.inviteTokenExpiresAt &&
      meeting.inviteTokenExpiresAt.getTime() <= Date.now()
    ) {
      throw new DomainException(
        ErrorCode.INVITE_TOKEN_EXPIRED,
        HttpStatus.GONE,
        '만료된 초대 링크입니다.',
      );
    }

    const normalizedGuestName = normalizeNickname(guestName);
    const participant = await this.prisma.participant.findFirst({
      where: { meetingId: meeting.id, normalizedGuestName },
    });

    // 존재하지 않거나 PIN 을 설정한 적 없는(레거시) 참여자 — 닉네임 존재 여부를 드러내지
    // 않도록 동일한 401 로 응답한다. 더미 해시로도 compare 를 수행해 타이밍을 맞춘다.
    if (!participant || !participant.pinHash) {
      await compare(pin, DUMMY_PIN_HASH);
      throw this.invalidParticipantCredentials();
    }

    const now = new Date();
    if (participant.pinLockedUntil && participant.pinLockedUntil > now) {
      throw this.participantPinLocked(participant.pinLockedUntil);
    }
    // 만료된 잠금은 먼저 정리한다(실패 횟수 0). 아래 시도 예약이 '잠금 없음'을 조건으로 하므로
    // 필요하고, 잠글 때 횟수를 초기화하지 않던 이전 버전의 행(만료 후에도 횟수 5)도 이걸로 풀린다.
    // 조건부라 동시 요청이 겹쳐도 새로 걸린 잠금은 건드리지 않는다.
    if (participant.pinLockedUntil) {
      await this.prisma.participant.updateMany({
        where: { id: participant.id, pinLockedUntil: { lte: now } },
        data: { pinLockedUntil: null, pinFailedAttempts: 0 },
      });
    }

    // 시도 예약: PIN 비교 전에 실패 횟수를 원자적으로 1 올린다. 잠겨 있거나 이번 주기의
    // 5회를 이미 다 썼으면 조건에 맞지 않아 P2025 → 잠금 응답. 그래서 한 IP·여러 IP에서
    // 동시에 몰아 보내도 잠금 주기당 PIN 비교는 최대 5번이다(ADR 0001 '알려진 제약' 해소).
    let attempt: number;
    try {
      const reserved = await this.prisma.participant.update({
        where: {
          id: participant.id,
          pinLockedUntil: null,
          pinFailedAttempts: { lt: PIN_MAX_ATTEMPTS },
        },
        data: { pinFailedAttempts: { increment: 1 } },
        select: { pinFailedAttempts: true },
      });
      attempt = reserved.pinFailedAttempts;
    } catch (e) {
      if (!this.isRecordNotFound(e)) {
        throw e;
      }
      // 이미 잠겼거나, 5회를 다 썼는데 잠금 시각이 아직 없는 상태(5번째 시도가 처리 중이거나,
      // 그 요청이 재시작 등으로 끊겨 기록하지 못함). 후자가 영구 잠금으로 굳지 않도록 여기서
      // 실제 잠금을 기록한다 — 조건부라 처리 중이던 요청의 잠금·성공 리셋과 겹쳐도 일관된다.
      await this.prisma.participant.updateMany({
        where: {
          id: participant.id,
          pinLockedUntil: null,
          pinFailedAttempts: { gte: PIN_MAX_ATTEMPTS },
        },
        data: {
          pinLockedUntil: new Date(Date.now() + PIN_LOCK_DURATION_MS),
          pinFailedAttempts: 0,
        },
      });
      const latest = await this.prisma.participant.findUnique({
        where: { id: participant.id },
        select: { pinLockedUntil: true },
      });
      throw this.participantPinLocked(
        latest?.pinLockedUntil ?? new Date(Date.now() + PIN_LOCK_DURATION_MS),
      );
    }

    const pinOk = await compare(pin, participant.pinHash);
    if (!pinOk) {
      if (attempt >= PIN_MAX_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + PIN_LOCK_DURATION_MS);
        // 잠글 때 실패 횟수를 0으로 돌린다 — 잠금이 풀리면 다시 5회 기회를 준다
        // (안 돌리면 해제 후 한 번만 틀려도 곧바로 재잠금돼 '5회 실패 시 잠금' 규칙과 어긋남).
        await this.prisma.participant.update({
          where: { id: participant.id },
          data: { pinLockedUntil: lockedUntil, pinFailedAttempts: 0 },
        });
        // 잠기는 시도에서 바로 해제 시각을 알려 준다(다음 시도에서야 알게 하지 않음).
        throw this.participantPinLocked(lockedUntil);
      }
      throw this.invalidParticipantCredentials();
    }

    // 성공 — 실패 카운터 초기화. editToken 은 회전시키지 않고 기존 값을 그대로 재사용한다
    // (매 로그인마다 다른 기기의 토큰을 무효화할 이유가 없다).
    await this.prisma.participant.update({
      where: { id: participant.id },
      data: { pinFailedAttempts: 0, pinLockedUntil: null },
    });

    return {
      participantId: participant.id,
      guestName: participant.guestName,
      participantEditToken: participant.editToken!,
    };
  }

  private nicknameTaken(): DomainException {
    return new DomainException(
      ErrorCode.PARTICIPANT_NICKNAME_TAKEN,
      HttpStatus.CONFLICT,
      '이미 사용 중인 닉네임이에요.',
    );
  }

  // Prisma update 대상 없음(P2025) 판별 — isUniqueViolation 과 같은 duck-typing.
  private isRecordNotFound(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2025'
    );
  }

  // Prisma unique 제약 위반(P2002) 판별 — auth.service 의 동명 헬퍼와 같은 duck-typing.
  private isUniqueViolation(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2002'
    );
  }

  private invalidParticipantCredentials(): DomainException {
    return new DomainException(
      ErrorCode.INVALID_PARTICIPANT_CREDENTIALS,
      HttpStatus.UNAUTHORIZED,
      '닉네임 또는 참여 PIN을 확인해 주세요.',
    );
  }

  // PIN 연속 실패 잠금(참여자 단위). IP 단위 제한(PARTICIPANT_LOGIN_RATE_LIMITED)과 코드를
  // 나눠 사용자가 무엇에 걸렸는지 알 수 있게 하고, 남은 시도 횟수는 노출하지 않는다(#28).
  private participantPinLocked(lockedUntil: Date): DomainException {
    return new DomainException(
      ErrorCode.PARTICIPANT_PIN_LOCKED,
      HttpStatus.TOO_MANY_REQUESTS,
      'PIN을 여러 번 틀려 잠시 잠겼어요. 해제 시각 이후 다시 시도해 주세요.',
      lockedUntil,
    );
  }
}

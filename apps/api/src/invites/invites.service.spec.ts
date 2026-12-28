import { hash } from 'bcryptjs';
import type { RegisterParticipantRequest } from '@whenwe/types';
import { InvitesService } from './invites.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { JwtService } from '@nestjs/jwt';

// registerParticipant/participantSession 이 실제로 건드리는 최소 모델만 흉내낸다.
interface FakeMeetingRow {
  id: number;
  inviteToken: string;
  inviteTokenExpiresAt: Date | null;
  status: string;
}
interface FakeParticipantRow {
  id: number;
  meetingId: number;
  userId: number | null;
  guestName: string;
  normalizedGuestName: string | null;
  participantType: 'GUEST' | 'MEMBER';
  editToken: string | null;
  pinHash: string | null;
  pinFailedAttempts: number;
  pinLockedUntil: Date | null;
}

function makeInvitesFakePrisma(
  meeting: FakeMeetingRow | null,
  participantRows: FakeParticipantRow[],
): PrismaService {
  let nextId = 1000;
  const prisma = {
    meeting: { findUnique: () => Promise.resolve(meeting) },
    participant: {
      findUnique: ({
        where,
      }: {
        where: { userId_meetingId?: { userId: number; meetingId: number } };
      }) => {
        if ('id' in where) {
          const byId = participantRows.find(
            (p) => p.id === (where as { id: number }).id,
          );
          return Promise.resolve(byId ? { ...byId } : null);
        }
        if (!where.userId_meetingId) return Promise.resolve(null);
        const { userId, meetingId } = where.userId_meetingId;
        const found = participantRows.find(
          (p) => p.userId === userId && p.meetingId === meetingId,
        );
        return Promise.resolve(found ? { ...found } : null);
      },
      findFirst: ({
        where,
      }: {
        where: { meetingId: number; normalizedGuestName: string };
      }) => {
        const found = participantRows.find(
          (p) =>
            p.meetingId === where.meetingId &&
            p.normalizedGuestName === where.normalizedGuestName,
        );
        return Promise.resolve(found ? { ...found } : null);
      },
      create: ({ data }: { data: Partial<FakeParticipantRow> }) => {
        // 실제 Prisma 처럼 (meetingId, normalizedGuestName) 유니크를 검사(null 은 예외).
        if (
          data.normalizedGuestName != null &&
          participantRows.some(
            (p) =>
              p.meetingId === data.meetingId &&
              p.normalizedGuestName === data.normalizedGuestName,
          )
        ) {
          const err = Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
          });
          return Promise.reject(err);
        }
        const row: FakeParticipantRow = {
          id: nextId++,
          meetingId: data.meetingId!,
          userId: data.userId ?? null,
          guestName: data.guestName!,
          normalizedGuestName: data.normalizedGuestName ?? null,
          participantType:
            (data.participantType as 'GUEST' | 'MEMBER') ?? 'GUEST',
          editToken: data.editToken ?? null,
          pinHash: data.pinHash ?? null,
          pinFailedAttempts: 0,
          pinLockedUntil: null,
        };
        participantRows.push(row);
        return Promise.resolve(row);
      },
      update: ({
        where,
        data,
      }: {
        where: FakeParticipantWhere;
        data: Partial<Omit<FakeParticipantRow, 'pinFailedAttempts'>> & {
          pinFailedAttempts?: number | { increment: number };
        };
      }) => {
        const row = participantRows.find((p) => matchesWhere(p, where));
        if (!row) {
          // 실제 Prisma 처럼 조건에 맞는 행이 없으면 P2025.
          return Promise.reject(
            Object.assign(new Error('Record not found'), { code: 'P2025' }),
          );
        }
        if (typeof data.pinFailedAttempts === 'object') {
          row.pinFailedAttempts += data.pinFailedAttempts.increment;
        } else if (typeof data.pinFailedAttempts === 'number') {
          row.pinFailedAttempts = data.pinFailedAttempts;
        }
        if ('pinLockedUntil' in data) {
          row.pinLockedUntil = data.pinLockedUntil as Date | null;
        }
        // 실제 Prisma 처럼 갱신 시점의 스냅샷을 돌려준다(같은 객체를 주면 동시 요청이
        // 나중에 올린 값이 이미 끝난 update 결과에도 비쳐 보인다).
        return Promise.resolve({ ...row });
      },
      updateMany: ({
        where,
        data,
      }: {
        where: FakeParticipantWhere;
        data: Partial<FakeParticipantRow>;
      }) => {
        const rows = participantRows.filter((p) => matchesWhere(p, where));
        for (const row of rows) Object.assign(row, data);
        return Promise.resolve({ count: rows.length });
      },
    },
  };
  return prisma as unknown as PrismaService;
}

// 서비스가 쓰는 participant where 조건만 흉내 낸다(id + 잠금/실패횟수 조건).
interface FakeParticipantWhere {
  id: number;
  pinLockedUntil?: null | { lte: Date };
  pinFailedAttempts?: { lt: number } | { gte: number };
}
function matchesWhere(p: FakeParticipantRow, w: FakeParticipantWhere) {
  if (p.id !== w.id) return false;
  if (w.pinLockedUntil === null && p.pinLockedUntil !== null) return false;
  if (
    w.pinLockedUntil &&
    !(p.pinLockedUntil && p.pinLockedUntil <= w.pinLockedUntil.lte)
  ) {
    return false;
  }
  const attempts = w.pinFailedAttempts;
  if (attempts && 'lt' in attempts && !(p.pinFailedAttempts < attempts.lt)) {
    return false;
  }
  if (attempts && 'gte' in attempts && !(p.pinFailedAttempts >= attempts.gte)) {
    return false;
  }
  return true;
}

const fakeJwtService = {} as unknown as JwtService; // authHeader 없는 테스트만 다루므로 호출되지 않음

describe('InvitesService.registerParticipant — 비회원 PIN', () => {
  const meeting: FakeMeetingRow = {
    id: 1,
    inviteToken: 'invite-1',
    inviteTokenExpiresAt: null,
    status: 'COLLECTING',
  };

  function makeBody(
    overrides: Partial<RegisterParticipantRequest> = {},
  ): RegisterParticipantRequest {
    return { guestName: '민수', pin: '1234', ...overrides };
  }

  it('PIN 형식이 숫자 4자리가 아니면 400을 던진다', async () => {
    const prisma = makeInvitesFakePrisma(meeting, []);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.registerParticipant(
        'invite-1',
        makeBody({ pin: '12a4' }),
        undefined,
      ),
    ).rejects.toThrow('참여 PIN은 숫자 4자리여야 합니다.');
    await expect(
      service.registerParticipant(
        'invite-1',
        makeBody({ pin: '123' }),
        undefined,
      ),
    ).rejects.toThrow('참여 PIN은 숫자 4자리여야 합니다.');
    await expect(
      service.registerParticipant(
        'invite-1',
        makeBody({ pin: undefined }),
        undefined,
      ),
    ).rejects.toThrow('참여 PIN은 숫자 4자리여야 합니다.');
  });

  it('같은 모임에 정규화 닉네임이 중복되면 409(PARTICIPANT_NICKNAME_TAKEN)를 던진다', async () => {
    const existingPinHash = await hash('9999', 10);
    const prisma = makeInvitesFakePrisma(meeting, [
      {
        id: 1,
        meetingId: 1,
        userId: null,
        guestName: '민수',
        normalizedGuestName: '민수', // 이미 정규화된 형태로 저장돼 있음
        participantType: 'GUEST',
        editToken: 'existing-token',
        pinHash: existingPinHash,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      },
    ]);
    const service = new InvitesService(prisma, fakeJwtService);

    // 공백만 다른 "  민수  "(정규화하면 기존 "민수"와 동일)로 재등록 시도 — 정규화
    // 자체가 중복을 잡아내는지 검증(단순 문자열 완전일치가 아니라).
    await expect(
      service.registerParticipant(
        'invite-1',
        makeBody({ guestName: '  민수  ' }),
        undefined,
      ),
    ).rejects.toMatchObject({ code: 'PARTICIPANT_NICKNAME_TAKEN' });
  });

  it('정상 등록 시 PIN을 해시로 저장하고 평문을 응답에 노출하지 않는다', async () => {
    const participantRows: FakeParticipantRow[] = [];
    const prisma = makeInvitesFakePrisma(meeting, participantRows);
    const service = new InvitesService(prisma, fakeJwtService);

    const result = await service.registerParticipant(
      'invite-1',
      makeBody(),
      undefined,
    );

    expect(result.guestName).toBe('민수');
    expect(typeof result.participantEditToken).toBe('string');
    expect(JSON.stringify(result)).not.toContain('1234'); // 평문 PIN 미노출

    expect(participantRows).toHaveLength(1);
    expect(participantRows[0].normalizedGuestName).toBe('민수');
    expect(participantRows[0].pinHash).not.toBe('1234');
    expect(participantRows[0].pinHash).not.toBeNull();
  });

  it('다른 모임에는 같은 닉네임으로 등록할 수 있다', async () => {
    const otherMeetingParticipant: FakeParticipantRow = {
      id: 1,
      meetingId: 999, // 다른 모임
      userId: null,
      guestName: '민수',
      normalizedGuestName: '민수',
      participantType: 'GUEST',
      editToken: 'other-token',
      pinHash: 'x',
      pinFailedAttempts: 0,
      pinLockedUntil: null,
    };
    const prisma = makeInvitesFakePrisma(meeting, [otherMeetingParticipant]);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.registerParticipant('invite-1', makeBody(), undefined),
    ).resolves.toMatchObject({ guestName: '민수' });
  });
});

describe('InvitesService.registerParticipant — 회원 이름 길이(#93)', () => {
  const LONG_NAME = '가'.repeat(30); // 자동 등록된 모임장의 계정 닉네임

  function setup(rows: FakeParticipantRow[]) {
    const prisma = Object.assign(
      makeInvitesFakePrisma(
        {
          id: 1,
          inviteToken: 'invite-1',
          inviteTokenExpiresAt: null,
          status: 'COLLECTING',
        },
        rows,
      ),
      { user: { findUnique: () => Promise.resolve({}) } },
    );
    const jwt = {
      verifyAsync: () => Promise.resolve({ sub: 7 }),
    } as unknown as JwtService;
    return new InvitesService(prisma, jwt);
  }

  it('이미 참여한 회원은 이름이 2~12자가 아니어도 기존 참여자를 돌려준다', async () => {
    const rows: FakeParticipantRow[] = [
      {
        id: 50,
        meetingId: 1,
        userId: 7,
        guestName: LONG_NAME,
        normalizedGuestName: null,
        participantType: 'MEMBER',
        editToken: null,
        pinHash: null,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      },
    ];

    await expect(
      setup(rows).registerParticipant(
        'invite-1',
        { guestName: LONG_NAME },
        'Bearer token',
      ),
    ).resolves.toEqual({
      participantId: 50,
      guestName: LONG_NAME,
      participantEditToken: null,
    });
    expect(rows).toHaveLength(1);
  });

  it('처음 참여하는 회원은 그대로 2~12자만 받는다', async () => {
    const rows: FakeParticipantRow[] = [];

    await expect(
      setup(rows).registerParticipant(
        'invite-1',
        { guestName: LONG_NAME },
        'Bearer token',
      ),
    ).rejects.toThrow('닉네임은 2~12자여야 합니다.');
    expect(rows).toHaveLength(0);
  });
});

describe('InvitesService.participantSession', () => {
  const meeting: FakeMeetingRow = {
    id: 1,
    inviteToken: 'invite-1',
    inviteTokenExpiresAt: null,
    status: 'COLLECTING',
  };

  async function makeParticipant(
    overrides: Partial<FakeParticipantRow> = {},
  ): Promise<FakeParticipantRow> {
    return {
      id: 1,
      meetingId: 1,
      userId: null,
      guestName: '민수',
      normalizedGuestName: '민수',
      participantType: 'GUEST',
      editToken: 'edit-token-abc',
      pinHash: await hash('1234', 10),
      pinFailedAttempts: 0,
      pinLockedUntil: null,
      ...overrides,
    };
  }

  it('존재하지 않는 닉네임이면 401(INVALID_PARTICIPANT_CREDENTIALS)을 던진다', async () => {
    const prisma = makeInvitesFakePrisma(meeting, []);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '없는사람',
        pin: '1234',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_CREDENTIALS' });
  });

  it('PIN을 설정한 적 없는(레거시) 참여자는 401을 던진다', async () => {
    const legacy = await makeParticipant({ pinHash: null });
    const prisma = makeInvitesFakePrisma(meeting, [legacy]);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '1234',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_CREDENTIALS' });
  });

  it('PIN이 틀리면 401을 던지고 실패 횟수를 늘린다', async () => {
    const participant = await makeParticipant();
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '0000',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_CREDENTIALS' });
    expect(rows[0].pinFailedAttempts).toBe(1);
  });

  it('5번째 실패에서 잠기며 바로 429(PARTICIPANT_PIN_LOCKED)+해제 시각을 돌려주고, 잠긴 동안은 정답이어도 같은 응답', async () => {
    const participant = await makeParticipant();
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);
    const attempt = (pin: string) =>
      service.participantSession('invite-1', { guestName: '민수', pin });

    for (let i = 0; i < 4; i++) {
      await expect(attempt('0000')).rejects.toMatchObject({
        code: 'INVALID_PARTICIPANT_CREDENTIALS',
      });
    }
    const locked = attempt('0000');
    await expect(locked).rejects.toMatchObject({
      code: 'PARTICIPANT_PIN_LOCKED',
      httpStatus: 429,
    });
    expect(rows[0].pinFailedAttempts).toBe(0); // 잠그면서 초기화
    const lockedUntil = rows[0].pinLockedUntil;
    expect(lockedUntil).not.toBeNull();
    await expect(locked).rejects.toMatchObject({ retryAt: lockedUntil });

    // 잠긴 상태에서는 정답 PIN 을 넣어도 같은 잠금 응답(해제 시각 동일).
    await expect(attempt('1234')).rejects.toMatchObject({
      code: 'PARTICIPANT_PIN_LOCKED',
      retryAt: lockedUntil,
    });
  });

  it('동시에 몰려온 틀린 PIN 20개 중 PIN 비교까지 가는 건 잠금 주기당 5개뿐이다(#27)', async () => {
    const participant = await makeParticipant();
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        service.participantSession('invite-1', {
          guestName: '민수',
          pin: '0000',
        }),
      ),
    );
    const codes = results.map((r) =>
      r.status === 'rejected' ? (r.reason as { code: string }).code : 'OK',
    );

    // 4번은 틀렸다(401), 5번째는 잠기며 PIN_LOCKED, 나머지 15개는 비교 없이 PIN_LOCKED.
    expect(
      codes.filter((c) => c === 'INVALID_PARTICIPANT_CREDENTIALS'),
    ).toHaveLength(4);
    expect(codes.filter((c) => c === 'PARTICIPANT_PIN_LOCKED')).toHaveLength(
      16,
    );
    expect(rows[0].pinLockedUntil).not.toBeNull();
  });

  it('4번 틀린 뒤 정답이면 5번째 시도로 통과하고 횟수는 0으로 돌아간다', async () => {
    const participant = await makeParticipant({ pinFailedAttempts: 4 });
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '1234',
      }),
    ).resolves.toMatchObject({ participantId: participant.id });
    expect(rows[0].pinFailedAttempts).toBe(0);
  });

  it('5번째 시도 도중 요청이 끊겨 횟수 5·잠금 없음으로 남아도 영구 잠금이 되지 않는다', async () => {
    const participant = await makeParticipant({ pinFailedAttempts: 5 });
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    // 이번 요청이 실제 10분 잠금을 기록하고 그 시각을 돌려준다.
    const locked = await service
      .participantSession('invite-1', { guestName: '민수', pin: '1234' })
      .catch((e: { code: string; retryAt?: Date }) => e);
    expect(locked).toMatchObject({ code: 'PARTICIPANT_PIN_LOCKED' });
    expect(rows[0].pinLockedUntil).not.toBeNull();
    expect((locked as { retryAt?: Date }).retryAt).toEqual(
      rows[0].pinLockedUntil,
    );

    // 잠금이 만료되면 정답 PIN 으로 다시 들어올 수 있다.
    rows[0].pinLockedUntil = new Date(Date.now() - 1000);
    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '1234',
      }),
    ).resolves.toMatchObject({ participantId: participant.id });
  });

  it('이전 버전이 남긴 만료된 잠금(실패 횟수 5 그대로)도 풀리면 다시 5회 기회가 있다', async () => {
    const participant = await makeParticipant({
      pinFailedAttempts: 5,
      pinLockedUntil: new Date(Date.now() - 1000),
    });
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '0000',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_CREDENTIALS' });
    expect(rows[0].pinFailedAttempts).toBe(1);
    expect(rows[0].pinLockedUntil).toBeNull();
  });

  it('잠금이 풀린 뒤에는 다시 5회 기회가 있다(한 번 틀려도 재잠금 안 됨)', async () => {
    const participant = await makeParticipant();
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);
    const attempt = (pin: string) =>
      service.participantSession('invite-1', { guestName: '민수', pin });

    for (let i = 0; i < 5; i++) {
      await attempt('0000').catch(() => undefined);
    }
    rows[0].pinLockedUntil = new Date(Date.now() - 1000); // 잠금 만료

    await expect(attempt('0000')).rejects.toMatchObject({
      code: 'INVALID_PARTICIPANT_CREDENTIALS',
    });
    expect(rows[0].pinFailedAttempts).toBe(1);
  });

  it('잠금 시간이 지났으면 정답 PIN 재시도가 정상 처리된다', async () => {
    const participant = await makeParticipant({
      pinFailedAttempts: 5,
      pinLockedUntil: new Date(Date.now() - 1000), // 이미 만료된 잠금
    });
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '1234',
      }),
    ).resolves.toMatchObject({ participantId: 1 });
  });

  it('정답이면 participantEditToken을 반환하고 실패 카운터를 초기화한다', async () => {
    const participant = await makeParticipant({ pinFailedAttempts: 2 });
    const rows = [participant];
    const prisma = makeInvitesFakePrisma(meeting, rows);
    const service = new InvitesService(prisma, fakeJwtService);

    const result = await service.participantSession('invite-1', {
      guestName: '  민수  ', // 정규화 대소문자/공백 차이도 매칭돼야 함
      pin: '1234',
    });

    expect(result).toEqual({
      participantId: 1,
      guestName: '민수',
      participantEditToken: 'edit-token-abc',
    });
    expect(rows[0].pinFailedAttempts).toBe(0);
    expect(rows[0].pinLockedUntil).toBeNull();
  });

  it('만료된 초대 토큰이면 410을 던진다', async () => {
    const expired: FakeMeetingRow = {
      ...meeting,
      inviteTokenExpiresAt: new Date(Date.now() - 1000),
    };
    const prisma = makeInvitesFakePrisma(expired, []);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('invite-1', {
        guestName: '민수',
        pin: '1234',
      }),
    ).rejects.toMatchObject({ code: 'INVITE_TOKEN_EXPIRED' });
  });

  it('존재하지 않는 초대 토큰이면 404를 던진다', async () => {
    const prisma = makeInvitesFakePrisma(null, []);
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(
      service.participantSession('no-such-token', {
        guestName: '민수',
        pin: '1234',
      }),
    ).rejects.toMatchObject({ code: 'INVITE_TOKEN_INVALID' });
  });
});

describe('InvitesService.getInvite — 모임장 이름·인원(#24, #33)', () => {
  const baseMeeting = {
    id: 1,
    inviteToken: 'invite-1',
    inviteTokenExpiresAt: null as Date | null,
    title: '송년회',
    description: null as string | null,
    category: 'FRIEND',
    status: 'COLLECTING',
    startDate: new Date('2026-12-20T00:00:00Z'),
    endDate: new Date('2026-12-22T00:00:00Z'),
    durationHours: 2,
    availableStartTime: '18:00',
    availableEndTime: '22:00',
    responseDeadline: new Date('2026-12-19T14:59:00Z'),
    confirmedStartAt: null as Date | null,
    confirmedEndAt: null as Date | null,
    owner: { nickname: '지원' },
  };

  // participant.count 는 두 번 불린다 — 등록 인원(where: meetingId)과 응답 인원(availabilities some).
  function makeGetInviteFakePrisma(
    counts: { participant: number; responded: number },
    meeting: typeof baseMeeting | null = baseMeeting,
  ) {
    const findUnique = jest.fn().mockResolvedValue(meeting);
    const count = jest.fn((args: { where: { availabilities?: unknown } }) =>
      Promise.resolve(
        args.where.availabilities ? counts.responded : counts.participant,
      ),
    );
    const prisma = {
      meeting: { findUnique },
      participant: { count },
    };
    return { prisma: prisma as unknown as PrismaService, findUnique, count };
  }

  it('모임장 닉네임과 등록 인원·응답 제출 인원을 함께 돌려준다', async () => {
    const { prisma, findUnique, count } = makeGetInviteFakePrisma({
      participant: 6,
      responded: 4,
    });
    const service = new InvitesService(prisma, fakeJwtService);

    const invite = await service.getInvite('invite-1');

    expect(invite.organizerName).toBe('지원');
    expect(invite.participantCount).toBe(6);
    expect(invite.respondedCount).toBe(4);
    // 공개 링크 — 모임장 정보는 닉네임만 가져온다(이메일 등이 새지 않게 고정).
    expect(findUnique).toHaveBeenCalledWith({
      where: { inviteToken: 'invite-1' },
      include: { owner: { select: { nickname: true } } },
    });
    expect(count).toHaveBeenCalledWith({ where: { meetingId: 1 } });
    // 가능 시간을 1개라도 제출한 참여자만 센다.
    expect(count).toHaveBeenCalledWith({
      where: { meetingId: 1, availabilities: { some: {} } },
    });
  });

  it('아직 아무도 응답하지 않았으면 0', async () => {
    const { prisma } = makeGetInviteFakePrisma({
      participant: 0,
      responded: 0,
    });
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(service.getInvite('invite-1')).resolves.toMatchObject({
      participantCount: 0,
      respondedCount: 0,
    });
  });

  it('응답 마감(참여 만료) 뒤에도 결과 조회는 된다 — 확정 일정 포함', async () => {
    const { prisma } = makeGetInviteFakePrisma(
      { participant: 4, responded: 4 },
      {
        ...baseMeeting,
        status: 'CONFIRMED',
        inviteTokenExpiresAt: new Date(Date.now() - 1000),
        confirmedStartAt: new Date('2026-12-20T10:00:00Z'),
        confirmedEndAt: new Date('2026-12-20T12:00:00Z'),
      },
    );
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(service.getInvite('invite-1')).resolves.toMatchObject({
      status: 'CONFIRMED',
      confirmedStartAt: '2026-12-20T10:00:00.000Z',
      confirmedEndAt: '2026-12-20T12:00:00.000Z',
    });
  });

  it('없는 초대 토큰이면 404', async () => {
    const { prisma } = makeGetInviteFakePrisma(
      { participant: 0, responded: 0 },
      null,
    );
    const service = new InvitesService(prisma, fakeJwtService);

    await expect(service.getInvite('nope')).rejects.toMatchObject({
      code: 'INVITE_TOKEN_INVALID',
    });
  });
});

describe('InvitesService.getInviteCalendar — 비회원 캘린더 파일(#33)', () => {
  const confirmed = {
    id: 7,
    status: 'CONFIRMED',
    title: '송년회',
    description: null,
    confirmedStartAt: new Date('2026-12-20T10:00:00Z'),
    confirmedEndAt: new Date('2026-12-20T12:00:00Z'),
  };
  function makeService(meeting: Record<string, unknown> | null) {
    const findUnique = jest.fn().mockResolvedValue(meeting);
    const prisma = { meeting: { findUnique } } as unknown as PrismaService;
    return { service: new InvitesService(prisma, fakeJwtService), findUnique };
  }

  it('확정된 모임이면 iCalendar 를 돌려준다(마감·참여 만료와 무관)', async () => {
    const { service, findUnique } = makeService(confirmed);

    const ics = await service.getInviteCalendar('invite-1');

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:송년회');
    expect(ics).toContain('DTSTART:20261220T100000Z');
    // 공개 링크 — ics 에 필요한 필드만 조회한다.
    expect(findUnique).toHaveBeenCalledWith({
      where: { inviteToken: 'invite-1' },
      select: {
        id: true,
        status: true,
        title: true,
        description: true,
        confirmedStartAt: true,
        confirmedEndAt: true,
      },
    });
  });

  it('약속이 끝나 종료된(CLOSED) 모임도 계속 받을 수 있다(#92, ADR 0004)', async () => {
    const { service } = makeService({ ...confirmed, status: 'CLOSED' });

    expect(await service.getInviteCalendar('invite-1')).toContain(
      'DTSTART:20261220T100000Z',
    );
  });

  it('아직 확정 전이면 409(MEETING_NOT_CONFIRMED)', async () => {
    const { service } = makeService({
      ...confirmed,
      status: 'READY_TO_CONFIRM',
      confirmedStartAt: null,
      confirmedEndAt: null,
    });

    await expect(service.getInviteCalendar('invite-1')).rejects.toMatchObject({
      code: 'MEETING_NOT_CONFIRMED',
    });
  });

  it('없는 초대 토큰이면 404', async () => {
    const { service } = makeService(null);

    await expect(service.getInviteCalendar('nope')).rejects.toMatchObject({
      code: 'INVITE_TOKEN_INVALID',
    });
  });
});

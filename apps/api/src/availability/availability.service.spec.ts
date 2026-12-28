import { AvailabilityService } from './availability.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RecommendationsService } from '../recommendations/recommendations.service';
import type { JwtService } from '@nestjs/jwt';
import type { SubmitAvailabilityRequest } from '@whenwe/types';

// submitAvailability 의 빈 배열 차단만 검증하는 최소 가짜 Prisma.
// authenticateParticipant(비회원 edit-token 경로) + meeting 조회만 필요하다.
interface FakeParticipantRow {
  id: number;
  meetingId: number;
  guestName: string;
  editToken: string;
}
interface FakeMeetingRow {
  id: number;
  status: string;
  responseDeadline: Date;
}

function makeAvailabilityFakePrisma(
  meeting: FakeMeetingRow | null,
  participant: FakeParticipantRow | null,
  spies: {
    transaction: jest.Mock;
    deleteMany: jest.Mock;
    upsert: jest.Mock;
  },
): PrismaService {
  const prisma = {
    meeting: { findUnique: () => Promise.resolve(meeting) },
    participant: {
      findUnique: () => Promise.resolve(participant),
    },
    participantAvailability: {
      deleteMany: spies.deleteMany,
      upsert: spies.upsert,
    },
    $transaction: spies.transaction,
  };
  return prisma as unknown as PrismaService;
}

const fakeJwtService = {} as unknown as JwtService; // Authorization 헤더 없는 테스트만 다루므로 호출되지 않음

describe('AvailabilityService.submitAvailability — 빈 응답 제출 차단', () => {
  const meeting: FakeMeetingRow = {
    id: 1,
    status: 'COLLECTING',
    responseDeadline: new Date(Date.now() + 60 * 60 * 1000),
  };
  const participant: FakeParticipantRow = {
    id: 10,
    meetingId: 1,
    guestName: '민수',
    editToken: 'edit-token-abc',
  };

  it('items 가 빈 배열이면 400(AVAILABILITY_REQUIRED)을 던지고 아무것도 쓰지 않는다', async () => {
    const spies = {
      transaction: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    };
    const prisma = makeAvailabilityFakePrisma(meeting, participant, spies);
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new AvailabilityService(
      prisma,
      { recompute } as unknown as RecommendationsService,
      fakeJwtService,
    );

    await expect(
      service.submitAvailability(1, 'edit-token-abc', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: [],
      }),
    ).rejects.toMatchObject({ code: 'AVAILABILITY_REQUIRED' });

    expect(spies.transaction).not.toHaveBeenCalled();
    expect(recompute).not.toHaveBeenCalled();
  });

  it('기존 응답자가 items:[] 를 보내도 저장된 응답이 삭제되지 않는다', async () => {
    // "기존 응답자"라는 조건은 authenticateParticipant/meeting 조회 결과에 드러나지 않으므로
    // (참여자 존재 여부만 확인) 신규/기존 참여자 모두 동일한 참여자 레코드로 재현 가능하다 —
    // 핵심은 빈 배열이면 deleteMany(기존 응답 삭제)가 절대 호출되지 않는다는 것.
    const spies = {
      transaction: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    };
    const prisma = makeAvailabilityFakePrisma(meeting, participant, spies);
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new AvailabilityService(
      prisma,
      { recompute } as unknown as RecommendationsService,
      fakeJwtService,
    );

    await expect(
      service.submitAvailability(1, 'edit-token-abc', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: [],
      }),
    ).rejects.toMatchObject({ code: 'AVAILABILITY_REQUIRED' });

    expect(spies.deleteMany).not.toHaveBeenCalled();
    expect(spies.upsert).not.toHaveBeenCalled();
  });
});

describe('AvailabilityService.submitAvailability — 마감 후 수정 권한 만료(#33)', () => {
  const participant: FakeParticipantRow = {
    id: 10,
    meetingId: 1,
    guestName: '민수',
    editToken: 'edit-token-abc',
  };

  it('스케줄러가 아직 READY_TO_CONFIRM 으로 바꾸기 전이라도 마감 시각이 지났으면 409(RESPONSE_DEADLINE_PASSED)', async () => {
    const meeting: FakeMeetingRow = {
      id: 1,
      status: 'COLLECTING',
      responseDeadline: new Date(Date.now() - 1000),
    };
    const spies = {
      transaction: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    };
    const prisma = makeAvailabilityFakePrisma(meeting, participant, spies);
    const service = new AvailabilityService(
      prisma,
      { recompute: jest.fn() } as unknown as RecommendationsService,
      fakeJwtService,
    );

    await expect(
      service.submitAvailability(1, 'edit-token-abc', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: [{ slotId: 1, status: 'AVAILABLE' }],
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_DEADLINE_PASSED' });
    expect(spies.transaction).not.toHaveBeenCalled();
  });
});

// ── #68 응답 버전 검증(낙관적 락) ──────────────────────────────────
// 배치 트랜잭션($transaction([...]))을 흉내 내는 인메모리 가짜. 실제 PrismaPromise 처럼
// 연산은 지연 실행(lazy)되고, $transaction 이 순서대로 실행하다 실패하면 거기서 멈춘다.
// participant.update 는 where(id + availabilityVersion) 가 맞지 않으면 P2025 로 거절하며,
// 확인과 증가를 한 번에(원자적으로) 처리한다. (실패는 첫 연산에서만 나므로 롤백 흉내는 불필요)
describe('AvailabilityService — 응답 버전 검증(#68)', () => {
  interface Row {
    id: number;
    meetingId: number;
    guestName: string;
    editToken: string;
    availabilityVersion: number;
  }
  interface Saved {
    participantId: number;
    slotId: number;
    status: string;
  }
  type Lazy<T> = PromiseLike<T> & { run: () => Promise<T> };
  function lazy<T>(run: () => Promise<T>): Lazy<T> {
    return { run, then: (ok, fail) => run().then(ok, fail) };
  }

  function setup(rows: Row[], slotIds = [101, 102, 103]) {
    let saved: Saved[] = [];
    const recompute = jest.fn().mockResolvedValue(undefined);
    const prisma = {
      meeting: {
        findUnique: () =>
          Promise.resolve({
            id: 1,
            status: 'COLLECTING',
            responseDeadline: new Date(Date.now() + 60 * 60 * 1000),
          }),
      },
      availabilitySlot: {
        findMany: ({ where }: { where: { id: { in: number[] } } }) =>
          Promise.resolve(
            where.id.in
              .filter((id) => slotIds.includes(id))
              .map((id) => ({ id })),
          ),
      },
      participant: {
        findUnique: ({ where }: { where: { editToken: string } }) =>
          Promise.resolve(
            rows.find((r) => r.editToken === where.editToken) ?? null,
          ),
        update: ({
          where,
        }: {
          where: { id: number; availabilityVersion?: number };
        }) =>
          lazy(() => {
            const row = rows.find(
              (r) =>
                r.id === where.id &&
                (where.availabilityVersion === undefined ||
                  r.availabilityVersion === where.availabilityVersion),
            );
            if (!row) {
              return Promise.reject(
                Object.assign(new Error('Record not found'), { code: 'P2025' }),
              );
            }
            row.availabilityVersion += 1;
            return Promise.resolve({
              availabilityVersion: row.availabilityVersion,
            });
          }),
      },
      participantAvailability: {
        findMany: ({ where }: { where: { participantId: number } }) =>
          Promise.resolve(
            saved
              .filter((x) => x.participantId === where.participantId)
              .map((x) => ({ slotId: x.slotId, availabilityStatus: x.status })),
          ),
        deleteMany: ({
          where,
        }: {
          where: { participantId: number; slotId: { notIn: number[] } };
        }) =>
          lazy(() => {
            saved = saved.filter(
              (x) =>
                x.participantId !== where.participantId ||
                where.slotId.notIn.includes(x.slotId),
            );
            return Promise.resolve({ count: 0 });
          }),
        upsert: ({
          create,
        }: {
          create: {
            participantId: number;
            slotId: number;
            availabilityStatus: string;
          };
        }) =>
          lazy(() => {
            saved = saved.filter(
              (x) =>
                !(
                  x.participantId === create.participantId &&
                  x.slotId === create.slotId
                ),
            );
            saved.push({
              participantId: create.participantId,
              slotId: create.slotId,
              status: create.availabilityStatus,
            });
            return Promise.resolve({});
          }),
      },
      $transaction: async (ops: Lazy<unknown>[]) => {
        const results: unknown[] = [];
        for (const op of ops) results.push(await op.run());
        return results;
      },
    } as unknown as PrismaService;
    const service = new AvailabilityService(
      prisma,
      { recompute } as unknown as RecommendationsService,
      fakeJwtService,
    );
    return { service, recompute, saved: () => saved };
  }

  const guest = (id: number, version = 0): Row => ({
    id,
    meetingId: 1,
    guestName: `p${id}`,
    editToken: `tok-${id}`,
    availabilityVersion: version,
  });
  const items = (...slotIds: number[]) =>
    slotIds.map((slotId) => ({ slotId, status: 'AVAILABLE' as const }));

  it('내 응답 조회에 첫 응답 전부터 버전이 담긴다', async () => {
    const { service } = setup([guest(10)]);

    await expect(
      service.getMyAvailability(1, 'tok-10', undefined),
    ).resolves.toMatchObject({ participantId: 10, version: 0, items: [] });
  });

  it('조회한 버전으로 제출하면 저장되고 새 버전을 돌려준다', async () => {
    const { service, saved } = setup([guest(10, 3)]);

    await expect(
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 3,
        items: items(101, 102),
      }),
    ).resolves.toEqual({
      saved: true,
      updatedRecommendation: true,
      version: 4,
    });
    expect(saved().map((s) => s.slotId)).toEqual([101, 102]);
  });

  it('오래된 버전이면 409(AVAILABILITY_CONFLICT)이고 기존 응답·추천을 건드리지 않는다', async () => {
    const rows = [guest(10, 4)];
    const { service, recompute, saved } = setup(rows);
    await service.submitAvailability(1, 'tok-10', undefined, {
      participantId: 10,
      expectedVersion: 4,
      items: items(101),
    });
    recompute.mockClear();

    await expect(
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 4, // 이미 5로 올라갔음
        items: items(102),
      }),
    ).rejects.toMatchObject({ code: 'AVAILABILITY_CONFLICT' });
    expect(saved().map((s) => s.slotId)).toEqual([101]);
    expect(rows[0].availabilityVersion).toBe(5);
    expect(recompute).not.toHaveBeenCalled();
  });

  it('같은 참여자·같은 버전의 동시 제출은 하나만 저장된다', async () => {
    const rows = [guest(10, 0)];
    const { service, saved } = setup(rows);

    const results = await Promise.allSettled([
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: items(101, 102),
      }),
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: items(103),
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({
      code: 'AVAILABILITY_CONFLICT',
    });
    expect(rows[0].availabilityVersion).toBe(1);
    expect(saved().map((s) => s.slotId)).toEqual([101, 102]);
  });

  it('최신 버전에서 선택을 해제한 칸은 정상 삭제된다', async () => {
    const { service, saved } = setup([guest(10, 0)]);
    await service.submitAvailability(1, 'tok-10', undefined, {
      participantId: 10,
      expectedVersion: 0,
      items: items(101, 102),
    });

    await service.submitAvailability(1, 'tok-10', undefined, {
      participantId: 10,
      expectedVersion: 1,
      items: items(102),
    });

    expect(saved().map((s) => s.slotId)).toEqual([102]);
  });

  it('서로 다른 참여자는 같은 버전 번호로 동시에 제출해도 둘 다 저장된다', async () => {
    const { service, saved } = setup([guest(10, 0), guest(11, 0)]);

    await Promise.all([
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: items(101),
      }),
      service.submitAvailability(1, 'tok-11', undefined, {
        participantId: 11,
        expectedVersion: 0,
        items: items(102),
      }),
    ]);

    expect(saved()).toHaveLength(2);
  });

  it('expectedVersion 이 없으면(필수화 이후) 400 이고 저장·버전 변화 없음', async () => {
    const rows = [guest(10, 2)];
    const { service, saved } = setup(rows);

    await expect(
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        items: items(101),
      } as unknown as SubmitAvailabilityRequest),
    ).rejects.toThrow('expectedVersion 이 필요합니다');
    expect(saved()).toEqual([]);
    expect(rows[0].availabilityVersion).toBe(2);
  });

  it.each([['1'], [-1], [1.5], [null], [2147483648]])(
    'expectedVersion 이 0 이상 INT 범위 정수가 아니면(%p) 400',
    async (bad) => {
      const rows = [guest(10, 0)];
      const { service } = setup(rows);

      await expect(
        service.submitAvailability(1, 'tok-10', undefined, {
          participantId: 10,
          expectedVersion: bad as unknown as number,
          items: items(101),
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(rows[0].availabilityVersion).toBe(0);
    },
  );

  it('후보 슬롯이 바뀌어 없는 slotId 를 보내면 409(SLOTS_CHANGED)', async () => {
    const rows = [guest(10, 0)];
    const { service, saved } = setup(rows, [101]);

    await expect(
      service.submitAvailability(1, 'tok-10', undefined, {
        participantId: 10,
        expectedVersion: 0,
        items: items(101, 999),
      }),
    ).rejects.toMatchObject({ code: 'SLOTS_CHANGED' });
    expect(saved()).toEqual([]);
    expect(rows[0].availabilityVersion).toBe(0);
  });
});

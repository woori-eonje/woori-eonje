import {
  AvailabilityStatus,
  MeetingCategory,
  MeetingStatus,
  ParticipantType,
} from '@whenwe/types';
import type {
  CreateMeetingRequest,
  UpdateMeetingInfoRequest,
  UpdateMeetingRequest,
} from '@whenwe/types';
import { MeetingsService } from './meetings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RecommendationsService } from '../recommendations/recommendations.service';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// createMeeting 이 쓰는 최소한의 가짜 Prisma — $transaction 콜백 안에서
// meeting.create / availabilitySlot.createMany / meetingStateLog.create 만 필요.
function makeFakePrisma(): PrismaService {
  const tx = {
    meeting: {
      create: ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 1, inviteToken: 'test-invite-token', ...data }),
    },
    availabilitySlot: {
      createMany: () => Promise.resolve({ count: 0 }),
    },
    meetingStateLog: {
      create: () => Promise.resolve({}),
    },
  };

  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => Promise.resolve(fn(tx)),
  };

  return prisma as unknown as PrismaService;
}

// UTC 시각을 KST 달력 기준 YYYY-MM-DD 문자열로 변환.
function kstDateString(utcMs: number): string {
  return new Date(utcMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

// periodDays 일짜리(양끝 포함) 유효한 CreateMeetingRequest를 현재 시각 기준
// 상대 날짜로 만든다. 절대 날짜를 박아두면 시간이 지나 "마감은 미래여야 한다"
// 검증에 걸려, 기간 로직과 무관한 이유로 테스트가 깨진다.
function makeBody(
  periodDays: number,
  overrides: Partial<CreateMeetingRequest> = {},
): CreateMeetingRequest {
  const startMs = Date.now() + MS_PER_DAY;
  const endMs = startMs + (periodDays - 1) * MS_PER_DAY;
  const startDate = kstDateString(startMs);
  const endDate = kstDateString(endMs);
  // 시작일 08:00(KST) — 상한(첫 후보 시작 = 시작일 09:00 KST)보다 이르고,
  // 시작일이 내일 이후라 현재보다는 늦다.
  const deadlineMs =
    Date.parse(`${startDate}T00:00:00+09:00`) + 8 * 60 * 60 * 1000;

  return {
    title: '조율 기간 테스트',
    category: MeetingCategory.FRIEND,
    startDate,
    endDate,
    availableStartTime: '09:00',
    availableEndTime: '10:00',
    durationHours: 1,
    responseDeadline: new Date(deadlineMs).toISOString(),
    ...overrides,
  };
}

describe('MeetingsService.createMeeting — 조율 기간 최대 30일', () => {
  it('30일짜리 기간(경계값)은 통과한다', async () => {
    const service = new MeetingsService(
      makeFakePrisma(),
      {} as unknown as RecommendationsService,
    );

    const result = await service.createMeeting(1, makeBody(30));

    expect(result.meetingId).toBe(1);
  });

  it('31일짜리 기간은 거부한다', async () => {
    const service = new MeetingsService(
      makeFakePrisma(),
      {} as unknown as RecommendationsService,
    );

    await expect(service.createMeeting(1, makeBody(31))).rejects.toThrow(
      '조율 기간은 최대 30일입니다.',
    );
  });
});

describe('MeetingsService.createMeeting — 응답 마감은 첫 후보 시작 전', () => {
  const service = () =>
    new MeetingsService(
      makeFakePrisma(),
      {} as unknown as RecommendationsService,
    );
  // 날짜(KST) + HH:mm → ISO. 첫 후보 시작 시각 계산용.
  const kstIso = (date: string, time: string, deltaMs = 0) =>
    new Date(Date.parse(`${date}T${time}:00+09:00`) + deltaMs).toISOString();

  it('첫 후보 시작 1분 전 마감은 통과한다', async () => {
    const base = makeBody(3);
    const body = {
      ...base,
      responseDeadline: kstIso(base.startDate, '09:00', -60 * 1000),
    };

    await expect(service().createMeeting(1, body)).resolves.toMatchObject({
      meetingId: 1,
    });
  });

  it('첫 후보 시작과 같은 시각의 마감은 거부한다', async () => {
    const base = makeBody(3);
    const body = {
      ...base,
      responseDeadline: kstIso(base.startDate, '09:00'),
    };

    await expect(service().createMeeting(1, body)).rejects.toThrow(
      '응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.',
    );
  });

  it('종료일 안이라도 첫 후보 이후 마감은 거부한다', async () => {
    const base = makeBody(3);
    const body = {
      ...base,
      responseDeadline: kstIso(base.endDate, '08:00'),
    };

    await expect(service().createMeeting(1, body)).rejects.toThrow(
      '응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.',
    );
  });

  it('기준은 가능 시작 시각이다(18:00 시작이면 12:00 통과, 18:00 거부)', async () => {
    const base = makeBody(3, {
      availableStartTime: '18:00',
      availableEndTime: '20:00',
    });

    await expect(
      service().createMeeting(1, {
        ...base,
        responseDeadline: kstIso(base.startDate, '12:00'),
      }),
    ).resolves.toMatchObject({ meetingId: 1 });

    await expect(
      service().createMeeting(1, {
        ...base,
        responseDeadline: kstIso(base.startDate, '18:00'),
      }),
    ).rejects.toThrow('응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.');
  });

  it('dates 가 있으면 그중 가장 이른 날짜의 가능 시작 시각이 기준이다', async () => {
    const base = makeBody(3);
    const day2 = kstDateString(
      Date.parse(`${base.startDate}T00:00:00+09:00`) + MS_PER_DAY,
    );
    // 순서를 섞어 보내도 가장 이른 날짜(day2)를 기준으로 삼는다.
    const dates = [base.endDate, day2];

    await expect(
      service().createMeeting(1, {
        ...base,
        dates,
        responseDeadline: kstIso(day2, '08:59'),
      }),
    ).resolves.toMatchObject({ meetingId: 1 });

    await expect(
      service().createMeeting(1, {
        ...base,
        dates,
        responseDeadline: kstIso(day2, '09:00'),
      }),
    ).rejects.toThrow('응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.');
  });
});

// getVoteDetails 는 createMeeting 과 전혀 다른 모델(participant/availabilitySlot/
// participantAvailability/recommendationResult 조회)을 다루므로 전용 가짜 Prisma를 둔다.
interface FakeMeetingRow {
  id: number;
  ownerId: number;
}
interface FakeParticipantRow {
  id: number;
  guestName: string;
  participantType: ParticipantType;
  isRequired: boolean;
  createdAt: Date;
}
interface FakeSlotRow {
  id: number;
  slotStartAt: Date;
  slotEndAt: Date;
}
interface FakeResponseRow {
  participantId: number;
  slotId: number;
  availabilityStatus: AvailabilityStatus;
}
interface FakeRecommendationRow {
  id: number;
  rank: number;
  startAt: Date;
  endAt: Date;
}

function makeVoteDetailsFakePrisma(
  meeting: FakeMeetingRow | null,
  participants: FakeParticipantRow[],
  slots: FakeSlotRow[],
  responses: FakeResponseRow[],
  recommendations: FakeRecommendationRow[],
): PrismaService {
  const prisma = {
    meeting: {
      findUnique: () => Promise.resolve(meeting),
    },
    participant: {
      findMany: () =>
        Promise.resolve(
          [...participants].sort(
            (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
          ),
        ),
    },
    availabilitySlot: {
      findMany: () =>
        Promise.resolve(
          [...slots].sort(
            (a, b) => a.slotStartAt.getTime() - b.slotStartAt.getTime(),
          ),
        ),
    },
    participantAvailability: {
      findMany: () => Promise.resolve(responses),
    },
    recommendationResult: {
      findMany: () =>
        Promise.resolve([...recommendations].sort((a, b) => a.rank - b.rank)),
    },
  };

  return prisma as unknown as PrismaService;
}

describe('MeetingsService.getVoteDetails', () => {
  const OWNER_ID = 1;

  const slot101: FakeSlotRow = {
    id: 101,
    slotStartAt: new Date('2026-09-01T09:00:00Z'),
    slotEndAt: new Date('2026-09-01T10:00:00Z'),
  };
  const slot102: FakeSlotRow = {
    id: 102,
    slotStartAt: new Date('2026-09-01T10:00:00Z'),
    slotEndAt: new Date('2026-09-01T11:00:00Z'),
  };
  const slot103: FakeSlotRow = {
    id: 103,
    slotStartAt: new Date('2026-09-01T11:00:00Z'),
    slotEndAt: new Date('2026-09-01T12:00:00Z'),
  };

  const p1: FakeParticipantRow = {
    id: 10,
    guestName: '민수',
    participantType: ParticipantType.GUEST,
    isRequired: false,
    createdAt: new Date('2026-08-01T00:00:00Z'),
  };
  const p2: FakeParticipantRow = {
    id: 11,
    guestName: '지수',
    participantType: ParticipantType.GUEST,
    isRequired: true,
    createdAt: new Date('2026-08-01T00:01:00Z'),
  };
  const p3: FakeParticipantRow = {
    id: 12,
    guestName: '서연',
    participantType: ParticipantType.GUEST,
    isRequired: false,
    createdAt: new Date('2026-08-01T00:02:00Z'),
  }; // 응답 없음(no_response) 검증용

  const responses: FakeResponseRow[] = [
    {
      participantId: p1.id,
      slotId: slot101.id,
      availabilityStatus: AvailabilityStatus.AVAILABLE,
    },
    {
      participantId: p1.id,
      slotId: slot102.id,
      availabilityStatus: AvailabilityStatus.AVAILABLE,
    },
    {
      participantId: p2.id,
      slotId: slot101.id,
      availabilityStatus: AvailabilityStatus.AVAILABLE,
    },
    {
      participantId: p2.id,
      slotId: slot102.id,
      availabilityStatus: AvailabilityStatus.UNAVAILABLE,
    },
    // p3, slot103: 응답 없음
  ];

  // slot101+102 를 묶은 구간(추천 엔진의 durationHours=2 후보와 동일 형태) — recompute를
  // 거치지 않고 저장된 행을 직접 흉내내, getVoteDetails가 (startAt~endAt)으로 슬롯을
  // 올바르게 재구성하는지만 검증한다.
  const recommendation: FakeRecommendationRow = {
    id: 20,
    rank: 1,
    startAt: slot101.slotStartAt,
    endAt: slot102.slotEndAt,
  };

  it('슬롯별 투표·추천 구간별 참여자 상태·hasResponded 를 정확히 계산한다', async () => {
    const prisma = makeVoteDetailsFakePrisma(
      { id: 1, ownerId: OWNER_ID },
      [p1, p2, p3],
      [slot101, slot102, slot103],
      responses,
      [recommendation],
    );
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    const result = await service.getVoteDetails(1, OWNER_ID);

    expect(result.meetingId).toBe(1);

    // participants — hasResponded: p1·p2 는 응답 있음, p3 는 없음.
    expect(result.participants).toEqual([
      {
        participantId: 10,
        guestName: '민수',
        participantType: 'GUEST',
        isRequired: false,
        hasResponded: true,
      },
      {
        participantId: 11,
        guestName: '지수',
        participantType: 'GUEST',
        isRequired: true,
        hasResponded: true,
      },
      {
        participantId: 12,
        guestName: '서연',
        participantType: 'GUEST',
        isRequired: false,
        hasResponded: false,
      },
    ]);

    // slots — 미응답 참여자는 votes 에 없음(합이 aggregate 카운트와 일치해야 함).
    const slot101Out = result.slots.find((s) => s.slotId === 101)!;
    expect(slot101Out.votes).toEqual([
      { participantId: 10, status: 'AVAILABLE' },
      { participantId: 11, status: 'AVAILABLE' },
    ]);
    const slot103Out = result.slots.find((s) => s.slotId === 103)!;
    expect(slot103Out.votes).toEqual([]);

    // recommendations — 미응답자(p3)도 NO_RESPONSE 로 명시 포함(완료조건).
    expect(result.recommendations).toEqual([
      {
        recommendationId: 20,
        participantStatuses: [
          { participantId: 10, status: 'AVAILABLE' },
          { participantId: 11, status: 'UNAVAILABLE' },
          { participantId: 12, status: 'NO_RESPONSE' },
        ],
      },
    ]);
  });

  it('모임장이 아니면 403(FORBIDDEN_MEETING_OWNER_ONLY)을 던진다', async () => {
    const prisma = makeVoteDetailsFakePrisma(
      { id: 1, ownerId: OWNER_ID },
      [],
      [],
      [],
      [],
    );
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    await expect(service.getVoteDetails(1, 999)).rejects.toMatchObject({
      code: 'FORBIDDEN_MEETING_OWNER_ONLY',
    });
  });

  it('존재하지 않는 모임이면 404(MEETING_NOT_FOUND)를 던진다', async () => {
    const prisma = makeVoteDetailsFakePrisma(null, [], [], [], []);
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    await expect(service.getVoteDetails(999, OWNER_ID)).rejects.toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });
});

// deleteParticipant 전용 가짜 Prisma — meeting.status 조회 + participant.deleteMany(존재+
// 소속+상태를 한 where 절로 원자 확인) + count===0 일 때의 disambiguation용 findFirst 가 필요.
// deleteMany 는 호출 시점의(= meeting 객체의 현재) status 를 그대로 확인해, "사전 체크 통과
// 직후 다른 요청이 확정시키는" 경합을 onDeleteMany 훅으로 재현할 수 있게 한다.
interface FakeMeetingRowWithStatus {
  id: number;
  ownerId: number;
  status: MeetingStatus;
}

function makeDeleteParticipantFakePrisma(
  meeting: FakeMeetingRowWithStatus | null,
  participantRows: Array<{ id: number; meetingId: number }>,
  options: { onDeleteMany?: () => void } = {},
): PrismaService {
  const prisma = {
    meeting: { findUnique: () => Promise.resolve(meeting) },
    participant: {
      deleteMany: ({
        where,
      }: {
        where: {
          id: number;
          meetingId: number;
          meeting: { status: { in: MeetingStatus[] } };
        };
      }) => {
        options.onDeleteMany?.();
        const idx = participantRows.findIndex(
          (p) => p.id === where.id && p.meetingId === where.meetingId,
        );
        const statusOk =
          meeting !== null && where.meeting.status.in.includes(meeting.status);
        if (idx === -1 || !statusOk) return Promise.resolve({ count: 0 });
        participantRows.splice(idx, 1);
        return Promise.resolve({ count: 1 });
      },
      findFirst: ({ where }: { where: { id: number; meetingId: number } }) => {
        const found = participantRows.find(
          (p) => p.id === where.id && p.meetingId === where.meetingId,
        );
        return Promise.resolve(found ?? null);
      },
    },
  };
  return prisma as unknown as PrismaService;
}

describe('MeetingsService.deleteParticipant', () => {
  const OWNER_ID = 1;

  it('COLLECTING 모임에서 소속 참여자를 삭제하고 추천을 재계산한다', async () => {
    const participants = [{ id: 10, meetingId: 1 }];
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.COLLECTING },
      participants,
    );
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    const result = await service.deleteParticipant(1, 10, OWNER_ID);

    expect(result).toEqual({});
    expect(participants).toEqual([]); // 실제로 삭제됨
    expect(recompute).toHaveBeenCalledWith(1);
  });

  it('READY_TO_CONFIRM 모임에서도 삭제를 허용한다', async () => {
    const participants = [{ id: 10, meetingId: 1 }];
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.READY_TO_CONFIRM },
      participants,
    );
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    await expect(service.deleteParticipant(1, 10, OWNER_ID)).resolves.toEqual(
      {},
    );
  });

  it('CONFIRMED 모임이면 409(MEETING_NOT_EDITABLE)를 던지고 삭제하지 않는다', async () => {
    const participants = [{ id: 10, meetingId: 1 }];
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.CONFIRMED },
      participants,
    );
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    await expect(
      service.deleteParticipant(1, 10, OWNER_ID),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(participants).toEqual([{ id: 10, meetingId: 1 }]); // 그대로 남아있음
    expect(recompute).not.toHaveBeenCalled();
  });

  it('CLOSED 모임이면 409(MEETING_NOT_EDITABLE)를 던지고 삭제하지 않는다', async () => {
    const participants = [{ id: 10, meetingId: 1 }];
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.CLOSED },
      participants,
    );
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    await expect(
      service.deleteParticipant(1, 10, OWNER_ID),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(participants).toEqual([{ id: 10, meetingId: 1 }]);
    expect(recompute).not.toHaveBeenCalled();
  });

  it('사전 상태 체크 통과 직후 다른 요청이 모임을 확정하면(경합) 409를 던지고 삭제하지 않는다', async () => {
    const participants = [{ id: 10, meetingId: 1 }];
    // findUnique 는 COLLECTING 을 반환해 사전 체크는 통과하지만, deleteMany 호출 시점에
    // (다른 요청의 confirmMeeting 이 그 사이 끼어든 것처럼) 상태가 CONFIRMED 로 바뀐다 —
    // deleteMany 의 where 절에 상태 조건이 없다면 여기서 삭제가 새어나간다.
    const meeting: FakeMeetingRowWithStatus = {
      id: 1,
      ownerId: OWNER_ID,
      status: MeetingStatus.COLLECTING,
    };
    const prisma = makeDeleteParticipantFakePrisma(meeting, participants, {
      onDeleteMany: () => {
        meeting.status = MeetingStatus.CONFIRMED;
      },
    });
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    await expect(
      service.deleteParticipant(1, 10, OWNER_ID),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(participants).toEqual([{ id: 10, meetingId: 1 }]); // 삭제되지 않음
    expect(recompute).not.toHaveBeenCalled();
  });

  it('다른 모임 소속 participantId 를 전달하면 404(PARTICIPANT_NOT_FOUND)를 던진다', async () => {
    const participants = [{ id: 10, meetingId: 2 }]; // 다른 모임(meetingId=2) 소속
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.COLLECTING },
      participants,
    );
    const recompute = jest.fn().mockResolvedValue(undefined);
    const service = new MeetingsService(prisma, {
      recompute,
    } as unknown as RecommendationsService);

    await expect(
      service.deleteParticipant(1, 10, OWNER_ID),
    ).rejects.toMatchObject({ code: 'PARTICIPANT_NOT_FOUND' });
    expect(recompute).not.toHaveBeenCalled();
  });

  it('모임장이 아니면 403(FORBIDDEN_MEETING_OWNER_ONLY)을 던진다', async () => {
    const prisma = makeDeleteParticipantFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.COLLECTING },
      [{ id: 10, meetingId: 1 }],
    );
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    await expect(service.deleteParticipant(1, 10, 999)).rejects.toMatchObject({
      code: 'FORBIDDEN_MEETING_OWNER_ONLY',
    });
  });

  it('존재하지 않는 모임이면 404(MEETING_NOT_FOUND)를 던진다', async () => {
    const prisma = makeDeleteParticipantFakePrisma(null, []);
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    await expect(
      service.deleteParticipant(999, 10, OWNER_ID),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_FOUND' });
  });
});

// confirmMeeting 전용 가짜 Prisma — 사전 조회(meeting.findUnique) + 트랜잭션 안의
// recommendationResult.findUnique / meeting.updateMany / meetingStateLog.create 만 필요.
function makeConfirmFakePrisma(
  meeting: FakeMeetingRowWithStatus,
  recommendation: {
    id: number;
    meetingId: number;
    startAt: Date;
    endAt: Date;
  } | null,
  responseCount = 1,
) {
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const countResponses = jest.fn().mockResolvedValue(responseCount);
  const tx = {
    participantAvailability: { count: countResponses },
    recommendationResult: {
      findUnique: () => Promise.resolve(recommendation),
    },
    meeting: { updateMany },
    meetingStateLog: { create: () => Promise.resolve({}) },
  };
  const prisma = {
    meeting: { findUnique: () => Promise.resolve(meeting) },
    $transaction: (fn: (t: typeof tx) => unknown) => Promise.resolve(fn(tx)),
  };
  return {
    prisma: prisma as unknown as PrismaService,
    updateMany,
    countResponses,
  };
}

describe('MeetingsService.confirmMeeting — 이미 시작한 추천은 확정 불가', () => {
  const OWNER_ID = 1;
  const HOUR = 60 * 60 * 1000;
  const confirmWith = (startAt: Date) => {
    const { prisma, updateMany } = makeConfirmFakePrisma(
      { id: 1, ownerId: OWNER_ID, status: MeetingStatus.READY_TO_CONFIRM },
      {
        id: 7,
        meetingId: 1,
        startAt,
        endAt: new Date(startAt.getTime() + HOUR),
      },
    );
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );
    return { result: service.confirmMeeting(1, OWNER_ID, 7), updateMany };
  };

  it('시작 전인 추천은 확정한다', async () => {
    const { result, updateMany } = confirmWith(new Date(Date.now() + HOUR));

    await expect(result).resolves.toMatchObject({
      status: MeetingStatus.CONFIRMED,
    });
    expect(updateMany).toHaveBeenCalled();
  });

  it('이미 시작한 추천이면 409(RECOMMENDATION_ALREADY_STARTED)를 던지고 확정하지 않는다', async () => {
    const { result, updateMany } = confirmWith(new Date(Date.now() - HOUR));

    await expect(result).rejects.toMatchObject({
      code: 'RECOMMENDATION_ALREADY_STARTED',
      httpStatus: 409,
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('시작 시각이 정확히 지금이면 거부한다(프론트 canConfirm 의 startAt > now 와 같은 경계)', async () => {
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const { result, updateMany } = confirmWith(new Date(now));

      await expect(result).rejects.toMatchObject({
        code: 'RECOMMENDATION_ALREADY_STARTED',
      });
      expect(updateMany).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('MeetingsService.confirmMeeting — 응답 0명이면 확정 불가', () => {
  // 응답 0건이면 재계산으로 추천 행이 지워져 있다 — 그래도 404 가 아니라 NO_RESPONSES 여야 한다.
  it('응답이 하나도 없으면 추천 행이 없어도 409(NO_RESPONSES)를 던지고 확정하지 않는다', async () => {
    const { prisma, updateMany, countResponses } = makeConfirmFakePrisma(
      { id: 1, ownerId: 1, status: MeetingStatus.READY_TO_CONFIRM },
      null,
      0,
    );
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );

    await expect(service.confirmMeeting(1, 1, 7)).rejects.toMatchObject({
      code: 'NO_RESPONSES',
      httpStatus: 409,
    });
    expect(countResponses).toHaveBeenCalledWith({ where: { meetingId: 1 } });
    expect(updateMany).not.toHaveBeenCalled();
  });
});

// updateMeetingInfo 전용 가짜 Prisma — 사전 조회 + 첫 슬롯 조회 + 조건부 updateMany 만 필요.
// 응답 유무는 이 경로가 아예 보지 않으므로(슬롯을 건드리지 않음) 가짜에 두지 않는다.
interface InfoUpdateArg {
  where: { id: number; status: MeetingStatus; responseDeadline: { gt: Date } };
  data: Record<string, unknown>;
}

interface InfoMeetingRow extends FakeMeetingRowWithStatus {
  responseDeadline: Date;
  version: number;
}

function makeInfoFakePrisma(
  meeting: InfoMeetingRow,
  firstSlotStartAt: Date,
  updatedCount = 1,
) {
  const updateMany = jest
    .fn<Promise<{ count: number }>, [InfoUpdateArg]>()
    .mockResolvedValue({ count: updatedCount });
  const findFirstSlot = jest
    .fn()
    .mockResolvedValue({ slotStartAt: firstSlotStartAt });
  const prisma = {
    meeting: { findUnique: () => Promise.resolve(meeting), updateMany },
    availabilitySlot: { findFirst: findFirstSlot },
  };
  return {
    prisma: prisma as unknown as PrismaService,
    updateMany,
    findFirstSlot,
  };
}

describe('MeetingsService.updateMeetingInfo — 제목·설명·마감만 수정(#30)', () => {
  const OWNER_ID = 1;
  const HOUR = 60 * 60 * 1000;
  const firstSlot = new Date(Date.now() + 48 * HOUR);
  const collecting = {
    id: 1,
    ownerId: OWNER_ID,
    status: MeetingStatus.COLLECTING,
    responseDeadline: new Date(Date.now() + 24 * HOUR),
    version: 0,
  };
  const setup = (meeting: InfoMeetingRow = collecting, updatedCount = 1) => {
    const fake = makeInfoFakePrisma(meeting, firstSlot, updatedCount);
    const service = new MeetingsService(
      fake.prisma,
      {} as unknown as RecommendationsService,
    );
    jest
      .spyOn(service, 'getMeeting')
      .mockResolvedValue({ meetingId: 1 } as never);
    return { service, ...fake };
  };

  it('제목·설명·마감을 수정하고 초대 링크 만료도 마감으로 맞춘다', async () => {
    const { service, updateMany } = setup();
    const deadline = new Date(firstSlot.getTime() - HOUR).toISOString();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        title: '  새 제목 ',
        description: null,
        responseDeadline: deadline,
      }),
    ).resolves.toEqual({ meetingId: 1 });

    const arg = updateMany.mock.calls[0][0];
    expect(arg.data).toEqual({
      title: '새 제목',
      description: null,
      responseDeadline: new Date(deadline),
      inviteTokenExpiresAt: new Date(deadline),
      version: { increment: 1 },
    });
    // 수집 중이고 아직 마감 전인 모임만(재오픈 방지 + 스케줄러 전환과의 경합 방어).
    expect(arg.where).toMatchObject({
      id: 1,
      status: MeetingStatus.COLLECTING,
    });
    expect(arg.where.responseDeadline.gt).toBeInstanceOf(Date);
  });

  it('첫 후보는 이 모임 슬롯 중 가장 이른 시작 시각으로 조회한다', async () => {
    const { service, findFirstSlot } = setup();

    await service.updateMeetingInfo(1, OWNER_ID, {
      expectedVersion: 0,
      responseDeadline: new Date(firstSlot.getTime() - HOUR).toISOString(),
    });

    expect(findFirstSlot).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { meetingId: 1 },
        orderBy: { slotStartAt: 'asc' },
      }),
    );
  });

  it('지난 시각 마감·빈 제목은 400(부분 수정에서도 공용 검증을 탄다)', async () => {
    const { service, updateMany } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        responseDeadline: new Date(Date.now() - HOUR).toISOString(),
      }),
    ).rejects.toThrow('응답 마감은 현재 시각 이후여야 합니다.');
    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        title: '   ',
      }),
    ).rejects.toThrow('제목은 1~100자여야 합니다.');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('마감이 이미 지났으면(스케줄러 전환 전이라도) 본문 검증보다 먼저 409', async () => {
    const { service, updateMany } = setup({
      ...collecting,
      responseDeadline: new Date(Date.now() - HOUR),
    });

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, { expectedVersion: 0, title: '' }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('보낸 필드만 바꾼다(제목만 보내면 마감·슬롯 조회 없음)', async () => {
    const { service, updateMany, findFirstSlot } = setup();

    await service.updateMeetingInfo(1, OWNER_ID, {
      expectedVersion: 0,
      title: '제목만',
    });

    expect(updateMany.mock.calls[0][0].data).toEqual({
      title: '제목만',
      version: { increment: 1 },
    });
    expect(findFirstSlot).not.toHaveBeenCalled();
  });

  it('마감이 첫 후보 시작 이후면 400', async () => {
    const { service, updateMany } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        responseDeadline: firstSlot.toISOString(),
      }),
    ).rejects.toThrow('응답 마감은 첫 후보 시간이 시작되기 전이어야 합니다.');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('수정할 필드가 하나도 없으면 400', async () => {
    const { service } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, { expectedVersion: 0 }),
    ).rejects.toThrow('수정할 항목이 없습니다.');
  });

  it('수집 중이 아니면 409(MEETING_NOT_EDITABLE)', async () => {
    const { service, updateMany } = setup({
      ...collecting,
      status: MeetingStatus.READY_TO_CONFIRM,
    });

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        title: 'x',
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('조건부 UPDATE 가 0건이면(마감 경과·경합) 409(MEETING_NOT_EDITABLE)', async () => {
    const { service } = setup(collecting, 0);

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        expectedVersion: 0,
        title: 'x',
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
  });
});

describe('MeetingsService.listMyMeetings — 확정 시각(#70)', () => {
  const OWNER_ID = 1;
  const MEMBER_ID = 2;
  const base = {
    title: '송년회',
    category: MeetingCategory.FRIEND,
    startDate: new Date('2026-12-20T00:00:00Z'),
    endDate: new Date('2026-12-22T00:00:00Z'),
    responseDeadline: new Date('2026-12-19T14:59:00Z'),
    ownerId: OWNER_ID,
    _count: { participants: 3 },
  };
  const rows = [
    {
      ...base,
      id: 1,
      status: MeetingStatus.CONFIRMED,
      confirmedStartAt: new Date('2026-12-20T10:00:00Z'),
      confirmedEndAt: new Date('2026-12-20T12:00:00Z'),
    },
    {
      ...base,
      id: 2,
      status: MeetingStatus.COLLECTING,
      confirmedStartAt: null,
      confirmedEndAt: null,
    },
  ];

  function makeService() {
    const findMany = jest.fn().mockResolvedValue(rows);
    const prisma = {
      meeting: { findMany },
      participantAvailability: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );
    return { service, findMany };
  }

  it.each([
    ['모임장', OWNER_ID, 'ORGANIZER'],
    ['참여한 회원', MEMBER_ID, 'PARTICIPANT'],
  ])(
    '%s 목록에 확정 시각이 ISO 로, 미확정이면 null 로 담긴다',
    async (_label, userId, role) => {
      const { service, findMany } = makeService();

      const list = await service.listMyMeetings(userId);

      expect(list[0]).toMatchObject({
        role,
        confirmedStartAt: '2026-12-20T10:00:00.000Z',
        confirmedEndAt: '2026-12-20T12:00:00.000Z',
      });
      expect(list[1]).toMatchObject({
        confirmedStartAt: null,
        confirmedEndAt: null,
      });
      // 기존 목록 조건(내가 만든 모임 + 회원으로 참여한 모임)은 그대로.
      const arg = (
        findMany.mock.calls[0] as [
          { where: unknown; select: Record<string, unknown> },
        ]
      )[0];
      expect(arg.where).toEqual({
        OR: [{ ownerId: userId }, { participants: { some: { userId } } }],
      });
      expect(arg.select).toMatchObject({
        confirmedStartAt: true,
        confirmedEndAt: true,
      });
    },
  );
});

// ── #69 모임 수정 버전 검증(낙관적 락) ─────────────────────────────
// 전체 수정(대화형 트랜잭션)과 부분 수정(updateMany)이 같은 인메모리 모임 행을 공유하는 가짜.
// meeting.updateMany 는 실제 DB 처럼 where(id·status·마감·version) 확인과 갱신을 한 번에 한다.
describe('MeetingsService — 모임 수정 버전 검증(#69)', () => {
  const OWNER_ID = 1;
  const HOUR = 60 * 60 * 1000;

  interface MeetingRow {
    id: number;
    ownerId: number;
    status: MeetingStatus;
    responseDeadline: Date;
    version: number;
    title: string;
  }
  interface Where {
    id: number;
    status?: MeetingStatus;
    responseDeadline?: { gt: Date };
    version?: number;
  }

  function setup(
    opts: { hasResponse?: boolean; row?: Partial<MeetingRow> } = {},
  ) {
    const row: MeetingRow = {
      id: 1,
      ownerId: OWNER_ID,
      status: MeetingStatus.COLLECTING,
      responseDeadline: new Date(Date.now() + 24 * HOUR),
      version: 3,
      title: '원래 제목',
      ...opts.row,
    };
    let slotsRegenerated = 0;
    const matches = (w: Where) =>
      w.id === row.id &&
      (w.status === undefined || w.status === row.status) &&
      (w.responseDeadline === undefined ||
        row.responseDeadline > w.responseDeadline.gt) &&
      (w.version === undefined || w.version === row.version);
    const meetingApi = {
      findUnique: () => Promise.resolve({ ...row }),
      updateMany: ({
        where,
        data,
      }: {
        where: Where;
        data: { title?: string; version?: { increment: number } };
      }) => {
        if (!matches(where)) return Promise.resolve({ count: 0 });
        if (data.title !== undefined) row.title = data.title;
        if (data.version) row.version += data.version.increment;
        return Promise.resolve({ count: 1 });
      },
    };
    const tx = {
      meeting: meetingApi,
      participantAvailability: {
        findFirst: () => Promise.resolve(opts.hasResponse ? { id: 1 } : null),
      },
      availabilitySlot: {
        deleteMany: () => {
          slotsRegenerated += 1;
          return Promise.resolve({ count: 0 });
        },
        createMany: () => Promise.resolve({ count: 0 }),
      },
      recommendationResult: {
        deleteMany: () => Promise.resolve({ count: 0 }),
      },
    };
    const prisma = {
      ...tx,
      availabilitySlot: {
        ...tx.availabilitySlot,
        findFirst: () =>
          Promise.resolve({ slotStartAt: new Date(Date.now() + 72 * HOUR) }),
      },
      $transaction: (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService;
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );
    jest
      .spyOn(service, 'getMeeting')
      .mockImplementation(() =>
        Promise.resolve({ meetingId: 1, version: row.version } as never),
      );
    return { service, row, slotsRegenerated: () => slotsRegenerated };
  }

  it('부분 수정: 조회한 버전이면 저장하고 올라간 버전을 돌려준다', async () => {
    const { service, row } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: '새 제목',
        expectedVersion: 3,
      }),
    ).resolves.toMatchObject({ version: 4 });
    expect(row.title).toBe('새 제목');
  });

  it('부분 수정: 오래된 버전이면 409(MEETING_EDIT_CONFLICT)이고 바뀌지 않는다', async () => {
    const { service, row } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: '덮어쓰기',
        expectedVersion: 2,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_EDIT_CONFLICT' });
    expect(row).toMatchObject({ title: '원래 제목', version: 3 });
  });

  it('전체 수정: 오래된 버전이면 409(MEETING_EDIT_CONFLICT)이고 슬롯을 건드리지 않는다', async () => {
    const { service, row, slotsRegenerated } = setup();

    await expect(
      service.updateMeeting(1, OWNER_ID, {
        ...makeBody(1),
        expectedVersion: 2,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_EDIT_CONFLICT' });
    expect(slotsRegenerated()).toBe(0);
    expect(row.version).toBe(3);
  });

  it('전체 수정: 조회한 버전이면 저장되고 버전이 오른다', async () => {
    const { service, row, slotsRegenerated } = setup();

    await expect(
      service.updateMeeting(1, OWNER_ID, {
        ...makeBody(1),
        expectedVersion: 3,
      }),
    ).resolves.toMatchObject({ version: 4 });
    expect(slotsRegenerated()).toBe(1);
    expect(row.version).toBe(4);
  });

  it('같은 버전으로 전체 수정과 부분 수정을 동시에 보내면 하나만 저장된다', async () => {
    const { service, row } = setup();

    const results = await Promise.allSettled([
      service.updateMeeting(1, OWNER_ID, {
        ...makeBody(1),
        expectedVersion: 3,
      }),
      service.updateMeetingInfo(1, OWNER_ID, {
        title: '부분 수정',
        expectedVersion: 3,
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({
      code: 'MEETING_EDIT_CONFLICT',
    });
    expect(row.version).toBe(4);
  });

  it('응답이 생긴 뒤 전체 수정은 여전히 409(RESPONSE_ALREADY_EXISTS), 버전은 그대로', async () => {
    const { service, row } = setup({ hasResponse: true });

    await expect(
      service.updateMeeting(1, OWNER_ID, {
        ...makeBody(1),
        expectedVersion: 3,
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_ALREADY_EXISTS' });
    expect(row.version).toBe(3);
  });

  it('전체 수정: 마감이 지났으면(스케줄러 전환 전이라도) 409(MEETING_NOT_EDITABLE) — 재오픈 방지', async () => {
    const { service, slotsRegenerated } = setup({
      row: { responseDeadline: new Date(Date.now() - HOUR) },
    });

    await expect(
      service.updateMeeting(1, OWNER_ID, {
        ...makeBody(1),
        expectedVersion: 3,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(slotsRegenerated()).toBe(0);
  });

  it('확정된 모임에 옛 화면의 버전으로 보내도 사전 체크에서 409(MEETING_NOT_EDITABLE)', async () => {
    const { service } = setup({ row: { status: MeetingStatus.CONFIRMED } });

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: 'x',
        expectedVersion: 3,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
  });

  it('사전 체크 뒤 UPDATE 전에 확정되면(버전은 일치) 충돌이 아니라 409(MEETING_NOT_EDITABLE)', async () => {
    const { service, row } = setup();
    // 사전 조회는 COLLECTING 을 보지만, UPDATE 시점에는 이미 확정된 상태.
    const original = { ...row };
    row.status = MeetingStatus.CONFIRMED;
    jest
      .spyOn(service['prisma'].meeting, 'findUnique')
      .mockImplementationOnce(() => Promise.resolve(original) as never);

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: 'x',
        expectedVersion: 3,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
    expect(row.title).toBe('원래 제목');
  });

  it('사전 체크 뒤 마감이 지나고 버전도 다르면 충돌이 아니라 409(MEETING_NOT_EDITABLE)', async () => {
    const { service, row } = setup();
    const original = { ...row };
    row.responseDeadline = new Date(Date.now() - HOUR);
    row.version = 4;
    jest
      .spyOn(service['prisma'].meeting, 'findUnique')
      .mockImplementationOnce(() => Promise.resolve(original) as never);

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: 'x',
        expectedVersion: 3,
      }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_EDITABLE' });
  });

  it('expectedVersion 이 없으면(필수화 이후) 부분·전체 수정 모두 400 이고 바뀌지 않는다', async () => {
    const { service, row, slotsRegenerated } = setup();

    await expect(
      service.updateMeetingInfo(1, OWNER_ID, {
        title: '버전 없이',
      } as unknown as UpdateMeetingInfoRequest),
    ).rejects.toThrow('expectedVersion 이 필요합니다');
    await expect(
      service.updateMeeting(1, OWNER_ID, makeBody(1) as UpdateMeetingRequest),
    ).rejects.toThrow('expectedVersion 이 필요합니다');
    expect(row).toMatchObject({ title: '원래 제목', version: 3 });
    expect(slotsRegenerated()).toBe(0);
  });

  it.each([['1'], [-1], [1.5], [null], [2147483648]])(
    'expectedVersion 이 0 이상 INT 범위 정수가 아니면(%p) 400',
    async (bad) => {
      const { service, row } = setup();

      await expect(
        service.updateMeetingInfo(1, OWNER_ID, {
          title: 'x',
          expectedVersion: bad as unknown as number,
        }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        service.updateMeeting(1, OWNER_ID, {
          ...makeBody(1),
          expectedVersion: bad as unknown as number,
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(row.version).toBe(3);
    },
  );
});

// ── #71 참여자용 읽기 전용 모임 상세 ─────────────────────────────
// 실제 DB 처럼 meeting.findFirst 의 where(participants.some.userId)로 참여 여부를 거른다.
describe('MeetingsService.getMeetingForParticipant — 참여자 읽기 전용 상세(#71)', () => {
  const OWNER_ID = 1;
  const MEMBER_ID = 2;
  const OUTSIDER_ID = 3;

  function setup(memberUserIds: number[] = [MEMBER_ID]) {
    const meeting = {
      id: 7,
      ownerId: OWNER_ID,
      title: '연말 모임',
      description: '설명',
      category: MeetingCategory.FRIEND,
      status: MeetingStatus.CONFIRMED,
      startDate: new Date('2026-12-24T00:00:00Z'),
      endDate: new Date('2026-12-26T00:00:00Z'),
      durationHours: 2,
      availableStartTime: '18:00',
      availableEndTime: '22:00',
      responseDeadline: new Date('2026-12-23T00:00:00Z'),
      confirmedStartAt: new Date('2026-12-25T10:00:00Z'),
      confirmedEndAt: new Date('2026-12-25T12:00:00Z'),
      inviteToken: 'secret-invite-token',
      version: 2,
      owner: { nickname: '모임장' },
    };
    const findFirst = jest.fn(
      (args: {
        where: { id: number; participants: { some: { userId: number } } };
      }) =>
        Promise.resolve(
          args.where.id === meeting.id &&
            memberUserIds.includes(args.where.participants.some.userId)
            ? meeting
            : null,
        ),
    );
    const count = jest
      .fn()
      .mockResolvedValueOnce(4) // 등록 인원
      .mockResolvedValueOnce(3); // 응답 인원
    const prisma = {
      meeting: { findFirst },
      participant: { count },
    } as unknown as PrismaService;
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );
    return { service, findFirst };
  }

  it('참여한 회원은 일정·상태·확정 시각을 본다(초대 링크·토큰·관리 정보 없음)', async () => {
    const { service, findFirst } = setup();

    const view = await service.getMeetingForParticipant(7, MEMBER_ID);

    // 참여 여부를 조회 조건으로 걸고, 모임장 정보는 닉네임만 가져온다.
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 7, participants: { some: { userId: MEMBER_ID } } },
      include: { owner: { select: { nickname: true } } },
    });

    expect(view).toEqual({
      meetingId: 7,
      title: '연말 모임',
      description: '설명',
      category: MeetingCategory.FRIEND,
      status: MeetingStatus.CONFIRMED,
      startDate: '2026-12-24',
      endDate: '2026-12-26',
      durationHours: 2,
      availableStartTime: '18:00',
      availableEndTime: '22:00',
      responseDeadline: '2026-12-23T00:00:00.000Z',
      confirmedStartAt: '2026-12-25T10:00:00.000Z',
      confirmedEndAt: '2026-12-25T12:00:00.000Z',
      organizerName: '모임장',
      participantCount: 4,
      respondedCount: 3,
    });
  });

  it.each([
    ['참여하지 않은 회원', OUTSIDER_ID, [MEMBER_ID]],
    ['모임장에게 삭제된 참여자(행 없음)', MEMBER_ID, []],
    ['참여자가 아닌 모임장', OWNER_ID, [MEMBER_ID]],
  ])(
    '%s → 404(MEETING_NOT_FOUND) — 모임 존재 여부도 드러내지 않는다',
    async (_label, userId, members) => {
      const { service } = setup(members);

      await expect(
        service.getMeetingForParticipant(7, userId),
      ).rejects.toMatchObject({ code: 'MEETING_NOT_FOUND', httpStatus: 404 });
    },
  );

  it('없는 모임도 같은 404', async () => {
    const { service } = setup();

    await expect(
      service.getMeetingForParticipant(999, MEMBER_ID),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_FOUND' });
  });
});

// ── #63 초대 링크 재발급 ─────────────────────────────────────────
// 초대 토큰만 바꾼다 — 참여자·응답·수정 토큰은 건드리지 않는다(가짜에 participant API 가 없어
// 건드리면 TypeError 로 실패한다).
describe('MeetingsService.reissueInviteToken — 초대 링크 재발급(#63)', () => {
  const OWNER_ID = 1;

  function setup(exists = true) {
    const row = {
      id: 7,
      ownerId: OWNER_ID,
      inviteToken: 'old-token',
      version: 2,
    };
    const updateMany = jest.fn(
      (args: {
        where: { id: number; ownerId: number };
        data: { inviteToken: string };
      }) => {
        if (!exists || args.where.id !== row.id) {
          return Promise.resolve({ count: 0 });
        }
        Object.assign(row, args.data);
        return Promise.resolve({ count: 1 });
      },
    );
    const prisma = {
      meeting: {
        findUnique: () => Promise.resolve(exists ? { ...row } : null),
        updateMany,
      },
    } as unknown as PrismaService;
    const service = new MeetingsService(
      prisma,
      {} as unknown as RecommendationsService,
    );
    jest.spyOn(service, 'getMeeting').mockImplementation(() =>
      Promise.resolve({
        meetingId: 7,
        inviteUrl: `/invite/${row.inviteToken}`,
      } as never),
    );
    return { service, row, updateMany };
  }

  it('새 초대 토큰으로 바꾸고 새 링크가 담긴 상세를 돌려준다(버전은 그대로)', async () => {
    const { service, row, updateMany } = setup();

    const detail = await service.reissueInviteToken(7, OWNER_ID);

    expect(row.inviteToken).not.toBe('old-token');
    expect(row.inviteToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(detail.inviteUrl).toBe(`/invite/${row.inviteToken}`);
    expect(row.version).toBe(2);
    // 소유자 조건을 UPDATE 에도 건다(사전 검증과 쓰기 사이 경합 방어).
    expect(updateMany.mock.calls[0][0].where).toEqual({
      id: 7,
      ownerId: OWNER_ID,
    });
    expect(Object.keys(updateMany.mock.calls[0][0].data)).toEqual([
      'inviteToken',
    ]);
  });

  it('모임장이 아니면 403(FORBIDDEN_MEETING_OWNER_ONLY)이고 바뀌지 않는다', async () => {
    const { service, row, updateMany } = setup();

    await expect(service.reissueInviteToken(7, 99)).rejects.toMatchObject({
      code: 'FORBIDDEN_MEETING_OWNER_ONLY',
    });
    expect(updateMany).not.toHaveBeenCalled();
    expect(row.inviteToken).toBe('old-token');
  });

  it('없는 모임은 404(MEETING_NOT_FOUND)', async () => {
    const { service, updateMany } = setup(false);

    await expect(service.reissueInviteToken(7, OWNER_ID)).rejects.toMatchObject(
      { code: 'MEETING_NOT_FOUND' },
    );
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('소유자 확인 뒤 쓰기 전에 모임이 삭제되면 500 이 아니라 404', async () => {
    const { service, updateMany } = setup();
    updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.reissueInviteToken(7, OWNER_ID)).rejects.toMatchObject(
      { code: 'MEETING_NOT_FOUND' },
    );
  });
});

describe('MeetingsService.createMeeting — 모임장 자동 참여(#93)', () => {
  const NICKNAME = '가'.repeat(30); // 계정 닉네임 최대 길이(참여 이름 규칙 2~12자보다 김)

  function setup() {
    const createParticipant = jest.fn(
      ({ data }: { data: { guestName: string } }) =>
        Promise.resolve({ id: 50, ...data }),
    );
    const tx = {
      meeting: {
        create: ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({ id: 1, ...data }),
      },
      availabilitySlot: { createMany: () => Promise.resolve({ count: 0 }) },
      meetingStateLog: { create: () => Promise.resolve({}) },
      user: {
        findUniqueOrThrow: () => Promise.resolve({ nickname: NICKNAME }),
      },
      participant: { create: createParticipant },
    };
    const service = new MeetingsService(
      {
        $transaction: (fn: (t: typeof tx) => unknown) =>
          Promise.resolve(fn(tx)),
      } as unknown as PrismaService,
      {} as unknown as RecommendationsService,
    );
    return { service, createParticipant };
  }

  it('true 면 계정 닉네임 그대로 회원 참여자로 등록하고 참여 정보를 돌려준다', async () => {
    const { service, createParticipant } = setup();

    const result = await service.createMeeting(
      7,
      makeBody(3, { joinAsParticipant: true }),
    );

    expect(createParticipant).toHaveBeenCalledTimes(1);
    expect(createParticipant.mock.calls[0][0].data).toEqual({
      meetingId: 1,
      userId: 7,
      guestName: NICKNAME,
      participantType: ParticipantType.MEMBER,
    });
    expect(result.myParticipation).toEqual({
      participantId: 50,
      guestName: NICKNAME,
      hasResponded: false,
    });
  });

  it.each([undefined, false])('%s 면 등록하지 않는다', async (value) => {
    const { service, createParticipant } = setup();

    const result = await service.createMeeting(
      7,
      makeBody(3, { joinAsParticipant: value }),
    );

    expect(createParticipant).not.toHaveBeenCalled();
    expect(result.myParticipation).toBeNull();
  });

  it('boolean 이 아니면 400', async () => {
    const { service, createParticipant } = setup();

    await expect(
      service.createMeeting(
        7,
        makeBody(3, { joinAsParticipant: 'false' as unknown as boolean }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(createParticipant).not.toHaveBeenCalled();
  });
});

describe('MeetingsService.downloadCalendar — 확정·종료 모임(#92)', () => {
  const confirmed = {
    id: 1,
    ownerId: 7,
    title: '송년회',
    description: null,
    confirmedStartAt: new Date('2026-12-20T10:00:00.000Z'),
    confirmedEndAt: new Date('2026-12-20T12:00:00.000Z'),
  };
  const makeService = (meeting: object) =>
    new MeetingsService(
      {
        meeting: { findUnique: () => Promise.resolve(meeting) },
      } as unknown as PrismaService,
      {} as unknown as RecommendationsService,
    );

  it.each([MeetingStatus.CONFIRMED, MeetingStatus.CLOSED])(
    '%s 모임은 .ics 를 돌려준다',
    async (status) => {
      const ics = await makeService({ ...confirmed, status }).downloadCalendar(
        1,
        7,
      );
      expect(ics).toContain('DTSTART:20261220T100000Z');
    },
  );

  it('확정 전이면 409(MEETING_NOT_CONFIRMED)', async () => {
    const service = makeService({
      ...confirmed,
      status: MeetingStatus.READY_TO_CONFIRM,
      confirmedStartAt: null,
      confirmedEndAt: null,
    });
    await expect(service.downloadCalendar(1, 7)).rejects.toMatchObject({
      code: 'MEETING_NOT_CONFIRMED',
    });
  });
});

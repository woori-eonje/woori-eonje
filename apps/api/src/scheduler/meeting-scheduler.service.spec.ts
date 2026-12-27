import { MeetingStatus } from '@whenwe/types';
import { MeetingSchedulerService } from './meeting-scheduler.service';
import type { PrismaService } from '../prisma/prisma.service';

// 인메모리 가짜 Prisma — 마감 전환 로직(조회 필터·조건부 update·state log·멱등)을
// DB 없이 검증한다. meeting.status / responseDeadline / confirmedEndAt 만 모델링.
type FakeMeeting = {
  id: number;
  status: MeetingStatus;
  deadline: Date;
  confirmedEndAt?: Date | null;
};
type FakeWhere = {
  status: MeetingStatus;
  responseDeadline?: { lte: Date };
  confirmedEndAt?: { lte: Date };
};

// SQL 처럼 null 은 lte 비교에서 항상 제외된다.
function matches(m: FakeMeeting, where: FakeWhere): boolean {
  const lte = (value: Date | null | undefined, cond?: { lte: Date }) =>
    !cond || (!!value && value.getTime() <= cond.lte.getTime());
  return (
    m.status === where.status &&
    lte(m.deadline, where.responseDeadline) &&
    lte(m.confirmedEndAt, where.confirmedEndAt)
  );
}

function makeFakePrisma(
  meetings: FakeMeeting[],
  // 조회 직후 끼어드는 다른 요청(예: 마감 연장)을 흉내 내는 훅.
  onAfterFindMany: () => void = () => {},
) {
  const stateLogs: Array<{
    meetingId: number;
    previousStatus: MeetingStatus;
    nextStatus: MeetingStatus;
    reason: string;
  }> = [];

  const tx = {
    meeting: {
      updateMany: ({
        where,
        data,
      }: {
        where: FakeWhere & { id: number };
        data: { status: MeetingStatus };
      }) => {
        const m = meetings.find((x) => x.id === where.id && matches(x, where));
        if (!m) return Promise.resolve({ count: 0 });
        m.status = data.status;
        return Promise.resolve({ count: 1 });
      },
    },
    meetingStateLog: {
      create: ({
        data,
      }: {
        data: {
          meetingId: number;
          previousStatus: MeetingStatus;
          nextStatus: MeetingStatus;
          reason: string;
        };
      }) => {
        stateLogs.push(data);
        return Promise.resolve(data);
      },
    },
  };

  const prisma = {
    meeting: {
      findMany: ({ where }: { where: FakeWhere }) => {
        const found = meetings
          .filter((m) => matches(m, where))
          .map((m) => ({ id: m.id }));
        onAfterFindMany();
        return Promise.resolve(found);
      },
    },
    $transaction: (fn: (t: typeof tx) => unknown) => Promise.resolve(fn(tx)),
  };

  return { prisma: prisma as unknown as PrismaService, meetings, stateLogs };
}

describe('MeetingSchedulerService.transitionExpiredMeetings', () => {
  const now = new Date('2026-06-10T00:00:00.000Z');
  const past = new Date('2026-06-09T00:00:00.000Z');
  const future = new Date('2026-06-11T00:00:00.000Z');

  it('마감 경과한 COLLECTING 모임만 READY_TO_CONFIRM 으로 전환하고 로그를 남긴다', async () => {
    const { prisma, meetings, stateLogs } = makeFakePrisma([
      { id: 1, status: MeetingStatus.COLLECTING, deadline: past },
      { id: 2, status: MeetingStatus.COLLECTING, deadline: future },
    ]);
    const service = new MeetingSchedulerService(prisma);

    const count = await service.transitionExpiredMeetings(now);

    expect(count).toBe(1);
    expect(meetings.find((m) => m.id === 1)!.status).toBe(
      MeetingStatus.READY_TO_CONFIRM,
    );
    // 미래 마감 모임은 그대로.
    expect(meetings.find((m) => m.id === 2)!.status).toBe(
      MeetingStatus.COLLECTING,
    );
    expect(stateLogs).toEqual([
      {
        meetingId: 1,
        previousStatus: MeetingStatus.COLLECTING,
        nextStatus: MeetingStatus.READY_TO_CONFIRM,
        reason: 'deadline_passed',
      },
    ]);
  });

  it('이미 READY_TO_CONFIRM/CONFIRMED 인 모임은 마감이 지나도 건드리지 않는다', async () => {
    const { prisma, meetings, stateLogs } = makeFakePrisma([
      { id: 1, status: MeetingStatus.READY_TO_CONFIRM, deadline: past },
      { id: 2, status: MeetingStatus.CONFIRMED, deadline: past },
    ]);
    const service = new MeetingSchedulerService(prisma);

    const count = await service.transitionExpiredMeetings(now);

    expect(count).toBe(0);
    expect(meetings.find((m) => m.id === 1)!.status).toBe(
      MeetingStatus.READY_TO_CONFIRM,
    );
    expect(meetings.find((m) => m.id === 2)!.status).toBe(
      MeetingStatus.CONFIRMED,
    );
    expect(stateLogs).toHaveLength(0);
  });

  it('멱등: 두 번 실행해도 재전환·중복 로그가 없다', async () => {
    const { prisma, stateLogs } = makeFakePrisma([
      { id: 1, status: MeetingStatus.COLLECTING, deadline: past },
    ]);
    const service = new MeetingSchedulerService(prisma);

    const first = await service.transitionExpiredMeetings(now);
    const second = await service.transitionExpiredMeetings(now);

    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(stateLogs).toHaveLength(1);
  });

  it('조회 이후 마감이 미래로 연장되면(부분 수정 경합) 전환하지 않는다', async () => {
    const meetings = [
      { id: 1, status: MeetingStatus.COLLECTING, deadline: past },
    ];
    const { prisma, stateLogs } = makeFakePrisma(meetings, () => {
      meetings[0].deadline = future; // PATCH /info 로 마감 연장이 먼저 커밋됨
    });
    const service = new MeetingSchedulerService(prisma);

    const transitioned = await service.transitionExpiredMeetings(now);

    expect(transitioned).toBe(0);
    expect(meetings[0].status).toBe(MeetingStatus.COLLECTING);
    expect(stateLogs).toHaveLength(0);
  });
});

describe('MeetingSchedulerService.closeEndedMeetings — 지난 모임 전환(#92)', () => {
  const now = new Date('2026-06-10T00:00:00.000Z');
  const past = new Date('2026-06-09T00:00:00.000Z');
  const future = new Date('2026-06-11T00:00:00.000Z');
  const { CONFIRMED, CLOSED, COLLECTING, READY_TO_CONFIRM } = MeetingStatus;

  it('확정 종료 시각이 지난 CONFIRMED 모임만 CLOSED 로 전환하고 로그를 남긴다', async () => {
    const { prisma, meetings, stateLogs } = makeFakePrisma([
      { id: 1, status: CONFIRMED, deadline: past, confirmedEndAt: past },
      { id: 2, status: CONFIRMED, deadline: past, confirmedEndAt: future },
      { id: 3, status: CONFIRMED, deadline: past, confirmedEndAt: now },
    ]);
    const service = new MeetingSchedulerService(prisma);

    const count = await service.closeEndedMeetings(now);

    expect(count).toBe(2);
    expect(meetings.map((m) => m.status)).toEqual([CLOSED, CONFIRMED, CLOSED]);
    expect(stateLogs).toEqual(
      [1, 3].map((meetingId) => ({
        meetingId,
        previousStatus: CONFIRMED,
        nextStatus: CLOSED,
        reason: 'meeting_ended',
      })),
    );
  });

  it('확정되지 않은 모임은 마감이 지나도 닫지 않고, 재실행해도 로그가 중복되지 않는다', async () => {
    const { prisma, meetings, stateLogs } = makeFakePrisma([
      { id: 1, status: COLLECTING, deadline: past, confirmedEndAt: null },
      { id: 2, status: READY_TO_CONFIRM, deadline: past, confirmedEndAt: null },
      { id: 3, status: CONFIRMED, deadline: past, confirmedEndAt: past },
    ]);
    const service = new MeetingSchedulerService(prisma);

    expect(await service.closeEndedMeetings(now)).toBe(1);
    expect(await service.closeEndedMeetings(now)).toBe(0);
    expect(meetings.map((m) => m.status)).toEqual([
      COLLECTING,
      READY_TO_CONFIRM,
      CLOSED,
    ]);
    expect(stateLogs).toHaveLength(1);
  });

  it('스케줄러 한 번에 마감 전환과 종료 전환을 모두 하고, 한쪽이 실패해도 나머지는 진행한다', async () => {
    const { prisma, meetings } = makeFakePrisma([
      { id: 1, status: COLLECTING, deadline: past },
      { id: 2, status: CONFIRMED, deadline: past, confirmedEndAt: past },
    ]);
    const service = new MeetingSchedulerService(prisma);
    jest
      .spyOn(service, 'transitionExpiredMeetings')
      .mockRejectedValueOnce(new Error('db down'));
    jest.spyOn(service['logger'], 'error').mockImplementation(() => {});
    jest.spyOn(service['logger'], 'log').mockImplementation(() => {});

    await service.handleExpiredMeetings();
    expect(meetings.map((m) => m.status)).toEqual([COLLECTING, CLOSED]);

    await service.handleExpiredMeetings();
    expect(meetings.map((m) => m.status)).toEqual([READY_TO_CONFIRM, CLOSED]);
  });
});

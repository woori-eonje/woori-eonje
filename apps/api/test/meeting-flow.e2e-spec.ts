import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type {
  ApiFailure,
  ApiSuccess,
  ConfirmResult,
  InvitePublic,
  LoginResult,
  MeetingCreated,
  MeetingDetail,
  MyAvailability,
  ParticipantRegistered,
  Recommendation,
  RecommendationsResponse,
  SlotsResponse,
  SubmitAvailabilityResponse,
} from '@whenwe/types';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const PASSWORD = 'e2e-password';
const PIN = '1234';
const DAY_MS = 24 * 60 * 60 * 1000;

const dataOf = <T>(res: Response): T => (res.body as ApiSuccess<T>).data;
const codeOf = (res: Response) => (res.body as ApiFailure).error.code;
// 오늘(KST)부터 n일 뒤 날짜
const kstDate = (n: number) =>
  new Date(Date.now() + 9 * 60 * 60 * 1000 + n * DAY_MS)
    .toISOString()
    .slice(0, 10);

describe('모임 핵심 흐름 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService) // 실제 메일을 보내지 않는다
      .useValue({ sendPasswordResetEmail: jest.fn() })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api'); // main.ts 와 같은 경로
    await app.listen(0); // 동시 요청이 한 서버를 공유하도록 미리 연다
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  const api = () => request(app.getHttpServer());

  /** 가입 후 로그인해 Authorization 헤더 값을 돌려준다. */
  async function loginAs(nickname: string): Promise<string> {
    const email = `${randomUUID()}@example.test`;
    await api()
      .post('/api/auth/signup')
      .send({ email, password: PASSWORD, nickname })
      .expect(201);
    const res = await api()
      .post('/api/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return `Bearer ${dataOf<LoginResult>(res).accessToken}`;
  }

  /** 2일 뒤부터 이틀간 18~22시, 2시간짜리 모임. */
  async function createMeeting(owner: string) {
    const startDate = kstDate(2);
    const res = await api()
      .post('/api/meetings')
      .set('Authorization', owner)
      .send({
        title: 'e2e 스터디',
        category: 'STUDY',
        startDate,
        endDate: kstDate(3),
        availableStartTime: '18:00',
        availableEndTime: '22:00',
        durationHours: 2,
        responseDeadline: new Date(Date.now() + DAY_MS).toISOString(),
      })
      .expect(201);
    const { meetingId, inviteUrl } = dataOf<MeetingCreated>(res);
    return { meetingId, startDate, inviteToken: inviteUrl.split('/').pop()! };
  }

  async function joinAsGuest(inviteToken: string, guestName: string) {
    const res = await api()
      .post(`/api/invites/${inviteToken}/participants`)
      .send({ guestName, pin: PIN })
      .expect(201);
    const { participantId, participantEditToken } =
      dataOf<ParticipantRegistered>(res);
    return { participantId, editToken: participantEditToken! };
  }

  async function getSlots(meetingId: number) {
    const res = await api().get(`/api/meetings/${meetingId}/slots`).expect(200);
    return dataOf<SlotsResponse>(res);
  }

  const submit = (
    meetingId: number,
    guest: { participantId: number; editToken: string },
    slotIds: number[],
    expectedVersion = 0,
  ) =>
    api()
      .post(`/api/meetings/${meetingId}/availability`)
      .set('X-Participant-Edit-Token', guest.editToken)
      .send({
        participantId: guest.participantId,
        expectedVersion,
        items: slotIds.map((slotId) => ({ slotId, status: 'AVAILABLE' })),
      });

  async function getRecommendations(
    meetingId: number,
    owner: string,
  ): Promise<Recommendation[]> {
    const res = await api()
      .get(`/api/meetings/${meetingId}/recommendations`)
      .set('Authorization', owner)
      .expect(200);
    return dataOf<RecommendationsResponse>(res).recommendations;
  }

  const confirm = (
    meetingId: number,
    owner: string,
    recommendationId: number,
  ) =>
    api()
      .post(`/api/meetings/${meetingId}/confirm`)
      .set('Authorization', owner)
      .send({ recommendationId });

  it('가입부터 생성·비회원 참여·응답·추천·확정·결과 조회까지 이어진다', async () => {
    const owner = await loginAs('모임장');
    const { meetingId, inviteToken, startDate } = await createMeeting(owner);

    const invite = dataOf<InvitePublic>(
      await api().get(`/api/invites/${inviteToken}`).expect(200),
    );
    expect(invite).toMatchObject({
      status: 'COLLECTING',
      organizerName: '모임장',
      participantCount: 0,
    });

    // 두 사람이 겹치는 구간은 첫날 19~21시 하나뿐이다.
    const { slots } = await getSlots(meetingId);
    expect(slots).toHaveLength(8);
    const firstDay = slots.slice(0, 4).map((s) => s.slotId);
    const minji = await joinAsGuest(inviteToken, '민지');
    const junho = await joinAsGuest(inviteToken, '준호');

    const submitted = await submit(
      meetingId,
      minji,
      firstDay.slice(0, 3),
    ).expect(200);
    expect(dataOf<SubmitAvailabilityResponse>(submitted)).toMatchObject({
      saved: true,
      version: 1,
    });
    await submit(meetingId, junho, firstDay.slice(1, 4)).expect(200);

    const mine = dataOf<MyAvailability>(
      await api()
        .get(`/api/meetings/${meetingId}/availability/me`)
        .set('X-Participant-Edit-Token', minji.editToken)
        .expect(200),
    );
    expect(mine.items.map((i) => i.slotId).sort((a, b) => a - b)).toEqual(
      firstDay.slice(0, 3),
    );

    const [best] = await getRecommendations(meetingId, owner);
    const startAt = `${startDate}T10:00:00.000Z`; // 19:00 KST
    const endAt = `${startDate}T12:00:00.000Z`; // 21:00 KST
    expect(best).toMatchObject({ rank: 1, startAt, endAt, availableCount: 2 });

    const confirmed = await confirm(
      meetingId,
      owner,
      best.recommendationId,
    ).expect(200);
    expect(dataOf<ConfirmResult>(confirmed)).toMatchObject({
      status: 'CONFIRMED',
      confirmedStartAt: startAt,
      confirmedEndAt: endAt,
    });

    // 비회원은 초대 링크로, 모임장은 로그인해서 같은 결과를 본다.
    const result = dataOf<InvitePublic>(
      await api().get(`/api/invites/${inviteToken}`).expect(200),
    );
    expect(result).toMatchObject({
      status: 'CONFIRMED',
      confirmedStartAt: startAt,
      participantCount: 2,
      respondedCount: 2,
    });
    const guestIcs = await api()
      .get(`/api/invites/${inviteToken}/calendar.ics`)
      .expect(200)
      .expect('Content-Type', /text\/calendar/);
    const ownerIcs = await api()
      .get(`/api/meetings/${meetingId}/calendar.ics`)
      .set('Authorization', owner)
      .expect(200);
    const dtstart = `DTSTART:${startDate.replaceAll('-', '')}T100000Z`;
    expect(guestIcs.text).toContain(dtstart);
    expect(ownerIcs.text).toContain(dtstart);

    // 확정된 뒤에는 응답을 바꿀 수 없다.
    const late = await submit(meetingId, minji, firstDay, 1).expect(409);
    expect(codeOf(late)).toBe('RESPONSE_DEADLINE_PASSED');
  });

  it('모임장이 아니면 조회·확정·삭제할 수 없고, 남의 응답도 바꿀 수 없다', async () => {
    const owner = await loginAs('모임장');
    const other = await loginAs('다른회원');
    const { meetingId, inviteToken } = await createMeeting(owner);
    const { slots } = await getSlots(meetingId);
    const slotIds = slots.slice(0, 2).map((s) => s.slotId);
    const guest = await joinAsGuest(inviteToken, '민지');
    const intruder = await joinAsGuest(inviteToken, '준호');
    await submit(meetingId, guest, slotIds).expect(200);
    const [rec] = await getRecommendations(meetingId, owner);

    const base = `/api/meetings/${meetingId}`;
    const ownerOnly = () => [
      api().get(base),
      api().get(`${base}/participants`),
      api().get(`${base}/recommendations`),
      api().get(`${base}/aggregate`),
      api().get(`${base}/vote-details`),
      api().get(`${base}/calendar.ics`),
      api().patch(base),
      api().patch(`${base}/info`),
      api().post(`${base}/invite-token`),
      api()
        .post(`${base}/confirm`)
        .send({ recommendationId: rec.recommendationId }),
      api()
        .patch(`${base}/participants/${guest.participantId}`)
        .send({ isRequired: true }),
      api().delete(`${base}/participants/${guest.participantId}`),
      api().delete(base),
    ];
    for (const req of ownerOnly()) {
      const res = await req.set('Authorization', other).expect(403);
      expect(codeOf(res)).toBe('FORBIDDEN_MEETING_OWNER_ONLY');
    }
    for (const req of ownerOnly()) {
      const res = await req.expect(401);
      expect(codeOf(res)).toBe('UNAUTHENTICATED');
    }

    // 다른 참여자의 토큰으로 민지의 응답을 저장하려는 시도
    const forged = await submit(
      meetingId,
      { ...guest, editToken: intruder.editToken },
      slotIds,
      1,
    ).expect(401);
    expect(codeOf(forged)).toBe('PARTICIPANT_EDIT_TOKEN_INVALID');

    // 거부된 요청은 아무것도 바꾸지 않았다.
    const detail = dataOf<MeetingDetail>(
      await api().get(base).set('Authorization', owner).expect(200),
    );
    expect(detail).toMatchObject({
      status: 'COLLECTING',
      participantCount: 2,
      respondedCount: 1,
    });
    expect(detail.inviteUrl).toContain(inviteToken);
  });

  it('여러 확정 요청이 동시에 와도 하나만 성공한다', async () => {
    const owner = await loginAs('모임장');
    const { meetingId, inviteToken } = await createMeeting(owner);
    const { slots } = await getSlots(meetingId);
    const guest = await joinAsGuest(inviteToken, '민지');
    await submit(
      meetingId,
      guest,
      slots.map((s) => s.slotId),
    ).expect(200);
    const recs = await getRecommendations(meetingId, owner);
    expect(recs).toHaveLength(5);

    // 서로 다른 추천 5개로 동시에 확정한다.
    const results = await Promise.all(
      recs.map((r) => confirm(meetingId, owner, r.recommendationId)),
    );

    expect(results.map((r) => r.status).sort()).toEqual([
      200, 409, 409, 409, 409,
    ]);
    const winner = results.find((r) => r.status === 200)!;
    for (const loser of results.filter((r) => r !== winner)) {
      expect(codeOf(loser)).toBe('MEETING_ALREADY_CONFIRMED');
    }

    // 저장된 시각은 성공 응답과 같고, 확정 로그도 하나만 남는다.
    const saved = await prisma.meeting.findUniqueOrThrow({
      where: { id: meetingId },
    });
    expect(saved.confirmedStartAt?.toISOString()).toBe(
      dataOf<ConfirmResult>(winner).confirmedStartAt,
    );
    const logs = await prisma.meetingStateLog.count({
      where: { meetingId, nextStatus: 'CONFIRMED' },
    });
    expect(logs).toBe(1);
  });
});

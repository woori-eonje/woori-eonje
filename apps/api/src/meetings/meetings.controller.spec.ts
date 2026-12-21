import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MeetingsController } from './meetings.controller';

// 참여자 읽기 전용 상세(#71)의 인증은 이 가드 하나가 지킨다 — 빠지면 401 대신 500(req.user 없음).
describe('MeetingsController.getMeetingForParticipant — 인증', () => {
  it('JWT 가드가 붙어 있다', () => {
    const handler = Object.getOwnPropertyDescriptor(
      MeetingsController.prototype,
      'getMeetingForParticipant',
    )?.value as object;

    expect(Reflect.getMetadata('__guards__', handler)).toContain(JwtAuthGuard);
  });
});

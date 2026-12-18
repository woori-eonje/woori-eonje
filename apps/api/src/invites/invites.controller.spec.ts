import { InvitesController } from './invites.controller';
import { ParticipantSessionThrottlerGuard } from './participant-session-throttler.guard';

// @Throttle 이 남기는 메타데이터('THROTTLER:LIMIT' + 스로틀러 이름)로 한도를 고정한다.
// 같은 와이파이(같은 공인 IP)의 여러 참여자가 동시에 재접속해도 막히지 않을 만큼 넉넉하게(#27).
describe('InvitesController.participantSession — IP 레이트 리밋', () => {
  const handler = Object.getOwnPropertyDescriptor(
    InvitesController.prototype,
    'participantSession',
  )?.value as object;

  it('IP 당 1분 20회', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60000);
  });

  it('IP 스로틀 가드가 붙어 있다', () => {
    expect(Reflect.getMetadata('__guards__', handler)).toContain(
      ParticipantSessionThrottlerGuard,
    );
  });
});

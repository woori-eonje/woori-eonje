import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerLimitDetail } from '@nestjs/throttler';
import { ParticipantSessionThrottlerGuard } from './participant-session-throttler.guard';

// throwThrottlingException 만 검증한다 — 생성자 의존성(옵션·스토리지·리플렉터)은 쓰지 않으므로
// 프로토타입에서 직접 호출한다.
function throwWith(detail: Partial<ThrottlerLimitDetail>) {
  const guard = Object.create(
    ParticipantSessionThrottlerGuard.prototype,
  ) as ParticipantSessionThrottlerGuard;
  return (
    guard as unknown as {
      throwThrottlingException(
        context: ExecutionContext,
        detail: ThrottlerLimitDetail,
      ): Promise<void>;
    }
  ).throwThrottlingException(
    {} as ExecutionContext,
    detail as ThrottlerLimitDetail,
  );
}

describe('ParticipantSessionThrottlerGuard', () => {
  it('IP 제한 초과 시 429(PARTICIPANT_LOGIN_RATE_LIMITED)와 차단 해제 시각을 던진다', async () => {
    const before = Date.now();
    // 동기 throw 든 rejected Promise 든 같은 방식으로 받는다.
    const thrown: unknown = await (async () =>
      throwWith({ timeToBlockExpire: 42, timeToExpire: 10 }))().catch(
      (e: unknown) => e,
    );

    expect(thrown).toMatchObject({
      code: 'PARTICIPANT_LOGIN_RATE_LIMITED',
      httpStatus: 429,
    });
    const retryAt = (thrown as { retryAt: Date }).retryAt.getTime();
    expect(retryAt).toBeGreaterThanOrEqual(before + 42_000);
    expect(retryAt).toBeLessThanOrEqual(Date.now() + 42_000);
  });
});

import { type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { ErrorCode } from '@whenwe/types';
import { DomainException } from '../common/domain-exception';

// participantSession(닉네임+PIN 재접속)의 IP 단위 레이트리밋 전용 가드.
// 기본 ThrottlerGuard 는 한도 초과 시 일반 HttpException(429)을 던지는데,
// DomainExceptionFilter 는 이를 범용 TOO_MANY_REQUESTS 로 내보낸다.
// throwThrottlingException 을 오버라이드해 계약대로 PARTICIPANT_LOGIN_RATE_LIMITED 를
// 차단 해제 시각(retryAt)과 함께 던진다(#28). PIN 잠금(PARTICIPANT_PIN_LOCKED)과는 별개.
@Injectable()
export class ParticipantSessionThrottlerGuard extends ThrottlerGuard {
  protected throwThrottlingException(
    _context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    // timeToBlockExpire: 차단이 풀리기까지 남은 초(라이브러리가 Retry-After 헤더에도 쓰는 값).
    throw new DomainException(
      ErrorCode.PARTICIPANT_LOGIN_RATE_LIMITED,
      HttpStatus.TOO_MANY_REQUESTS,
      '잠시 후 다시 시도해 주세요.',
      new Date(Date.now() + detail.timeToBlockExpire * 1000),
    );
  }
}

import { BadRequestException } from '@nestjs/common';

const MAX_INT4 = 2147483647; // PostgreSQL INTEGER 최대값

// 낙관적 락의 expectedVersion(필수) 검증 — 응답 제출(#68)·모임 수정(#69) 공용.
// 0 이상 INTEGER 범위 정수만(범위 밖이면 500 대신 400). FE 연동 후 필수로 전환했다 —
// 없으면 다른 기기의 저장을 덮어쓸 수 있으므로 거부하고 새로고침을 안내한다.
export function parseExpectedVersion(value: unknown): number {
  if (value === undefined) {
    throw new BadRequestException(
      'expectedVersion 이 필요합니다. 새로고침 후 다시 시도해 주세요.',
    );
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_INT4
  ) {
    throw new BadRequestException('expectedVersion 형식이 올바르지 않습니다.');
  }
  return value;
}

import { BadRequestException } from '@nestjs/common';

const MAX_INT4 = 2147483647; // PostgreSQL INTEGER 최대값

// 낙관적 락의 expectedVersion(선택) 검증 — 응답 제출(#68)·모임 수정(#69) 공용.
// 없으면 undefined(버전 확인 생략), 있으면 0 이상 INTEGER 범위 정수만(범위 밖이면 500 대신 400).
export function parseExpectedVersion(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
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

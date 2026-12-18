import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ErrorCode } from '@whenwe/types';
import { DomainException } from './domain-exception';
import { DomainExceptionFilter } from './domain-exception.filter';

// 필터가 response.status(...).json(...) 으로 쓴 값을 잡아내는 가짜 ArgumentsHost.
function run(exception: unknown) {
  const sent: { status?: number; body?: unknown } = {};
  const response = {
    status: (code: number) => {
      sent.status = code;
      return response;
    },
    json: (body: unknown) => {
      sent.body = body;
    },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  new DomainExceptionFilter().catch(exception, host);
  return sent as {
    status: number;
    body: { error: { code: string; message: string } };
  };
}

describe('DomainExceptionFilter', () => {
  it('DomainException 은 그 코드·상태·메시지를 그대로 내보낸다', () => {
    const out = run(
      new DomainException(
        ErrorCode.NO_RESPONSES,
        HttpStatus.CONFLICT,
        '메시지',
      ),
    );
    expect(out.status).toBe(409);
    expect(out.body.error).toEqual({ code: 'NO_RESPONSES', message: '메시지' });
  });

  it('429 DomainException(PIN 재접속 제한)은 TOO_MANY_REQUESTS 로 바뀌지 않는다', () => {
    const out = run(
      new DomainException(
        ErrorCode.PARTICIPANT_LOGIN_RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
        '잠시 후 다시 시도해 주세요.',
      ),
    );
    expect(out.status).toBe(429);
    expect(out.body.error.code).toBe('PARTICIPANT_LOGIN_RATE_LIMITED');
  });

  it('재시도 시각이 있는 DomainException 은 error.retryAt(ISO)을 함께 내보낸다', () => {
    const retryAt = new Date('2026-12-17T10:03:20.000Z');
    const out = run(
      new DomainException(
        ErrorCode.PARTICIPANT_PIN_LOCKED,
        HttpStatus.TOO_MANY_REQUESTS,
        '잠김',
        retryAt,
      ),
    );
    expect(out.body.error).toEqual({
      code: 'PARTICIPANT_PIN_LOCKED',
      message: '잠김',
      retryAt: '2026-12-17T10:03:20.000Z',
    });
  });

  it('400 은 VALIDATION_ERROR 와 원래 메시지', () => {
    const out = run(new BadRequestException('제목은 1~100자여야 합니다.'));
    expect(out.status).toBe(400);
    expect(out.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: '제목은 1~100자여야 합니다.',
    });
  });

  it('없는 라우트(404)는 NOT_FOUND', () => {
    const out = run(new NotFoundException('Cannot GET /nope'));
    expect(out.status).toBe(404);
    expect(out.body.error.code).toBe('NOT_FOUND');
    expect(out.body.error.message).toBe('요청한 경로를 찾을 수 없습니다.');
  });

  it('레이트 리밋(429)은 TOO_MANY_REQUESTS', () => {
    const out = run(new ThrottlerException());
    expect(out.status).toBe(429);
    expect(out.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(out.body.error.message).toBe(
      '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    );
  });

  it('매핑 표에 없는 HttpException 은 상태는 유지하고 INTERNAL_ERROR', () => {
    const out = run(new HttpException('teapot', HttpStatus.I_AM_A_TEAPOT));
    expect(out.status).toBe(418);
    expect(out.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('미분류 예외는 500 INTERNAL_ERROR', () => {
    const out = run(new Error('boom'));
    expect(out.status).toBe(500);
    expect(out.body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: '서버 오류가 발생했습니다.',
    });
  });
});

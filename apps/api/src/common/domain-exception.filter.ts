import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  type ApiFailure,
  type ErrorCode,
  ErrorCode as Codes,
} from '@whenwe/types';
import { DomainException } from './domain-exception';

// 던져진 예외를 공통 실패 봉투 { success:false, data:null, error:{ code, message } } 로 변환한다.
// 나가는 code 는 항상 계약(@whenwe/types ErrorCode) 에 선언된 값이다:
//  - DomainException → 그 도메인 코드 (retryAt 이 있으면 error.retryAt 도 함께)
//  - HttpException 400(입력 검증) → VALIDATION_ERROR (원래 메시지 유지)
//  - HttpException 404(없는 라우트) → NOT_FOUND, 429(레이트 리밋) → TOO_MANY_REQUESTS
//    프레임워크 기본 메시지(영문)는 고정 한국어 메시지로 바꾼다.
//  - 그 외 HttpException / 미분류 예외 → INTERNAL_ERROR
const FIXED_HTTP_ERRORS: Partial<
  Record<number, { code: ErrorCode; message: string }>
> = {
  [HttpStatus.NOT_FOUND]: {
    code: Codes.NOT_FOUND,
    message: '요청한 경로를 찾을 수 없습니다.',
  },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    code: Codes.TOO_MANY_REQUESTS,
    message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  },
};

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    let httpStatus = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = Codes.INTERNAL_ERROR;
    let message = '서버 오류가 발생했습니다.';
    let retryAt: string | undefined;

    if (exception instanceof DomainException) {
      httpStatus = exception.httpStatus;
      code = exception.code;
      message = exception.message;
      retryAt = exception.retryAt?.toISOString();
    } else if (exception instanceof HttpException) {
      httpStatus = exception.getStatus();
      const fixed = FIXED_HTTP_ERRORS[httpStatus];
      if (fixed) {
        code = fixed.code;
        message = fixed.message;
      } else {
        const res = exception.getResponse();
        const raw: string | string[] =
          typeof res === 'string'
            ? res
            : ((res as { message?: string | string[] }).message ??
              exception.message);
        message = Array.isArray(raw) ? raw.join(', ') : raw;
        code =
          httpStatus === HttpStatus.BAD_REQUEST
            ? Codes.VALIDATION_ERROR
            : Codes.INTERNAL_ERROR;
      }
    } else {
      this.logger.error(exception);
    }

    const body: ApiFailure = {
      success: false,
      data: null,
      error: retryAt ? { code, message, retryAt } : { code, message },
    };

    response.status(httpStatus).json(body);
  }
}

import {
  BadRequestException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash, hashSync } from 'bcryptjs';
import { randomBytes, createHash } from 'crypto';
import {
  ErrorCode,
  type AuthUser,
  type LoginRequest,
  type LoginResult,
  type SignupRequest,
  type UpdateMeRequest,
} from '@whenwe/types';
import { PrismaService } from '../prisma/prisma.service';
import { DomainException } from '../common/domain-exception';
import { MailService } from '../mail/mail.service';
import type { JwtPayload } from './jwt-auth.guard';

// bcrypt cost. 평문 비밀번호는 해시 저장만 하고 어떤 응답/로그에도 노출하지 않는다.
const BCRYPT_ROUNDS = 10;
// 간단한 이메일 형식 검증(전역 ValidationPipe 도입 대신 invites 선례처럼 수동 검증).
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// 로그인 시 사용자가 없어도 더미 해시로 compare 를 1회 수행해 응답 시간을 평탄화한다
// (존재 이메일은 bcrypt 비교 비용, 없는 이메일은 즉시 반환되는 타이밍 차로 계정을 열거하는 것 방지).
const DUMMY_PASSWORD_HASH = hashSync('whenwe-timing-equalizer', BCRYPT_ROUNDS);
const PASSWORD_RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30분
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000; // 60초
// 존재하지 않는 이메일 처리 시간을 실제 발송(네트워크 호출 포함)과 비슷하게
// 맞춰, 응답 시간 차이로 계정 존재 여부가 드러나지 않게 한다.
const NONEXISTENT_EMAIL_DELAY_MS = 300;

// 닉네임: 앞뒤 공백 제거 후 1~30자. 가입과 내 정보 수정이 같은 규칙을 쓴다.
function parseNickname(raw: unknown): string {
  const nickname = typeof raw === 'string' ? raw.trim() : '';
  if (nickname.length < 1 || nickname.length > 30) {
    throw new BadRequestException('닉네임은 1~30자여야 합니다.');
  }
  return nickname;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function generateResetToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  return { rawToken, tokenHash };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
  ) {}

  async signup(body: SignupRequest): Promise<AuthUser> {
    const email = body?.email?.trim().toLowerCase();
    const password = body?.password;

    if (!email || !EMAIL_REGEX.test(email)) {
      throw new BadRequestException('이메일 형식이 올바르지 않습니다.');
    }
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 72
    ) {
      throw new BadRequestException('비밀번호는 8~72자여야 합니다.');
    }
    const nickname = parseNickname(body?.nickname);

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw this.emailAlreadyExists();
    }

    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    try {
      return await this.prisma.user.create({
        data: { email, nickname, password: passwordHash },
        select: { id: true, email: true, nickname: true },
      });
    } catch (e) {
      // 동시 가입 경합: 선검사 통과 후 unique(email) 위반 → 409 로 변환(500 누출 방지).
      if (this.isUniqueViolation(e)) {
        throw this.emailAlreadyExists();
      }
      throw e;
    }
  }

  async login(body: LoginRequest): Promise<LoginResult> {
    const email = body?.email?.trim().toLowerCase();
    const password = body?.password;

    if (!email || typeof password !== 'string') {
      throw this.invalidCredentials();
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    // 사용자 없음/비밀번호 불일치는 동일 에러 + 동일 시간으로 응답(계정 존재·타이밍 노출 방지).
    const passwordOk = await compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !passwordOk) {
      throw this.invalidCredentials();
    }

    const payload: JwtPayload = { sub: user.id, email: user.email };
    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      user: { id: user.id, email: user.email, nickname: user.nickname },
    };
  }

  // PATCH /api/auth/me — 계정 닉네임 변경(#31). 참여자 이름(participants.guest_name)은
  // 모임마다 참여 시 입력한 값이라 그대로 두므로, 이미 참여한 모임의 표시 이름은 바뀌지 않는다.
  async updateMe(userId: number, body: UpdateMeRequest): Promise<AuthUser> {
    const nickname = parseNickname(body?.nickname);
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { nickname },
        select: { id: true, email: true, nickname: true },
      });
    } catch (e) {
      // 가드를 통과한 토큰의 사용자가 그 사이 탈퇴한 경우(P2025) — getMe 와 같은 401.
      if (this.isRecordNotFound(e)) {
        throw new DomainException(
          ErrorCode.UNAUTHENTICATED,
          HttpStatus.UNAUTHORIZED,
          '인증이 필요합니다.',
        );
      }
      throw e;
    }
  }

  async getMe(userId: number): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, nickname: true },
    });
    // 가드를 통과한 토큰의 사용자가 삭제된 경우.
    if (!user) {
      throw new DomainException(
        ErrorCode.UNAUTHENTICATED,
        HttpStatus.UNAUTHORIZED,
        '인증이 필요합니다.',
      );
    }
    return user;
  }

  async forgotPassword(
    email: string | undefined,
  ): Promise<Record<string, never>> {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      throw new BadRequestException('이메일 형식이 올바르지 않습니다.');
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      await sleep(NONEXISTENT_EMAIL_DELAY_MS);
      return {};
    }

    const latestToken = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    if (
      latestToken &&
      Date.now() - latestToken.createdAt.getTime() < PASSWORD_RESET_COOLDOWN_MS
    ) {
      // 쿨다운 이내 반복 요청 — 조용히 무시. 존재하지 않는 이메일 경로와 응답 시간을
      // 맞춰(둘 다 sleep), 캐시/쿨다운 여부로 계정 존재가 타이밍으로 드러나지 않게 한다.
      await sleep(NONEXISTENT_EMAIL_DELAY_MS);
      return {};
    }

    const { rawToken, tokenHash } = generateResetToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
        },
      });
    });

    const webBaseUrl = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
    const resetUrl = `${webBaseUrl}/reset-password?token=${rawToken}`;
    try {
      await this.mailService.sendPasswordResetEmail(normalizedEmail, resetUrl);
    } catch (e) {
      // 메일 발송 실패해도 응답은 항상 동일해야 함(계정 존재 여부 노출 방지) — 로그만 남기고 삼킨다.
      this.logger.error(
        '비밀번호 재설정 메일 발송 실패',
        e instanceof Error ? e.stack : String(e),
      );
    }

    return {};
  }

  async resetPassword(
    token: string | undefined,
    newPassword: string | undefined,
  ): Promise<Record<string, never>> {
    if (!token || typeof newPassword !== 'string') {
      throw this.passwordResetTokenInvalid();
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      throw new BadRequestException('비밀번호는 8~72자여야 합니다.');
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const resetToken = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (
      !resetToken ||
      resetToken.usedAt !== null ||
      resetToken.expiresAt.getTime() < Date.now()
    ) {
      throw this.passwordResetTokenInvalid();
    }

    const passwordHash = await hash(newPassword, BCRYPT_ROUNDS);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: resetToken.id, usedAt: null },
        data: { usedAt: now },
      });
      if (count === 0) {
        // 동시 요청 경합으로 다른 요청이 먼저 이 토큰을 사용 처리함 — 트랜잭션 중단.
        throw this.passwordResetTokenInvalid();
      }
      await tx.user.update({
        where: { id: resetToken.userId },
        data: { password: passwordHash, passwordChangedAt: now },
      });
      // 재설정 성공 시 같은 유저의 다른 미사용 토큰도 모두 무효화 (동시 forgotPassword 요청 등으로
      // 두 번째 유효 토큰이 남아있을 가능성 방지).
      await tx.passwordResetToken.updateMany({
        where: { userId: resetToken.userId, usedAt: null },
        data: { usedAt: now },
      });
    });

    return {};
  }

  // DELETE /api/auth/me — 회원 탈퇴. 비밀번호 재확인 후 한 트랜잭션으로:
  // 1) 내가 참여자로 남긴 응답의 userId 를 null 로 분리(비회원화, 응답 자체는 유지)
  // 2) 내가 소유한 모임 삭제(참여자·슬롯·가능시간·추천·상태로그는 스키마 cascade)
  // 3) 사용자 삭제
  // 다른 모임에 남긴 투표는 유지되고 재계산도 하지 않는다(소유하지 않은 모임은 안 건드림).
  async withdraw(
    userId: number,
    password: string | undefined,
  ): Promise<Record<string, never>> {
    if (typeof password !== 'string') {
      throw this.withdrawInvalidPassword();
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw this.withdrawInvalidPassword();
    }

    const passwordOk = await compare(password, user.password);
    if (!passwordOk) {
      throw this.withdrawInvalidPassword();
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.participant.updateMany({
        where: { userId },
        data: { userId: null },
      });
      await tx.meeting.deleteMany({ where: { ownerId: userId } });
      await tx.user.delete({ where: { id: userId } });
    });

    return {};
  }

  private withdrawInvalidPassword(): DomainException {
    return new DomainException(
      ErrorCode.INVALID_CREDENTIALS,
      HttpStatus.UNAUTHORIZED,
      '비밀번호가 올바르지 않습니다.',
    );
  }

  private invalidCredentials(): DomainException {
    return new DomainException(
      ErrorCode.INVALID_CREDENTIALS,
      HttpStatus.UNAUTHORIZED,
      '이메일 또는 비밀번호가 올바르지 않습니다.',
    );
  }

  private emailAlreadyExists(): DomainException {
    return new DomainException(
      ErrorCode.EMAIL_ALREADY_EXISTS,
      HttpStatus.CONFLICT,
      '이미 사용 중인 이메일입니다.',
    );
  }

  private passwordResetTokenInvalid(): DomainException {
    return new DomainException(
      ErrorCode.PASSWORD_RESET_TOKEN_INVALID,
      HttpStatus.BAD_REQUEST,
      '유효하지 않거나 만료된 링크입니다.',
    );
  }

  // Prisma update 대상 없음(P2025) 판별 — isUniqueViolation 과 같은 duck-typing.
  private isRecordNotFound(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2025'
    );
  }

  // Prisma unique 제약 위반(P2002) 판별.
  private isUniqueViolation(e: unknown): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code?: unknown }).code === 'P2002'
    );
  }
}

import { createHash } from 'crypto';
import { hashSync } from 'bcryptjs';
import { AuthService } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { MailService } from '../mail/mail.service';

interface FakeUser {
  id: number;
  email: string;
  password: string;
  nickname: string;
  passwordChangedAt: Date | null;
}

interface FakeResetToken {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

function makeFakePrisma(users: FakeUser[], tokens: FakeResetToken[] = []) {
  let nextTokenId = tokens.length + 1;

  const tx = {
    passwordResetToken: {
      updateMany: ({
        where,
        data,
      }: {
        where: { id?: number; userId?: number; usedAt: null };
        data: { usedAt: Date };
      }) => {
        let count = 0;
        for (const t of tokens) {
          if (where.id !== undefined && t.id !== where.id) continue;
          if (where.userId !== undefined && t.userId !== where.userId) continue;
          if (t.usedAt !== where.usedAt) continue;
          t.usedAt = data.usedAt;
          count += 1;
        }
        return Promise.resolve({ count });
      },
      create: ({
        data,
      }: {
        data: { userId: number; tokenHash: string; expiresAt: Date };
      }) => {
        const created: FakeResetToken = {
          id: nextTokenId++,
          userId: data.userId,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          usedAt: null,
          createdAt: new Date(),
        };
        tokens.push(created);
        return Promise.resolve(created);
      },
    },
    user: {
      update: ({
        where,
        data,
      }: {
        where: { id: number };
        data: { password: string; passwordChangedAt: Date };
      }) => {
        const u = users.find((x) => x.id === where.id)!;
        u.password = data.password;
        u.passwordChangedAt = data.passwordChangedAt;
        return Promise.resolve(u);
      },
    },
  };

  const prisma = {
    user: {
      findUnique: ({ where }: { where: { email: string } }) =>
        Promise.resolve(users.find((u) => u.email === where.email) ?? null),
    },
    passwordResetToken: {
      findFirst: ({ where }: { where: { userId: number } }) => {
        const matches = tokens
          .filter((t) => t.userId === where.userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return Promise.resolve(matches[0] ?? null);
      },
      findUnique: ({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(
          tokens.find((t) => t.tokenHash === where.tokenHash) ?? null,
        ),
    },
    $transaction: (fn: (t: typeof tx) => unknown) => Promise.resolve(fn(tx)),
  };

  return { prisma: prisma as unknown as PrismaService, users, tokens };
}

function makeFakeMail() {
  const sent: Array<{ to: string; resetUrl: string }> = [];
  const mailService = {
    sendPasswordResetEmail: (to: string, resetUrl: string) => {
      sent.push({ to, resetUrl });
      return Promise.resolve();
    },
  };
  return { mailService: mailService as unknown as MailService, sent };
}

describe('AuthService.forgotPassword', () => {
  it('존재하는 이메일이면 토큰을 만들고 메일을 보낸다', async () => {
    const { prisma, tokens } = makeFakePrisma([
      {
        id: 1,
        email: 'a@test.com',
        password: 'hash',
        nickname: '민수',
        passwordChangedAt: null,
      },
    ]);
    const { mailService, sent } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    const result = await service.forgotPassword('a@test.com');

    expect(result).toEqual({});
    expect(tokens).toHaveLength(1);
    expect(tokens[0].usedAt).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('a@test.com');
    expect(sent[0].resetUrl).toContain('/reset-password?token=');
  });

  it('존재하지 않는 이메일이어도 동일한 성공 응답을 반환하고 메일을 보내지 않는다', async () => {
    const { prisma, tokens } = makeFakePrisma([]);
    const { mailService, sent } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    const result = await service.forgotPassword('nobody@test.com');

    expect(result).toEqual({});
    expect(tokens).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('쿨다운 이내 재요청은 새 토큰을 만들지 않고 메일도 보내지 않는다', async () => {
    const { prisma, tokens } = makeFakePrisma([
      {
        id: 1,
        email: 'a@test.com',
        password: 'hash',
        nickname: '민수',
        passwordChangedAt: null,
      },
    ]);
    const { mailService, sent } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await service.forgotPassword('a@test.com');
    const result = await service.forgotPassword('a@test.com');

    expect(result).toEqual({});
    expect(tokens).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('메일 발송이 실패해도 예외를 던지지 않고 동일한 성공 응답을 반환한다', async () => {
    const { prisma, tokens } = makeFakePrisma([
      {
        id: 1,
        email: 'a@test.com',
        password: 'hash',
        nickname: '민수',
        passwordChangedAt: null,
      },
    ]);
    const mailService = {
      sendPasswordResetEmail: () =>
        Promise.reject(new Error('Resend API 오류')),
    };
    const service = new AuthService(
      prisma,
      {} as never,
      mailService as unknown as MailService,
    );

    const result = await service.forgotPassword('a@test.com');

    expect(result).toEqual({});
    expect(tokens).toHaveLength(1);
  });

  it('새 토큰 발급 시 기존 미사용 토큰을 무효화한다', async () => {
    const { prisma, tokens } = makeFakePrisma(
      [
        {
          id: 1,
          email: 'a@test.com',
          password: 'hash',
          nickname: '민수',
          passwordChangedAt: null,
        },
      ],
      [
        {
          id: 1,
          userId: 1,
          tokenHash: 'old-hash',
          expiresAt: new Date(Date.now() + 60000),
          usedAt: null,
          createdAt: new Date(Date.now() - 120000), // 쿨다운(60초) 밖
        },
      ],
    );
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await service.forgotPassword('a@test.com');

    expect(tokens.find((t) => t.id === 1)!.usedAt).not.toBeNull();
    expect(tokens).toHaveLength(2);
  });
});

describe('AuthService.resetPassword', () => {
  it('유효한 토큰이면 비밀번호를 변경하고 토큰을 사용 처리한다', async () => {
    const rawToken = 'valid-raw-token';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const { prisma, users, tokens } = makeFakePrisma(
      [
        {
          id: 1,
          email: 'a@test.com',
          password: 'old-hash',
          nickname: '민수',
          passwordChangedAt: null,
        },
      ],
      [
        {
          id: 1,
          userId: 1,
          tokenHash,
          expiresAt: new Date(Date.now() + 60000),
          usedAt: null,
          createdAt: new Date(),
        },
      ],
    );
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    const result = await service.resetPassword(rawToken, 'newPassword123');

    expect(result).toEqual({});
    expect(users[0].password).not.toBe('old-hash');
    expect(users[0].passwordChangedAt).not.toBeNull();
    expect(tokens[0].usedAt).not.toBeNull();
  });

  it('존재하지 않는 토큰이면 PASSWORD_RESET_TOKEN_INVALID 를 던진다', async () => {
    const { prisma } = makeFakePrisma([]);
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await expect(
      service.resetPassword('nope', 'newPassword123'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
  });

  it('만료된 토큰이면 거부한다', async () => {
    const rawToken = 'expired-token';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const { prisma } = makeFakePrisma(
      [
        {
          id: 1,
          email: 'a@test.com',
          password: 'old-hash',
          nickname: '민수',
          passwordChangedAt: null,
        },
      ],
      [
        {
          id: 1,
          userId: 1,
          tokenHash,
          expiresAt: new Date(Date.now() - 1000),
          usedAt: null,
          createdAt: new Date(Date.now() - 60000),
        },
      ],
    );
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await expect(
      service.resetPassword(rawToken, 'newPassword123'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
  });

  it('이미 사용된 토큰이면 거부한다', async () => {
    const rawToken = 'used-token';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const { prisma } = makeFakePrisma(
      [
        {
          id: 1,
          email: 'a@test.com',
          password: 'old-hash',
          nickname: '민수',
          passwordChangedAt: null,
        },
      ],
      [
        {
          id: 1,
          userId: 1,
          tokenHash,
          expiresAt: new Date(Date.now() + 60000),
          usedAt: new Date(),
          createdAt: new Date(),
        },
      ],
    );
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await expect(
      service.resetPassword(rawToken, 'newPassword123'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
  });

  it('8자 미만 비밀번호는 거부한다', async () => {
    const { prisma } = makeFakePrisma([]);
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await expect(service.resetPassword('any-token', 'short')).rejects.toThrow(
      '비밀번호는 8~72자여야 합니다.',
    );
  });

  it('사전 조회 이후 트랜잭션 전에 다른 요청이 먼저 토큰을 사용 처리하면(경합) 거부한다', async () => {
    // 사전 조회(findUnique) 직후 스냅샷은 usedAt: null 이라 최초 가드는 통과하지만,
    // 트랜잭션의 조건부 updateMany 시점에는 실제 토큰이 이미 사용 처리되어 있어
    // count: 0 으로 거부되어야 한다(TOCTOU 경합 방지 검증).
    const rawToken = 'race-token';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const token: FakeResetToken = {
      id: 1,
      userId: 1,
      tokenHash,
      expiresAt: new Date(Date.now() + 60000),
      usedAt: null,
      createdAt: new Date(),
    };

    const prisma = {
      passwordResetToken: {
        findUnique: () => {
          const snapshot = { ...token };
          // 조회 직후, 다른 요청이 먼저 이 토큰을 사용 처리했다고 가정.
          token.usedAt = new Date();
          return Promise.resolve(snapshot);
        },
      },
      $transaction: (
        fn: (tx: {
          passwordResetToken: {
            updateMany: (args: {
              where: { id?: number; userId?: number; usedAt: null };
              data: { usedAt: Date };
            }) => Promise<{ count: number }>;
          };
          user: { update: (args: unknown) => Promise<unknown> };
        }) => unknown,
      ) =>
        Promise.resolve(
          fn({
            passwordResetToken: {
              updateMany: ({ where, data }) => {
                if (
                  (where.id === undefined || where.id === token.id) &&
                  (where.userId === undefined ||
                    where.userId === token.userId) &&
                  token.usedAt === where.usedAt
                ) {
                  token.usedAt = data.usedAt;
                  return Promise.resolve({ count: 1 });
                }
                return Promise.resolve({ count: 0 });
              },
            },
            user: { update: () => Promise.resolve(undefined) },
          }),
        ),
    };
    const { mailService } = makeFakeMail();
    const service = new AuthService(
      prisma as unknown as PrismaService,
      {} as never,
      mailService,
    );

    await expect(
      service.resetPassword(rawToken, 'newPassword123'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
  });

  it('재설정 성공 시 같은 사용자의 다른 미사용 토큰도 모두 무효화한다', async () => {
    const rawToken = 'primary-token';
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const otherTokenHash = createHash('sha256')
      .update('other-token')
      .digest('hex');
    const { prisma, tokens } = makeFakePrisma(
      [
        {
          id: 1,
          email: 'a@test.com',
          password: 'old-hash',
          nickname: '민수',
          passwordChangedAt: null,
        },
      ],
      [
        {
          id: 1,
          userId: 1,
          tokenHash,
          expiresAt: new Date(Date.now() + 60000),
          usedAt: null,
          createdAt: new Date(),
        },
        {
          id: 2,
          userId: 1,
          tokenHash: otherTokenHash,
          expiresAt: new Date(Date.now() + 60000),
          usedAt: null,
          createdAt: new Date(),
        },
      ],
    );
    const { mailService } = makeFakeMail();
    const service = new AuthService(prisma, {} as never, mailService);

    await service.resetPassword(rawToken, 'newPassword123');

    expect(tokens[0].usedAt).not.toBeNull();
    expect(tokens[1].usedAt).not.toBeNull();
  });
});

// withdraw 는 forgotPassword/resetPassword 와 다른 모델(participant/meeting/user.delete)을
// 다루므로, 위 makeFakePrisma 를 확장하는 대신 이 describe 전용 가짜 Prisma를 둔다
// (jwt-auth.guard.spec.ts 의 레이스 테스트에서 쓴 것과 같은, 리뷰에서 승인된 패턴).
interface FakeWithdrawUser {
  id: number;
  password: string;
}

interface FakeParticipant {
  id: number;
  userId: number | null;
  meetingId: number;
}

interface FakeMeeting {
  id: number;
  ownerId: number;
}

function makeWithdrawFakePrisma(
  users: FakeWithdrawUser[],
  participants: FakeParticipant[] = [],
  meetings: FakeMeeting[] = [],
) {
  const tx = {
    participant: {
      updateMany: ({
        where,
        data,
      }: {
        where: { userId: number };
        data: { userId: null };
      }) => {
        let count = 0;
        for (const p of participants) {
          if (p.userId === where.userId) {
            p.userId = data.userId;
            count += 1;
          }
        }
        return Promise.resolve({ count });
      },
    },
    meeting: {
      deleteMany: ({ where }: { where: { ownerId: number } }) => {
        const remaining = meetings.filter((m) => m.ownerId !== where.ownerId);
        const count = meetings.length - remaining.length;
        meetings.length = 0;
        meetings.push(...remaining);
        return Promise.resolve({ count });
      },
    },
    user: {
      delete: ({ where }: { where: { id: number } }) => {
        const idx = users.findIndex((u) => u.id === where.id);
        const [deleted] = users.splice(idx, 1);
        return Promise.resolve(deleted);
      },
    },
  };

  const prisma = {
    user: {
      findUnique: ({ where }: { where: { id: number } }) =>
        Promise.resolve(users.find((u) => u.id === where.id) ?? null),
    },
    $transaction: (fn: (t: typeof tx) => unknown) => Promise.resolve(fn(tx)),
  };

  return {
    prisma: prisma as unknown as PrismaService,
    users,
    participants,
    meetings,
  };
}

function makeFakeMailForWithdraw() {
  return {
    sendPasswordResetEmail: () => Promise.resolve(),
  } as unknown as MailService;
}

describe('AuthService.withdraw', () => {
  const PASSWORD = 'CorrectPassword123';
  const PASSWORD_HASH = hashSync(PASSWORD, 4); // 테스트용 낮은 cost

  it('비밀번호가 맞으면 소유 모임을 삭제하고, 다른 모임 참여자는 userId 를 null 로 분리한 뒤 사용자를 삭제한다', async () => {
    const { prisma, users, participants, meetings } = makeWithdrawFakePrisma(
      [{ id: 1, password: PASSWORD_HASH }],
      [
        { id: 10, userId: 1, meetingId: 100 }, // 남이 만든 모임에 남긴 내 참여 기록
        { id: 11, userId: 2, meetingId: 200 }, // 내가 소유한 모임의 다른 사람 참여 기록
      ],
      [{ id: 200, ownerId: 1 }], // 내가 소유한 모임
    );
    const service = new AuthService(
      prisma,
      {} as never,
      makeFakeMailForWithdraw(),
    );

    const result = await service.withdraw(1, PASSWORD);

    expect(result).toEqual({});
    expect(users).toHaveLength(0); // 사용자 삭제됨
    expect(meetings).toHaveLength(0); // 소유 모임 삭제됨
    expect(participants.find((p) => p.id === 10)!.userId).toBeNull(); // 유지 + 비회원화
  });

  it('비밀번호가 틀리면 INVALID_CREDENTIALS 를 던지고 아무것도 삭제하지 않는다', async () => {
    const { prisma, users, participants, meetings } = makeWithdrawFakePrisma(
      [{ id: 1, password: PASSWORD_HASH }],
      [{ id: 10, userId: 1, meetingId: 100 }],
      [{ id: 200, ownerId: 1 }],
    );
    const service = new AuthService(
      prisma,
      {} as never,
      makeFakeMailForWithdraw(),
    );

    await expect(service.withdraw(1, 'WrongPassword')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });

    expect(users).toHaveLength(1);
    expect(meetings).toHaveLength(1);
    expect(participants.find((p) => p.id === 10)!.userId).toBe(1);
  });

  it('password 가 문자열이 아니면 INVALID_CREDENTIALS 를 던진다', async () => {
    const { prisma } = makeWithdrawFakePrisma([
      { id: 1, password: PASSWORD_HASH },
    ]);
    const service = new AuthService(
      prisma,
      {} as never,
      makeFakeMailForWithdraw(),
    );

    await expect(service.withdraw(1, undefined)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });
});

// updateMe 전용 가짜 Prisma — user.update 하나만 필요. 없는 사용자는 P2025 로 흉내 낸다.
function makeUpdateMeFakePrisma(users: FakeUser[]) {
  const update = jest.fn(
    ({
      where,
      data,
    }: {
      where: { id: number };
      data: { nickname: string };
      select: Record<string, boolean>;
    }) => {
      const u = users.find((x) => x.id === where.id);
      if (!u) {
        return Promise.reject(
          Object.assign(new Error('not found'), { code: 'P2025' }),
        );
      }
      u.nickname = data.nickname;
      return Promise.resolve({
        id: u.id,
        email: u.email,
        nickname: u.nickname,
      });
    },
  );
  return { prisma: { user: { update } } as unknown as PrismaService, update };
}

describe('AuthService.updateMe — 닉네임 변경(#31)', () => {
  const user = (): FakeUser => ({
    id: 1,
    email: 'a@example.com',
    password: 'x',
    nickname: '옛닉',
    passwordChangedAt: null,
  });

  it('닉네임을 앞뒤 공백 없이 바꾸고 바뀐 사용자 정보를 돌려준다', async () => {
    const users = [user()];
    const { prisma } = makeUpdateMeFakePrisma(users);
    const service = new AuthService(prisma, {} as never, {} as MailService);

    await expect(service.updateMe(1, { nickname: '  새닉 ' })).resolves.toEqual(
      {
        id: 1,
        email: 'a@example.com',
        nickname: '새닉',
      },
    );
    expect(users[0].nickname).toBe('새닉');
  });

  it.each([[''], ['   '], ['가'.repeat(31)], [undefined], [123]])(
    '닉네임이 %p 이면 400 이고 바꾸지 않는다',
    async (nickname) => {
      const users = [user()];
      const { prisma, update } = makeUpdateMeFakePrisma(users);
      const service = new AuthService(prisma, {} as never, {} as MailService);

      await expect(service.updateMe(1, { nickname } as never)).rejects.toThrow(
        '닉네임은 1~30자여야 합니다.',
      );
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('가드 통과 후 사용자가 삭제됐으면 401(UNAUTHENTICATED)', async () => {
    const { prisma } = makeUpdateMeFakePrisma([]);
    const service = new AuthService(prisma, {} as never, {} as MailService);

    await expect(
      service.updateMe(1, { nickname: '새닉' }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('AuthService.signup — 닉네임 검증', () => {
  it('닉네임이 문자열이 아니면 DB 접근 없이 400(가입도 공용 parseNickname 을 쓴다)', async () => {
    const service = new AuthService(
      {} as unknown as PrismaService,
      {} as never,
      {} as MailService,
    );

    await expect(
      service.signup({
        email: 'a@b.co',
        password: '12345678',
        nickname: 123,
      } as never),
    ).rejects.toThrow('닉네임은 1~30자여야 합니다.');
  });
});

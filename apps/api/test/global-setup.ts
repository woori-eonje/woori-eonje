import './setup-env';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

// 빈 DB(없으면 생성)에 마이그레이션을 처음부터 적용한다 — 마이그레이션 자체의 검증도 겸한다.
export default function globalSetup(): void {
  execSync('pnpm exec prisma migrate deploy', {
    cwd: join(__dirname, '..'),
    stdio: 'inherit',
  });
}

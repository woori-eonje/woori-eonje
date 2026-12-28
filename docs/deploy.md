# 배포 가이드

## 구성

```
브라우저 ─→ 웹  (apps/web)   Vercel               https://woori-eonje.app
        └→ API (apps/api)   Oracle Cloud VM      https://api.woori-eonje.app
                             └ Nginx(HTTPS) → NestJS(PM2) → PostgreSQL(같은 VM, 외부 접속 차단)
```

- API를 항상 켜져 있는 서버에 두는 이유: 응답 마감과 모임 종료를 5분마다 처리하는 스케줄러(`@nestjs/schedule`)가 API 프로세스 안에서 돈다. 요청이 있을 때만 켜지는 서버리스나 잠드는 무료 호스트에서는 제때 돌지 않는다.
- VM 한 대에 API와 DB가 함께 있어, VM이 멈추면 API 전체가 멈춘다.

## 환경변수

### API (`apps/api/.env`)

| 키 | 운영 값 | 비고 |
|---|---|---|
| `DATABASE_URL` | `postgresql://USER:PASS@localhost:5432/DB_NAME?schema=public` | 같은 서버라 SSL 설정이 필요 없다 |
| `JWT_SECRET` | 임의의 긴 문자열 | **없으면 부팅 실패.** 바꾸면 기존 로그인이 모두 풀린다 |
| `WEB_BASE_URL` | `https://woori-eonje.app` | 초대 링크와 비밀번호 재설정 링크에 쓴다 |
| `CORS_ORIGIN` | `https://woori-eonje.app` | 쉼표로 여러 개. 와일드카드는 안 된다 |
| `PORT` | `3001` | 없으면 3001 |
| `RESEND_API_KEY` | Resend에서 발급 | **없으면 부팅 실패** |
| `MAIL_FROM` | `noreply@woori-eonje.app` | Resend에서 인증한 도메인이어야 발송된다. 없으면 이 값을 쓴다 |

### 웹 (Vercel)

| 키 | 운영 값 | 비고 |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.woori-eonje.app` | 빌드할 때 들어가므로 바꾸면 다시 배포한다 |
| `NEXT_PUBLIC_KAKAO_JS_KEY` | 카카오 JavaScript 키 | 없으면 카카오톡 공유 버튼 없이 기기 공유와 문구 복사만 쓴다 |

## 배포 순서

기능 브랜치는 `develop-fetch`에 모으고, 배포할 때 `develop-fetch`를 `main`에 병합한다.

### 1. 웹

`main`에 병합하면 Vercel이 자동으로 배포한다. 프로젝트 설정은 다음과 같다.

- **Root Directory:** `apps/web`
- **Build Command:** `pnpm --filter @whenwe/types build && pnpm run build` (공유 타입을 먼저 빌드해야 한다)

### 2. API

자동 배포가 없다. 서버에 접속해 저장소 폴더에서 실행한다.

```bash
git pull --ff-only origin main \
  && pnpm install --frozen-lockfile \
  && pnpm --filter @whenwe/types build \
  && pnpm --filter api exec prisma generate \
  && pnpm --filter api build \
  && pnpm --filter api db:deploy \
  && pm2 restart whenwe-api
```

한 단계가 실패하면 다음으로 넘어가지 않게 `&&`로 이었다. 중간에 멈추면 **재시작하지 말고** 원인부터 고친다. 빌드는 기존 `dist`를 지우고 시작하므로, 실패한 상태로 재시작하면 돌고 있던 API까지 내려간다.

### 웹과 API의 순서

한 번에 `main`에 병합하면 웹이 먼저 나가고 API가 나중에 나간다. API가 먼저여야 하는 변경은 API 변경만 먼저 `main`에 병합해 배포한 뒤, 웹 변경을 병합한다. 순서가 중요한지는 PR 설명에서 확인한다.

### 3. 확인

```bash
curl -i https://api.woori-eonje.app/api/invites/no-such-token
```

`404`와 `{"success":false,...}` JSON이 오면 API와 DB가 정상이다. 이어서 화면에서 로그인, 모임 만들기, 비회원 참여, 확정을 확인한다.

## 운영

- **로그와 상태:** `pm2 status`, `pm2 logs whenwe-api --lines 50 --nostream`
- **`.env`를 바꿨을 때:** `pm2 restart whenwe-api` (시작할 때 `.env`를 다시 읽는다)
- **DB 백업:** 관리형 DB의 자동 백업이 없어, 서버 cron으로 매일 새벽 덤프를 만들고 최근 7개를 보관한다. 같은 디스크에 저장하므로 VM이 사라지면 백업도 사라진다.

## 흔한 문제

| 증상 | 원인과 해결 |
|---|---|
| 설치 중 `prisma generate`가 "Failed to load config file"로 실패 | `apps/api/.env`가 없다. 설치보다 먼저 만든다 |
| 앱이 `@whenwe/types`의 새 타입을 못 찾음 | 공유 타입을 먼저 빌드한다 |
| 브라우저에서 CORS 오류 | `CORS_ORIGIN`이 웹 주소와 프로토콜까지 정확히 같은지 확인한다 |
| `502 Bad Gateway` | Nginx는 켜져 있는데 API가 죽은 상태다. PM2 로그를 확인한다 |
| 운영 DB에 스키마 변경이 반영되지 않음 | `db:deploy`(`prisma migrate deploy`)를 실행한다. 운영에서 `migrate dev`와 `prisma/seed.ts`는 실행하지 않는다 |

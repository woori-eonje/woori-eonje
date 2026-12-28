# 우리 언제?

모임 기간과 예상 소요 시간만 정하면, 참여자들의 가능한 시간을 모아 가장 많이 겹치는 시간을 추천하는 일정 조율 서비스다.

**서비스:** https://woori-eonje.app

날짜 후보를 하나씩 만들어 투표하는 대신, 모임장이 정한 기간과 시간대를 1시간 단위로 나눠 응답을 받고 겹치는 구간을 계산한다. 참여자는 가입하지 않아도 된다.

| 초대 링크로 참여 | 가능한 시간 선택 | 추천 시간 확인 | 확정 일정 공유 |
|---|---|---|---|
| <img src="docs/images/invite.png" width="200" alt="모임 정보와 참여 방법을 고르는 초대 화면"> | <img src="docs/images/time-select.png" width="200" alt="시간마다 가능, 애매, 불가를 고르는 화면"> | <img src="docs/images/recommendations.png" width="200" alt="1순위부터 5순위까지 추천 시간을 보여주는 화면"> | <img src="docs/images/confirmed.png" width="200" alt="확정된 시간과 캘린더 다운로드 버튼이 있는 화면"> |

## 핵심 기능

1. **모임 만들기:** 모임장이 조율 기간(최대 30일), 시간대, 예상 소요 시간, 응답 마감을 정하고 초대 링크를 공유한다.
2. **응답하기:** 참여자는 로그인하거나, 비회원으로 닉네임과 PIN 4자리를 정해 참여한다. 시간마다 가능, 애매, 불가를 고르며 요일별 패턴으로 한 번에 채울 수도 있다.
3. **추천 받기:** 소요 시간만큼 이어지는 구간을 비교해 상위 5개를 보여준다. 꼭 와야 하는 사람을 지정하면 그 사람이 가능한 시간이 먼저 나온다.
4. **확정하기:** 모임장이 추천 시간 중 하나를 확정한다. 참여자는 같은 초대 링크에서 결과를 보고 캘린더 파일(`.ics`)을 받는다.

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 웹 | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| API | NestJS 11, Prisma 7, PostgreSQL, JWT |
| 공통 | pnpm workspace, OpenAPI 계약, 공유 타입 패키지 |
| 테스트·CI | Jest, Supertest, Node.js 테스트 러너, GitHub Actions |
| 배포 | 웹은 Vercel, API와 DB는 Oracle Cloud 서버(Nginx, PM2) |

## 구조

```
apps/
├─ web/        Next.js 화면
└─ api/        NestJS API, 추천 계산, 상태 전환 스케줄러, Prisma 스키마
packages/
└─ types/      웹과 API가 함께 쓰는 요청·응답 타입과 에러 코드
openapi/       API 계약
docs/          도메인 규칙, 의사결정 기록(ADR), 개발 가이드
```

- API를 웹과 나눈 이유: 응답 마감과 모임 종료를 5분마다 확인하는 스케줄러가 있어, 항상 켜져 있는 서버가 필요하다.
- 한 저장소에 둔 이유: 요청·응답 타입을 공유해, 한쪽만 바뀌면 컴파일 단계에서 드러나게 한다.

## 기술 고민과 해결

### 두 기기에서 동시에 저장하면 먼저 저장한 응답이 사라지는 문제
같은 참여자가 휴대폰과 PC에서 각각 저장하면, 나중 요청이 먼저 저장한 내용을 모른 채 덮어썼다. 참여자마다 응답 버전을 두고 조회했을 때의 버전과 같을 때만 저장하게 했다. 다르면 409로 알려 최신 응답을 다시 보게 한다. 모임 수정에도 같은 방식을 쓴다. → [ADR 0005](docs/decisions/0005-optimistic-locking.md)

### 확정 요청이 겹쳐도 한 번만 확정되게 하기
상태를 먼저 조회하고 나중에 바꾸면 그 사이에 다른 요청이 끼어들 수 있다. "아직 확정 전일 때만 확정으로 바꾼다"를 조건부 UPDATE 한 문장으로 처리했다. 확정 요청 5개를 동시에 보내 하나만 성공하는지 [e2e 테스트](apps/api/test/meeting-flow.e2e-spec.ts)로 확인한다. 스케줄러의 상태 전환도 같은 방식이다.

### 가입하지 않은 참여자가 다른 기기에서 응답을 고치는 방법
비회원의 수정 권한은 브라우저에 저장한 토큰뿐이라, 기기를 바꾸면 자기 응답을 고칠 수 없었다. 닉네임과 PIN 4자리로 토큰을 다시 받게 했다. PIN은 해시로만 저장하고, 5번 틀리면 10분간 잠근다. IP별 요청 횟수도 제한한다. → [ADR 0001](docs/decisions/0001-guest-participant-pin-reauth.md), [ADR 0003](docs/decisions/0003-pin-lock-retry-at.md)

### 응답 마감 후에도 비회원이 결과를 볼 수 있게 하기
초대 링크가 응답 마감과 함께 만료돼, 비회원은 확정된 일정을 볼 방법이 없었다. 마감은 참여와 응답에만 적용하고 결과 조회는 계속 열어 두었다. 링크가 퍼졌을 때는 모임장이 새 링크를 발급해 이전 링크를 끊는다. → [ADR 0004](docs/decisions/0004-invite-link-result-view.md)

### 같은 응답이면 항상 같은 추천이 나오게 하기
가능 인원이 같은 구간이 여러 개일 때 순서가 흔들리지 않도록 8단계 정렬 기준을 정했다. 계산은 DB나 프레임워크에 의존하지 않는 [순수 함수](apps/api/src/recommendations/recommendation.engine.ts)로 분리해 단위 테스트한다. 정렬 기준은 [도메인 문서](docs/domain.md)에 있다.

## 로컬에서 실행하기

**필요한 것:** Node.js 24, pnpm 10, PostgreSQL 16 이상(또는 Docker)

### 1. 저장소 받기

```bash
git clone https://github.com/woori-eonje/woori-eonje.git
cd woori-eonje
```

### 2. DB 준비

Docker를 쓰면 아래 명령으로 `.env.example`의 기본 주소와 같은 DB가 만들어진다.

```bash
docker run -d --name whenwe-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=whenwe -p 5432:5432 postgres:16-alpine
```

이미 쓰는 PostgreSQL이 있거나 5432 포트가 사용 중이면, 다음 단계에서 `DATABASE_URL`을 맞게 바꾼다.

### 3. 환경변수 설정

의존성을 설치할 때 `DATABASE_URL`을 읽으므로 **설치보다 먼저** 해야 한다.

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

`apps/api/.env`에서 비어 있는 두 값을 채운다. 둘 중 하나라도 비어 있으면 API가 켜지지 않는다.

| 키 | 값 |
|---|---|
| `JWT_SECRET` | 임의의 긴 문자열. `openssl rand -hex 32`로 만들 수 있다 |
| `RESEND_API_KEY` | 로컬에서는 `local`처럼 아무 값이나 넣는다. 비밀번호 재설정 메일만 발송되지 않는다 |

### 4. 설치와 DB 마이그레이션

```bash
pnpm install
pnpm --filter @whenwe/types build
pnpm --filter api db:deploy
```

### 5. 실행

터미널 두 개에서 각각 실행한다.

```bash
pnpm api:dev
```

```bash
pnpm web:dev
```

http://localhost:3000 에서 가입하고 모임을 만들어 볼 수 있다. API 주소는 http://localhost:3001 이다.

### 테스트

```bash
pnpm --filter api test
(cd apps/web && node --test tests/*.mjs)
```

e2e 테스트는 실제 PostgreSQL에 데이터를 쓰므로 이름에 `e2e`가 들어간 전용 DB를 쓴다. DB가 없으면 만들어진다. 2단계에서 다른 PostgreSQL을 썼다면 주소를 맞게 바꾼다.

```bash
E2E_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/whenwe_e2e" pnpm --filter api test:e2e
```

## 문서

- [도메인 규칙과 데이터 모델](docs/domain.md)
- [API 계약(OpenAPI)](openapi/openapi.yaml)
- [의사결정 기록(ADR)](docs/decisions)
- [개발 가이드](docs/development.md)
- [웹 실행과 테스트, 카카오톡 공유 설정](apps/web/README.md)
- [배포 가이드](docs/deploy.md)
- [남은 일과 미룬 이유](docs/backend-roadmap-v2.md)

## 만든 사람

| 담당 | GitHub |
|---|---|
| 백엔드: API, DB, 서버 운영 | [sungsmith](https://github.com/sungsmith) |
| 프론트엔드: 모임 생성과 시간 선택 화면, 추천 결과 표시, 일정 공유 | [kimsomi0126](https://github.com/kimsomi0126) |

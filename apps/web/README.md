# 우리 언제? 웹

Next.js 16 App Router와 React 19로 만든 웹 앱이다. 모임장은 모임을 만들고 추천 시간 중 하나를 확정한다. 참여자는 초대 링크에서 가능한 시간을 입력하고, 모임 종료 후에도 같은 링크로 확정 일정과 캘린더 파일을 확인할 수 있다.

## 로컬 실행

Node.js 24와 pnpm 10을 사용한다. 아래 명령은 저장소 루트에서 실행한다.

1. 처음 설치할 때는 [루트 README의 로컬 실행 순서](../../README.md#로컬에서-실행하기)에 따라 DB와 환경변수를 준비한다. 설치 중 Prisma가 `DATABASE_URL`을 읽으므로 `pnpm install` 전에 API 환경변수도 설정한다.
2. 의존성 설치, 공유 타입 빌드, DB 마이그레이션을 마치면 터미널 두 개에서 각각 `pnpm api:dev`와 `pnpm web:dev`를 실행한다.
3. [로컬 웹](http://localhost:3000)을 연다. 공유 타입을 바꿨다면 `pnpm --filter @whenwe/types build`로 다시 빌드한다.

웹 환경변수는 [예시 파일](.env.example)을 참고해 `apps/web/.env.local`에 둔다. 브라우저에 공개되는 값이므로 비밀 키를 넣지 않는다.

| 변수 | 용도 |
|---|---|
| `NEXT_PUBLIC_API_URL` | API 기본 주소. 기본값은 `http://localhost:3001`이다. 요청 경로에 이미 `/api`가 포함된다. |
| `NEXT_PUBLIC_KAKAO_JS_KEY` | 카카오톡 공유용 JavaScript 키. 선택 사항이다. |
| `NEXT_PUBLIC_ORGANIZER_PARTICIPATION` | 모임장 참여 옵션. 기본값은 `false`다. |

## 모임장 참여 (#93)

`POST /api/meetings`에서 `joinAsParticipant`를 지원하고, 생성 시 등록된 회원이 곧바로 본인 응답을 조회할 수 있는 환경에서만 빌드 전에 `NEXT_PUBLIC_ORGANIZER_PARTICIPATION=true`로 설정한다. 비활성 상태에서는 새 필드를 전송하지 않는다.

활성화하면 ‘나도 참여해요’가 기본으로 선택된다. 생성 완료 화면과 대시보드는 생성·상세 응답의 `myParticipation`으로 입력 버튼을 표시한다. 값이 `null`이면 버튼을 숨기고, `hasResponded`가 참이면 ‘내 응답 수정’을 보여준다. 로그인한 회원이 초대 링크로 돌아오면 `GET /api/meetings/{meetingId}/availability/me`로 기존 참여 정보를 확인한다. 조회만으로 참여자를 추가하지 않는다. 기존 회원의 참여 정보를 확인한 뒤 시간 선택으로 이동할 때 이 기기에 저장한다.

## 카카오톡 공유

카카오디벨로퍼스 앱의 JavaScript SDK 도메인에 프론트 주소를, 웹 도메인에 초대 링크 주소를 등록한다.
빌드 전에 공개 JavaScript 키를 `NEXT_PUBLIC_KAKAO_JS_KEY`에 설정한다. 어드민 키와 REST API 키는 사용하지 않는다.
키가 없어도 문구 복사와 지원 기기의 기본 공유는 사용할 수 있다.

모임장이 확정을 완료하면 공유할 내용을 한 번 보여준다. 받는 사람은 사용자가 직접 고른다.
응답 마감 전에는 등록한 참여자 중 미응답자가 있을 때만 알림 문구를 제공한다.
지난 모임에서는 확정 일정 공유 버튼을 숨기고 일정 복사와 캘린더 파일 다운로드를 제공한다.

[공유 문서](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link)와
[SDK 버전 및 무결성 값](https://developers.kakao.com/docs/ko/javascript/download)을 함께 확인한다.

## 변경 후 확인

```bash
pnpm --filter web lint
pnpm --filter web exec tsc --noEmit
(cd apps/web && node --test tests/*.mjs)
pnpm --filter web build
```

[가상 캘린더 실험](tests/calendar-lab/README.md)은 웹 앱과 별도로 실행한다.

화면을 수정하기 전에 [프론트엔드 가이드](../../docs/frontend.md)와 [작업 규칙](AGENTS.md)을 확인한다.

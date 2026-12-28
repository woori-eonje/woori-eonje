---
name: api-wirer
description: 우리 언제? 웹 화면을 기존 fetch 클라이언트와 공유 타입으로 NestJS API에 연결한다. 인증, 로딩, 오류 처리와 응답 저장을 점검할 때 사용한다.
---

## 계약과 호출 위치

1. [OpenAPI](../../openapi/openapi.yaml)에서 경로, 인증, 요청과 응답, 오류 코드를 확인한다. DTO는 [공유 타입](../../packages/types/src/index.ts)의 `@whenwe/types`를 재사용한다.
2. [웹 lib](../../apps/web/lib)에서 기능에 맞는 함수를 찾는다. 모임장은 `meetings.ts`, 공개 초대는 `invite.ts`, 참여 등록과 복구는 `participant.ts`, 시간 응답은 `availability.ts`를 먼저 확인한다. 새 요청도 해당 모듈에 추가한다.
3. 공개 초대 조회는 서버 컴포넌트에서 `fetchInvite(token)`을 호출한다. 브라우저 저장소가 필요한 회원 요청은 클라이언트 컴포넌트에서 처리한다. 화면에 표시할 날짜와 문구는 `toInviteVM`처럼 DTO를 받은 뒤 변환한다.

## 요청과 인증

- JSON 요청은 [api.ts](../../apps/web/lib/api.ts)의 `apiGet`, `apiPost` 또는 회원용 `authGet`, `authPost`, `authPatch`, `authDelete`를 쓴다. 경로는 `/api`로 시작한다. 클라이언트가 기본 주소를 붙이고 성공 시 `data`를 반환하며 실패 시 `ApiError`를 던진다.
- 회원 요청에는 인증 함수가 Bearer 토큰을 붙인다. 브라우저의 로그인 토큰은 `getToken`, `saveToken`, `clearToken`으로 관리한다.
- 참여 정보는 `saveParticipant`, `loadParticipant`, `restoreStoredParticipant`를 사용한다. 회원은 `editToken`이 `null`이다. 비회원은 발급받은 `participantEditToken`을 `editToken`으로 보관하고 본인 응답 조회·저장 시 `X-Participant-Edit-Token` 헤더로 보낸다. 저장 키와 이전 데이터 처리는 `participantStorage.ts`에 맡긴다.
- 응답 저장 시 `fetchMyPicks`로 읽은 버전을 `submitAvailability`의 `expectedVersion`으로 전달한다. 버전 충돌 시 다른 기기의 응답을 덮어쓰지 않는다.
- 캘린더 파일은 `text/calendar` 응답이다. 모임장용 `/api/meetings/{id}/calendar.ics`에는 Bearer 토큰을 붙이고, 초대용 `/api/invites/{token}/calendar.ics`는 공개 요청으로 받는다. 응답을 확인한 뒤 Blob으로 다운로드한다. 확정 시각이 있는 `CONFIRMED`와 `CLOSED` 모두 지원한다.

## 화면과 검증

기존 컴포넌트의 React 상태와 이벤트 처리 방식을 따른다. 로딩, 빈 결과, 실패를 구분하고 저장 중 중복 제출을 막는다. 오류 문구는 `errors.ts`의 `getApiErrorMessage`를 활용한다. 계정 전환 전 요청의 결과가 새 화면에 반영되지 않도록 확인한다.

[웹 README의 검증 명령](../../apps/web/README.md#변경-후-확인)을 실행하고 변경한 화면의 성공·실패 경로를 확인한다.

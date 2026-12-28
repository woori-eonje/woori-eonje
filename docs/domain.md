# 도메인 규칙 · 데이터 모델 · API 규약

도메인 전체의 단일 출처는 **`plan/whenwe_plan_v0.3.pdf`**. 아래는 구현 시 자주 틀리는 핵심 규칙의 요약이며, 충돌 시 기획서가 우선한다.

## 핵심 도메인 로직 (구현 시 정확히 따를 것)

### 추천 계산
- 시간 슬롯 단위는 **1시간**, 조율 기간 **최대 30일**.
- 응답 점수: **가능=2, 애매=1, 불가=0** (`AVAILABILITY_SCORE` in `@whenwe/types`).
- 예상 소요 시간이 N시간이면 **연속된 N개 슬롯**을 묶어 후보 구간 생성.
- **추천 우선순위(8단계 안정 정렬)**: ①필수참석자 전원 가능 → ②연속 구간 내 최소 가능 인원 多 → ③평균 점수 高 → ④불가 인원 少 → ⑤애매 인원 少 → ⑥미응답자 少 → ⑦빠른 날짜 → ⑧생성 순서(id/start_at 오름차순). 8단계까지 동일하면 항상 같은 결과를 반환(결정론적).
  - **구간 상태 집계**: 한 참여자의 구간 상태는 N개 슬롯 중 **하나라도 미응답이면 '미응답'**, 아니면 **min(가장 나쁜 상태)** — 전부 가능=가능, 하나라도 불가=불가, 그 외(가능+애매 등)=애매.
  - **③의 `score`**: 실제 저장·반환 값은 "평균"이 아니라 **구간 내 (참여자×슬롯) 점수 '합'**이다. 한 모임의 모든 후보는 동일 N·동일 참여자 집합이라 합 정렬 = 평균 정렬(단조 동치)이므로 ③ 순위는 같고, 정수로 다루기도 자연스러워 합으로 저장한다.
- **필수 참석자**: 모임 생성이 아니라 *응답 수집 후 추천 결과 화면*에서 모임장이 지정. 불가능 시간은 "제외"가 아니라 **"낮은 순위 처리"**(결과가 완전히 비는 상황 방지).
- **계산 시점**: 응답 제출 시 재계산 → `recommendation_results` 갱신. 조회 API는 계산하지 않고 저장된 결과만 반환.

### 비회원 참여 & 토큰 (두 토큰을 혼동하지 말 것)
- `invite_token`은 모임의 초대 링크에 포함된다. **응답 마감은 결과 조회 기한과 별개다.** 모임장이 재발급(`POST /api/meetings/{id}/invite-token`)하면 기존 토큰은 즉시 무효 — 상태 무관, 만료 시각 유지. 참여자·응답·`participant_edit_token` 은 유지(다른 기기는 새 링크에서 닉네임+PIN 또는 로그인으로 찾음, 이미 등록된 원치 않는 참여자는 참여자 삭제로 정리), `meetings.version` 은 안 올림(#63).
  - 참여 등록·응답 제출 및 수정은 `COLLECTING` 상태에서 마감 시각 전까지만 가능하다. 마감 직후 최대 5분간 상태 전환이 늦어질 수 있어 프론트는 `responseDeadline`도 확인한다. 먼저 일정이 확정되면 그 즉시 수집이 끝난다.
  - PIN 재접속 API는 초대의 참여 만료 시각(`inviteTokenExpiresAt`)을 확인한다. 조기 확정 시 화면에서는 재접속을 제공하지 않지만, API에서는 원래 마감 전까지 PIN으로 수정 토큰을 다시 받을 수 있다. 이때도 확정된 모임의 응답 변경은 불가능하다.
  - 유효한 링크를 가진 사람은 로그인 없이 마감 후에도 기간 제한 없이 `GET /api/invites/{token}`으로 모임 정보, 모임장 닉네임, 참여·응답 인원, 확정 일정을 볼 수 있다. 다른 참여자의 이름, 개별 응답, 추천 순위는 공개하지 않는다.
  - 응답 제출은 참여자별 버전(`participants.availability_version`)으로 낙관적 락을 건다. 조회한 버전(`expectedVersion`)과 다르면 409 `AVAILABILITY_CONFLICT` — 다른 기기에서 먼저 저장한 응답을 덮어쓰지 않는다. 제출한 slotId 가 이 모임에 없으면(후보 변경) 409 `SLOTS_CHANGED`. `expectedVersion` 은 필수(없으면 400 — FE 연동 후 2026-12-22 전환, #68).
  - 확정된 모임의 일정은 `GET /api/invites/{token}/calendar.ics`로 받을 수 있다. 미확정이면 409 `MEETING_NOT_CONFIRMED`를 반환한다. [ADR 0004](decisions/0004-invite-link-result-view.md) 참고.
- `participant_edit_token`은 비회원 본인의 응답을 수정하기 위한 별도 토큰이다. 기기에서 참여 정보를 지워도 제출된 응답과 초대 링크는 유지된다.
- 참여자는 닉네임만으로 식별하거나 응답을 덮어쓰지 않는다. 비회원은 참여자 ID와 수정 토큰을 사용한다.
- **참여 PIN 재접속(ADR `0001`)**: 신규 비회원 등록부터는 모임 내 정규화 닉네임이 유일해야 하며(`participants.normalized_guest_name` unique), 닉네임+PIN(`POST /api/invites/{inviteToken}/participants/session`)으로 기존 edit_token 을 재발급받을 수 있다. 레거시 비회원(PIN 미설정)은 계속 edit_token 방식만 사용한다. PIN 잠금(429 `PARTICIPANT_PIN_LOCKED`)과 IP 제한(429 `PARTICIPANT_LOGIN_RATE_LIMITED`)은 코드를 나누고 `error.retryAt`(해제 시각)만 알려 준다 — 남은 시도 횟수는 비노출(ADR `0003`, #28).
- **모임장 자동 참여(#93)**: 모임 생성 요청의 `joinAsParticipant: true`면 모임장을 계정 닉네임(1~30자) 그대로 회원 참여자로 함께 등록한다(생략·`false`면 등록 안 함. 화면 기본값 "켜짐"은 프론트가 `true`를 보내는 방식). 응답 전에는 다른 참여자와 똑같이 미응답 인원에 포함한다. 모임장의 등록·응답 여부는 생성 응답과 `GET /api/meetings/{id}`의 `myParticipation`으로 확인하며(미등록이면 `null`), 조회만으로 등록되지 않는다. 초대 링크로 다시 등록해도 기존 참여자를 돌려주고, 이름 길이(2~12자)는 새로 등록할 때만 검사한다. 모임장 본인의 응답도 응답 1건이라, 제출하면 기간·시간대·소요 시간은 수정할 수 없다.
- 참여한 회원은 초대 링크 없이 `GET /api/meetings/{id}/participant-view`(JWT)로 모임 공개 정보(초대 링크 조회와 같은 형식)를, `.../availability/me`(Bearer)로 본인 응답을 본다. 참여자가 아니면(삭제된 참여자 포함) 존재를 숨기고 404 `MEETING_NOT_FOUND`(#71).

### 모임 상태머신
`DRAFT → COLLECTING → READY_TO_CONFIRM → CONFIRMED → CLOSED` (`MeetingStatus` in `@whenwe/types`)
- 상태별로 가능한 액션을 **서버에서 강제 제한**한다 (예: READY_TO_CONFIRM 이후 참여자 응답 수정 불가).
- `response_deadline` 범위: **현재 < 마감 < 첫 후보 시작**(첫 후보 = (`dates` 중 가장 이른 날짜, 없으면 시작일)의 가능 시작 시각, KST). 생성·수정 모두 서버에서 검증(#49).
- 모임 수정: 기간·시간대·소요 시간은 응답자 0명일 때만(슬롯 재생성). 제목·설명·응답 마감은 응답이 있어도 COLLECTING·마감 전이면 `PATCH /api/meetings/{id}/info`로 수정 가능, 재오픈 불가(ADR `0002`, #30).
- 모임 수정 동시성: 전체 `PATCH /api/meetings/{id}`·부분 `.../info` 모두 모임 버전(`meetings.version`)으로 낙관적 락을 건다. 수정 성공마다 +1(참여자 증가는 무관). 상태(COLLECTING)·마감 전·버전을 한 번의 조건부 UPDATE 로 확인하고, 버전만 다르면 409 `MEETING_EDIT_CONFLICT`, 그 외 0건은 `MEETING_NOT_EDITABLE`. 전체 수정도 마감 후(스케줄러 전환 전 포함)에는 불가(재오픈 방지). `expectedVersion` 필수(없으면 400). ADR `0005`(#69).
- `response_deadline` 경과 시 **스케줄러가 COLLECTING → READY_TO_CONFIRM 자동 전환**. **자동 확정은 하지 않음**(모임장이 수동 확정).
- `confirmed_end_at` 경과 시 **스케줄러가 CONFIRMED → CLOSED 자동 전환**(5분 주기, "지난 모임"). 종료 후에도 결과 조회·캘린더(.ics)는 계속 제공한다(ADR `0004`, #92). 확정되지 않은 모임은 자동 종료하지 않는다.
- 시작 시각이 이미 지난 추천은 확정 불가 → 409 `RECOMMENDATION_ALREADY_STARTED`(#50).
- 응답이 0건이면 추천은 빈 배열, 확정은 409 `NO_RESPONSES`(#29, Discussion #35).
- 중복 확정 방지: 상태 조건부 UPDATE — `UPDATE meetings SET status='CONFIRMED' WHERE id=? AND status IN ('COLLECTING','READY_TO_CONFIRM')`.

### 동시성
- `participant_availability` 는 `(participant_id, slot_id)` **unique**. 같은 슬롯 재제출은 insert가 아니라 **update**.
- 응답 저장과 추천 재계산은 한 트랜잭션으로 처리하거나, 재계산 실패 시 상태를 PENDING으로 남긴다.

## 데이터 모델 (7개 테이블)

`users` · `meetings` · `participants` · `availability_slots` · `participant_availability` · `recommendation_results` · `meeting_state_logs`

스키마 컬럼 정의는 기획서 23장 참조. 주요 인덱스 후보: `meetings.invite_token`, `meetings(status, response_deadline)`, `participants.meeting_id`, `participant_availability(participant_id, slot_id)`, `recommendation_results(meeting_id, rank)`.

## API 규약

- **공통 응답**: `{ "success": true, "data": {...}, "error": null }`
- **공통 에러**: `{ "success": false, "data": null, "error": { "code": "...", "message": "..." } }`
- 응답/에러 타입과 에러코드는 `@whenwe/types`의 `ApiResponse`, `ErrorCode`를 사용. 새 에러는 같은 컨벤션으로 거기 추가.
- API DTO/스키마는 `packages/types`에 정의하고 FE·BE가 공유한다. **API 변경 시 타입과 양쪽 사용처를 같은 PR에서 함께 수정.**
- 엔드포인트 초안 및 인증 필요 여부는 기획서 24장 참조(`/api/auth/*`, `/api/meetings`, `/api/invites/{inviteToken}/*`, `/api/meetings/{id}/availability|recommendations|confirm|calendar.ics`).

## MVP 범위 경계

- **포함**: 인증, 모임 생성, 비회원 참여, 가능시간 제출, 추천 계산, 일정 확정, `.ics` 내보내기, 상태 전환 스케줄러.
  - 계정 정보 변경은 **닉네임만**(`PATCH /api/auth/me`). 비밀번호 변경은 재설정 메일 흐름으로 대체(Discussion #37, #31). 계정 닉네임을 바꿔도 이미 참여한 모임의 참여자 이름(`participants.guest_name`)은 그대로다.
- **제외(2차)**: 정기 모임, 장소 투표, 정산/채팅/댓글, 카카오 알림톡, PWA 푸시, Google Calendar OAuth, 지도 API, 복잡한 반복 일정. — 이 기능들을 MVP에 끌어들이지 않는다.

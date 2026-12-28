# api

우리 언제?의 NestJS API 서버다. 서비스 소개와 로컬 실행 방법은 [루트 README](../../README.md)에 있다.

| 폴더 | 역할 |
|---|---|
| `src/auth` | 가입, 로그인, 계정, 비밀번호 재설정 |
| `src/meetings` | 모임 생성·수정·확정, 참여자 관리, 캘린더 파일 |
| `src/invites` | 초대 링크 조회, 참여 등록, PIN 재접속 |
| `src/availability` | 시간 슬롯 조회, 응답 저장 |
| `src/recommendations` | 추천 계산과 조회 |
| `src/scheduler` | 응답 마감·모임 종료에 따른 상태 전환 |
| `src/mail` | 비밀번호 재설정 메일 |
| `prisma` | 스키마와 마이그레이션 |
| `test` | e2e 테스트 |

- 기능을 바꾸기 전에 [도메인 규칙](../../docs/domain.md)과 [API 계약](../../openapi/openapi.yaml)을 먼저 확인한다.
- 명령어와 Prisma 7 주의사항은 [개발 가이드](../../docs/development.md)에 있다.

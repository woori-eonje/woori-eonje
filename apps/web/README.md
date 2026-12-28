# web

우리 언제?의 Next.js 웹 앱이다. 서비스 소개와 로컬 실행 방법은 [루트 README](../../README.md)에 있다.

- 화면을 만들거나 고치기 전에 [프론트엔드 가이드](../../docs/frontend.md)와 [작업 규칙](AGENTS.md)을 확인한다.
- 환경변수는 [`.env.example`](.env.example)에 있다.

## 카카오톡 공유

카카오디벨로퍼스 앱의 JavaScript SDK 도메인에 프론트 주소를, 웹 도메인에 초대 링크 주소를 등록한다.
빌드 전에 공개 JavaScript 키를 NEXT_PUBLIC_KAKAO_JS_KEY에 설정한다. 어드민 키와 REST API 키는 사용하지 않는다.
키가 없어도 문구 복사와 지원 기기의 기본 공유는 사용할 수 있다.

모임장이 확정을 완료하면 공유할 내용을 한 번 보여준다. 받는 사람은 사용자가 직접 고른다.
응답 수집 중에는 등록한 참여자 중 미응답자가 있을 때만 알림 문구를 제공한다.
[공유 문서](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link)와
[SDK 버전 및 무결성 값](https://developers.kakao.com/docs/ko/javascript/download)을 함께 확인한다.

// e2e 는 DB 에 실제로 쓴다. 개발·운영 DB(DATABASE_URL)를 실수로 쓰지 않도록
// 전용 변수 E2E_DATABASE_URL 이 있고 DB 이름에 e2e 가 들어갈 때만 실행하고, 앱에는 그 값을 넘긴다.
const url = process.env.E2E_DATABASE_URL;
if (!url || !new URL(url).pathname.includes('e2e')) {
  throw new Error(
    'E2E_DATABASE_URL 에 이름이 e2e 를 포함한 전용 DB 주소를 지정하세요(docs/development.md).',
  );
}
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'e2e-only-secret';

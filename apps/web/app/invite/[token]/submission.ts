// 성공한 POST 직후의 화면 이동만 구분한다. 응답 내용이나 수정 토큰은 저장하지 않는다.
let receipt: { token: string; expires: number } | undefined;

export function markSubmission(token: string) {
  receipt = { token, expires: Date.now() + 60_000 };
}

export function recentlySubmitted(token: string) {
  return receipt?.token === token && Date.now() < receipt.expires;
}

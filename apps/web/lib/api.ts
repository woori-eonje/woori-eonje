// 타입드 API 클라이언트 — 계약(@whenwe/types ApiResponse 봉투)을 풀어 data 만 반환.
// 실패 봉투는 ApiError 로 throw 한다. (2층 구조의 '경계' — 계약 ↔ 화면 사이)
import type { ApiResponse } from "@whenwe/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

const TOKEN_KEY = "whenwe:token";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly retryAt?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ── JWT 토큰 관리 ──────────────────────────────────────────────
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export const storageNotice = "로그인하거나 참여하려면 브라우저에서 이 사이트의 저장 공간을 허용해 주세요.";

export function storageAvailable() {
  try {
    const key = "whenwe:storage-probe";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// 회원 세션은 계정 변경 시 재등록한다. 별도 PIN으로 관리되는 비회원 키는 유지한다.
function clearMemberSessions() {
  try { sessionStorage.removeItem("whenwe:new-meeting"); } catch { /* 탭 저장소 차단 */ }
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("whenwe:member:")) localStorage.removeItem(key);
  }
}

export function saveToken(token: string): void {
  try {
    if (getToken() !== token) clearMemberSessions();
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    throw new ApiError("STORAGE_UNAVAILABLE", storageNotice, 0);
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    clearMemberSessions();
  } catch {
    // 저장소가 차단돼도 로그아웃 후 화면 이동은 계속한다.
  }
}

// ── 공통 fetch ──────────────────────────────────────────────────
async function request<T>(path: string, init: RequestInit): Promise<T> {
  const authorization = new Headers(init.headers).get("Authorization");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { cache: "no-store", ...init });
  } catch {
    throw new ApiError("NETWORK_ERROR", "서버에 연결할 수 없어요.", 0);
  }

  const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  // 이전 계정의 늦은 응답(특히 401)이 새 세션을 덮어쓰거나 로그아웃시키지 않도록 한다.
  if (authorization && authorization !== `Bearer ${getToken()}`) {
    throw new ApiError("ACCOUNT_CHANGED", "로그인한 계정이 바뀌었어요.", 409);
  }
  if (!body) {
    throw new ApiError("BAD_RESPONSE", "서버 응답을 해석할 수 없어요.", res.status);
  }
  if (!body.success) {
    const err = new ApiError(body.error.code, body.error.message, res.status, body.error.retryAt);
    if (err.code === "UNAUTHENTICATED" && typeof window !== "undefined") {
      clearToken();
      window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + (window.location.pathname === "/meetings" ? window.location.search : ""))}`;
    }
    throw err;
  }
  return body.data;
}

// ── 비인증 요청 ─────────────────────────────────────────────────
export function apiGet<T>(path: string, headers?: Record<string, string>): Promise<T> {
  return request<T>(path, { headers });
}

export function apiPost<T>(
  path: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

// ── 인증(Bearer) 요청 ───────────────────────────────────────────
function bearerHeader(): Record<string, string> {
  const token = getToken();
  if (!token) throw new ApiError("UNAUTHENTICATED", "로그인이 필요해요.", 401);
  return { Authorization: `Bearer ${token}` };
}

export function authGet<T>(path: string): Promise<T> {
  return request<T>(path, { headers: bearerHeader() });
}

export function authPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearerHeader() },
    body: JSON.stringify(body),
  });
}

export function authPatch<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...bearerHeader() },
    body: JSON.stringify(body),
  });
}

export function authDelete<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "DELETE",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...bearerHeader(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

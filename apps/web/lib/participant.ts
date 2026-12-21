// 비회원 참여 — 등록(POST) + 클라이언트 식별 저장.
// 도메인: 참여자 식별은 닉네임이 아니라 participant_id + edit_token. edit_token 은 localStorage 에 보관.
import type {
  ParticipantRegistered,
  ParticipantSessionRequest,
  ParticipantSessionResult,
  RegisterParticipantRequest,
} from "@whenwe/types";
import { apiPost, authPost, getToken } from "./api";

// useAuth=true (로그인 상태)면 Bearer 를 실어 보내 회원(MEMBER)으로 연동된다.
// 아니면 기존 비회원(GUEST) 등록. 회원은 응답을 edit_token 대신 JWT 로 식별한다.
export function registerParticipant(
  token: string,
  guestName: string,
  useAuth = false,
  pin?: string,
): Promise<ParticipantRegistered> {
  const body: RegisterParticipantRequest =
    pin && !useAuth ? { guestName, pin } : { guestName };
  const path = `/api/invites/${encodeURIComponent(token)}/participants`;
  return useAuth
    ? authPost<ParticipantRegistered>(path, body)
    : apiPost<ParticipantRegistered>(path, body);
}

export function restoreParticipantSession(
  token: string,
  guestName: string,
  pin: string,
): Promise<ParticipantSessionResult> {
  const body: ParticipantSessionRequest = { guestName, pin };
  return apiPost<ParticipantSessionResult>(
    `/api/invites/${encodeURIComponent(token)}/participants/session`,
    body,
  );
}

export function isValidGuestSession(
  participant: ParticipantSessionResult | ParticipantRegistered,
): participant is ParticipantSessionResult {
  return (
    Number.isInteger(participant.participantId)
    && participant.participantId > 0
    && typeof participant.guestName === "string"
    && participant.guestName.trim().length > 0
    && typeof participant.participantEditToken === "string"
    && participant.participantEditToken.length > 0
  );
}

export interface StoredParticipant {
  participantId: number;
  /** 비회원(GUEST)의 응답 수정 토큰. 회원(MEMBER)은 JWT 로 식별하므로 null. */
  editToken: string | null;
  guestName: string;
}

// 회원 참여 정보와 이 기기의 비회원 수정 토큰을 분리한다.
const storageKey = (token: string, member: boolean) =>
  member ? `whenwe:member:${token}` : `whenwe:participant:${token}`;

export function saveParticipant(token: string, p: StoredParticipant): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(storageKey(token, p.editToken === null), JSON.stringify(p));
}

export function draftKey(meetingId: number, participantId: number) {
  return `whenwe:draft:${meetingId}:${participantId}`;
}

export function forgetGuest(token: string, meetingId: number, expected: StoredParticipant) {
  const current = loadParticipant(token);
  if (!expected.editToken || current?.participantId !== expected.participantId ||
      current.editToken !== expected.editToken) return false;
  sessionStorage.removeItem(draftKey(meetingId, current.participantId));
  localStorage.removeItem(storageKey(token, false));
  return true;
}

export function loadParticipant(token: string): StoredParticipant | null {
  if (typeof window === "undefined") return null;
  try {
    const member = Boolean(getToken());
    const raw = localStorage.getItem(storageKey(token, member));
    if (!raw) return null;
    const p: StoredParticipant = JSON.parse(raw);
    if (!Number.isInteger(p?.participantId) || p.participantId <= 0 ||
        typeof p.guestName !== "string" || !p.guestName.trim()) return null;
    if (member ? p.editToken !== null : typeof p.editToken !== "string" || !p.editToken) return null;
    return p;
  } catch {
    return null;
  }
}

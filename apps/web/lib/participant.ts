// 비회원 참여 — 등록(POST) + 클라이언트 식별 저장.
// 도메인: 참여자 식별은 닉네임이 아니라 participant_id + edit_token. edit_token 은 localStorage 에 보관.
import type {
  ParticipantRegistered,
  ParticipantSessionRequest,
  ParticipantSessionResult,
  RegisterParticipantRequest,
} from "@whenwe/types";
import { ApiError, apiPost, authPost, getToken } from "./api";
import { fetchMyPicks } from "./availability";
import { loadStored, migrateVerified, removeStoredGuest, type StoredParticipant } from "./participantStorage";
export { saveParticipant, draftKey, type StoredParticipant } from "./participantStorage";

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

export function loadParticipant(meetingId: number) {
  if (typeof window === "undefined") return null;
  return loadStored(meetingId, Boolean(getToken()));
}

export function forgetGuest(meetingId: number, expected: StoredParticipant) {
  return !getToken() && removeStoredGuest(meetingId, expected);
}

export async function restoreStoredParticipant(meetingId: number, token: string) {
  const existing = loadParticipant(meetingId);
  if (existing) return existing;
  const account = getToken();
  return migrateVerified(meetingId, token, Boolean(account), () => account === getToken(), async prior => {
    try {
      return await fetchMyPicks(meetingId, prior.editToken, prior.participantId);
    } catch (e) {
      if (e instanceof ApiError && e.code === "PARTICIPANT_EDIT_TOKEN_INVALID") return null;
      throw e;
    }
  });
}

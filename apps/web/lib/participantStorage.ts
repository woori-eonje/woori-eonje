export interface StoredParticipant {
  participantId: number;
  /** 비회원(GUEST)의 응답 수정 토큰. 회원(MEMBER)은 JWT 로 식별하므로 null. */
  editToken: string | null;
  guestName: string;
}

// 회원 참여 정보와 이 기기의 비회원 수정 토큰을 분리한다.
const prefix = (member: boolean) => member ? "whenwe:member:" : "whenwe:participant:";
const storageKey = (meetingId: number, member: boolean) => `${prefix(member)}meeting:${meetingId}`;

export function legacyKeys(member: boolean) {
  const start = prefix(member);
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(start) && !key.slice(start.length).includes(":"));
  } catch {
    return [];
  }
}

// PIN으로 다시 접속한 경우에도 이전 키가 남아 참여 정보 삭제를 되돌리지 않도록 한다.
function removeOldCopies(participant: StoredParticipant) {
  const member = participant.editToken === null;
  for (const key of legacyKeys(member)) {
    const prior = readStored(key, member);
    if (prior?.participantId === participant.participantId && prior.editToken === participant.editToken) {
      localStorage.removeItem(key);
    }
  }
}

export function saveParticipant(meetingId: number, p: StoredParticipant): void {
  localStorage.setItem(storageKey(meetingId, p.editToken === null), JSON.stringify(p));
  removeOldCopies(p);
}

export function draftKey(meetingId: number, participantId: number) {
  return `whenwe:draft:${meetingId}:${participantId}`;
}

export function removeStoredGuest(meetingId: number, expected: Pick<StoredParticipant, "participantId" | "editToken">) {
  const current = loadStored(meetingId, false);
  if (!expected.editToken || current?.participantId !== expected.participantId ||
      current.editToken !== expected.editToken) return false;
  try { sessionStorage.removeItem(draftKey(meetingId, current.participantId)); } catch {
    // 탭 임시 저장소와 별개로 기기의 수정 권한은 지운다.
  }
  removeOldCopies(current);
  localStorage.removeItem(storageKey(meetingId, false));
  return true;
}

function readStored(key: string, member: boolean): StoredParticipant | null {
  try {
    const raw = localStorage.getItem(key);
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

export function loadStored(meetingId: number, member: boolean) {
  return readStored(storageKey(meetingId, member), member);
}

// 이전 초대 링크로 저장된 항목은 서버에서 같은 모임과 참여자의 응답을 확인한 뒤에만 옮긴다.
export async function migrateVerified(
  meetingId: number,
  token: string,
  member: boolean,
  sameAccount: () => boolean,
  verify: (prior: StoredParticipant) => Promise<{ guestName: string } | null>,
) {
  const direct = prefix(member) + token;
  const keys = [direct, ...legacyKeys(member).filter(key => key !== direct)];
  for (const key of keys) {
    if (!sameAccount()) return null;
    const prior = readStored(key, member);
    if (!prior) continue;
    const verified = await verify(prior);
    if (!sameAccount()) return null;
    const current = loadStored(meetingId, member);
    if (current) return current;
    if (!verified) continue;
    const still = readStored(key, member);
    if (still?.participantId !== prior.participantId || still.editToken !== prior.editToken) continue;
    const next = { ...prior, guestName: verified.guestName };
    saveParticipant(meetingId, next);
    return next;
  }
  return null;
}

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/api";
import { draftKey, loadParticipant, type StoredParticipant } from "@/lib/participant";

// 공용 기기에서 다른 탭의 참여자가 바뀌면 이전 응답을 계속 보거나 제출하지 않는다.
export function useParticipantGuard(token: string, participant: StoredParticipant | null, meetingId?: number) {
  const router = useRouter();
  const initialAuth = useRef<string | null>(null);
  useEffect(() => {
    initialAuth.current = getToken();
  }, [token]);
  const verify = useCallback((expected: StoredParticipant, activeMeetingId: number) => {
    const current = loadParticipant(activeMeetingId);
    if (initialAuth.current === getToken() && current?.participantId === expected.participantId && current.editToken === expected.editToken) {
      return true;
    }
    // sessionStorage는 탭마다 별도이므로, 참여 정보를 지운 다른 탭의 변경도 반영한다.
    if (activeMeetingId && expected.editToken && !getToken() && !current) {
      try {
        sessionStorage.removeItem(draftKey(activeMeetingId, expected.participantId));
      } catch {
        // 저장소 접근이 제한된 경우에도 화면을 벗어난다.
      }
    }
    router.replace(`/invite/${token}`);
    return false;
  }, [router, token]);

  useEffect(() => {
    if (!participant || !meetingId) return;
    const check = () => verify(participant, meetingId);
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("storage", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [participant, verify, meetingId]);
  return verify;
}

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/api";
import { loadParticipant, type StoredParticipant } from "@/lib/participant";

// 공용 기기에서 다른 탭의 참여자가 바뀌면 이전 응답을 계속 보거나 제출하지 않는다.
export function useParticipantGuard(token: string, participant: StoredParticipant | null) {
  const router = useRouter();
  const initialAuth = useRef<string | null>(null);
  useEffect(() => {
    initialAuth.current = getToken();
  }, [token]);
  const verify = useCallback((expected: StoredParticipant) => {
    const current = loadParticipant(token);
    if (initialAuth.current === getToken() && current?.participantId === expected.participantId && current.editToken === expected.editToken) {
      return true;
    }
    router.replace(`/invite/${token}`);
    return false;
  }, [router, token]);

  useEffect(() => {
    if (!participant) return;
    const check = () => verify(participant);
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("storage", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [participant, verify]);
  return verify;
}

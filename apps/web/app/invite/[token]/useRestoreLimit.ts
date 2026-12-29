import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api";

// PIN 잠금은 닉네임별로, 네트워크 제한은 이 화면의 모든 재접속에 적용한다.
export function useRestoreLimit(name: string) {
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now);
  const key = `pin:${name.toLowerCase()}`;
  const network = limits.network ?? 0;
  const pin = limits[key] ?? 0;
  const until = Math.max(network, pin);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    if (until <= now) return;
    const tick = () => setNow(Date.now());
    const timer = window.setTimeout(tick, Math.min(1000, Math.max(0, until - Date.now())));
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until, now]);

  function record(error: unknown) {
    if (!(error instanceof ApiError) || error.status !== 429 || !error.retryAt) return false;
    const scope = error.code === "PARTICIPANT_PIN_LOCKED" ? key
      : error.code === "PARTICIPANT_LOGIN_RATE_LIMITED" ? "network" : null;
    const retryAt = Date.parse(error.retryAt);
    const received = Date.now();
    if (!scope || !Number.isFinite(retryAt) || retryAt <= received) return false;
    setNow(received);
    setLimits((current) => ({ ...current, [scope]: retryAt }));
    return true;
  }

  return {
    record,
    seconds,
    canRetry: until > 0 && !seconds,
    reason: pin >= network ? "PIN을 여러 번 틀려서 잠겼어요." : "같은 네트워크에서 재시도 요청이 많아요.",
  };
}

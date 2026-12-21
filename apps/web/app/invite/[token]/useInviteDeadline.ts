import { useEffect, useEffectEvent } from "react";

// 백그라운드 탭이나 뒤로 가기로 복원된 화면에서도 마감 시각을 다시 확인한다.
export function useInviteDeadline(deadline: number | undefined, onDeadline: () => void) {
  const expire = useEffectEvent(onDeadline);
  useEffect(() => {
    if (deadline === undefined) return;
    let timer: number;
    let fired = false;
    const check = () => {
      if (fired) return;
      window.clearTimeout(timer);
      const left = deadline - Date.now();
      if (left > 0) {
        timer = window.setTimeout(check, Math.min(left, 86_400_000));
      } else {
        fired = true;
        expire();
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [deadline]);
}

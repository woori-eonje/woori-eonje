// 탭 복귀와 뒤로 가기 캐시 복원 때 연달아 오는 이벤트를 한 번만 처리한다.
export function onResume(refresh: () => void) {
  let timer: number;
  const schedule = () => {
    window.clearTimeout(timer);
    if (!document.hidden) timer = window.setTimeout(refresh, 120);
  };
  const restored = (event: PageTransitionEvent) => { if (event.persisted) schedule(); };
  window.addEventListener("focus", schedule);
  window.addEventListener("pageshow", restored);
  document.addEventListener("visibilitychange", schedule);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", schedule);
    window.removeEventListener("pageshow", restored);
    document.removeEventListener("visibilitychange", schedule);
  };
}

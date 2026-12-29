"use client";

import { useEffect, useState } from "react";
import { AccountNav } from "@/components/AccountNav";
import { getToken } from "@/lib/api";

// 모임 화면 안에서 이동해도 최초 계정을 유지하고, 계정이 바뀌면 이전 화면을 폐기한다.
export default function MeetingsLayout({ children }: { children: React.ReactNode }) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const account = getToken();
    const check = (event: Event) => {
      if (account === getToken()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setChanged(true);
      window.location.replace(getToken() ? "/meetings" : "/login");
    };
    // 다른 탭의 storage 이벤트보다 제출이 앞서도 전송을 막는다.
    const events = ["storage", "focus", "pageshow", "click", "submit"];
    events.forEach(name => window.addEventListener(name, check, true));
    document.addEventListener("visibilitychange", check);
    return () => {
      events.forEach(name => window.removeEventListener(name, check, true));
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return changed ? null : <div className="sky-workspace"><AccountNav />{children}</div>;
}

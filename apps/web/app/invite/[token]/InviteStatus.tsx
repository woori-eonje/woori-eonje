"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mascot } from "@/components/SkyArt";
import { InviteHeader } from "./InviteHeader";
import type { InviteVM } from "@/lib/invite";

type Progress = Pick<InviteVM, "organizerName" | "participantCount" | "respondedCount">;

export function InviteProgress({ invite }: { invite: Progress }) {
  const { organizerName, participantCount, respondedCount } = invite;
  return (
    <div className="t-body2" style={{ display: "grid", gap: 4, overflowWrap: "anywhere" }}>
      {organizerName && <span><strong>{organizerName}</strong>님이 초대했어요</span>}
      {Number.isInteger(respondedCount) && (
        <span style={{ color: "var(--color-primary)", fontWeight: 700 }}>
          {Number.isInteger(participantCount) && `${participantCount}명 중 `}{respondedCount}명이 응답했어요
        </span>
      )}
    </div>
  );
}

export function WaitingScreen({ vm }: { vm: InviteVM }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    let timer: number;
    const check = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => startTransition(() => router.refresh()), 150);
    };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) check(); };
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return (
    <main className="screen sky-notice">
      <div style={{ padding: "14px 20px" }}><InviteHeader meetingId={vm.meetingId} /></div>
      <div className="waiting-panel">
        <div className="card tight" style={{ display: "grid", gap: 10 }}>
          <h1 className="t-h2">{vm.title}</h1>
          <InviteProgress invite={vm} />
        </div>
        <Mascot pose="wait" />
        <div className="notice-actions">
        <h2 className="t-h3">응답 수집이 마감됐어요</h2>
        <p className="t-body2">모임장이 시간을 정하고 있어요. 일정이 확정되면 이 링크에서 확인할 수 있어요.</p>
        <button className="btn primary" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
          {pending ? "확인 중…" : "확정 여부 확인"}
        </button>
        <Link prefetch={false} href="/" className="btn outline">홈으로 가기</Link>
        </div>
      </div>
    </main>
  );
}

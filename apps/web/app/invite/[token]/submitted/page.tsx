"use client";

import { onResume } from "@/lib/resume";
import { useRef, use, useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { TopBar, Button } from "@/components/primitives";
import { fetchInvite, toInviteVM, type InviteVM } from "@/lib/invite";
import { restoreStoredParticipant, type StoredParticipant } from "@/lib/participant";
import { useInviteDeadline } from "../useInviteDeadline";
import { useParticipantGuard } from "@/components/time-select/useParticipantGuard";
import { fetchMyPicks, fetchSlots } from "@/lib/availability";
import { ApiError } from "@/lib/api";
import { recentlySubmitted } from "../submission";
import { getApiErrorMessage } from "@/lib/errors";
import { ForgetGuestButton } from "../ForgetGuestButton";
import type { SlotState } from "@/types/meeting";

export default function SubmittedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [vm, setVm] = useState<InviteVM | null>(null);
  const [respondent, setRespondent] = useState<StoredParticipant | null>(null);
  const [totalSlots, setTotalSlots] = useState(0);
  const verifyParticipant = useParticipantGuard(token, respondent, vm?.meetingId);
  const [picks, setPicks] = useState<Record<number, SlotState>>({});
  const [savedOnOldLink, setSavedOnOldLink] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const request = useRef(0);
  const fetchSummary = useCallback(() => {
    const current = ++request.current;
    fetchInvite(token)
      .then(async (dto) => {
        if (current !== request.current) return;
        if (dto.status !== "COLLECTING" || Date.parse(dto.responseDeadline) <= Date.now()) {
          router.replace(`/invite/${token}`);
          return;
        }
        const participant = await restoreStoredParticipant(dto.meetingId, token);
        if (current !== request.current) return;
        if (!participant) {
          router.replace(`/invite/${token}`);
          return;
        }
        const [days, myPicks] = await Promise.all([
          fetchSlots(dto.meetingId),
          fetchMyPicks(dto.meetingId, participant.editToken, participant.participantId),
        ]);
        if (current !== request.current) return;
        setLoadError(null);
        if (!verifyParticipant(participant, dto.meetingId)) return;
        setVm(toInviteVM(dto));
        setRespondent(participant);
        setTotalSlots(days.reduce((count, day) => count + day.slots.length, 0));
        setPicks(myPicks.picks);
      })
      .catch((error) => {
        if (current !== request.current) return;
        if (error instanceof ApiError && error.code === "INVITE_TOKEN_INVALID" && recentlySubmitted(token)) {
          setSavedOnOldLink(true);
          return;
        }
        setLoadError(getApiErrorMessage(error, "응답 요약을 불러오지 못했어요."));
      });
  }, [token, router, verifyParticipant]);

  useEffect(() => {
    fetchSummary();
    const stop = onResume(fetchSummary);
    const invalidate = () => { request.current += 1; };
    return () => { invalidate(); stop(); };
  }, [fetchSummary]);

  useInviteDeadline(vm ? Date.parse(vm.responseDeadline) : undefined, fetchSummary);

  const summary = useMemo(() => {
    let ok = 0, m = 0, x = 0;
    Object.values(picks).forEach((s) => {
      if (s === "available") ok++;
      else if (s === "maybe") m++;
      else x++;
    });
    return { ok, m, x };
  }, [picks]);

  if (savedOnOldLink) {
    return (
      <main className="screen white">
        <div className="scroll center col" style={{ padding: 24, gap: 14, textAlign: "center" }}>
          <h1 className="t-h2">응답을 보냈어요</h1>
          <p className="t-body2">응답은 저장됐어요. 링크가 바뀌어 이후 수정이나 일정 확인에는 새 링크가 필요해요. 모임장에게 새 링크를 받아 주세요.</p>
          <Button outline onClick={() => router.replace("/")}>홈으로 가기</Button>
        </div>
      </main>
    );
  }

  const answered = summary.ok + summary.m + summary.x;
  if (loadError || !vm || !respondent || answered === 0) {
    return (
      <div className="screen white">
        <div className="scroll center col" style={{ padding: 24 }}>
          {loadError ? (
            <>
              <p className="t-body2" role="alert">{loadError}</p>
              <Button onClick={() => { setLoadError(null); fetchSummary(); }}>다시 시도</Button>
            </>
          ) : (
            <p className="t-body2">{vm ? "아직 제출한 응답이 없어요." : "응답을 확인하고 있어요…"}</p>
          )}
          <Button variant="ghost" onClick={() => router.replace(`/invite/${token}`)}>모임 정보 다시 보기</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title={vm.title} />

      <div className="scroll" style={{
        padding: "16px 20px",
        display: "flex", flexDirection: "column", gap: 18,
        alignItems: "center", textAlign: "center", flex: 1,
      }}>
        {/* Illustration */}
        <div style={{ marginTop: 20, position: "relative", width: 220, height: 160, flexShrink: 0 }}>
          {/* Forest half-dome with smile */}
          <svg width="120" height="86" viewBox="0 0 64 48" style={{ position: "absolute", top: 30, left: 50 }} aria-hidden="true">
            <path d="M0 48 Q0 0 32 0 Q64 0 64 48 Z" fill="#1A9562" />
            <circle cx="24" cy="22" r="2.2" fill="#fff" />
            <circle cx="40" cy="22" r="2.2" fill="#fff" />
            <path d="M22 30 Q32 38 42 30" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          </svg>
          {/* Poppy spark */}
          <svg width="32" height="32" viewBox="0 0 36 36" style={{ position: "absolute", top: 0, right: 12 }} aria-hidden="true">
            <path d="M18 0 L20 14 L34 16 L20 18 L18 36 L16 18 L2 16 L16 14 Z" fill="#FF6B6B" />
          </svg>
          {/* Baby Blue arch */}
          <svg width="48" height="26" viewBox="0 0 80 44" style={{ position: "absolute", top: 16, left: 0 }} aria-hidden="true">
            <path d="M0 44 Q0 0 40 0 Q80 0 80 44 L62 44 Q62 18 40 18 Q18 18 18 44 Z" fill="#D6E7FF" />
          </svg>
        </div>

        <h2 className="t-h1" style={{ marginTop: 4 }}>응답을 보냈어요</h2>
        <p className="t-body" style={{ color: "var(--color-text-2)", maxWidth: 280 }}>
          마감 전까지 응답을 수정할 수 있어요. 확정된 일정도 이 초대 링크에서 확인해 주세요.
          {respondent.editToken !== null && (
            <span style={{ display: "block", marginTop: 8 }}>다른 기기에서 수정하려면 닉네임과 참여 PIN을 기억해 주세요.</span>
          )}
        </p>

        {/* Summary card */}
        <div style={{
          marginTop: 8, width: "100%",
          background: "var(--color-surface)", border: "1px solid var(--color-line)",
          borderRadius: 16, padding: 14,
          display: "flex", flexDirection: "column", gap: 6,
        }}>
          <div className="t-cap" style={{ overflowWrap: "anywhere" }}>{respondent.guestName}님의 응답 요약</div>
          <div className="t-body" style={{ fontWeight: 700 }}>
            가능 {summary.ok}개 · 애매 {summary.m}개 · 불가 {summary.x}개
          </div>
          <div className="t-body2">미응답 {totalSlots - answered}개</div>
          <div className="t-cap">응답 마감 {vm.deadlineLabel}</div>
        </div>
        {respondent.editToken !== null && (
          <div>
            <ForgetGuestButton meetingId={vm.meetingId} participant={respondent}
              onForgot={() => router.replace(`/invite/${token}`)} />
            <p className="t-cap">이 기기에서 정보를 지워도 제출한 응답은 그대로 남아요.</p>
          </div>
        )}
      </div>

      <div className="bottom-bar">
        <Button
          block
          variant="outline"
          onClick={() => router.push(`/invite/${token}/time-select`)}
        >
          응답 수정
        </Button>
        <Button
          block
          variant="ghost"
          onClick={() => router.push(`/invite/${token}`)}
        >
          모임 정보 다시 보기
        </Button>
      </div>
    </div>
  );
}

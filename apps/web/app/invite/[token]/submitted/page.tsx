"use client";

import { MeetingLoading } from "@/components/meeting/MeetingLoading";
import { Mascot } from "@/components/SkyArt";

import { onResume } from "@/lib/resume";
import { useRef, use, useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { TopBar, Button } from "@/components/primitives";
import { InviteHeader } from "../InviteHeader";
import { fetchInvite, toInviteVM, type InviteVM } from "@/lib/invite";
import { restoreStoredParticipant, type StoredParticipant } from "@/lib/participant";
import { useInviteDeadline } from "../useInviteDeadline";
import { useParticipantGuard } from "@/components/time-select/useParticipantGuard";
import { fetchMyPicks, fetchSlots } from "@/lib/availability";
import { ApiError } from "@/lib/api";
import { markGuestCleared, recentlySubmitted, wasEdited } from "../submission";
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
  if (!vm && !loadError) return <MeetingLoading fullPage label="내 응답을 확인하고 있어요" />;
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
            <p className="t-body2">아직 제출한 응답이 없어요.</p>
          )}
          <Button variant="ghost" onClick={() => router.replace(`/invite/${token}`)}>모임 정보 다시 보기</Button>
        </div>
      </div>
    );
  }

  return (
    <main className="sky-completion">
      <div className="completion-brand"><InviteHeader meetingId={vm.meetingId} /></div>
      <div className="screen sky-result">
      <section className="reply-heading">
        <TopBar title={vm.title} />

        <Mascot pose="wave" />
        <h2 className="t-h1" style={{ marginTop: 4 }}>{wasEdited(token) ? "수정한 응답을 저장했어요" : "응답을 보냈어요"}</h2>
        <p className="t-body" style={{ color: "var(--color-text-2)", maxWidth: 280 }}>
          마감 전까지 응답을 수정할 수 있어요. 확정된 일정도 이 초대 링크에서 확인해 주세요.
        </p>
      </section>
      <div className="reply-body">

        <section className="reply-summary">
          <h3>{respondent.guestName}님의 응답 요약</h3>
          <dl>
            <div><dt>○ 가능</dt><dd>{summary.ok}개</dd></div>
            <div><dt>△ 애매</dt><dd>{summary.m}개</dd></div>
            <div><dt>✕ 불가</dt><dd>{summary.x}개</dd></div>
            <div><dt>미응답</dt><dd>{totalSlots - answered}개</dd></div>
          </dl>
          <p>응답 마감　<b>{vm.deadlineLabel}</b></p>
        </section>
        {respondent.editToken !== null && (
          <div>
            <p className="t-body2">다른 기기에서 수정하려면<br /><b>닉네임과 참여 PIN</b>을 기억해 주세요.</p>
            <ForgetGuestButton meetingId={vm.meetingId} participant={respondent}
              onForgot={() => { markGuestCleared(vm.meetingId); router.replace(`/invite/${token}`); }} />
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
    </main>
  );
}

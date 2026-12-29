"use client";

import { MeetingLoading } from "@/components/meeting/MeetingLoading";
import { Mascot, Stamp } from "@/components/SkyArt";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { InvitePublic } from "@whenwe/types";
import { Button, TopBar } from "@/components/primitives";
import { getToken } from "@/lib/api";
import { getParticipantView } from "@/lib/meetings";
import { confirmedLabel, toInviteVM } from "@/lib/invite";
import { getApiErrorMessage } from "@/lib/errors";
import { fetchMyPicks, fetchSlots, type DayGroup } from "@/lib/availability";
import { InviteProgress } from "@/app/invite/[token]/InviteStatus";
import { useInviteDeadline } from "@/app/invite/[token]/useInviteDeadline";

const labels = { available: "○ 가능", maybe: "△ 애매", unavail: "✕ 불가" };
const colors = { available: "var(--color-primary)", maybe: "var(--color-maybe-text)", unavail: "var(--color-error)" };

export default function ParticipantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Detail key={id} mid={Number(id)} />;
}

function Detail({ mid }: { mid: number }) {
  const router = useRouter();
  const [info, setInfo] = useState<InvitePublic | null>(null);
  const [answer, setAnswer] = useState<{ days: DayGroup[]; mine: Awaited<ReturnType<typeof fetchMyPicks>> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [expired, setExpired] = useState(false);
  const deadline = info?.status === "COLLECTING" ? Date.parse(info.responseDeadline) : undefined;
  useInviteDeadline(deadline, () => setExpired(true));

  useEffect(() => {
    if (!getToken()) {
      router.replace(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    let request = 0;
    const load = async () => {
      const current = ++request;
      try {
        const dto = await getParticipantView(mid);
        if (request !== current) return;
        setInfo(dto);
        setExpired(Date.parse(dto.responseDeadline) <= Date.now());
        setError(null);
        setAnswer(null);
        try {
          const [days, mine] = await Promise.all([fetchSlots(mid), fetchMyPicks(mid, null)]);
          if (request === current) setAnswer({ days, mine });
        } catch (e) {
          if (request === current) setError(getApiErrorMessage(e, "내 응답을 불러오지 못했어요."));
        }
      } catch (e) {
        if (request !== current) return;
        setInfo(null);
        setAnswer(null);
        setError(getApiErrorMessage(e, "참여한 모임을 불러오지 못했어요."));
      }
    };
    const resume = () => { if (!document.hidden) void load(); };
    void load();
    document.addEventListener("visibilitychange", resume);
    return () => { request++; document.removeEventListener("visibilitychange", resume); };
  }, [mid, router, attempt]);

  const vm = info && toInviteVM(info);
  const confirmed = info && confirmedLabel(info);
  const tab = info?.status === "CONFIRMED" ? "confirmed" : info?.status === "CLOSED" ? "closed"
    : info?.status === "READY_TO_CONFIRM" || expired ? "confirm" : "active";
  const back = () => router.push(`/meetings?role=participant&tab=${tab}`);
  return (
    <main className="screen sky-detail">
      <TopBar title="참여한 모임" onBack={back} />
      <div className="scroll" style={{ padding: 18 }}>
        <div className="participant-detail">
          {vm && (
            <>
              <section className="card personal-meeting">
                <Stamp category={vm.categoryLabel === "스터디" ? "study" : vm.categoryLabel === "비즈니스" ? "business" : "friend"} />
                <div className="t-cap">{vm.categoryLabel} · {vm.durationLabel}</div>
                <h1 className="t-h2">{vm.title}</h1>
                {vm.organizerName && <p className="t-body2">{vm.organizerName}님이 초대했어요</p>}
                {vm.description && <p className="t-body2">{vm.description}</p>}
                <dl>
                  <dt>후보 기간</dt><dd>{vm.periodLabel} · {vm.timeWindowLabel}</dd>
                  <dt>응답 마감</dt><dd>{vm.deadlineLabel}</dd>
                </dl>
              </section>
              <section className="personal-status">
                <h2 className="t-h3">{tab === "closed" ? "종료된 모임이에요" : tab === "confirmed" ? "확정 시간"
                  : tab === "confirm" ? "모임장이 시간을 정하고 있어요" : "응답을 받고 있어요"}</h2>
                <InviteProgress invite={{ ...vm, organizerName: "" }} />
                {confirmed && <strong style={{ color: "var(--color-primary)" }}>{confirmed}</strong>}
              </section>
            </>
          )}
          {error ? <div className="card response-error" role="alert">
            <Mascot pose="lost" />
            <p className="t-body2">{error}</p>
            <Button primary block onClick={() => { setError(null); setAttempt(n => n + 1); }}>다시 시도</Button>
          </div> : !answer ? <MeetingLoading label="내 응답을 확인하고 있어요" /> : (
            <section className="card personal-vote">
              <h2 className="t-h3" style={{ overflowWrap: "anywhere" }}>내 응답 · {answer.mine.guestName}</h2>
              {!Object.keys(answer.mine.picks).length && <p className="t-body2">아직 제출한 응답이 없어요.</p>}
              {answer.days.map(day => (
                <details key={day.dateKey} open={answer.days.length <= 3}>
                  <summary style={{ cursor: "pointer", fontWeight: 700, paddingBlock: 8 }}>
                    {day.label} ({day.weekday}) · {day.slots.filter(s => answer.mine.picks[s.slotId]).length}칸 응답
                  </summary>
                  {day.slots.map(slot => {
                    const state = answer.mine.picks[slot.slotId];
                    return <div key={slot.slotId} className="t-body2">
                      <span>{slot.timeLabel}</span>
                      <strong style={{ color: colors[state] ?? "var(--color-text-muted)" }}>{labels[state] ?? "미응답"}</strong>
                    </div>;
                  })}
                </details>
              ))}
              {tab === "active" && <p className="t-cap">응답을 수정하려면 모임장이 공유한 초대 링크로 들어가 주세요.</p>}
            </section>
          )}
          <Button outline onClick={back}>참여한 모임 목록으로</Button>
        </div>
      </div>
    </main>
  );
}

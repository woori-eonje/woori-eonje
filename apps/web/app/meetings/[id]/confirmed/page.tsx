"use client";

import { ParticipantName } from "@/components/meeting/ParticipantName";

import { MeetingShare } from "@/components/meeting/MeetingShare";

import { use, useState, useEffect, useCallback } from "react";
import { InviteRenewal, useInviteSync } from "@/components/meeting/InviteRenewal";
import { inviteSharingNotice } from "@/lib/inviteSharing";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { ko } from "date-fns/locale";
import { TopBar, Button, StatusPill } from "@/components/primitives";
import { Calendar, Share } from "@/components/icons";
import { getMeeting, getRecommendations, getVoteDetails, listParticipants } from "@/lib/meetings";
import { ApiError, getToken } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/errors";
import type { MeetingDetail, ParticipantWindowStatus, ParticipantWithStatus } from "@whenwe/types";

const TZ = "Asia/Seoul";

export default function ConfirmedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [participants, setParticipants] = useState<ParticipantWithStatus[] | null>(null);
  const [participantStatuses, setParticipantStatuses] = useState<Map<number, ParticipantWindowStatus> | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [renewing, setRenewing] = useState(false);
  useInviteSync(meeting?.meetingId ?? null, meeting?.inviteUrl ?? null, url => {
    setMeeting(current => current && { ...current, inviteUrl: url });
    setCopied(false);
  });

  const [detailsError, setDetailsError] = useState(false);
  const fetchDetails = useCallback(async (current: MeetingDetail) => {
    try {
      const [people, recs, details] = await Promise.all([
        listParticipants(current.meetingId), getRecommendations(current.meetingId), getVoteDetails(current.meetingId),
      ]);
      const confirmed = recs.recommendations.find(rec =>
        Date.parse(rec.startAt) === Date.parse(current.confirmedStartAt!) &&
        Date.parse(rec.endAt) === Date.parse(current.confirmedEndAt!));
      const statuses = details.recommendations.find(detail =>
        detail.recommendationId === confirmed?.recommendationId)?.participantStatuses ?? [];
      setParticipantStatuses(new Map(statuses.map(item => [item.participantId, item.status])));
      setParticipants(people.participants);
    } catch {
      setDetailsError(true);
    }
  }, []);

  const fetchConfirmedData = useCallback(() => {
    getMeeting(Number(id)).then(current => {
      if (current.status !== "CONFIRMED" && current.status !== "CLOSED") {
        router.replace(`/meetings/${id}/dashboard`);
        return;
      }
      if (!current.confirmedStartAt || !current.confirmedEndAt ||
          !(Date.parse(current.confirmedStartAt) < Date.parse(current.confirmedEndAt))) {
        setError("확정 시간을 확인할 수 없어요.");
        return;
      }
      setMeeting(current);
      void fetchDetails(current);
    }).catch((e: unknown) => {
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        router.replace(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      setError(getApiErrorMessage(e, "확정된 일정 정보를 불러오지 못했어요."));
    });
  }, [id, router, fetchDetails]);

  useEffect(() => {
    if (!getToken()) { router.replace(`/login?redirect=${encodeURIComponent(typeof window !== 'undefined' ? window.location.pathname : '/')}`); return; }
    fetchConfirmedData();
  }, [router, fetchConfirmedData]);

  const handleCalendar = async () => {
    const token = (await import("@/lib/api")).getToken();
    if (!token) return;
    const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
    setActionError(null);
    try {
      const res = await fetch(`${API_BASE}/api/meetings/${id}/calendar.ics`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("calendar download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `whenwe-${id}.ics`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setActionError("캘린더 파일을 다운로드하지 못했어요. 다시 시도해 주세요.");
    }
  };

  const handleCopy = async () => {
    if (!meeting || !confirmedDateLine || !confirmedTimeLine) return;
    setActionError(null);
    try {
      const text = `${meeting.title}\n${confirmedDateLine} ${confirmedTimeLine}`;
      await navigator.clipboard.writeText(meeting.inviteUrl ? `${text}\n${meeting.inviteUrl}` : text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError("일정을 복사하지 못했어요. 다시 시도해 주세요.");
    }
  };

  if (!meeting) {
    return (
      <main className="screen white">
        <TopBar title="모임 일정" onBack={() => router.push("/meetings")} />
        <div style={{ margin: "auto", padding: 20 }}>
          {error ? (
            <div role="alert" className="card" style={{ textAlign: "center" }}>
              <p className="t-body2" style={{ marginBottom: 12 }}>{error}</p>
              <Button onClick={() => { setError(null); fetchConfirmedData(); }}>다시 시도</Button>
            </div>
          ) : <p role="status">일정을 확인하고 있어요.</p>}
        </div>
      </main>
    );
  }

  const confirmedDateLine = meeting?.confirmedStartAt
    ? formatInTimeZone(meeting.confirmedStartAt, TZ, "M.d (EEE)", { locale: ko })
    : null;
  const confirmedTimeLine = (meeting?.confirmedStartAt && meeting?.confirmedEndAt)
    ? `${formatInTimeZone(meeting.confirmedStartAt, TZ, "a h:mm", { locale: ko })} – ${formatInTimeZone(meeting.confirmedEndAt, TZ, "a h:mm", { locale: ko })}`
    : null;

  return (
    <div className="screen">
      <TopBar
        title="확정된 일정"
        onBack={() => router.back()}
        right={<StatusPill status={meeting.status === "CLOSED" ? "CLOSED" : "CONFIRMED"} />}
      />

      <div className="scroll" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: 16 }}>

        {actionError && <p role="alert" className="t-cap" style={{ color: "var(--color-error)" }}>{actionError}</p>}

        {/* Hero card */}
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12, position: "relative", overflow: "hidden" }}>
          {/* Forest half-dome decoration */}
          <svg width="56" height="40" viewBox="0 0 64 48" style={{ position: "absolute", top: -8, right: -10, opacity: 0.9 }} aria-hidden="true">
            <path d="M0 48 Q0 0 32 0 Q64 0 64 48 Z" fill="#1A9562" />
            <circle cx="24" cy="22" r="2" fill="#fff" />
            <circle cx="40" cy="22" r="2" fill="#fff" />
            <path d="M24 30 Q32 36 40 30" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>

          <div className="t-cap" style={{ color: "var(--color-primary)", fontWeight: 800 }}>{meeting?.title ?? "모임"} · 확정</div>
          <h2 style={{ margin: 0, fontSize: 28, fontWeight: 900, lineHeight: 1.2, letterSpacing: "-0.04em" }}>
            {confirmedDateLine ?? <span className="skeleton" style={{ display: "inline-block", width: 80, height: 28, borderRadius: 8 }} />}<br />
            {confirmedTimeLine ?? <span className="skeleton" style={{ display: "inline-block", width: 140, height: 28, borderRadius: 8 }} />}
          </h2>
          <div className="dashed-divider" />
          <p className="t-body2">{meeting?.description ?? ""}</p>
        </div>

        {/* Participants */}
        <div className="card tight" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="t-cap" style={{ color: "var(--color-text-2)", fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>
            참여자 {meeting?.participantCount ?? "–"}명
          </div>
          {detailsError && (
            <div role="alert">
              <p className="t-body2">참여자별 상태를 불러오지 못했어요.</p>
              <Button size="sm" outline onClick={() => { setDetailsError(false); void fetchDetails(meeting); }}>다시 시도</Button>
            </div>
          )}
          {!participants && !detailsError && <div className="skeleton" style={{ height: 32, borderRadius: 8 }} />}
          {participants?.length === 0 && (
            <div className="t-body2" style={{ color: "var(--color-text-2)" }}>아직 참여자가 없어요.</div>
          )}
          {participants && participants.length > 0 && ([
            { key: "AVAILABLE", label: "가능", color: "var(--color-primary)", bg: "var(--color-primary-soft)" },
            { key: "MAYBE", label: "애매", color: "var(--color-maybe-text)", bg: "var(--color-maybe-soft)" },
            { key: "UNAVAILABLE", label: "불가", color: "var(--color-text-2)", bg: "var(--color-bg-2)" },
            { key: "NO_RESPONSE", label: "미응답", color: "var(--color-text-muted)", bg: "var(--color-bg-2)" },
          ] as const).map((group) => {
            const people = participants.filter((participant) => participantStatuses?.get(participant.participantId) === group.key);
            if (people.length === 0) return null;
            return (
              <div key={group.key} style={{ marginTop: 6 }}>
                <div className="t-cap" style={{ color: group.color, fontWeight: 800, marginBottom: 5 }}>{group.label} {people.length}명</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {people.map((participant) => (
                    <span key={participant.participantId} className="t-body2" style={{ maxWidth: "100%", display: "inline-block", padding: "7px 10px", borderRadius: 999, background: group.bg, color: group.color, fontWeight: 700 }}>
                      <ParticipantName name={participant.guestName} />{participant.isRequired ? " · 필수" : ""}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          {participants && participants.length > 0 && participantStatuses?.size === 0 && (
            <p className="t-body2">참여자별 상태를 불러오지 못했어요.</p>
          )}
        </div>

        {/* Calendar row */}
        <div className="card tight" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{
            width: 38, height: 38, borderRadius: 12,
            background: "var(--color-primary-soft)",
            display: "inline-flex", alignItems: "center", justifyContent: "center",
          }}>
            <Calendar size={20} color="var(--color-primary)" />
          </span>
          <div style={{ flex: 1 }}>
            <div className="t-body" style={{ fontWeight: 700 }}>캘린더 파일 받기</div>
            <div className="t-cap">다운로드한 .ics 파일을 캘린더에서 열어 주세요.</div>
          </div>
          <button
            onClick={handleCalendar}
            style={{
              background: "var(--color-primary-soft)", color: "var(--color-primary)",
              border: "none", borderRadius: 10, padding: "6px 12px",
              fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            }}
          >
            다운로드
          </button>
        </div>

        <div className="card tight" style={{ display: "grid", gap: 10 }}>
          <MeetingShare meeting={meeting} kind="result" busy={renewing} />
          <label className="t-cap" htmlFor="result-link">결과 조회 링크</label>
          <input className="input" id="result-link" value={meeting.inviteUrl} readOnly onFocus={e => e.target.select()} />
          <InviteRenewal meeting={meeting} busy={renewing} setBusy={setRenewing} onUpdated={fresh => {
            setMeeting(fresh);
            setCopied(false);
            setActionError(null);
          }} />
        </div>

        {/* Info strip */}
        <div style={{
          background: "var(--color-primary-soft)", borderRadius: 14,
          padding: "12px 16px", fontSize: 13, lineHeight: 1.6, color: "var(--color-primary)", fontWeight: 600,
        }}>
          {meeting?.inviteUrl
            ? <>복사한 일정에 결과 조회 링크가 포함돼요. {inviteSharingNotice}</>
            : "확정 일정을 복사해 참여자에게 알려 주세요."}
        </div>
      </div>

      <div className="bottom-bar">
        <Button
          block
          primary
          disabled={!confirmedTimeLine || renewing}
          onClick={handleCopy}
          leftIcon={<Share size={18} color="#fff" />}
        >
          {copied ? "일정 복사됨!" : "확정 일정 복사"}
        </Button>
        <button
          onClick={() => router.push("/meetings")}
          style={{
            background: "transparent", border: "none",
            color: "var(--color-text-2)", fontFamily: "inherit",
            fontSize: 13, fontWeight: 600, padding: "6px 0",
            cursor: "pointer", textAlign: "center" as const, width: "100%",
          }}
        >
          내 모임 목록으로 →
        </button>
      </div>
    </div>
  );
}

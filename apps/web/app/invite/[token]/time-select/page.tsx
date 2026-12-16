"use client";

import { useState, useMemo, useEffect, use, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { useParticipantGuard } from "@/components/time-select/useParticipantGuard";
import { persistDraft, restoreDraft, type DraftSource } from "@/components/time-select/draft";
import { TopBar, Button } from "@/components/primitives";
import { DateTab } from "@/components/time-select/DateTab";
import { TimeSlot } from "@/components/time-select/TimeSlot";
import { ModeToggle } from "@/components/time-select/ModeToggle";
import type { SlotState } from "@/types/meeting";
import { ApiError } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/errors";
import { fetchInvite, toInviteVM, type InviteVM } from "@/lib/invite";
import { loadParticipant, type StoredParticipant } from "@/lib/participant";
import {
  fetchSlots,
  fetchMyPicks,
  submitAvailability,
  type DayGroup,
  type DaySlot,
} from "@/lib/availability";

const MODE_LABEL: Record<SlotState, string> = {
  available: "가능",
  maybe: "애매",
  unavail: "불가",
};

type CopyScope = "copy-all" | "copy-weekdays" | "copy-weekends";

export default function TimeSelectPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();

  const [vm, setVm] = useState<(InviteVM & { deadlineMs: number }) | null>(null);
  const [participant, setParticipant] = useState<StoredParticipant | null>(null);
  const [days, setDays] = useState<DayGroup[]>([]);
  const [activeDate, setActiveDate] = useState<string>("");
  const [mode, setMode] = useState<SlotState>("available");
  const [copyScope, setCopyScope] = useState<CopyScope>("copy-all");
  const [picks, setPicks] = useState<Record<number, SlotState>>({});
  const [draftSource, setDraftSource] = useState<DraftSource | null>(null);
  const [restored, setRestored] = useState(false);
  const verifyParticipant = useParticipantGuard(token, participant);
  const dateStrip = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastIndex: number;
    dragging: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const load = useCallback(async () => {
    const p = loadParticipant(token);
    if (!p) {
      // 등록 안 한 브라우저면 초대 진입으로 되돌림
      router.replace(`/invite/${token}`);
      return;
    }
    setLoading(true);
    setLoadError(null);
    setSubmitError(null);
    setClosed(false);
    try {
      const inviteDto = await fetchInvite(token);
      if (inviteDto.status !== "COLLECTING") {
        router.replace(`/invite/${token}`);
        return;
      }
      const deadlineMs = Date.parse(inviteDto.responseDeadline);
      if (Date.now() >= deadlineMs) {
        setClosed(true);
        return;
      }
      const invite = toInviteVM(inviteDto);
      const [dayGroups, myPicks] = await Promise.all([
        fetchSlots(invite.meetingId),
        fetchMyPicks(invite.meetingId, p.editToken, p.participantId),
      ]);
      if (!verifyParticipant(p)) return;
      const source = {
        key: `whenwe:draft:${invite.meetingId}:${p.participantId}`,
        saved: myPicks,
      };
      const initialPicks = restoreDraft(source, dayGroups);
      setDraftSource(source);
      setRestored(initialPicks !== myPicks);
      setParticipant(p);
      setVm({ ...invite, deadlineMs });
      setDays(dayGroups);
      setActiveDate(dayGroups[0]?.dateKey ?? "");
      setPicks(initialPicks);
    } catch (e) {
      // 회원(JWT) 경로에서 토큰이 없거나 만료면 로그인으로 유도(authGet 은 request() 밖에서
      // throw 라 자동 리다이렉트가 안 걸린다). 그 외는 일반 에러 + 재시도.
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        router.replace(`/login?redirect=${encodeURIComponent(`/invite/${token}/time-select`)}`);
        return;
      }
      if (e instanceof ApiError && e.code === "INVITE_TOKEN_EXPIRED") {
        setClosed(true);
        return;
      }
      setLoadError(getApiErrorMessage(e, "시간 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setLoading(false);
    }
  }, [token, router, verifyParticipant]);

  useEffect(() => {
    if (!draftSource || closed || loading) return;
    return persistDraft(draftSource, picks);
  }, [draftSource, picks, closed, loading]);

  useEffect(() => {
    // 초기 데이터 로드 함수는 재시도 버튼에서도 공유한다. 내부 setState 는 async fetch 결과 동기화용이다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!vm || closed) return;
    // 긴 조율 기간에도 브라우저 타이머의 최대 지연 시간을 넘기지 않는다.
    let timer: number;
    const checkDeadline = () => {
      window.clearTimeout(timer);
      const remaining = vm.deadlineMs - Date.now();
      if (remaining <= 0) setClosed(true);
      else timer = window.setTimeout(checkDeadline, Math.min(remaining, 86_400_000));
    };
    checkDeadline();
    document.addEventListener("visibilitychange", checkDeadline);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkDeadline);
    };
  }, [vm, closed]);

  // 참여자는 1시간 슬롯 단위로 응답하고, 백엔드가 소요시간만큼 연속 가능한 구간을 계산한다.
  const summary = useMemo(() => {
    let ok = 0, m = 0, x = 0, unanswered = 0;
    for (const d of days) {
      for (const slot of d.slots) {
        const s = picks[slot.slotId];
        if (s === "available") ok++;
        else if (s === "maybe") m++;
        else if (s === "unavail") x++;
        else unanswered++;
      }
    }
    return { ok, m, x, total: ok + m + x, unanswered };
  }, [days, picks]);

  const editing = draftSource && Object.keys(draftSource.saved).length > 0;
  const scrollDates = (direction: number) => {
    const strip = dateStrip.current;
    if (strip) strip.scrollBy({ left: direction * (strip.clientWidth - 74), behavior: "smooth" });
  };

  const activeDay = days.find((d) => d.dateKey === activeDate);
  const activeDayHasPicks = activeDay?.slots.some((slot) => picks[slot.slotId] !== undefined) ?? false;

  const dayCounts = (dateKey: string) => {
    const d = days.find((g) => g.dateKey === dateKey);
    const counts = { available: 0, maybe: 0, unavailable: 0 };
    if (!d) return counts;
    for (const slot of d.slots) {
      const state = picks[slot.slotId];
      if (state === "available") counts.available++;
      else if (state === "maybe") counts.maybe++;
      else if (state === "unavail") counts.unavailable++;
    }
    return counts;
  };

  const onTapSlot = (slot: DaySlot) => {
    if (suppressClickRef.current) return;
    setPicks((prev) => {
      const next = { ...prev };
      if (prev[slot.slotId] === mode) delete next[slot.slotId];
      else next[slot.slotId] = mode;
      return next;
    });
  };

  const onDragStart = (event: React.PointerEvent<HTMLDivElement>) => {
    // 터치 기기에서는 탭만 선택하고, 세로 스와이프는 스크롤로 사용한다.
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const slot = (event.target as HTMLElement).closest<HTMLElement>("[data-window-key]");
    const key = slot?.dataset.windowKey;
    if (!key || !activeDay) return;
    const index = activeDay.slots.findIndex((item) => String(item.slotId) === key);
    if (index < 0) return;

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastIndex: index,
      dragging: false,
    };
  };

  const onDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || event.buttons !== 1) return;

    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.dragging && moved < 8) return;

    const slot = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-window-key]");
    const key = slot?.dataset.windowKey;
    if (!key || !activeDay) return;
    const index = activeDay.slots.findIndex((item) => String(item.slotId) === key);
    if (index < 0 || index === drag.lastIndex) return;

    if (!drag.dragging) {
      drag.dragging = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    // 빠른 드래그에서 이벤트가 건너뛴 시간까지 연속으로 칠한다.
    const slots = activeDay.slots.slice(Math.min(index, drag.lastIndex), Math.max(index, drag.lastIndex) + 1);
    drag.lastIndex = index;
    setPicks((prev) => {
      const next = { ...prev };
      for (const item of slots) next[item.slotId] = mode;
      return next;
    });
  };

  const onDragEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.dragging) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onQuick = (
    kind: "reset" | "clear-day" | "fill-day" | CopyScope,
  ) => {
    if (kind === "reset" && !window.confirm("모든 날짜의 선택을 지울까요?")) return;
    setPicks((prev) => {
      if (kind === "reset") return {};
      const next = { ...prev };
      if (kind === "clear-day") {
        activeDay?.slots.forEach((slot) => delete next[slot.slotId]);
        return next;
      }
      if (kind.startsWith("copy-")) {
        const pattern = new Map(
          activeDay?.slots.map((slot) => [slot.timeLabel, prev[slot.slotId]]) ?? [],
        );
        days
          .filter((day) => {
            if (day.dateKey === activeDate) return false;
            if (kind === "copy-weekdays") return !day.weekend;
            if (kind === "copy-weekends") return day.weekend;
            return true;
          })
          .forEach((day) => day.slots.forEach((slot) => {
            const state = pattern.get(slot.timeLabel);
            if (state) next[slot.slotId] = state;
            else delete next[slot.slotId];
          }));
        return next;
      }
      activeDay?.slots.forEach((slot) => (next[slot.slotId] = mode));
      return next;
    });
  };

  const handleSubmit = async () => {
    if (summary.total === 0 || submitting || !vm || !participant) return;
    if (!verifyParticipant(participant)) return;
    if (closed || Date.now() >= vm.deadlineMs) {
      setClosed(true);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitAvailability(vm.meetingId, participant.editToken, participant.participantId, picks);
      if (draftSource) {
        try {
          sessionStorage.removeItem(draftSource.key);
        } catch {
          // 저장소가 차단된 경우에도 제출 완료 화면으로 이동한다.
        }
      }
      if (verifyParticipant(participant)) router.push(`/invite/${token}/submitted`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        router.replace(`/login?redirect=${encodeURIComponent(`/invite/${token}/time-select`)}`);
        return;
      }
      setSubmitting(false);
      if (e instanceof ApiError && e.code === "RESPONSE_DEADLINE_PASSED") {
        setClosed(true);
        return;
      }
      setSubmitError(getApiErrorMessage(e, "제출에 실패했어요. 잠시 후 다시 시도해 주세요."));
    }
  };

  if (loading) {
    return (
      <div className="screen white">
        <div className="scroll center">
          <p className="t-body2">불러오는 중…</p>
        </div>
      </div>
    );
  }

  if ((closed && !submitting) || loadError || !vm) {
    return (
      <div className="screen white">
        <div className="scroll" style={{ padding: "48px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 16, textAlign: "center" }}>
          <p role="alert" className="t-body2">
            {closed ? "응답이 마감되어 더 이상 제출할 수 없어요." : loadError ?? "시간 정보를 불러오지 못했어요."}
          </p>
          {!closed && (
            <button className="btn outline" onClick={() => { void load(); }}>
              다시 시도
            </button>
          )}
          <button
            style={{ background: "transparent", border: "none", color: "var(--color-text-muted)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
            onClick={() => router.push(`/invite/${token}`)}
          >
            초대 페이지로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar
        title={vm.title}
        onBack={() => router.back()}
        right={<span className="pill ok" style={{ marginRight: 12 }}>● 응답 수집 중</span>}
      />

      {/* Meeting summary strip */}
      <div style={{
        padding: "12px 20px",
        background: "var(--color-surface)",
        borderBottom: "1px solid var(--color-line)",
        display: "flex", flexDirection: "column", gap: 6,
      }}>
        <div className="t-body2" style={{ color: "var(--color-text-2)" }}>
          {vm.periodLabel} · 예상 <b style={{ color: "var(--color-text)" }}>{vm.durationLabel}</b> · 마감{" "}
          <b style={{ color: "var(--color-text)" }}>{vm.deadlineLabel}</b>
        </div>
        <div className="t-body2" style={{ overflowWrap: "anywhere" }}>
          <b>{participant?.guestName}</b>님으로 참여 중 · {participant?.editToken === null ? "회원" : "비회원"}
        </div>
        {restored && <p role="status" className="t-cap">이 탭에 임시 저장된 선택을 불러왔어요.</p>}
      </div>

      {/* Date tabs */}
      {days.length > 0 && (
        <div style={{
          display: "flex", alignItems: "center", gap: 4, padding: "8px 12px",
          background: "var(--color-surface)", borderBottom: "1px solid var(--color-line)",
        }}>
          {days.length > 3 && (
            <button type="button" className="chip" style={{ padding: 6 }} aria-label="이전 날짜 보기" onClick={() => scrollDates(-1)}>
              <ChevronLeft size={20} />
            </button>
          )}
          <div ref={dateStrip} style={{ display: "flex", gap: 6, overflowX: "auto", flex: 1 }}>
            {days.map((d) => (
              <DateTab
                key={d.dateKey}
                label={d.label} weekday={d.weekday}
                active={activeDate === d.dateKey}
                counts={dayCounts(d.dateKey)}
                onClick={() => setActiveDate(d.dateKey)}
              />
            ))}
          </div>
          {days.length > 3 && (
            <button type="button" className="chip" style={{ padding: 6 }} aria-label="다음 날짜 보기" onClick={() => scrollDates(1)}>
              <ChevronRight size={20} />
            </button>
          )}
        </div>
      )}

      {/* Scrollable body */}
      {days.length === 0 ? (
        <div className="scroll" style={{ padding: "48px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
          <p className="t-body2">고를 수 있는 시간 블록이 없어요.</p>
          <button
            style={{ background: "transparent", border: "none", color: "var(--color-text-muted)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
            onClick={() => router.push(`/invite/${token}`)}
          >
            초대 페이지로 돌아가기
          </button>
        </div>
      ) : (
        <div className="scroll" inert={submitting} style={{ padding: "16px 20px 24px", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="t-cap">상태를 고른 뒤 시간을 눌러 주세요. 다시 누르면 선택이 해제돼요.</div>
            <ModeToggle value={mode} onChange={setMode} />
          </div>

          <div style={{
            display: "flex", flexDirection: "column", gap: 12,
            padding: 14, borderRadius: 16,
            background: "var(--color-surface)", border: "1px solid var(--color-line)",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div>
                <div className="t-body2" style={{ fontWeight: 800 }}>빠른 설정</div>
                <div className="t-cap">현재 날짜를 먼저 완성한 뒤 다른 날짜에 복사하세요.</div>
              </div>
              <button
                type="button"
                disabled={summary.total === 0}
                onClick={() => onQuick("reset")}
                style={{
                  flexShrink: 0, border: 0, background: "transparent", padding: "6px 0",
                  color: "var(--color-error)", font: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer",
                }}
              >
                전체 초기화
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button className="chip" style={{ justifyContent: "center" }} onClick={() => onQuick("fill-day")}>
                {activeDay?.label} 전체 {MODE_LABEL[mode]}
              </button>
              <button className="chip" style={{ justifyContent: "center" }} onClick={() => onQuick("clear-day")}>
                현재 날짜 지우기
              </button>
            </div>

            <div style={{ height: 1, background: "var(--color-line)" }} />

            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <label htmlFor="copy-scope" className="t-cap" style={{ fontWeight: 700 }}>현재 날짜 선택 일괄 적용</label>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 8 }}>
                <select
                  id="copy-scope"
                  className="input"
                  value={copyScope}
                  onChange={(event) => setCopyScope(event.target.value as CopyScope)}
                  style={{ minWidth: 0 }}
                >
                  <option value="copy-all">모든 날짜에</option>
                  <option value="copy-weekdays">평일에만</option>
                  <option value="copy-weekends">주말에만</option>
                </select>
                <button className="chip" style={{ justifyContent: "center", paddingInline: 18, height: 48, borderRadius: "var(--radius-md)" }} onClick={() => onQuick(copyScope)} disabled={!activeDayHasPicks}>
                  적용
                </button>
              </div>
            </div>
          </div>

          <div className="divider" />

          <div
            className="slot-grid"
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            onLostPointerCapture={onDragEnd}
            onDragStart={(event) => event.preventDefault()}
            style={{ gridTemplateColumns: "1fr", touchAction: "pan-y" }}
          >
            {activeDay?.slots.map((slot) => (
              <TimeSlot
                key={slot.slotId}
                windowKey={String(slot.slotId)}
                time={slot.timeLabel}
                state={picks[slot.slotId] ?? null}
                onTap={() => onTapSlot(slot)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Sticky bottom CTA */}
      <div className="bottom-bar">
        {submitError && (
          <div role="alert" className="t-cap" style={{ color: "var(--color-error)", fontWeight: 600 }}>{submitError}</div>
        )}
        {days.length > 0 && (
          <p className="t-cap" role="status">
            {summary.unanswered > 0
              ? `아직 ${summary.unanswered}칸이 비어 있어요. 빈칸은 미응답으로 남아요.`
              : "모든 시간에 응답했어요."}
          </p>
        )}
        <div className="summary">
          <span>선택한 시간 <b>{summary.total}개</b></span>
          <span>가능 {summary.ok} · 애매 {summary.m} · 불가 {summary.x}</span>
        </div>
        <Button block primary onClick={handleSubmit} disabled={summary.total === 0 || submitting}>
          {submitting ? "제출 중…" : editing ? "수정 완료" : "제출하기"}
        </Button>
      </div>
    </div>
  );
}

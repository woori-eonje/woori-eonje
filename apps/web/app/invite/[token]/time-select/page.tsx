"use client";

import { Fragment, useState, useMemo, useEffect, use, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import styles from "./select.module.css";
import { Logo } from "@/components/primitives";
import { ConfirmAction } from "@/components/ConfirmAction";
import { CopyScopePicker } from "@/components/time-select/CopyScopePicker";
import { markSubmission } from "../submission";
import { useInviteDeadline } from "../useInviteDeadline";
import { useParticipantGuard } from "@/components/time-select/useParticipantGuard";
import { persistDraft, restoreDraft, type DraftSource } from "@/components/time-select/draft";
import { comparePicks, copyDay, type CopyScope, type Picks } from "@/components/time-select/picks";
import { TopBar, Button } from "@/components/primitives";
import { DateTab } from "@/components/time-select/DateTab";
import { TimeSlot } from "@/components/time-select/TimeSlot";
import { WeeklyPattern } from "@/components/time-select/WeeklyPattern";
import { ModeToggle } from "@/components/time-select/ModeToggle";
import type { SlotState } from "@/types/meeting";
import { slotIds } from "@/lib/meetingTime";
import { ApiError } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/errors";
import { fetchInvite, toInviteVM, type InviteVM } from "@/lib/invite";
import { draftKey, restoreStoredParticipant, type StoredParticipant } from "@/lib/participant";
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



export default function TimeSelectPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();

  const [vm, setVm] = useState<(InviteVM & { deadlineMs: number; startHour: number }) | null>(null);
  const [participant, setParticipant] = useState<StoredParticipant | null>(null);
  const [days, setDays] = useState<DayGroup[]>([]);
  const [activeDate, setActiveDate] = useState<string>("");
  const [mode, setMode] = useState<SlotState>("available");
  const [pending, setPending] = useState<{ next: Picks; changed: number; removed: number; reset?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<{ selection: Picks; message: string } | null>(null);
  const [copyScope, setCopyScope] = useState<CopyScope>("copy-all");
  const [picks, setPicks] = useState<Record<number, SlotState>>({});
  const [overwrite, setOverwrite] = useState(false);
  const [latest, setLatest] = useState<Awaited<ReturnType<typeof fetchMyPicks>> | null>(null);
  const [slotsChanged, setSlotsChanged] = useState(false);
  const [otherSave, setOtherSave] = useState(false);
  const [draftSource, setDraftSource] = useState<DraftSource | null>(null);
  const [restored, setRestored] = useState(false);
  const verifyParticipant = useParticipantGuard(token, participant, vm?.meetingId);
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

  const channelName = vm && participant ? `whenwe:availability:${vm.meetingId}:${participant.participantId}` : null;
  useEffect(() => {
    if (!channelName || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = () => setOtherSave(true);
    return () => channel.close();
  }, [channelName]);

  const load = useCallback(async (discardDraft = false) => {
    setPending(null);
    setFeedback(null);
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
      const p = await restoreStoredParticipant(invite.meetingId, token);
      if (!p) {
        router.replace(`/invite/${token}`);
        return;
      }
      const [dayGroups, { picks: myPicks, version }] = await Promise.all([
        fetchSlots(invite.meetingId),
        fetchMyPicks(invite.meetingId, p.editToken, p.participantId),
      ]);
      if (!verifyParticipant(p, invite.meetingId)) return;
      const source = {
        key: draftKey(invite.meetingId, p.participantId),
        saved: myPicks,
        version,
      };
      // 새 후보를 직접 불러온 경우에만 임시 선택을 초기화한다. 조회 실패 시에는 보존한다.
      const initialPicks = discardDraft ? myPicks : restoreDraft(source, dayGroups);
      setSlotsChanged(false);
      setLatest(null);
      setOtherSave(false);
      setDraftSource(source);
      setRestored(initialPicks !== myPicks);
      setParticipant(p);
      setVm({ ...invite, deadlineMs, startHour: Number(inviteDto.availableStartTime.slice(0, 2)) });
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

  // 모임장이 마감을 연장했을 수 있어 기존 마감 시점에 다시 조회한다.
  useInviteDeadline(loading || closed || submitting || loadError ? undefined : vm?.deadlineMs, () => {
    void load();
  });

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
    const answeredDays = days.filter(d => d.slots.some(s => picks[s.slotId])).length;
    return { answeredDays, ok, m, x, total: ok + m + x, unanswered };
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
    // 오전·오후 구분선이 있어 인덱스만으로는 같은 행/열을 판별할 수 없다.
    const cells = event.currentTarget.querySelectorAll<HTMLElement>("[data-window-key]");
    const start = cells[drag.lastIndex];
    const end = cells[index];
    if (!start || !end) return;
    const slots = activeDay.slots.filter((_, i) => {
      if (i === drag.lastIndex || i === index) return true;
      if (i < Math.min(index, drag.lastIndex) || i > Math.max(index, drag.lastIndex)) return false;
      const cell = cells[i];
      return (start.offsetTop === end.offsetTop && cell.offsetTop === start.offsetTop)
        || (start.offsetLeft === end.offsetLeft && cell.offsetLeft === start.offsetLeft);
    });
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

  function applyQuick(next: Picks, message: string) {
    setPicks(next);
    setFeedback({ selection: next, message });
    setPending(null);
  }

  const onQuick = (
    kind: "reset" | "clear-day" | "fill-day" | CopyScope,
  ) => {
    if (!activeDay || submitting || latest || slotsChanged) return;
    if (kind === "reset") {
      setPending({ next: {}, changed: 0, removed: 0, reset: true });
      return;
    }
    if (kind === "clear-day" || kind === "fill-day") {
      const next = { ...picks };
      for (const { slotId } of activeDay.slots) {
        if (kind === "clear-day") delete next[slotId];
        else next[slotId] = mode;
      }
      applyQuick(next, kind === "clear-day" ? "현재 날짜의 선택을 지웠어요." : activeDay.label + " 전체를 " + MODE_LABEL[mode] + " 상태로 표시했어요.");
      return;
    }
    const { next, changed, removed } = copyDay(days, activeDay, picks, kind, overwrite);
    if (changed || removed) {
      setPending({ next, changed, removed });
      return;
    }
    const added = Object.keys(next).length - Object.keys(picks).length;
    applyQuick(next, added ? added + "칸에 복사했어요." : "복사할 빈칸이 없어요.");
  };

  const comparison = latest && draftSource ? comparePicks(draftSource.saved, picks, latest.picks) : null;
  const resolveChanges = (selection: Picks) => {
    if (!latest || !draftSource) return;
    setDraftSource({ ...draftSource, saved: latest.picks, version: latest.version });
    setPending(null);
    setFeedback(null);
    setPicks(selection);
    setLatest(null);
    setOtherSave(false);
    setRestored(false);
  };

  const handleSubmit = async () => {
    if (summary.total === 0 || submitting || !vm || !participant || !draftSource || !channelName || latest || slotsChanged) return;
    if (!verifyParticipant(participant, vm.meetingId)) return;
    if (closed || Date.now() >= vm.deadlineMs) {
      void load();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const save = async () => {
        if (!verifyParticipant(participant, vm.meetingId)) return false;
        const [current, currentDays] = await Promise.all([
          fetchMyPicks(vm.meetingId, participant.editToken, participant.participantId),
          fetchSlots(vm.meetingId),
        ]);
        if (!verifyParticipant(participant, vm.meetingId)) return false;
        if (Date.now() >= vm.deadlineMs) {
          void load();
          return false;
        }
        if (slotIds(currentDays) !== slotIds(days)) {
          setSlotsChanged(true);
          return false;
        }
        if (current.version !== draftSource.version || comparePicks(draftSource.saved, picks, current.picks).remoteChanges.length) {
          setLatest(current);
          return false;
        }
        try {
          const result = await submitAvailability(vm.meetingId, participant.editToken, participant.participantId, picks, draftSource.version);
          setDraftSource({ ...draftSource, saved: picks, version: result.version });
          return true;
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== "AVAILABILITY_CONFLICT") throw error;
          const fresh = await fetchMyPicks(vm.meetingId, participant.editToken, participant.participantId);
          if (verifyParticipant(participant, vm.meetingId)) setLatest(fresh);
          return false;
        }
      };
      const saved = navigator.locks ? await navigator.locks.request(channelName, save) : await save();
      if (!saved) {
        setSubmitting(false);
        return;
      }
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(channelName);
        channel.postMessage("saved");
        channel.close();
      }
      if (draftSource) {
        try {
          sessionStorage.removeItem(draftSource.key);
        } catch {
          // 저장소가 차단된 경우에도 제출 완료 화면으로 이동한다.
        }
      }
      if (!verifyParticipant(participant, vm.meetingId)) return;
      markSubmission(token, !!editing);
      router.push(`/invite/${token}/submitted`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        router.replace(`/login?redirect=${encodeURIComponent(`/invite/${token}/time-select`)}`);
        return;
      }
      setSubmitting(false);
      if (e instanceof ApiError && e.code === "PARTICIPANT_EDIT_TOKEN_INVALID") {
        setLoadError(getApiErrorMessage(e, "초대 링크에서 다시 참여해 주세요."));
        return;
      }
      if (e instanceof ApiError && e.code === "RESPONSE_DEADLINE_PASSED") {
        setClosed(true);
        return;
      }
      if (e instanceof ApiError && e.code === "SLOTS_CHANGED") {
        setSlotsChanged(true);
        return;
      }
      if (e instanceof ApiError && e.code === "MEETING_NOT_FOUND") {
        const currentDays = await fetchSlots(vm.meetingId).catch(() => null);
        if (currentDays && slotIds(currentDays) !== slotIds(days)) {
          setSlotsChanged(true);
          return;
        }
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
    <main className={styles.page}>
      <div className={styles.brand}><Logo /></div>
      <div className={styles.layout}>
      <section className={styles.intro}>
        <TopBar title={vm.title} onBack={() => router.back()} />
        <div className={styles.meta}>
          <p>{vm.periodLabel} · {vm.durationLabel}</p>
          <p><b>{participant?.guestName}</b>님으로 참여 중 · {participant?.editToken === null ? "회원" : "비회원"}　{vm.deadlineLabel} 마감</p>
        {otherSave && !latest && <p role="status" className="t-cap">다른 탭에서 응답을 저장했어요. 제출 전에 변경 내용을 확인할 수 있어요.</p>}
        {restored && <p role="status" className="t-cap">이 탭에 임시 저장된 선택을 불러왔어요.</p>}
      </div>

      </section>
      <section className={styles.picker}>
        <div className={styles.heading}><h1>언제 만날 수 있어요?</h1><span className="pill ok">{editing ? "응답 수정 중" : "● 응답 수집 중"}</span></div>
      {days.length > 0 && <div className={styles.week} inert={submitting || !!latest || slotsChanged}>
        <h2><span>1</span>날짜 선택</h2>
        {editing && !feedback && picks === draftSource.saved && (
          <p role="status" className={styles.feedback}>저장한 응답 {Object.keys(picks).length}칸을 불러왔어요.</p>
        )}
        <WeeklyPattern key={draftSource?.version} days={days} startHour={vm.startHour} picks={picks} onApply={setPicks} />
      </div>}

      {/* Date tabs */}
      {days.length > 0 && (
        <div className={styles.dates}>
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
        <div className={styles.controls} inert={submitting || !!latest || slotsChanged}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2><span>2</span>응답 상태 선택</h2>
            <ModeToggle value={mode} onChange={setMode} />
          </div>

          <div className={styles.quick}>
            <h2><span>3</span>가능한 시간을 눌러 주세요</h2>
          <details>
            <summary className="t-body2">빠른 설정</summary>
          <div style={{
            display: "flex", flexDirection: "column", gap: 12,
            padding: 14, borderRadius: 16,
            background: "var(--color-surface)", border: "1px solid var(--color-line)",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div>
                <div className="t-cap"><b>{activeDay?.label} 시간 설정</b></div>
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
              <label htmlFor="copy-scope" className="t-cap" style={{ fontWeight: 700 }}>이날의 응답을 다른 날짜에 복사</label>
              <label className="t-cap">
                <input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} /> 기존 응답 덮어쓰기
              </label>
              <p className="t-cap">{overwrite ? "현재 날짜의 빈칸도 복사돼요." : "다른 날짜의 빈칸만 채워요."}</p>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 8 }}>
                <CopyScopePicker value={copyScope} onChange={setCopyScope} />
                <button className="chip" style={{ justifyContent: "center", paddingInline: 18, height: 48, borderRadius: "var(--radius-md)" }} onClick={() => onQuick(copyScope)} disabled={!activeDayHasPicks}>
                  적용
                </button>
              </div>
            </div>
          </div>

          </details>
          {feedback?.selection === picks && <p className={styles.feedback} role="status">{feedback.message}</p>}
          </div>
          <p className="t-cap">여러 칸을 선택할 수 있어요. 다시 누르면 해제돼요.</p>

          <div
            className="slot-grid"
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            onLostPointerCapture={onDragEnd}
            onDragStart={(event) => event.preventDefault()}
            style={{ touchAction: "pan-y" }}
          >
            {activeDay?.slots.map((slot, index, slots) => (
              <Fragment key={slot.slotId}>
                {(index === 0 || (slots[index - 1].hour < 12 && slot.hour >= 12)) && (
                  <div className={styles.period}>{slot.hour < 12 ? "오전" : "오후"}</div>
                )}
              <TimeSlot
                key={slot.slotId}
                windowKey={String(slot.slotId)}
                time={slot.timeLabel}
                state={picks[slot.slotId] ?? null}
                onTap={() => onTapSlot(slot)}
              />
              </Fragment>
            ))}
          </div>
        </div>
      )}
      </section>
      {pending && !slotsChanged && !latest && (
        <ConfirmAction title={pending.reset ? "모든 날짜의 선택을 지울까요?" : "기존 응답을 덮어쓸까요?"}
          action={pending.reset ? "전체 초기화" : "덮어쓰기"} onCancel={() => setPending(null)}
          onConfirm={() => applyQuick(pending.next, pending.reset ? "모든 선택을 지웠어요." : "기존 응답에 덮어썼어요.")}>
          {pending.reset ? <>다른 날짜에 고른 <strong>모든 선택</strong>이 지워져요. 제출한 응답은 수정 완료를 눌러야 바뀌어요.</> : <>
            기존 응답 {pending.changed}칸이 바뀌고 <strong>{pending.removed}칸이 지워져요.</strong>
            <ul>
              {days.flatMap(day => day.slots.filter(s => picks[s.slotId] && picks[s.slotId] !== pending.next[s.slotId])
                .map(({ slotId, timeLabel }) => (
                  <li key={slotId}>{day.label} {timeLabel} · {MODE_LABEL[picks[slotId]]} → {MODE_LABEL[pending.next[slotId]] ?? "미응답"}</li>
                )))}
            </ul>
            덮어쓰지 않은 시간은 원래대로 남아요.
          </>}
        </ConfirmAction>
      )}
      <div className="bottom-bar" style={latest ? { maxHeight: "50dvh", overflowY: "auto" } : undefined}>
        {slotsChanged && (
          <div role="alert">
            <p className="t-body2">후보 시간이 바뀌어 제출을 멈췄어요. 새로 불러오면 지금 선택한 내용은 초기화돼요.</p>
            <Button outline onClick={() => void load(true)}>최신 후보 시간 불러오기</Button>
          </div>
        )}
        {latest && comparison && (
          <div role="alert" style={{ display: "grid", gap: 8 }}>
            <strong className="t-body2">다른 곳에서 응답이 바뀌어 제출을 멈췄어요.</strong>
            <div className="t-cap" style={{ maxHeight: "15dvh", overflowY: "auto" }}>
              {!comparison.remoteChanges.length && <p>다른 곳에서 같은 응답을 다시 저장했어요.</p>}
              {days.flatMap(day => day.slots.filter(s => comparison.remoteChanges.includes(s.slotId)).map(({ slotId, timeLabel }) => (
                <p key={slotId}>{day.label} {timeLabel} · 최신 {MODE_LABEL[latest.picks[slotId]] ?? "미응답"}
                  {comparison.conflicts.includes(slotId) && ` / 이 탭 ${MODE_LABEL[picks[slotId]] ?? "미응답"}`}</p>
              )))}
            </div>
            <p className="t-cap">합치면 겹치는 칸은 이 탭의 선택을 사용해요. 결과를 확인하고 다시 제출해 주세요.</p>
            <Button outline onClick={() => resolveChanges(comparison.combined)}>최신 응답과 내 변경 합치기</Button>
            <button className="chip" onClick={() => resolveChanges(latest.picks)}>이 탭의 변경을 버리고 최신 응답 사용</button>
          </div>
        )}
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
          <span>{summary.total} / {summary.total + summary.unanswered}칸 응답</span>
          <span>○ 가능 {summary.ok}　△ 애매 {summary.m}　× 불가 {summary.x}</span>
        </div>
        <progress aria-label="응답 진행률" max={Math.max(1, summary.total + summary.unanswered)} value={summary.total} />
        <Button block primary onClick={handleSubmit} disabled={summary.total === 0 || submitting || !!latest || slotsChanged}>
          {submitting ? "제출 중…" : editing ? "수정 완료" : "제출하기"}
        </Button>
      </div>
    </div>
    </main>
  );
}

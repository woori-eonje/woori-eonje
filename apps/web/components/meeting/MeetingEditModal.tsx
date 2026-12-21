"use client";

import { useState, useEffect, useRef } from "react";
import { addDays, differenceInCalendarDays, eachDayOfInterval, startOfDay } from "date-fns";
import { formatInTimeZone, toZonedTime } from "date-fns-tz";
import { Button } from "@/components/primitives";
import { HourSelect } from "@/components/meeting/HourSelect";
import { DeadlineTime } from "@/components/meeting/DeadlineTime";
import { deadlineError, deadlineISO, firstCandidate, slotIds, timeRangeError, toYMD } from "@/lib/meetingTime";
import { DatePicker } from "@/components/ui/date-picker";
import { fetchSlots } from "@/lib/availability";
import { getApiErrorMessage } from "@/lib/errors";
import { meetingInfoChanges } from "@/lib/meetingInfo";
import { ApiError, getToken } from "@/lib/api";
import { meetingFieldsChanged } from "@/lib/participantSync";
import { getMeeting, updateMeeting, updateMeetingInfo } from "@/lib/meetings";
import type { MeetingCategory, MeetingDetail } from "@whenwe/types";

const CATEGORIES: { id: MeetingCategory; label: string }[] = [
  { id: "FRIEND", label: "친구 모임" },
  { id: "STUDY", label: "스터디" },
  { id: "BUSINESS", label: "비즈니스" },
];
const DURATIONS = [1, 2, 3, 4, 5];

export function MeetingEditModal({
  meeting,
  onClose,
  onUpdated,
}: {
  meeting: MeetingDetail;
  onClose: () => void;
  onUpdated: (m: MeetingDetail) => void;
}) {
  const [original] = useState(meeting);
  const partial = original.respondedCount > 0;
  const blocked = meeting.status !== "COLLECTING" ? "응답이 마감되어 저장할 수 없어요."
    : partial !== (meeting.respondedCount > 0) ? "응답 현황이 바뀌어 수정 가능한 항목이 달라졌어요. 작성한 내용을 복사하고 수정창을 다시 열어 주세요."
    : meetingFieldsChanged(original, meeting)
      ? "다른 곳에서 모임을 수정했어요. 작성한 내용을 복사하고 수정창을 다시 열어 주세요."
      : null;
  const [title, setTitle] = useState(meeting.title);
  const [desc, setDesc] = useState(meeting.description ?? "");
  const [category, setCategory] = useState<MeetingCategory>(meeting.category);
  const [from, setFrom] = useState<Date | undefined>(new Date(`${meeting.startDate}T00:00:00`));
  const [to, setTo] = useState<Date | undefined>(new Date(`${meeting.endDate}T00:00:00`));
  const [due, setDue] = useState<Date | undefined>(() => startOfDay(toZonedTime(meeting.responseDeadline, "Asia/Seoul")));
  const [dueTime, setDueTime] = useState(() => formatInTimeZone(meeting.responseDeadline, "Asia/Seoul", "HH:mm"));
  const originalSlots = useRef("");
  const [specificDates, setSpecificDates] = useState<string[] | null>(null);
  const [datesLoading, setDatesLoading] = useState(true);
  const [datesError, setDatesError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [startTime, setStartTime] = useState(meeting.availableStartTime);
  const [endTime, setEndTime] = useState(meeting.availableEndTime);
  const [duration, setDuration] = useState(meeting.durationHours);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 상세 조회에는 특정 날짜 목록이 없어 기존 슬롯에서 복원한다.
  // 목록을 확인하기 전에는 저장(모든 날짜 슬롯 재생성)을 허용하지 않는다.
  useEffect(() => {
    let active = true;
    fetchSlots(original.meetingId)
      .then((days) => {
        if (!active) return;
        if (days.length === 0) {
          setDatesError(true);
          return;
        }
        originalSlots.current = slotIds(days);
        const count = differenceInCalendarDays(original.endDate, original.startDate) + 1;
        setSpecificDates(days.length < count ? days.map((day) => day.dateKey) : null);
      })
      .catch(() => { if (active) setDatesError(true); })
      .finally(() => { if (active) setDatesLoading(false); });
    return () => { active = false; };
  }, [original, retry]);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  const now = toZonedTime(new Date(), "Asia/Seoul");
  const today = startOfDay(now);
  const minDue = now.getHours() === 23 && now.getMinutes() === 59 ? addDays(today, 1) : today;
  const maxEnd = from && addDays(from, 29);
  const dateOptions = from && to ? eachDayOfInterval({ start: from, end: to }).map(toYMD) : [];
  const dates = specificDates?.filter((date) => dateOptions.includes(date));
  const rangeError = timeRangeError(startTime, endTime, duration);
  const first = firstCandidate(from, dates);
  const sameDay = !!first && !!due && due.getTime() === first.getTime();
  const deadline = due ? deadlineISO(due, dueTime) : "";
  const changes = meetingInfoChanges(meeting, title, desc, deadline);
  const checkDeadline = !partial || changes.responseDeadline !== undefined;
  const timeError = checkDeadline && first && due && !rangeError && !datesLoading
    ? due > first ? "첫 후보일 또는 그 이전으로 마감일을 바꿔 주세요."
      : deadlineError(deadline, first, startTime, new Date().getTime())
    : null;
  const valid = !conflict && !blocked && title.trim().length >= (partial ? 1 : 2) && !!from && !!to && !!first && !!due
    && (!partial || Object.keys(changes).length > 0)
    && (!checkDeadline || (!datesLoading && !datesError && !timeError && !rangeError));

  function changePeriod(start?: Date, end?: Date) {
    const nextEnd = start && end && end >= start && end <= addDays(start, 29) ? end : undefined;
    setFrom(start);
    setTo(nextEnd);
    if (!nextEnd || (due && due > nextEnd)) setDue(undefined);
  }

  async function handleSave() {
    if (!valid || saving) return;
    if (new Date().getTime() >= Date.parse(meeting.responseDeadline)) {
      setError("응답 마감 시각이 지나 수정할 수 없어요.");
      return;
    }
    const issue = checkDeadline && deadlineError(deadline, first, startTime);
    if (issue) {
      setError(issue);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const account = getToken();
      const [current, currentSlots] = await Promise.all([
        getMeeting(original.meetingId), partial ? null : fetchSlots(original.meetingId),
      ]);
      if (!account || getToken() !== account || current.status !== "COLLECTING" ||
          Date.parse(current.responseDeadline) <= new Date().getTime() ||
          partial !== (current.respondedCount > 0) || meetingFieldsChanged(original, current) ||
          (currentSlots && slotIds(currentSlots) !== originalSlots.current)) {
        setConflict(true);
        setError("모임 정보나 후보 시간이 바뀌었거나 응답이 마감됐어요. 작성한 내용을 복사하고 모임을 다시 확인해 주세요.");
        setSaving(false);
        return;
      }
      const expectedVersion = original.version;
      if (!Number.isSafeInteger(expectedVersion)) throw new Error("Missing meeting version");
      const updated = partial ? await updateMeetingInfo(meeting.meetingId, { ...changes, expectedVersion }) : await updateMeeting(meeting.meetingId, {
        expectedVersion,
        title: title.trim(),
        description: desc.trim() || null,
        category,
        startDate: toYMD(from),
        endDate: toYMD(to),
        availableStartTime: startTime,
        availableEndTime: endTime,
        durationHours: duration,
        responseDeadline: deadline,
        ...(dates ? { dates } : {}),
      });
      onUpdated(updated);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && ["MEETING_EDIT_CONFLICT", "MEETING_NOT_EDITABLE", "RESPONSE_ALREADY_EXISTS"].includes(e.code)) {
        setConflict(true);
      }
      setError(getApiErrorMessage(e, "수정 중 오류가 생겼어요."));
      setSaving(false);
    }
  }

  const field = (label: string, node: React.ReactNode) => (
    <div role="group" aria-label={label} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 700 }}>{label}</span>
      {node}
    </div>
  );

  return (
    <dialog ref={dialog} aria-labelledby="edit-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !dialog.current?.querySelector('[data-state="open"]')) onClose();
      }}
      onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}
      style={{ border: 0, padding: 0, margin: "auto", width: "min(420px, 92vw)", borderRadius: 20, color: "var(--color-text)" }}
    >
      <div
        inert={saving}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--color-surface)", borderRadius: 20,
          padding: 24, width: "100%", maxWidth: 420,
          maxHeight: "min(85dvh, 100%)", overflowY: "auto", overscrollBehavior: "contain",
          display: "flex", flexDirection: "column", gap: 14,
          boxShadow: "0 12px 40px rgba(0,0,0,0.18)",
        }}
      >
        {blocked && <p role="alert" className="t-body2">{blocked}</p>}
        <h3 id="edit-modal-title" style={{ margin: 0, fontSize: 18, fontWeight: 800, letterSpacing: "-0.025em" }}>모임 수정</h3>

        {field("모임명", (
          <input aria-label="모임명" className="input" value={title} maxLength={24} onChange={(e) => setTitle(e.target.value)} />
        ))}
        {field("한 줄 설명", (
          <input aria-label="한 줄 설명" className="input" value={desc} maxLength={60} onChange={(e) => setDesc(e.target.value)} placeholder="설명 (선택)" />
        ))}
        {datesLoading && <p role="status" className="t-cap">기존 후보 날짜를 확인하고 있어요.</p>}
        {datesError && (
          <div role="alert">
            <p className="t-cap">기존 후보 날짜를 불러오지 못했어요.</p>
            <Button size="sm" outline onClick={() => {
              setDatesLoading(true);
              setDatesError(false);
              setRetry((n) => n + 1);
            }}>다시 시도</Button>
          </div>
        )}
        {partial ? (
          <div className="t-body2" style={{ background: "var(--color-primary-soft)", borderRadius: 12, padding: 12 }}>
            <strong>이미 {meeting.respondedCount}명이 응답했어요.</strong>
            <p>기존 응답을 유지하기 위해 모임 성격, 후보 날짜와 시간대, 소요 시간은 바꿀 수 없어요.</p>
          </div>
        ) : (
          <>
            {field("모임 성격", (
              <div style={{ display: "flex", gap: 8 }}>
                {CATEGORIES.map((c) => (
                  <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)} style={{
                    flex: 1, padding: "8px 0", borderRadius: 10, fontFamily: "inherit",
                    fontSize: 13, fontWeight: 700, cursor: "pointer",
                    border: category === c.id ? "1.5px solid var(--color-primary)" : "1px solid var(--color-line)",
                    background: category === c.id ? "var(--color-primary-soft)" : "#fff",
                    color: category === c.id ? "var(--color-primary)" : "var(--color-text)",
                  }}>{c.label}</button>
                ))}
              </div>
            ))}
            {field("후보 기간 시작", (
              <DatePicker label="후보 기간 시작" value={from} onChange={(d) => changePeriod(d, to)} fromDate={today} placeholder="시작일" />
            ))}
            {field("후보 기간 종료", (
              <DatePicker label="후보 기간 종료" value={to} onChange={(d) => changePeriod(from, d)} fromDate={from && from > minDue ? from : minDue} toDate={maxEnd} disabled={!from} placeholder="종료일 (최대 30일)" />
            ))}
            {dates && dateOptions.length > 0 && field("선택한 후보 날짜", (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {dateOptions.map((date) => {
                    const selected = dates.includes(date);
                    return (
                      <Button key={date} size="sm" variant={selected ? "primary" : "outline"}
                        aria-pressed={selected}
                        onClick={() => setSpecificDates(selected ? dates.filter((d) => d !== date) : [...dates, date])}>
                        {date.slice(5).replace("-", ".")}
                      </Button>
                    );
                  })}
                </div>
                {!dates.length && <p className="t-cap" role="alert">날짜를 하나 이상 선택해 주세요.</p>}
              </>
            ))}
            {field("선택 가능 시간대 (1시간 단위)", (
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <HourSelect label="시작 시간" value={startTime} onChange={setStartTime} />
                <span style={{ color: "var(--color-text-muted)" }}>–</span>
                <HourSelect label="종료 시간" value={endTime} onChange={setEndTime} />
              </div>
            ))}
            {rangeError && <p className="t-cap" role="alert">{rangeError}</p>}
            {field("예상 소요 시간", (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {DURATIONS.map((h) => (
                  <button key={h} type="button" aria-pressed={duration === h} onClick={() => setDuration(h)} style={{
                    padding: "8px 14px", borderRadius: 999, fontFamily: "inherit",
                    fontSize: 14, fontWeight: 700, cursor: "pointer",
                    border: duration === h ? "1.5px solid var(--color-primary)" : "1px solid var(--color-line)",
                    background: duration === h ? "var(--color-primary-soft)" : "#fff",
                    color: duration === h ? "var(--color-primary)" : "var(--color-text)",
                  }}>{h}시간</button>
                ))}
              </div>
            ))}
          </>
        )}
        {field("응답 마감일", (
          <>
            <DatePicker label="응답 마감일" value={due} onChange={(date) => {
              setDue(date);
              setDueTime(date && first && date.getTime() === first.getTime() ? "" : "23:59");
              setError(null);
            }} fromDate={minDue} toDate={first} disabled={!to || !first || datesLoading || datesError} placeholder="마감일 선택" />
            {sameDay || (due && first && due < first && (partial || dueTime !== "23:59"))
              ? <DeadlineTime value={dueTime} onChange={(time) => { setDueTime(time); setError(null); }}
                  startTime={sameDay ? startTime : undefined} error={timeError} />
              : <span className="t-cap" role={timeError ? "alert" : undefined}>
                {timeError ?? "첫 후보일 전에는 밤 11시 59분(한국 시간)에 마감돼요. 첫 후보일에는 마감 시각을 직접 정할 수 있어요."}
              </span>}
          </>
        ))}

        {error && (
          <p role="alert" className="t-cap" style={{ color: "var(--color-error)", fontWeight: 600, margin: 0 }}>{error}</p>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <Button block secondary disabled={saving} onClick={onClose}>취소</Button>
          {conflict || blocked ? (
            <Button block primary disabled={saving} onClick={() => {
              if (window.confirm("작성 중인 내용을 버리고 최신 모임 정보를 불러올까요?")) window.location.reload();
            }}>최신 정보 보기</Button>
          ) : <Button block primary disabled={!valid || saving} onClick={handleSave}>
            {saving ? "저장 중…" : "저장"}
          </Button>}
        </div>
      </div>
    </dialog>
  );
}

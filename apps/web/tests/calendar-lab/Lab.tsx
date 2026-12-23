import { useMemo, useRef, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { CalendarClock, Check, RotateCcw } from "lucide-react";
import { groupSlotsByDay, type DayGroup } from "@/lib/availability";
import { WeeklyPattern } from "@/components/time-select/WeeklyPattern";
import { ModeToggle } from "@/components/time-select/ModeToggle";
import { DateTab } from "@/components/time-select/DateTab";
import { TimeSlot } from "@/components/time-select/TimeSlot";
import type { Picks } from "@/components/time-select/picks";
import type { SlotState } from "@/types/meeting";
import { busySlots, applyBusy } from "./busy";
import { sample, scenarios } from "./scenarios";
import "./lab.css";

const modes = ["직접 입력", "가상 캘린더"];
const daysOfWeek = ["월", "화", "수", "목", "금", "토", "일"];
type Score = { clicks: number; ms: number };
type Task = ReturnType<typeof makeTask>;

function makeTask(index: number) {
  const { slots, busy } = sample(scenarios[index]);
  const days = groupSlotsByDay(slots);
  const ids = busySlots(slots, busy);
  const target = new Set(scenarios[index].hours.flatMap((h, d) => (h ? [d * 5 + h - 17] : [])));
  return { days, ids, target, slots };
}

function Timetable({ task }: { task: Task }) {
  return (
    <div className="reference">
      <div className="legend">
        <strong>내 가상 일정</strong>
        <span>
          <i /> 바쁜 시간
        </span>
      </div>
      {Array.from({ length: task.days.length / 7 }, (_, w) => (
        <table key={w} aria-label={String(w + 1) + "주차 가상 일정"}>
          <thead>
            <tr>
              <th>{w + 1}주</th>
              {daysOfWeek.map((d, i) => (
                <th key={d}>
                  {d} {4 + 7 * w + i}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[18, 19, 20, 21, 22].map((h, j) => (
              <tr key={h}>
                <th>{h}시</th>
                {task.days.slice(w * 7, w * 7 + 7).map((d) => {
                  const busy = task.target.has(d.slots[j].slotId);
                  return (
                    <td key={d.dateKey} data-busy={busy} aria-label={busy ? "바쁨" : "가능"}>
                      {busy ? "×" : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

function BusyPreview({ task, picks, onApply }: { task: Task; picks: Picks; onApply: (next: Picks) => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [feedback, setFeedback] = useState("");
  const changes = task.ids.filter((id) => picks[id] !== "unavail");
  const replaced = changes.filter((id) => picks[id]).length;
  const affected = task.days.flatMap((day) =>
    day.slots
      .filter((s) => changes.includes(s.slotId))
      .map((s) => ({ ...s, date: day.label + " (" + day.weekday + ")" })),
  );
  return (
    <>
      <button
        className="importer"
        onClick={() => {
          setFeedback("");
          modal.current?.showModal();
        }}
      >
        <CalendarClock size={19} />
        가상 일정 가져오기<span>{task.ids.length}칸 겹침</span>
      </button>
      {feedback && (
        <p className="t-cap" role="status">
          {feedback}
        </p>
      )}
      <dialog ref={modal} aria-labelledby="preview-heading">
        <div className="modal-head">
          <p className="eyebrow">가상 캘린더 · 한국 시간</p>
          <h2 id="preview-heading">
            {changes.length
              ? "바쁜 시간 " + changes.length + "칸을 불가로 바꿀까요?"
              : "변경할 시간이 없어요"}
          </h2>
          <p>
            {!task.ids.length
              ? "후보 시간과 겹치는 일정이 없어요."
              : !changes.length
                ? "이미 모두 불가로 표시했어요."
                : [
                    replaced && "기존 선택 " + replaced + "칸",
                    changes.length > replaced && "미선택 " + (changes.length - replaced) + "칸",
                  ]
                    .filter(Boolean)
                    .join(" · ") + "을 변경해요. 적용 후에도 수정할 수 있어요."}
          </p>
        </div>
        {affected.length > 0 && (
          <ul className="affected">
            {affected.map((s) => (
              <li key={s.slotId}>
                <b>{s.date}</b>
                <span>{s.timeLabel}</span>
                <em>
                  {{ available: "가능", maybe: "애매", unavail: "불가" }[picks[s.slotId]] ?? "미선택"} → 불가
                </em>
              </li>
            ))}
          </ul>
        )}
        <div className="modal-actions">
          <button className="btn outline" onClick={() => modal.current?.close()}>
            {changes.length ? "취소" : "닫기"}
          </button>
          {changes.length > 0 && (
            <button
              className="btn primary"
              onClick={() => {
                onApply(applyBusy(picks, changes));
                setFeedback(changes.length + "칸을 불가로 바꿨어요. 날짜별로 수정할 수 있어요.");
                modal.current?.close();
              }}
            >
              불가로 적용
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}

function Run({ task, calendar, finish }: { task: Task; calendar: boolean; finish: (s: Score) => void }) {
  const [picks, setPicks] = useState<Picks>({});
  const [mode, setMode] = useState<SlotState>("available");
  const [active, setActive] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [clicks, setClicks] = useState(0);
  const timer = useRef({ start: 0, clicks: 0 });
  function track(event: MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.closest("summary, button, input")) return;
    const t = timer.current;
    if (t.clicks === 0) t.start = performance.now();
    t.clicks++;
    setClicks(t.clicks);
  }
  function update(next: Picks) {
    setFeedback("");
    setPicks(next);
  }
  function counts(day: DayGroup) {
    const states = day.slots.map((s) => picks[s.slotId]);
    const n = (state: SlotState) => states.filter((v) => v === state).length;
    return { available: n("available"), maybe: n("maybe"), unavailable: n("unavail") };
  }
  function submit() {
    const t = timer.current;
    const wrong = task.slots.filter(
      (s) => picks[s.slotId] !== (task.target.has(s.slotId) ? "unavail" : "available"),
    );
    if (wrong.length) {
      const first = task.days.find((d) => d.slots.some((s) => s.slotId === wrong[0].slotId));
      setFeedback("일정과 다른 칸이 " + wrong.length + "개 있어요. " + first?.label + "부터 확인해 주세요.");
      return;
    }
    finish({ clicks: t.clicks, ms: performance.now() - t.start });
  }
  const states = Object.values(picks);
  return (
    <section className="editor-card" onClickCapture={track} aria-label="시간 입력">
      <div className="editor-intro">
        <h2>가능한 시간 선택</h2>
        <span>{clicks}회 입력</span>
      </div>
      <div className="tools">
        <WeeklyPattern days={task.days} startHour={18} picks={picks} onApply={update} />
        {calendar && <BusyPreview task={task} picks={picks} onApply={update} />}
      </div>
      <div className="days">
        {task.days.map((d, i) => (
          <DateTab
            key={d.dateKey}
            label={d.label}
            weekday={d.weekday}
            active={i === active}
            counts={counts(d)}
            onClick={() => setActive(i)}
          />
        ))}
      </div>
      <div className="choices">
        <ModeToggle value={mode} onChange={setMode} />
        {task.days[active].slots.map((s) => (
          <TimeSlot
            key={s.slotId}
            windowKey={String(s.slotId)}
            time={s.timeLabel}
            state={picks[s.slotId] ?? null}
            onTap={() => {
              const next = { ...picks };
              if (next[s.slotId] === mode) delete next[s.slotId];
              else next[s.slotId] = mode;
              update(next);
            }}
          />
        ))}
      </div>
      <div className="bottom-bar">
        {feedback && <p role="alert">{feedback}</p>}
        <div className="summary">
          <b>
            {states.length} / {task.slots.length}칸
          </b>
          <span>
            가능 {states.filter((v) => v === "available").length} · 애매{" "}
            {states.filter((v) => v === "maybe").length} · 불가 {states.filter((v) => v === "unavail").length}
          </span>
        </div>
        <button className="btn primary" disabled={!states.length} onClick={submit}>
          테스트 제출
        </button>
      </div>
    </section>
  );
}

function Lab() {
  const [scenario, setScenario] = useState(0);
  const [method, setMethod] = useState(1);
  const [round, setRound] = useState(0);
  const [scores, setScores] = useState<(Score | undefined)[]>([]);
  const [done, setDone] = useState(false);
  const task = useMemo(() => makeTask(scenario), [scenario]);
  function begin(m: number) {
    setMethod(m);
    setDone(false);
    setRound((r) => r + 1);
  }
  return (
    <main className="lab">
      <header>
        <b>
          <CalendarClock size={22} />
          우리 언제?
        </b>
        <span>프론트 테스트 · #85</span>
      </header>
      <div className="layout">
        <aside>
          <p className="eyebrow">시간 선택 비교</p>
          <h1>
            일정 입력이 얼마나 <br />
            간단해질까요?
          </h1>
          <p>
            바쁜 칸은 <b>불가</b>, 나머지는 <b>가능</b>으로 채워 보세요. 실제 계정에 연결하거나 응답을
            전송하지 않아요.
          </p>
          <select
            aria-label="테스트 일정"
            value={scenario}
            onChange={(e) => {
              setScenario(Number(e.target.value));
              setScores([]);
              begin(method);
            }}
          >
            {scenarios.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
          <Timetable task={task} />
          <p className="hint">2027년 1월 · 한국 시간 · 각 칸은 1시간</p>
        </aside>
        <div className="workspace">
          <div className="methods">
            {modes.map((m, i) => (
              <button
                key={m}
                aria-pressed={i === method}
                onClick={() => {
                  if (i !== method || done) begin(i);
                }}
              >
                {m}
              </button>
            ))}
            <button aria-label="처음부터 다시 입력" onClick={() => begin(method)}>
              <RotateCcw size={17} />
            </button>
          </div>
          <p className="guide">
            {method
              ? "주간 패턴에서 ‘언제든 가능’을 적용한 뒤 가상 일정을 가져오세요."
              : "주간 패턴에서 ‘안 되는 시간만 표시’를 선택하세요. 주마다 다르면 적용 후 날짜별로 수정하세요."}
          </p>
          {done ? (
            <div className="result" role="status">
              <Check size={30} />
              <h2>모든 응답이 일치해요</h2>
              {modes.map((m, i) => (
                <p key={m} data-ms={scores[i]?.ms}>
                  {m}
                  <b>
                    {scores[i]
                      ? scores[i].clicks + "회 · " + (scores[i].ms / 1000).toFixed(2) + "초"
                      : "아직 측정 전"}
                  </b>
                </p>
              ))}
              <button className="btn primary" onClick={() => begin(1 - method)}>
                {modes[1 - method]}로 비교하기
              </button>
              <small>첫 입력부터 제출까지의 시간이에요. 로그인과 외부 통신은 포함하지 않아요.</small>
            </div>
          ) : (
            <Run
              key={round}
              task={task}
              calendar={!!method}
              finish={(s) => {
                const next = [...scores];
                next[method] = s;
                setScores(next);
                setDone(true);
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Lab />);

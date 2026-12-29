import { ConfirmAction } from "@/components/ConfirmAction";
import { useMemo, useRef, useState } from "react";
import type { DayGroup } from "@/lib/availability";
import type { SlotState } from "@/types/meeting";
import type { Picks } from "./picks";
import { applyWeek, presetWeek, weeklyCells, weekdays, type Week } from "./weekly";
import { Button } from "@/components/primitives";
import { ModeToggle } from "./ModeToggle";
import styles from "./weekly.module.css";

const labels = { available: "가능", maybe: "애매", unavail: "불가" };
const marks = { available: "○", maybe: "△", unavail: "✕" };

export function WeeklyPattern({ days, startHour, picks, onApply }: {
  days: DayGroup[];
  startHour: number;
  picks: Picks;
  onApply: (next: Picks) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [week, setWeek] = useState<Week>({});
  const [mode, setMode] = useState<SlotState>("available");
  const [overwrite, setOverwrite] = useState(false);
  const [message, setMessage] = useState("");
  const { cells, hours } = useMemo(() => weeklyCells(days, startHour), [days, startHour]);
  const presets = [
    { title: "평일 저녁", value: presetWeek(cells, "evening") },
    { title: "주말 종일", value: presetWeek(cells, "weekend") },
    { title: "언제든 가능", value: presetWeek(cells, "any") },
  ];
  const result = applyWeek(cells, week, picks, overwrite);
  const total = result.added + result.changed;
  const [confirming, setConfirming] = useState(false);
  function apply() {
    setConfirming(false);
    if (!total) return;
    onApply(result.next);
    setMessage(total + "칸에 적용했어요. 날짜별로 수정한 뒤 제출해 주세요.");
    if (panel.current) {
      panel.current.open = false;
      panel.current.querySelector("summary")?.focus();
    }
  }

  return (
    <div className={styles.wrapper}>
      <details ref={panel} className={styles.panel} onToggle={e => { if (e.currentTarget.open) setMessage(""); }}>
        <summary>주간 패턴으로 한 번에 선택</summary>
        <div className={styles.editor}>
          <p className="t-cap">요일별로 고르면 같은 요일에 반복돼요. 적용 후 날짜별로 바꿀 수 있어요.</p>
          <div className={styles.presets}>
            {presets.map(({ title, value }) => Object.keys(value).length > 0 &&
              <button key={title} className="chip" onClick={() => { setWeek(value); setMode("available"); }}>{title}</button>)}
            <button className="chip" onClick={() => { setWeek(presetWeek(cells, "any")); setMode("unavail"); }}>안 되는 시간만 표시</button>
            <button className="chip" onClick={() => setWeek({})}>패턴 비우기</button>
          </div>
          <ModeToggle value={mode} onChange={setMode} />
          <p className="t-cap">한국 시간 기준 · 각 칸은 시작 시각부터 1시간이에요.</p>
          <div className={styles.grid}>
            <table aria-label="요일별 반복 시간">
              <thead><tr><th scope="col">시작</th>{weekdays.map(d => <th scope="col" key={d}>{d}</th>)}</tr></thead>
              <tbody>{hours.map(hour => (
                <tr key={hour}>
                  <th scope="row">{hour}시</th>
                  {weekdays.map((d, index) => {
                    const key = hour * 7 + index;
                    const state = week[key];
                    return <td key={d}>
                      {cells.has(key) ? <button type="button" aria-pressed={!!state}
                        aria-label={d + "요일 " + hour + "시 " + (state ? labels[state] : "미선택")}
                        data-state={state} onClick={() => setWeek({ ...week, [key]: state === mode ? undefined : mode })}>
                        {state ? marks[state] : "·"}
                      </button> : <span aria-label="후보 없음">–</span>}
                    </td>;
                  })}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <label className="t-body2"><input type="checkbox" checked={overwrite}
            onChange={e => setOverwrite(e.target.checked)} /> 기존 선택도 덮어쓰기</label>
          <p role="status" className="t-cap">추가 {result.added}칸 · 변경 {result.changed}칸 · 기존 선택 유지 {result.skipped}칸</p>
          <Button block primary disabled={!total} onClick={() => result.changed ? setConfirming(true) : apply()}>기간 전체에 적용</Button>
        </div>
      </details>
      {confirming && <ConfirmAction title="기존 응답을 덮어쓸까요?" action="덮어쓰기"
        onCancel={() => setConfirming(false)} onConfirm={apply}>
        선택한 주간 패턴으로 기존 응답 {result.changed}칸이 바뀌어요.
      </ConfirmAction>}
      {message && <p role="status" className="t-cap">{message}</p>}
    </div>
  );
}

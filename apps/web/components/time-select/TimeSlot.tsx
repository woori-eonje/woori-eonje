"use client";

import type { SlotState } from "@/types/meeting";

const STATE_INFO: Record<SlotState, { tag: string; short: string }> = {
  available: { tag: "○ 가능", short: "가능" },
  maybe:     { tag: "△ 애매", short: "애매" },
  unavail:   { tag: "✕ 불가", short: "불가" },
};

interface TimeSlotProps {
  windowKey: string;
  time: string;
  state: SlotState | null;
  onTap: () => void;
}

export function TimeSlot({ windowKey, time, state, onTap }: TimeSlotProps) {
  const cls = state === null ? "" :
    state === "available" ? "s-available" :
    state === "maybe" ? "s-maybe" : "s-unavail";
  const tag = state === null ? null : STATE_INFO[state].tag;

  return (
    <button
      type="button"
      className={`slot ${cls}`}
      data-window-key={windowKey}
      onClick={onTap}
      aria-pressed={state !== null}
      style={state === "unavail" ? {
        background: "var(--color-error-soft)", borderColor: "var(--color-accent)", color: "#B13446",
      } : undefined}
      aria-label={`${time} ${state ? STATE_INFO[state].short : "선택 안 함"}`}
    >
      <span>{time.replace(/오[전후] /g, "").replace(/시 – /, "–")}</span>
      {tag
        ? <span className="tag" style={state === "unavail" ? { background: "var(--color-accent-soft)", color: "#B13446" } : undefined} aria-hidden="true">{tag[0]}<b>{tag.slice(1)}</b></span>
        : null
      }
    </button>
  );
}

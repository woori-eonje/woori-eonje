"use client";

interface DateTabProps {
  active: boolean;
  label: string;
  weekday: string;
  counts: {
    available: number;
    maybe: number;
    unavailable: number;
  };
  onClick: () => void;
}

const COUNT_ITEMS = [
  { key: "available", label: "가능", color: "var(--color-primary)" },
  { key: "maybe", label: "애매", color: "var(--color-maybe)" },
  { key: "unavailable", label: "불가", color: "#B13446" },
] as const;

export function DateTab({ active, label, weekday, counts, onClick }: DateTabProps) {
  const countLabel = COUNT_ITEMS.filter(({ key }) => counts[key] > 0)
    .map(({ key, label: stateLabel }) => `${stateLabel} ${counts[key]}개`)
    .join(", ");

  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      aria-label={`${weekday} ${label}${countLabel ? `, ${countLabel}` : ", 선택 없음"}`}
      className="date-option"
    >
      {label.replace(".", "월 ")}일 ({weekday})
      {countLabel && (
        <span aria-hidden="true">
          {COUNT_ITEMS.filter(({ key }) => counts[key] > 0).map(({ key, color }) => (
            <small key={key} style={{ color }}>
              ● {counts[key]}
            </small>
          ))}
        </span>
      )}
    </button>
  );
}

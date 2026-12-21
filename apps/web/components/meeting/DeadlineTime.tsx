export function DeadlineTime({ value, onChange, startTime, error }: {
  value: string;
  onChange: (time: string) => void;
  startTime?: string;
  error: string | null;
}) {
  return (
    <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700 }}>
      응답 마감 시각 (한국 시간)
      <input type="time" className="input" required aria-label="응답 마감 시각"
        value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!value && !!error} aria-describedby="deadline-hint" />
      <span id="deadline-hint" className="t-cap" aria-live="polite"
        style={{ color: value && error ? "var(--color-error)" : undefined }}>
        {error ?? (startTime ? `첫 후보 시간은 ${startTime}예요.` : "한국 시간 기준으로 마감돼요.")}
      </span>
    </label>
  );
}

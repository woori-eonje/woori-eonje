const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0") + ":00");

export function HourSelect({ id, label, value, onChange }: {
  id?: string;
  label: string;
  value: string;
  onChange: (time: string) => void;
}) {
  return (
    <select id={id} aria-label={label} className="input" value={value}
      onChange={event => onChange(event.target.value)} style={{ flex: 1, minWidth: 0 }}>
      {hours.map(hour => <option key={hour} value={hour}>{hour}</option>)}
    </select>
  );
}

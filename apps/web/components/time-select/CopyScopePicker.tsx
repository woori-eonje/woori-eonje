import { useId, useRef, useState } from "react";
import type { CopyScope } from "./picks";
import styles from "./scope.module.css";

const options = [
  ["copy-all", "모든 날짜에"],
  ["copy-weekdays", "평일에만"],
  ["copy-weekends", "주말에만"],
] as const;

export function CopyScopePicker({ value, onChange }: { value: CopyScope; onChange: (scope: CopyScope) => void }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    button.current?.focus();
    setOpen(false);
  }
  return (
    <div className={styles.scope} onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }} onKeyDown={e => {
      if (e.key === "Escape" && open) { e.preventDefault(); close(); }
    }}>
      <button id="copy-scope" type="button" ref={button} aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>
        {options.find(([key]) => key === value)?.[1]}<span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
      </button>
      <div id={id} hidden={!open} role="group" aria-label="복사 범위">
        {options.map(([key, label]) =>
          <button key={key} type="button" aria-pressed={key === value}
            onClick={() => { onChange(key); close(); }}>
            {label}{key === value && <span aria-hidden="true">✓</span>}
          </button>
        )}
      </div>
    </div>
  );
}

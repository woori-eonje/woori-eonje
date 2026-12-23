import { useEffect, useRef } from "react";
import { Button } from "@/components/primitives";

export function DeleteDialog({ title, description, busy, error, cancel, confirm }: {
  title: string;
  description: string;
  busy: boolean;
  error: string | null;
  cancel: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="delete-title" aria-describedby="delete-description"
      onCancel={e => { e.preventDefault(); if (!busy) cancel(); }}
      onClick={e => { if (e.target === e.currentTarget && !busy) cancel(); }}
      style={{ margin: "auto", padding: 0, border: 0, borderRadius: 20, width: "min(360px, 92vw)", color: "var(--color-text)" }}>
      <div style={{ padding: 24, display: "grid", gap: 12 }}>
        <h3 id="delete-title" className="t-h3">{title}</h3>
        <p id="delete-description" className="t-body2">{description}</p>
        {error && <p role="alert" className="t-cap" style={{ color: "var(--color-error)" }}>{error}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <Button block secondary disabled={busy} onClick={cancel}>취소</Button>
          <Button block danger disabled={busy} onClick={confirm}>{busy ? "삭제 중…" : "삭제"}</Button>
        </div>
      </div>
    </dialog>
  );
}

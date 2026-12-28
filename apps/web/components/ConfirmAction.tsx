"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ConfirmAction({ title, children, action, onCancel, onConfirm }: {
  title: string;
  children: ReactNode;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className="sky-confirm" aria-labelledby={id} aria-describedby={id + "-description"}
      onCancel={onCancel}>
      <span aria-hidden="true">!</span>
      <h2 id={id}>{title}</h2>
      <div id={id + "-description"}>{children}</div>
      <footer>
        <button type="button" className="btn" onClick={onCancel}>취소</button>
        <button type="button" className="btn" onClick={onConfirm}>{action}</button>
      </footer>
    </dialog>
  );
}

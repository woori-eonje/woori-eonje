"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/api";

const KICKERS = [
  "친구랑 만날까",
  "여행 떠나지",
  "팀이랑 회의해",
  "스터디 모일까",
];

export function LandingPrompt() {
  const router = useRouter();
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (getToken()) { router.replace("/meetings"); return; }
    const t = setTimeout(() => setIdx((i) => (i + 1) % KICKERS.length), 2200);
    return () => clearTimeout(t);
  }, [idx, router]);

  return (
    <div
      aria-live="polite"
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        fontSize: 13,
        fontWeight: 700,
        letterSpacing: "-0.015em",
        color: "var(--color-text-2)",
        background: "var(--color-bg-2)",
        padding: "5px 12px",
        borderRadius: 999,
        marginBottom: 16,
        whiteSpace: "nowrap",
        maxWidth: "100%",
      }}
    >
      <span style={{ color: "var(--color-text-muted)" }}>
        우리 언제,&nbsp;
      </span>
      <span
        className="roll-mask"
        style={{ height: "1.2em", lineHeight: 1.2 }}
      >
        <span
          className="roll-track"
          style={{ transform: `translateY(-${idx * 1.2}em)` }}
        >
          {KICKERS.map((k, i) => (
            <span
              key={i}
              className="roll-line"
              style={{
                height: "1.2em",
                lineHeight: 1.2,
                color: "var(--color-text)",
              }}
            >
              {k}
            </span>
          ))}
        </span>
      </span>
      <span
        style={{
          color: "var(--color-accent)",
          fontWeight: 800,
          marginLeft: 1,
        }}
      >
        ?
      </span>
    </div>
  );
}

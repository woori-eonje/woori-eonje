"use client";

import { useState } from "react";

// 목록에서 긴 이름은 탭하거나 키보드로 펼쳐서 확인할 수 있다.
export function ParticipantName({ name }: { name: string }) {
  const [expanded, setExpanded] = useState(false);
  if (Array.from(name).length <= 12) return <span style={{ overflowWrap: "anywhere" }}>{name}</span>;
  return (
    <button
      type="button" aria-expanded={expanded}
      aria-label={`${name} 전체 이름 ${expanded ? "접기" : "보기"}`}
      onClick={() => setExpanded(value => !value)}
      style={{
        maxWidth: expanded ? "100%" : "min(100%, 10em)", minWidth: 0, verticalAlign: "bottom", cursor: "pointer",
        textAlign: "left", font: "inherit", color: "inherit", overflowWrap: "anywhere",
        whiteSpace: expanded ? "normal" : "nowrap", overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >{name}</button>
  );
}

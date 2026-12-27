"use client";

import Link from "next/link";
import { StatusPill } from "@/components/primitives";
import { Calendar, Users, ChevronRight } from "@/components/icons";
import type { Meeting } from "@/types/meeting";

function resolveHref(meeting: Meeting): string {
  if (meeting.role === "PARTICIPANT") return `/meetings/${meeting.id}/participant`;
  if (meeting.status === "CONFIRMED" || meeting.status === "CLOSED") return `/meetings/${meeting.id}/confirmed`;
  return meeting.status === "READY_TO_CONFIRM"
    ? `/meetings/${meeting.id}/dashboard?tab=recommendations`
    : `/meetings/${meeting.id}/dashboard`;
}

export function MeetingCard({ meeting }: { meeting: Meeting }) {
  const content = (
    <div
      style={{
        background: "var(--color-surface)",
        border: "1px solid var(--color-line)",
        borderRadius: 20, padding: 20,
        display: "flex", flexDirection: "column", gap: 12,
        cursor: "pointer",
        transition: "box-shadow 160ms",
      }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <span style={{
            width: 40, height: 40, borderRadius: 12,
            background: "var(--color-primary-soft)",
            display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none",
          }}>
            <Calendar size={20} color="var(--color-primary)" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--color-text-2)", letterSpacing: "0.04em" }}>
              {meeting.category === "friend" ? "친구 모임" : meeting.category === "study" ? "스터디" : "비즈니스"}
            </div>
            <div style={{ overflowWrap: "anywhere", fontSize: 16, fontWeight: 800, letterSpacing: "-0.025em", marginTop: 1 }}>
              {meeting.title}
            </div>
          </div>
          <StatusPill status={meeting.status} />
        </div>

        <div className="divider" />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {meeting.confirmedLabel ? (
            <div>
              <div className="t-cap">확정 시간</div>
              <strong style={{ color: "var(--color-primary)", fontSize: 14 }}>{meeting.confirmedLabel}</strong>
            </div>
          ) : <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div>
              <div className="t-cap">조율 기간</div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{meeting.dateRange}</div>
            </div>
            <div>
              <div className="t-cap">마감</div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{meeting.deadline}</div>
            </div>
          </div>}
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <Users size={14} color="var(--color-text-muted)" />
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--color-text-2)" }}>
              {meeting.responseCount}/{meeting.totalCount}명
            </span>
          </div>
        </div>

        {meeting.status === "READY_TO_CONFIRM" && (
          <div style={{
            background: "var(--color-maybe-soft)", border: "1px solid var(--color-maybe)",
            borderRadius: 10, padding: "8px 12px",
            fontSize: 13, fontWeight: 700, color: "var(--color-maybe-text)",
            display: "flex", alignItems: "center", justifyContent: "space-between",
          }}>
            {meeting.role !== "PARTICIPANT" && meeting.responseCount ? "응답이 마감됐어요. 추천 시간을 확인해 보세요." : "응답이 마감됐어요."}
            <ChevronRight size={16} color="var(--color-maybe-text)" />
          </div>
        )}
    </div>
  );
  return (
    <Link href={resolveHref(meeting)} style={{ display: "block", textDecoration: "none", color: "inherit", borderRadius: 20 }}>
      {content}
    </Link>
  );
}

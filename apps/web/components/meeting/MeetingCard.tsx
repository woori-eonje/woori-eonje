"use client";

import Link from "next/link";
import { StatusPill } from "@/components/primitives";
import { ChevronRight } from "@/components/icons";
import { Stamp } from "../SkyArt";
import styles from "./MeetingCard.module.css";
import type { Meeting } from "@/types/meeting";

function resolveHref(meeting: Meeting): string {
  if (meeting.role === "PARTICIPANT") return `/meetings/${meeting.id}/participant`;
  if (meeting.status === "CONFIRMED" || meeting.status === "CLOSED") return `/meetings/${meeting.id}/confirmed`;
  return meeting.status === "READY_TO_CONFIRM"
    ? `/meetings/${meeting.id}/dashboard?tab=recommendations`
    : `/meetings/${meeting.id}/dashboard`;
}

export function MeetingCard({ meeting }: { meeting: Meeting }) {
  const { category, status, totalCount, responseCount, confirmedLabel } = meeting;
  const ready = status === "READY_TO_CONFIRM";
  return (
    <Link href={resolveHref(meeting)} prefetch={false} className={styles.card}>
      <div className={styles.heading}>
        <Stamp category={category} />
        <div>
          <small>{{ friend: "친구 모임", study: "스터디", business: "비즈니스" }[category]}</small>
          <h2>{meeting.title}</h2>
        </div>
        <ChevronRight size={18} color="var(--color-text-2)" />
      </div>
      <dl>
        <dt>{confirmedLabel ? "확정 시간" : "조율 기간"}</dt>
        <dd>{confirmedLabel ?? meeting.dateRange}</dd>
        {!confirmedLabel && (
          <>
            <dt>응답 마감</dt>
            <dd>{meeting.deadline}</dd>
          </>
        )}
      </dl>
      <footer>
        <StatusPill status={status} />
        {status === "COLLECTING" && (
          <progress aria-label="응답 현황" value={responseCount} max={Math.max(1, totalCount)} />
        )}
        <span>
          <b>{responseCount}</b> / {totalCount}명
        </span>
      </footer>
      {ready && (
        <p>
          {meeting.role !== "PARTICIPANT" && responseCount
            ? "응답이 마감됐어요. 추천 시간을 확인해 보세요."
            : "응답이 마감됐어요."}
        </p>
      )}
    </Link>
  );
}

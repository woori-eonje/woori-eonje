"use client";

import { useState } from "react";
import { Button } from "@/components/primitives";

export function CalendarDownload({ token, meetingId }: { token: string; meetingId: number }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
      const res = await fetch(`${base}/api/invites/${encodeURIComponent(token)}/calendar.ics`, {
        credentials: "omit", cache: "no-store",
      });
      if (res.status === 404) {
        setError("링크가 변경됐거나 더 이상 유효하지 않아요. 모임장에게 새 링크를 받아 주세요.");
        return;
      }
      if (res.status === 409) {
        setError("아직 일정이 확정되지 않았어요. 초대 링크를 다시 열어 주세요.");
        return;
      }
      if (!res.ok || !res.headers.get("content-type")?.includes("text/calendar")) {
        throw new Error("Calendar unavailable");
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `whenwe-${meetingId}.ics`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("캘린더 파일을 다운로드하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ marginTop: 16 }}>
      <Button block primary disabled={loading} onClick={download}>
        {loading ? "다운로드 중…" : "캘린더 파일 다운로드 (.ics)"}
      </Button>
      {error && <p role="alert" className="t-cap" style={{ marginTop: 8 }}>{error}</p>}
    </div>
  );
}

"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { MeetingDetail } from "@whenwe/types";
import { Button } from "@/components/primitives";
import { getApiErrorMessage } from "@/lib/errors";
import { getMeeting, reissueInvite } from "@/lib/meetings";

const channelKey = (mid: number) => `whenwe:invite-change:${mid}`;

// 다른 탭에 새 URL 자체를 노출하지 않고 모임장 권한으로 다시 조회한다.
export function useInviteSync(mid: number | null, url: string | null, onChange: (url: string) => void, watchFocus = true) {
  const update = useEffectEvent(onChange);
  useEffect(() => {
    if (!mid || !url) return;
    let seq = 0;
    let timer: number;
    const refresh = () => {
      const request = ++seq;
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        try {
          const fresh = await getMeeting(mid);
          if (seq === request && fresh.inviteUrl && fresh.inviteUrl !== url) update(fresh.inviteUrl);
        } catch {
          // 일시적인 조회 실패 시 기존 링크는 유지한다.
        }
      }, 120);
    };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelKey(mid));
    if (channel) channel.onmessage = refresh;
    const resume = () => { if (!document.hidden) refresh(); };
    if (watchFocus) {
      window.addEventListener("focus", resume);
      document.addEventListener("visibilitychange", resume);
      window.addEventListener("pageshow", resume);
    }
    return () => {
      seq++;
      channel?.close();
      window.clearTimeout(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [mid, url, watchFocus]);
}

export function InviteRenewal({ meeting, onUpdated, busy, setBusy }: {
  meeting: MeetingDetail;
  onUpdated: (value: MeetingDetail) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [renewed, setRenewed] = useState(false);
  const renew = async () => {
    if (busy || !window.confirm("새 링크를 발급할까요? 이전 링크는 즉시 사용할 수 없어요. 이미 참여한 사람과 응답은 그대로 남아요. 다른 기기에서는 새 링크로 들어와야 해요.")) return;
    setBusy(true);
    setRenewed(false);
    setError(null);
    try {
      const result = await reissueInvite(meeting.meetingId);
      onUpdated(result);
      setRenewed(true);
    } catch (e) {
      setError(getApiErrorMessage(e, "새 링크를 발급하지 못했어요. 다시 시도해 주세요."));
      return;
    } finally {
      setBusy(false);
    }
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(channelKey(meeting.meetingId));
      channel.postMessage("changed");
      channel.close();
    }
  };
  return <>
    <Button outline size="sm" disabled={busy} onClick={renew}>{busy ? "발급 중…" : "링크 재발급"}</Button>
    {error && <p className="t-cap" role="alert" style={{ color: "var(--color-error)" }}>{error}</p>}
    {renewed && <p className="t-cap" role="status">새 링크를 발급했어요. 이전 링크는 사용할 수 없어요.</p>}
  </>;
}

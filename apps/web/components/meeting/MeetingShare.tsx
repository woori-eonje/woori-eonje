"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import type { MeetingDetail } from "@whenwe/types";
import { inviteSharingNotice, shareCard, type ShareKind } from "@/lib/inviteSharing";
import { getMeeting } from "@/lib/meetings";
import { onResume } from "@/lib/resume";
import { Button } from "@/components/primitives";

const appKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim();
type KakaoSDK = {
  init: (key: string) => void;
  isInitialized: () => boolean;
  Share: { sendDefault: (options: NonNullable<ReturnType<typeof shareCard>>) => void | Promise<void> };
};

export function MeetingShare({ meeting, kind, busy }: { meeting: MeetingDetail; kind: ShareKind; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const result = kind === "result";
  useEffect(() => {
    if (!result) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("share") !== "1") return;
    url.searchParams.delete("share");
    window.history.replaceState(null, "", url);
    queueMicrotask(() => setOpen(true));
  }, [result]);
  if (!shareCard(meeting, kind)) return null;
  return <>
    <Button variant={result ? "primary" : "outline"} size={result ? undefined : "sm"} disabled={busy} onClick={() => setOpen(true)}>
      {result ? "확정 일정 공유" : "미응답자에게 알리기"}
    </Button>
    {open && !busy && <ShareDialog key={meeting.inviteUrl} id={meeting.meetingId} kind={kind} close={() => setOpen(false)} />}
  </>;
}

function ShareDialog({ id, kind, close }: { id: number; kind: ShareKind; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sdk, setSdk] = useState<KakaoSDK | null>(null);
  const [current, setCurrent] = useState<MeetingDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let sequence = 0;
    const refresh = async () => {
      const request = ++sequence;
      try {
        const fresh = await getMeeting(id);
        if (sequence !== request) return;
        setCurrent(fresh);
        setFailed(false);
      } catch {
        if (sequence === request) setFailed(true);
      }
    };
    void refresh();
    const stop = onResume(refresh);
    return () => { sequence++; stop(); };
  }, [id, attempt]);

  useEffect(() => {
    if (!current || kind === "result") return;
    let timer: number;
    const check = () => {
      const left = Date.parse(current.responseDeadline) - Date.now();
      setExpired(!(left > 0));
      if (left > 0) timer = window.setTimeout(check, Math.min(left, 86400000));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [current, kind]);

  const card = current && !expired && !failed ? shareCard(current, kind) : null;
  const fallback = "카카오톡을 열 수 없어요. 공유 문구를 복사해 주세요.";
  function initialize() {
    const kakao = (window as Window & { Kakao?: KakaoSDK }).Kakao;
    if (!kakao || !appKey) return setNotice(fallback);
    try {
      if (!kakao.isInitialized()) kakao.init(appKey);
      setSdk(kakao);
    } catch { setNotice(fallback); }
  }

  async function share(method: "kakao" | "copy" | "device") {
    if (!current) return;
    const message = shareCard(current, kind);
    if (!message) { setExpired(true); return; }
    setNotice("");
    try {
      if (method === "kakao" && sdk) {
        await sdk.Share.sendDefault(message);
      } else if (method === "device") {
        await navigator.share({ text: message.text, url: current.inviteUrl });
      } else {
        await navigator.clipboard.writeText(message.text + "\n" + current.inviteUrl);
        setNotice("문구와 초대 링크를 복사했어요.");
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setNotice(method === "kakao" ? fallback : "공유하지 못했어요. 위 내용을 직접 복사해 주세요.");
    }
  }

  return (
    <dialog className="sky-share" ref={ref} aria-labelledby="share-title" onCancel={close}
      style={{ margin: "auto", padding: 22, width: "min(400px, 92vw)", borderRadius: 20, color: "var(--color-text)" }}>
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <h2 className="t-h3" id="share-title">{kind === "result" ? "확정 일정을 공유할까요?" : "응답을 부탁해 볼까요?"}</h2>
        {failed ? <>
          <p role="alert">최신 모임 정보를 확인하지 못했어요.</p>
          <Button outline onClick={() => setAttempt(n => n + 1)}>다시 시도</Button>
        </> : !current ? <p role="status">공유할 내용을 확인하고 있어요.</p>
          : !card ? <p role="status">{kind === "result" ? "확정된 일정을 확인할 수 없어요." : "응답이 마감됐거나 미응답자가 없어요."}</p>
          : <>
            <div className="share-letter">
              {kind !== "result" && <small>INVITATION</small>}
              <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{card.text}</p>
            <input readOnly aria-label="공유할 링크" className="input" value={current.inviteUrl} onFocus={e => e.target.select()} />
            </div>
            <p className="t-cap">{inviteSharingNotice}</p>
            {appKey && <Script src="https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js"
              integrity="sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj"
              crossOrigin="anonymous" onReady={initialize} onError={() => setNotice(fallback)} />}
            {sdk && <Button block disabled={!sdk} style={{ background: "#fee500", color: "#191919" }}
              onClick={() => share("kakao")}>카카오톡으로 공유</Button>}
            <div className="share-options">
            {typeof navigator.share === "function" && <Button block outline onClick={() => share("device")}>기기로 공유</Button>}
            <Button block outline onClick={() => share("copy")}>공유 문구 복사</Button>
            </div>
          </>}
        {notice && <p className="t-cap" role="status">{notice}</p>}
        <Button block secondary onClick={close}>닫기</Button>
      </div>
    </dialog>
  );
}

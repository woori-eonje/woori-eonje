"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useInviteDeadline } from "@/app/invite/[token]/useInviteDeadline";
import { Button } from "@/components/primitives";
import { ApiError, getToken, storageNotice } from "@/lib/api";
import { fetchMemberAvailability } from "@/lib/availability";
import { listMeetings } from "@/lib/meetings";
import { canOpenResponse, memberResponse, responsePath } from "@/lib/organizerParticipation";
import { saveParticipant } from "@/lib/participant";
import { onResume } from "@/lib/resume";

type Props = {
  meetingId: number;
  inviteUrl: string;
  deadline: string;
  source: "created" | "dashboard" | "invite";
  organizer?: ReturnType<typeof memberResponse> | null;
  renderInvite?: (guestName: string, action: ReactNode, isOwner: boolean, responded: boolean) => ReactNode;
  children?: ReactNode;
};

// 회원 재진입은 조회만 한다. 참여하지 않은 모임장에게 등록 요청을 보내지 않는다.
export function MemberResponse(props: Props) {
  return <ResponseEntry key={`${props.meetingId}:${props.deadline}:${props.inviteUrl}`} {...props} />;
}

function ResponseEntry({ meetingId, inviteUrl, deadline, source, children, renderInvite, organizer }: Props) {
  const router = useRouter();
  const expires = Date.parse(deadline);
  const [expired, setExpired] = useState(() => !canOpenResponse(expires, Date.now()));
  const [inviteMember, setMember] = useState<ReturnType<typeof memberResponse> | null>();
  const [isOwner, setIsOwner] = useState(false);
  const member = source === "invite" ? inviteMember : organizer;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [storageError, setStorageError] = useState(false);
  const account = useRef<string | null>(null);
  // 대시보드는 모임 상태를 갱신하는 타이머가 입력·공유 버튼을 함께 닫는다.
  useInviteDeadline(source === "dashboard" ? undefined : expires, () => setExpired(true));

  useEffect(() => {
    if (expired || !canOpenResponse(expires, Date.now())) return;
    const initial = getToken();
    account.current = initial;
    if (!initial) return;
    let request = 0;
    const checkAccount = () => {
      if (initial === getToken()) return true;
      window.location.reload();
      return false;
    };
    const load = async () => {
      if (!checkAccount() || source !== "invite" || Date.now() >= expires) return;
      const current = ++request;
      try {
        const mine = memberResponse(await fetchMemberAvailability(meetingId));
        if (current !== request || !checkAccount()) return;
        setMember(mine);
        // 공개 초대 정보에는 모임장 ID가 없다. 닉네임은 권한 판별에 사용하지 않는다.
        void listMeetings().then(meetings => {
          if (current !== request || !checkAccount()) return;
          setIsOwner(meetings.some(m => m.meetingId === meetingId && m.role === "ORGANIZER"));
        }).catch(() => { /* 목록 조회가 실패해도 본인 응답을 열 수 있다. */ });
        setFailed(false);
      } catch (e) {
        // 로그인 만료 시 공통 클라이언트의 로그인 리다이렉트를 방해하지 않는다.
        if (e instanceof ApiError && (e.code === "UNAUTHENTICATED" || e.code === "ACCOUNT_CHANGED")) return;
        if (current !== request || !checkAccount()) return;
        if (e instanceof ApiError && e.code === "PARTICIPANT_EDIT_TOKEN_INVALID") {
          setMember(null);
          setFailed(false);
        } else {
          setFailed(true);
        }
      }
    };
    void load();
    const stop = onResume(load);
    window.addEventListener("storage", checkAccount);
    return () => {
      request++;
      stop();
      window.removeEventListener("storage", checkAccount);
    };
  }, [meetingId, attempt, expired, expires, source]);

  if (expired) return null;
  const path = responsePath(inviteUrl);
  if (!member && source === "created") {
    return <p role="status" className="t-body2">모임을 만들었지만 내 참여 정보를 확인하지 못했어요. 대시보드에서 확인해 주세요.</p>;
  }
  if (!member && source === "dashboard") return null;
  if (!path) return <p role="alert" className="t-body2">초대 링크를 확인해 주세요.</p>;
  if (failed) {
    return <div className="card tight" role="alert">
      <p className="t-body2">내 참여 정보를 확인하지 못했어요.</p>
      <Button size="sm" outline onClick={() => setAttempt(n => n + 1)}>다시 확인</Button>
    </div>;
  }
  if (member === undefined) return <p role="status" className="t-cap">내 참여 정보를 확인하고 있어요.</p>;
  if (member === null) return children ?? null;

  const enter = () => {
    if (!account.current || account.current !== getToken()) { window.location.reload(); return; }
    if (!canOpenResponse(expires, Date.now())) { setExpired(true); return; }
    try {
      saveParticipant(meetingId, member.participant);
    } catch {
      setStorageError(true);
      return;
    }
    router.push(path);
  };
  const action = <div style={{ display: "grid", gap: 8, width: "100%" }}>
    {storageError && <p role="alert" className="t-cap">{storageNotice}</p>}
    <Button block primary onClick={enter}>
      {member.label}
    </Button>
  </div>;
  return source === "invite" && renderInvite ? renderInvite(member.participant.guestName, action, isOwner, member.responded) : action;
}

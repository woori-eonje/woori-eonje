import Link from "next/link";
import { Logo } from "@/components/primitives";
import type { InviteVM } from "@/lib/invite";

type Progress = Pick<InviteVM, "organizerName" | "participantCount" | "respondedCount">;

export function InviteProgress({ invite }: { invite: Progress }) {
  const { organizerName, participantCount, respondedCount } = invite;
  return (
    <div className="t-body2" style={{ display: "grid", gap: 4, overflowWrap: "anywhere" }}>
      {organizerName && <span><strong>{organizerName}</strong>님이 초대했어요</span>}
      {Number.isInteger(respondedCount) && (
        <span style={{ color: "var(--color-primary)", fontWeight: 700 }}>
          {Number.isInteger(participantCount) && `${participantCount}명 중 `}{respondedCount}명이 응답했어요
        </span>
      )}
    </div>
  );
}

export function WaitingScreen({ vm }: { vm: InviteVM }) {
  return (
    <main className="screen white">
      <div style={{ padding: "14px 20px" }}><Logo size={24} /></div>
      <div className="scroll col" style={{ padding: 20, gap: 20 }}>
        <div className="card tight" style={{ display: "grid", gap: 10 }}>
          <h1 className="t-h2">{vm.title}</h1>
          <InviteProgress invite={vm} />
        </div>
        <h2 className="t-h3">응답 수집이 마감됐어요</h2>
        <p className="t-body2">모임장이 시간을 정하고 있어요. 일정이 확정되면 이 링크에서 확인할 수 있어요.</p>
        <Link href="/" className="btn outline">홈으로 가기</Link>
      </div>
    </main>
  );
}

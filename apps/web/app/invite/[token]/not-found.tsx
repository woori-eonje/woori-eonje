import Link from "next/link";
import { Logo } from "@/components/primitives";

export default function InvalidInvite() {
  return (
    <main className="screen white" style={{ padding: 20 }}>
      <Logo size={24} />
      <div className="scroll center col" style={{ textAlign: "center", gap: 12 }}>
        <h1 className="t-h2">유효하지 않은 초대 링크예요</h1>
        <p className="t-body2">모임장에게 초대 링크를 다시 요청해 주세요.</p>
        <Link className="btn primary block" href="/">홈으로 가기</Link>
      </div>
    </main>
  );
}

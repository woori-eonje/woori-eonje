import Link from "next/link";
import { Mascot } from "@/components/SkyArt";
import { Logo } from "@/components/primitives";

export default function InvalidInvite() {
  return (
    <main className="screen sky-notice" style={{ padding: 20 }}>
      <Logo size={24} />
      <section className="notice-panel">
        <Mascot pose="lost" />
        <div className="notice-actions">
        <span className="pill accent">404</span>
        <h1 className="t-h2">링크가 바뀌었거나 더 이상 유효하지 않아요</h1>
        <p className="t-body2">모임장에게 새 링크를 받아 주세요. 기존에 제출한 응답은 재발급 후에도 유지돼요.</p>
        <Link className="btn primary block" href="/">홈으로 가기</Link>
        </div>
      </section>
    </main>
  );
}

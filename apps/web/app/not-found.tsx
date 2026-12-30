import Link from "next/link";
import { Logo } from "@/components/primitives";
import { Mascot } from "@/components/SkyArt";

export default function NotFound() {
  return (
    <main className="screen sky-notice">
      <Logo />
      <section className="notice-panel">
        <Mascot pose="lost" />
        <div className="notice-actions">
        <span className="pill accent">404</span>
        <h1 className="t-h1">페이지를 찾을 수 없어요</h1>
        <p className="t-body">주소가 잘못되었거나 페이지가 이동했을 수 있어요.<br />아래에서 다시 시작해 주세요.</p>
        <Link href="/" prefetch={false} className="btn primary block">홈으로 가기</Link>
        <Link href="/meetings" prefetch={false} className="btn outline block">내 모임 보기</Link>
        </div>
      </section>
    </main>
  );
}

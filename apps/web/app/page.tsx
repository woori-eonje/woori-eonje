import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/primitives";
import { Share, Clock, CalendarCheck, PlusCircle } from "@/components/icons";
import { site, siteOpenGraph } from "@/lib/site";
import { LandingPrompt } from "./LandingPrompt";

export const metadata: Metadata = {
  title: site.title,
  alternates: { canonical: "/" },
  robots: { index: process.env.VERCEL_ENV !== "preview", follow: true },
  openGraph: { ...siteOpenGraph, url: "/" },
};

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: site.name,
  alternateName: "우리언제",
  url: `${site.url}/`,
  inLanguage: "ko-KR",
};

export default function LandingPage() {
  return (
    <div className="screen white" style={{ background: "var(--color-bg)" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(website) }} />
      {/* Header */}
      <div
        style={{
          padding: "14px 20px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          flex: "none",
        }}
      >
        <Logo size={28} />
        <Link href="/login" style={{ marginLeft: "auto", padding: "8px 0", fontWeight: 700, fontSize: 14, color: "var(--color-primary)" }}>
          로그인
        </Link>
      </div>

      <main
        className="scroll"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 20,
          padding: "12px 20px 24px",
        }}
      >
        {/* Hero */}
        <div style={{ position: "relative", paddingTop: 8 }}>
          {/* Decorative shapes */}
          <svg
            width="42"
            height="32"
            viewBox="0 0 64 48"
            style={{ position: "absolute", top: 8, right: 4 }}
            aria-hidden="true"
          >
            <path d="M0 48 Q0 0 32 0 Q64 0 64 48 Z" fill="#1A9562" />
            <circle cx="24" cy="22" r="2" fill="#fff" />
            <circle cx="40" cy="22" r="2" fill="#fff" />
            <path
              d="M24 30 Q32 36 40 30"
              stroke="#fff"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
          <svg
            width="36"
            height="22"
            viewBox="0 0 80 44"
            style={{ position: "absolute", top: 56, right: 56 }}
            aria-hidden="true"
          >
            <path
              d="M0 44 Q0 0 40 0 Q80 0 80 44 L62 44 Q62 18 40 18 Q18 18 18 44 Z"
              fill="#D6E7FF"
            />
          </svg>
          <svg
            width="32"
            height="32"
            viewBox="0 0 56 36"
            style={{ position: "absolute", top: 96, right: 10 }}
            aria-hidden="true"
          >
            <path d="M0 36 Q0 0 28 0 Q56 0 56 36 Z" fill="#E6DBF7" />
          </svg>

          <LandingPrompt />

          {/* Headline */}
          <h1
            style={{
              margin: 0,
              fontSize: 28,
              fontWeight: 800,
              lineHeight: 1.3,
              letterSpacing: "-0.035em",
            }}
          >
            언제 되는지,
            <br />
            <span style={{ color: "var(--color-text)" }}>
              이제 한 번에 모아봐요.
            </span>
          </h1>
          <p
            className="t-body"
            style={{
              marginTop: 14,
              color: "var(--color-text-2)",
              maxWidth: 320,
            }}
          >
            모임장이 기간만 정하면, 우리가 흩어진 답변을 정리해서 가장 잘 맞는
            시간을 찾아드려요.
          </p>
        </div>

        {/* Flow preview */}
        <div
          style={{
            background: "#fff",
            border: "1px solid var(--color-line)",
            borderRadius: 20,
            padding: "18px 18px 6px",
          }}
        >
          <div
            className="t-cap"
            style={{
              color: "var(--color-text-2)",
              fontWeight: 800,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              marginBottom: 14,
            }}
          >
            이렇게 흘러가요
          </div>
          {[
            {
              label: "초대 링크 공유",
              sub: "단톡방에 링크 하나만",
              Icon: Share,
              bg: "var(--color-baby-blue)",
              fg: "#1A4F87",
            },
            {
              label: "가능한 시간 고르기",
              sub: "탭으로 빠르게",
              Icon: Clock,
              bg: "var(--color-lavender)",
              fg: "#5A3D8A",
            },
            {
              label: "가장 잘 맞는 시간 확인",
              sub: "모두에게 맞춰서",
              Icon: CalendarCheck,
              bg: "var(--color-primary-soft)",
              fg: "var(--color-primary)",
            },
          ].map((s, i, a) => (
            <div
              key={s.label}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: "10px 0",
                borderBottom:
                  i < a.length - 1 ? "1px dashed var(--color-line)" : "none",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: s.bg,
                  color: s.fg,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flex: "none",
                }}
              >
                <s.Icon size={18} color={s.fg} stroke={1.85} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: "-0.02em",
                  }}
                >
                  {s.label}
                </div>
                <div className="t-cap" style={{ marginTop: 2 }}>
                  {s.sub}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Tagline strip */}
        <div
          style={{
            background: "var(--color-primary-soft)",
            border: "1px solid var(--color-primary-soft-2)",
            borderRadius: 16,
            padding: "14px 16px",
            fontSize: 14,
            fontWeight: 600,
            lineHeight: 1.55,
            letterSpacing: "-0.015em",
            color: "var(--color-primary)",
          }}
        >
          <strong style={{ fontWeight: 800 }}>모임에 초대받았나요?</strong>
          <br />
          받은 초대 링크를 열면 로그인 없이 닉네임과 PIN으로 참여할 수 있어요.
        </div>
      </main>

      {/* Bottom CTA */}
      <div className="bottom-bar">
        <Link
          href="/meetings/new"
          className="btn primary block"
          style={{ justifyContent: "center" }}
        >
          <PlusCircle size={18} color="#fff" />
          <span>모임 만들기</span>
        </Link>
        <Link
          href="/meetings"
          style={{
            background: "transparent",
            border: 0,
            color: "var(--color-text-2)",
            fontFamily: "inherit",
            fontSize: 13,
            padding: 6,
            cursor: "pointer",
            textAlign: "center",
            display: "block",
            textDecoration: "none",
          }}
        >
          내 모임 목록 보기 →
        </Link>
      </div>
    </div>
  );
}

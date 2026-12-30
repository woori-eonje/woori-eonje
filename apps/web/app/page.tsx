import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/primitives";
import Image from "next/image";
import styles from "./landing.module.css";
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

const steps = [
  ["envelope", "링크로 초대"],
  ["clock", "가능한 시간 선택"],
  ["calendar", "결과 확인"],
];

export default function LandingPage() {
  return (
    <main className={styles.home}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(website) }} />
      <LandingPrompt />
      <div className={styles.hero}>
        <div className={styles.scene} aria-hidden="true">
          <Image
            src="/sky/sky.png"
            alt=""
            width={1536}
            height={1024}
            preload
            sizes="(min-width: 820px) 65vw, 100vw"
            className={styles.flight}
          />
          <Image
            src="/sky/sky.png"
            alt=""
            width={1536}
            height={1024}
            sizes="100vw"
            loading="eager"
            className={styles.field}
          />
        </div>
        <header className={styles.header}>
          <Logo className={styles.logo} />
          <Link href="/login" prefetch={false} className={styles.login}>
            로그인
          </Link>
        </header>
        <div className={styles.copy}>
          <h1>
            <span>우리 만날 날,</span> <span>한 번에 정해요</span>
          </h1>
          <p>친구들의 답을 모아 딱 맞는 시간을 찾아요.</p>
        </div>
      </div>
      <section className={styles.guide} aria-labelledby="guide-heading">
        <h2 id="guide-heading">링크 하나면 충분해요</h2>
        <ol>
          {steps.map(([icon, title]) => (
            <li key={icon}>
              <picture>
                <source media="(min-width: 820px)" srcSet={`/sky/desktop-${icon}.svg`} />
                <Image src={`/sky/${icon}.svg`} alt="" width={42} height={42} />
              </picture>
              {title}
            </li>
          ))}
        </ol>
      </section>
      <nav className={styles.actions} aria-label="모임 시작">
        <Link href="/meetings/new" prefetch={false} className={styles.create}>
          <Image src="/sky/plus.svg" width={21} height={21} alt="" />
          모임 만들기
        </Link>
        <Link href="/meetings" prefetch={false} className={styles.list}>
          내 모임 목록 보기
          <Image src="/sky/arrow.svg" width={15} height={15} alt="" />
        </Link>
      </nav>
      <p className={styles.note}>
        <Image src="/sky/mail.svg" width={19} height={19} alt="" />
        <span>
          <strong>초대 링크</strong>가 있으면 로그인 없이 참여할 수 있어요
        </span>
      </p>
    </main>
  );
}

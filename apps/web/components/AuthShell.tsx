import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "./primitives";
import styles from "./AuthShell.module.css";

export function AuthShell({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <main className={`screen ${styles.page}`}>
      <header className={styles.sky}>
        <Image
          src="/sky/sky.png"
          alt=""
          width={1536}
          height={1024}
          sizes="(min-width: 820px) 800px, (max-width: 480px) 100vw, 480px"
          preload
        />
        <Logo className={styles.logo} />
        <Link href="/" prefetch={false}>←&nbsp; 홈으로</Link>
        <p>친구들의 답을 모아 딱 맞는 시간을 찾아요.</p>
      </header>
      <div className={`${styles.panel} ${compact ? styles.compact : ""}`}>{children}</div>
    </main>
  );
}

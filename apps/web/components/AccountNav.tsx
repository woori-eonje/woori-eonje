"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { logout } from "@/lib/auth";
import { Logo } from "./primitives";

export function AccountNav({ mobile = false }: { mobile?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  async function signOut() {
    await logout().catch(() => {});
    router.push("/login");
  }
  return (
    <nav aria-label="계정" className={mobile ? "mobile-account" : "desktop-account"}>
      <Link prefetch={false} href="/meetings" aria-label="내 모임 홈">
        <Logo size={mobile ? 44 : 53} />
      </Link>
      {!mobile && (
        <Link prefetch={false} href="/meetings" className="fg-primary">
          내 모임
        </Link>
      )}
      <Link href="/settings" prefetch={false}>계정 설정</Link>
      <button type="button" onClick={signOut}>
        로그아웃
      </button>
      {!mobile && (
        <Link className={pathname === "/meetings" ? "fg-primary" : "btn primary"} href="/meetings/new" prefetch={false}>
          ＋ 새 모임 만들기
        </Link>
      )}
    </nav>
  );
}

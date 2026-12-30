"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Logo } from "@/components/primitives";
import { ChevronRight } from "@/components/icons";
import { getToken } from "@/lib/api";
import styles from "./invite.module.css";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("pageshow", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}

export function InviteHeader({ meetingId }: { meetingId?: number }) {
  const loggedIn = useSyncExternalStore(subscribe, () => Boolean(getToken()), () => false);
  return (
    <header className={styles.header}>
      <Logo />
      {loggedIn && (
        <Link prefetch={false} href={meetingId ? `/meetings?from=${meetingId}` : "/meetings"}>
          내 모임 <ChevronRight size={16} color="currentColor" />
        </Link>
      )}
    </header>
  );
}

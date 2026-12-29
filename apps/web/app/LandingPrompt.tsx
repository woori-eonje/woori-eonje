"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/api";

export function LandingPrompt() {
  const router = useRouter();
  useEffect(() => {
    if (getToken()) router.replace("/meetings");
  }, [router]);
  return null;
}

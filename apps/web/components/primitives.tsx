"use client";

import React from "react";
import Image from "next/image";
import { ChevronLeft } from "./icons";
import {
  Button as ShadcnButton,
  type ButtonProps as ShadcnButtonProps,
} from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* ── Button
   기존 variant API (primary/secondary/outline/ghost/danger) 유지
   shadcn/ui Button을 내부 엔진으로 사용                          ── */
interface ButtonProps extends Omit<ShadcnButtonProps, "variant" | "size"> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "default" | "lg" | "icon";
  primary?: boolean;
  secondary?: boolean;
  outline?: boolean;
  ghost?: boolean;
  danger?: boolean;
  block?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_MAP: Record<string, ShadcnButtonProps["variant"]> = {
  primary:   "default",
  secondary: "secondary",
  outline:   "outline",
  ghost:     "ghost",
  danger:    "destructive",
};

export function Button({
  variant,
  primary, secondary, outline, ghost, danger,
  size = "default",
  block,
  leftIcon,
  rightIcon,
  children,
  className,
  ...rest
}: ButtonProps) {
  const v = variant
    || (primary && "primary")
    || (secondary && "secondary")
    || (outline && "outline")
    || (ghost && "ghost")
    || (danger && "danger")
    || "primary";

  return (
    <ShadcnButton
      variant={VARIANT_MAP[v]}
      size={size}
      className={cn(block && "w-full", className)}
      {...rest}
    >
      {leftIcon}
      {children}
      {rightIcon}
    </ShadcnButton>
  );
}

/* ── TopBar ── */
interface TopBarProps {
  title?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}
export function TopBar({ title, onBack, right }: TopBarProps) {
  return (
    <div className="topbar">
      {onBack ? (
        <button className="icon-btn" onClick={onBack} aria-label="뒤로">
          <ChevronLeft size={22} />
        </button>
      ) : (
        <span className="spacer-btn" />
      )}
      {title && <div className="title">{title}</div>}
      {right || <span className="spacer-btn" />}
    </div>
  );
}

/* ── Logo ── */
export function Logo({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <Image
      src="/sky/logo.png"
      alt="우리 언제?"
      height={763}
      width={2061}
      sizes="(min-width: 820px) 166px, 120px"
      preload
      className={className}
      style={{ width: className ? undefined : Math.max(120, Math.round(size * 2061 / 763)), height: "auto", display: "block" }}
    />
  );
}

/* ── StatusPill ── */
export type MeetingStatus = "COLLECTING" | "READY_TO_CONFIRM" | "CONFIRMED" | "CLOSED" | "EXPIRED";
const STATUS_MAP: Record<MeetingStatus, { cls: string; label: string; dot?: string }> = {
  COLLECTING:        { cls: "ok",     label: "응답 수집 중", dot: "var(--color-primary)" },
  READY_TO_CONFIRM:  { cls: "maybe",  label: "확정 필요",    dot: "var(--color-maybe)" },
  CONFIRMED:         { cls: "ok",     label: "✓ 확정됨" },
  CLOSED:            { cls: "gray",   label: "종료됨",       dot: "var(--color-text-muted)" },
  EXPIRED:           { cls: "accent", label: "⚠ 마감됨" },
};
export function StatusPill({ status }: { status: MeetingStatus }) {
  const s = STATUS_MAP[status] ?? STATUS_MAP.COLLECTING;
  return (
    <span className={`pill ${s.cls}`}>
      {s.dot && (
        <span style={{ width: 6, height: 6, borderRadius: 999, background: s.dot, display: "inline-block" }} />
      )}
      {s.label}
    </span>
  );
}

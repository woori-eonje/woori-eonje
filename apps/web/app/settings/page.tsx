"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AccountNav } from "@/components/AccountNav";
import { Button, TopBar } from "@/components/primitives";
import { getApiErrorMessage } from "@/lib/errors";
import { ApiError, getToken } from "@/lib/api";
import { getMe, updateNickname, withdraw } from "@/lib/auth";
import type { AuthUser } from "@whenwe/types";

function NicknameForm({ user, onSaved, verifyAccount }: {
  user: AuthUser;
  onSaved: (user: AuthUser) => void;
  verifyAccount: () => boolean;
}) {
  const [value, setValue] = useState(user.nickname);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const nickname = value.trim();
  const valid = nickname.length > 0 && nickname.length <= 30;
  const disabled = saving || !valid || nickname === user.nickname;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !verifyAccount()) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateNickname({ nickname });
      if (!verifyAccount()) return;
      onSaved(updated);
      setValue(updated.nickname);
      setSaved(true);
    } catch (e) {
      setError(getApiErrorMessage(e, "닉네임을 변경하지 못했어요."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} style={{ display: "grid", gap: 8, marginTop: 16 }}>
      <label htmlFor="nickname" style={{ fontSize: 13, fontWeight: 700 }}>닉네임</label>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input id="nickname" className="input" autoComplete="nickname" maxLength={30} required
          style={{ minWidth: 0 }} disabled={saving} value={value} aria-invalid={!valid}
          aria-describedby="nickname-help" onChange={(e) => {
            setValue(e.target.value);
            setError(null);
            setSaved(false);
          }} />
        <Button type="submit" disabled={disabled}>{saving ? "저장 중…" : "저장"}</Button>
      </div>
      <p id="nickname-help" className="t-cap">1~30자로 입력해 주세요. 이미 참여한 모임에서는 기존 닉네임이 유지돼요.</p>
      {error && <p role="alert" className="t-cap" style={{ color: "var(--color-error)" }}>{error}</p>}
      {saved && <p role="status" className="t-cap" style={{ color: "var(--color-primary)" }}>닉네임을 변경했어요.</p>}
    </form>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const account = useRef<string | null>(null);
  const verifyAccount = () => {
    if (account.current && getToken() === account.current) return true;
    window.location.reload();
    return false;
  };

  useEffect(() => {
    account.current = getToken();
    if (!account.current) {
      router.replace("/login?redirect=/settings");
      return;
    }
    let active = true;
    getMe().then((me) => {
      if (active && verifyAccount()) setUser(me);
    }).catch((e) => {
      if (!active || (e instanceof ApiError && e.code === "UNAUTHENTICATED")) return;
      if (verifyAccount()) setLoadError(getApiErrorMessage(e, "계정 정보를 불러오지 못했어요."));
    });
    window.addEventListener("storage", verifyAccount);
    window.addEventListener("pageshow", verifyAccount);
    return () => {
      active = false;
      window.removeEventListener("storage", verifyAccount);
      window.removeEventListener("pageshow", verifyAccount);
    };
  }, [router, attempt]);

  const handleWithdraw = async () => {
    if (!password || !confirmed || deleting || !verifyAccount()) return;
    setDeleting(true);
    setError(null);
    try {
      await withdraw(password);
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.code === "INVALID_CREDENTIALS") {
        setError("비밀번호가 올바르지 않아요.");
      } else {
        setError(getApiErrorMessage(e, "회원 탈퇴를 처리하지 못했어요."));
      }
      setDeleting(false);
    }
  };

  return (
    <div className="sky-workspace">
      <AccountNav />
      <div className="screen sky-detail settings">
      <TopBar title="계정 설정" onBack={() => router.push("/meetings")} />
      <main className="scroll" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
        <section className="card tight">
          <div className="t-cap" style={{ fontWeight: 800, marginBottom: 8 }}>내 계정</div>
          {loadError ? (
            <div role="alert">
              <p className="t-body2">{loadError}</p>
              <Button outline onClick={() => {
                if (!verifyAccount()) return;
                setLoadError(null);
                setAttempt(value => value + 1);
              }}>다시 시도</Button>
            </div>
          ) : <div className="t-body2" style={{ overflowWrap: "anywhere" }}>{user?.email ?? "불러오는 중…"}</div>}
          {user && <NicknameForm user={user} onSaved={setUser} verifyAccount={verifyAccount} />}
        </section>

        <section className="card tight">
          <h2 className="t-h3">비밀번호 재설정</h2>
          <p className="t-body2" style={{ margin: "8px 0 14px" }}>가입한 이메일로 재설정 링크를 받아 비밀번호를 바꿀 수 있어요.</p>
          <Link prefetch={false} className="btn outline block" href="/forgot-password">비밀번호 재설정하기</Link>
        </section>

        <section className="card" style={{ background: "var(--we-color-vote-no)", border: "none" }}>
          <h2 className="t-h3" style={{ color: "var(--color-error)" }}>회원 탈퇴</h2>
          <p className="t-body2" style={{ marginTop: 8 }}>
            내가 만든 모임과 해당 모임의 모든 응답이 삭제됩니다. 다른 모임에 제출한 응답은 유지되지만 더 이상 수정할 수 없어요.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 18 }}>
            <label htmlFor="withdraw-password" style={{ fontSize: 13, fontWeight: 700 }}>현재 비밀번호</label>
            <input id="withdraw-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="현재 비밀번호를 입력해 주세요" />
          </div>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} style={{ marginTop: 4, accentColor: "var(--color-error)" }} />
            <span className="t-body2">삭제되는 내용을 확인했으며 탈퇴에 동의합니다.</span>
          </label>
          {error && <p role="alert" className="t-cap" style={{ color: "var(--color-error)", marginTop: 12, fontWeight: 700 }}>{error}</p>}
          <Button block danger disabled={!user || !password || !confirmed || deleting} onClick={handleWithdraw} style={{ marginTop: 18 }}>
            {deleting ? "탈퇴 처리 중…" : "회원 탈퇴"}
          </Button>
        </section>
      </main>
      </div>
    </div>
  );
}

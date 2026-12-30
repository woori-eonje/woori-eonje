"use client";

import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { login, signup } from "@/lib/auth";
import { ApiError, getToken, storageAvailable, storageNotice } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/errors";

// useSearchParams 는 정적 프리렌더 시 Suspense 경계가 필요하다(Next 빌드 요구).
export default function LoginPage() {
  return (
    <Suspense fallback={<div className="screen white" style={{ background: "var(--color-bg)" }} />}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("redirect");
  const redirect = requested && /^\/(?![\\/])/.test(requested) ? requested : "/meetings";

  useEffect(() => {
    if (getToken()) router.replace(redirect);
  }, [redirect, router]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [emailError, setEmailError] = useState<string | null>(null);
  const [touched, setTouched] = useState({ nickname: false, email: false, password: false });
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const passwordValid = password.length >= 8 && password.length <= 72;
  const nicknameValid = nickname.trim().length >= 1 && nickname.trim().length <= 30;
  const invalidName = (touched.nickname || !!nickname) && !nicknameValid;
  const invalidEmail = !!emailError || ((touched.email || !!email) && !emailValid);
  const invalidPassword = (touched.password || !!password) && !passwordValid;
  const valid = !emailError && emailValid && passwordValid && (!isSignup || nicknameValid);
  const switchMode = () => {
    setIsSignup((current) => !current);
    setNickname("");
    setEmail("");
    setPassword("");
    setTouched({ nickname: false, email: false, password: false });
    setEmailError(null);
    setError(null);
  };

  const handleSubmit = async () => {
    if (!valid || loading) return;
    if (!storageAvailable()) {
      setError(storageNotice);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (isSignup) await signup(email.trim(), password, nickname.trim());
      await login(email.trim(), password);
      router.push(redirect);
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_ALREADY_EXISTS") {
        setEmailError("이미 사용 중인 이메일이에요. 로그인하거나 다른 이메일을 사용해 주세요.");
      } else if (e instanceof ApiError && e.code === "INVALID_CREDENTIALS") {
        setError("이메일 또는 비밀번호가 맞지 않아요.");
      } else {
        setError(getApiErrorMessage(e, "잠시 후 다시 시도해 주세요."));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell compact={isSignup}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div>
          <h1 className="t-h2" style={{ marginBottom: 4 }}>
            {isSignup ? "회원가입" : "로그인"}
          </h1>
          <p className="t-body2">
            {isSignup
              ? "내가 만든 모임과 참여한 모임을 한곳에서 볼 수 있어요."
              : redirect.startsWith("/invite/")
                ? "로그인하면 초대받은 모임으로 돌아가요."
                : redirect === "/meetings"
                  ? "내 모임을 보려면 로그인해 주세요."
                  : "모임을 만들려면 로그인해 주세요."}
          </p>
        </div>

        {isSignup && (
          <div style={{ display: "grid", gap: 7 }}>
            <label htmlFor="nickname" className="t-body2">
              이름 (닉네임)<small>1~30자</small>
              <output>{nickname.trim().length} / 30</output>
            </label>
            <input
              id="nickname"
              name="nickname"
              autoComplete="nickname"
              required
              disabled={loading}
              className="input"
              placeholder="이름을 입력해 주세요"
              value={nickname}
              onChange={(event) => {
                setNickname(event.target.value);
                setError(null);
              }}
              onBlur={() => setTouched({ ...touched, nickname: true })}
              aria-invalid={invalidName}
              aria-describedby="nickname-hint"
            />
            <p
              id="nickname-hint"
              hidden={!invalidName}
              className="t-cap"
              aria-live="polite"
              style={{ color: invalidName ? "var(--color-error)" : undefined }}
            >
              닉네임을 1~30자로 입력해 주세요.
            </p>
          </div>
        )}

        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="email" className="t-body2">
            이메일
          </label>
          <input
            id="email"
            name="email"
            autoComplete="username"
            required
            disabled={loading}
            className="input"
            type="email"
            placeholder="이메일 주소를 입력해 주세요"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setEmailError(null);
              setError(null);
            }}
            onBlur={() => setTouched({ ...touched, email: true })}
            aria-invalid={invalidEmail}
            aria-describedby="email-hint"
          />
          <p
            id="email-hint"
            hidden={!invalidEmail}
            className="t-cap"
            role={emailError ? "alert" : undefined}
            style={{ color: invalidEmail ? "var(--color-error)" : undefined }}
          >
            {emailError ??
              (invalidEmail && email.trim() ? "이메일 형식을 확인해 주세요." : "이메일 주소를 입력해 주세요.")}
          </p>
        </div>

        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="password" className="t-body2">
            비밀번호
          </label>
          <input
            id="password"
            name="password"
            required
            disabled={loading}
            className="input"
            type="password"
            placeholder="8~72자"
            autoComplete={isSignup ? "new-password" : "current-password"}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            onBlur={() => setTouched({ ...touched, password: true })}
            aria-invalid={invalidPassword}
            aria-describedby="password-hint"
          />
          <p
            id="password-hint"
            hidden={!invalidPassword}
            className="t-cap"
            style={{ color: invalidPassword ? "var(--color-error)" : undefined }}
          >
            {invalidPassword ? "비밀번호를 8~72자로 입력해 주세요." : "8~72자"}
          </p>
          {!isSignup && (
            <Link
              href="/forgot-password"
              prefetch={false}
              style={{ justifySelf: "end", color: "var(--color-primary)", fontSize: 13, fontWeight: 700 }}
            >
              비밀번호를 잊으셨나요?
            </Link>
          )}
        </div>

        {error && (
          <p role="alert" className="t-body2" style={{ color: "var(--color-error)" }}>
            {error}
          </p>
        )}

        <button type="submit" className="btn primary block" disabled={!valid || loading}>
          {loading ? "처리 중…" : isSignup ? "가입하기" : "로그인"}
        </button>
        <button
          type="button"
          onClick={switchMode}
          disabled={loading}
          className="t-body2"
          style={{ cursor: "pointer" }}
        >
          {isSignup ? "이미 계정이 있으신가요?" : "계정이 없으신가요?"}
          <strong>{isSignup ? "로그인" : "회원가입"} →</strong>
        </button>
      </form>
    </AuthShell>
  );
}

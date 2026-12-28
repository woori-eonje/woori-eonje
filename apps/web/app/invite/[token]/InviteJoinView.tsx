"use client";

import { MemberResponse } from "@/components/meeting/MemberResponse";
import { organizerParticipationEnabled } from "@/lib/organizerParticipation";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button, Logo } from "@/components/primitives";
import { Calendar, ChevronRight } from "@/components/icons";
import { ApiError, getToken, storageAvailable, storageNotice } from "@/lib/api";
import { fetchMyPicks } from "@/lib/availability";
import { getMe } from "@/lib/auth";
import { getApiErrorMessage } from "@/lib/errors";
import { ForgetGuestButton } from "./ForgetGuestButton";
import { useInviteDeadline } from "./useInviteDeadline";
import { useRestoreLimit } from "./useRestoreLimit";
import { InviteProgress, WaitingScreen } from "./InviteStatus";
import type { InviteVM } from "@/lib/invite";
import {
  registerParticipant,
  restoreParticipantSession,
  isValidGuestSession,
  saveParticipant,
  loadParticipant,
  restoreStoredParticipant,
  type StoredParticipant,
} from "@/lib/participant";

const GUEST_NAME_PATTERN = /^[가-힣A-Za-z0-9]+(?: [가-힣A-Za-z0-9]+)*$/;

export function InviteJoinView({ token, vm }: { token: string; vm: InviteVM }) {
  const router = useRouter();
  const authAtJoin = useRef<string | null>(null);
  const [expired, setExpired] = useState(false);
  const deadline = Date.parse(vm.responseDeadline);
  useInviteDeadline(deadline, () => {
    setExpired(true);
    router.refresh();
  });

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [saved, setSaved] = useState<StoredParticipant | null>(null);
  const [checking, setChecking] = useState(true);
  const [restoreError, setRestoreError] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [showGuestForm, setShowGuestForm] = useState(false);
  const [guestMode, setGuestMode] = useState<"register" | "restore">("register");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalizedName = name.trim().replace(/\s+/g, " ");
  const guestNameValid =
    normalizedName.length >= 2
    && normalizedName.length <= 12
    && GUEST_NAME_PATTERN.test(normalizedName);
  const nameValid = isLoggedIn ? normalizedName.length >= 2 && normalizedName.length <= 12 : guestNameValid;
  const restoring = guestMode === "restore";
  const limit = useRestoreLimit(normalizedName);
  const limited = restoring && limit.seconds > 0;
  const [nameError, setNameError] = useState<string | null>(null);
  const pinError = (pin.length > 0 || pinConfirm.length > 0) && pin.length !== 4;
  const confirmError = pinConfirm.length > 0 && pin.length === 4 && pinConfirm !== pin;
  const resetErrors = () => {
    setError(null);
    setNameError(null);
  };
  const pinValid = /^\d{4}$/.test(pin);
  const valid =
    !limited && !nameError && nameValid
    && (
      isLoggedIn
      || (pinValid && (guestMode === "restore" || pin === pinConfirm))
    );

  useEffect(() => {
    const initialAuth = getToken();
    authAtJoin.current = initialAuth;
    const update = () => {
      if (getToken() !== initialAuth) {
        window.location.reload();
      } else if (!initialAuth) {
        setSaved(loadParticipant(vm.meetingId));
      }
    };
    update();
    window.addEventListener("storage", update);
    window.addEventListener("pageshow", update);
    let active = true;
    if (!initialAuth) {
      restoreStoredParticipant(vm.meetingId, token)
        .then(async prior => {
          if (!active) return;
          if (!storageAvailable()) setSessionNotice(storageNotice);
          if (prior?.editToken) {
            try {
              await fetchMyPicks(vm.meetingId, prior.editToken, prior.participantId);
            } catch (e) {
              if (!(e instanceof ApiError && e.code === "PARTICIPANT_EDIT_TOKEN_INVALID")) throw e;
              if (active && !loadParticipant(vm.meetingId)) setSessionNotice("이전 참여 정보가 만료됐어요. 다시 참여하거나 닉네임과 PIN으로 응답을 찾아 주세요.");
            }
          }
          if (active) update();
        })
        .catch(() => { if (active) setRestoreError(true); })
        .finally(() => { if (active) setChecking(false); });
    } else {
      // 회원은 등록 API가 현재 계정의 기존 참여자를 찾아 돌려준다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsLoggedIn(true);
      getMe()
        .then((user) => { if (active) setName(user.nickname); })
        .catch((e) => { if (active) setError(getApiErrorMessage(e, "회원 정보를 불러오지 못했어요.")); });
    }
    return () => {
      active = false;
      window.removeEventListener("storage", update);
      window.removeEventListener("pageshow", update);
    };
  }, [token, vm.meetingId]);

  const isClosed = () => {
    if (new Date().getTime() < deadline) return false;
    setExpired(true);
    router.refresh();
    return true;
  };

  const handleStart = async () => {
    if (!valid || submitting || isClosed()) return;
    if (getToken() !== authAtJoin.current || Boolean(getToken()) !== isLoggedIn) {
      window.location.reload();
      return;
    }
    if (!storageAvailable()) { setError(storageNotice); return; }
    setSubmitting(true);
    setError(null);
    try {
      const res =
        !isLoggedIn && guestMode === "restore"
          ? await restoreParticipantSession(token, normalizedName, pin)
          : await registerParticipant(
              token,
              normalizedName,
              isLoggedIn,
              !isLoggedIn ? pin : undefined,
            );
      if (getToken() !== authAtJoin.current) {
        window.location.reload();
        return;
      }
      if (!isLoggedIn && !isValidGuestSession(res)) {
        setError("응답 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        setSubmitting(false);
        return;
      }
      // 새 참여가 성공한 뒤에만 이전 세션을 교체한다.
      try {
        saveParticipant(vm.meetingId, {
          participantId: res.participantId,
          editToken: res.participantEditToken,
          guestName: res.guestName,
        });
      } catch {
        setError("이 기기에 참여 정보를 저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 기존 응답을 불러와 주세요.");
        setSubmitting(false);
        return;
      }
      router.push(`/invite/${token}/time-select`);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 410 || e.code === "RESPONSE_DEADLINE_PASSED")) {
        setExpired(true);
        router.refresh();
        return;
      }
      // 로그인 참여인데 토큰이 만료/부재면 로그인으로 유도.
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        router.push(`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`);
        return;
      }
      if (restoring && limit.record(e)) {
        setSubmitting(false);
        return;
      }
      if (e instanceof ApiError && e.code === "PARTICIPANT_NICKNAME_TAKEN") {
        setNameError("이미 사용 중인 닉네임이에요.");
      } else if (e instanceof ApiError && e.code === "INVALID_PARTICIPANT_CREDENTIALS") {
        setError("닉네임의 띄어쓰기와 참여 PIN을 다시 확인해 주세요.");
      } else {
        setError(getApiErrorMessage(e, "참여에 실패했어요. 잠시 후 다시 시도해 주세요."));
      }
      setSubmitting(false);
    }
  };

  if (expired) return <WaitingScreen vm={vm} />;

  // 모임 정보 카드 (공통)
  const MeetingInfoCard = (
    <div style={{
      background: "var(--color-surface)",
      border: "1px solid var(--color-line)",
      borderRadius: 20, padding: 20,
      display: "flex", flexDirection: "column", gap: 14,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{
          width: 44, height: 44, borderRadius: 14,
          background: "var(--color-primary-soft)",
          display: "inline-flex", alignItems: "center", justifyContent: "center",
        }}>
          <Calendar size={22} color="var(--color-primary)" />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: "var(--color-primary)", letterSpacing: "0.04em" }}>{vm.categoryLabel}</div>
          <h2 className="t-h2">{vm.title}</h2>
        </div>
      </div>

      <InviteProgress invite={vm} />
      {vm.description && <p className="t-body2">{vm.description}</p>}

      <div className="divider" />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <div className="t-cap">조율 기간</div>
          <div className="t-body" style={{ fontWeight: 700 }}>{vm.periodLabel}</div>
        </div>
        <div>
          <div className="t-cap">예상 소요</div>
          <div className="t-body" style={{ fontWeight: 700 }}>{vm.durationLabel}</div>
        </div>
        <div>
          <div className="t-cap">선택 시간대</div>
          <div className="t-body2" style={{ fontWeight: 600 }}>{vm.timeWindowLabel}</div>
        </div>
        <div>
          <div className="t-cap">응답 마감</div>
          <div className="t-body" style={{ fontWeight: 700 }}>{vm.deadlineLabel}</div>
        </div>
      </div>
    </div>
  );

  // ── 로그인 상태 or 비회원 폼 단계 ──
  if (isLoggedIn || showGuestForm) {
    const form = (
      <div className="screen">
        <div style={{ padding: "14px 20px", background: "var(--color-surface)", borderBottom: "1px solid var(--color-line)", display: "flex", alignItems: "center" }}>
          <Logo size={24} />
        </div>

        <div className="scroll" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: 18 }}>
          {MeetingInfoCard}

          <form id="join-form" inert={submitting} noValidate onSubmit={(event) => { event.preventDefault(); void handleStart(); }}
            style={{ display: "grid", gap: 18 }}>
            <div style={{ display: "grid", gap: 8 }}>
              <label htmlFor="participant-name" style={{ fontSize: 13, fontWeight: 700 }}>
                닉네임 <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>*</span>
              </label>
              <input
                id="participant-name" className="input" required disabled={submitting}
                placeholder={restoring ? "참여할 때 사용한 닉네임" : "단톡방에서 쓰는 이름이면 좋아요"}
                value={name}
                onChange={(e) => { setName(e.target.value); resetErrors(); }}
                aria-invalid={!!nameError || (name.length > 0 && !nameValid)}
                aria-describedby="participant-name-help"
                autoFocus={!isLoggedIn}
              />
              <div id="participant-name-help" className="t-cap"
                role={nameError ? "alert" : undefined}
                style={{ color: nameError || (name && !nameValid) ? "var(--color-error)" : "var(--color-text-2)" }}>
                {nameError ?? (isLoggedIn
                  ? nameValid ? "이 모임에서만 사용하는 이름이에요."
                    : "모임에서는 2~12자 이름을 사용해요. 여기서 바꿔도 계정 닉네임은 그대로예요."
                  : restoring && (!name || guestNameValid)
                    ? "참여할 때 쓴 닉네임을 띄어쓰기까지 같게 입력해 주세요."
                    : "한글, 영문, 숫자와 띄어쓰기로 2~12자를 입력해 주세요.")}
              </div>
            </div>

            {!isLoggedIn && (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label htmlFor="participant-pin" style={{ fontSize: 13, fontWeight: 700 }}>
                    참여 PIN <span style={{ color: "var(--color-accent)", fontWeight: 800 }}>*</span>
                  </label>
                  <input
                    id="participant-pin"
                    className="input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={restoring ? "참여할 때 정한 숫자 4자리" : "숫자 4자리"}
                    value={pin}
                    onChange={(event) => { setPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setError(null); }}
                    required disabled={submitting} aria-invalid={pinError}
                    maxLength={4}
                    aria-describedby="participant-pin-help"
                  />
                  <div id="participant-pin-help" className="t-cap" aria-live="polite"
                    style={{ color: pinError ? "var(--color-error)" : undefined }}>
                    {pinError ? "숫자 4자리를 입력해 주세요." : restoring
                      ? "이전에 설정한 PIN으로 내 응답을 불러와요."
                      : "다른 기기에서 응답을 불러올 때 사용할 PIN을 정해 주세요."}
                  </div>
                </div>

                {guestMode === "register" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <label htmlFor="participant-pin-confirm" style={{ fontSize: 13, fontWeight: 700 }}>
                      참여 PIN 확인 <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>*</span>
                    </label>
                    <input
                      id="participant-pin-confirm"
                      className="input"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="한 번 더 입력해 주세요"
                      value={pinConfirm}
                      onChange={(event) => { setPinConfirm(event.target.value.replace(/\D/g, "").slice(0, 4)); setError(null); }}
                      required disabled={submitting} aria-invalid={confirmError}
                      aria-describedby={confirmError ? "pin-confirm-error" : undefined}
                      maxLength={4}
                    />
                    {confirmError && (
                      <div id="pin-confirm-error" role="alert" className="t-cap" style={{ color: "var(--color-error)", fontWeight: 600 }}>
                        {pinConfirm.length < 4 ? "숫자 4자리를 입력해 주세요." : "참여 PIN이 서로 달라요."}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setGuestMode((current) => current === "register" ? "restore" : "register");
                    setPin("");
                    setPinConfirm("");
                    resetErrors();
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--color-primary)",
                    fontFamily: "inherit",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                    padding: 0,
                    textAlign: "center",
                  }}
                >
                  {guestMode === "register"
                    ? "이미 참여했나요? 기존 응답 불러오기"
                    : "처음 참여하시나요? 새로 참여하기"}
                </button>
              </>
            )}

          </form>

          {!isLoggedIn && (
            <button
              disabled={submitting}
              onClick={() => {
                setSaved(loadParticipant(vm.meetingId));
                setShowGuestForm(false);
                setGuestMode("register");
                setPin("");
                setPinConfirm("");
                setName("");
                resetErrors();
              }}
              style={{
                background: "transparent", border: "none",
                color: "var(--color-text-muted)", fontFamily: "inherit",
                fontSize: 13, cursor: "pointer", padding: 0, textAlign: "center" as const,
              }}
            >
              ← 뒤로
            </button>
          )}
        </div>

        <div className="bottom-bar">
          {limited && (
            <div className="t-cap" style={{ textAlign: "center" }}>
              <p role="alert">{limit.reason}</p>
              <p role="timer">{Math.floor(limit.seconds / 60)}분 {limit.seconds % 60}초 후에 다시 시도할 수 있어요.</p>
            </div>
          )}
          {(error || nameError) && <p className="t-cap" role={error ? "alert" : undefined} style={{ color: "var(--color-error)", fontWeight: 700 }}>
            {error ?? "닉네임을 변경하거나 기존 응답을 불러와 주세요."}
          </p>}
          <Button block primary form="join-form" type="submit" disabled={!valid || submitting}>
            {submitting
              ? (guestMode === "restore" ? "불러오는 중..." : "참여 중...")
              : (guestMode === "restore" ? "기존 응답 불러오기" : "참여 시작")}
          </Button>
        </div>
      </div>
    );
    if (!organizerParticipationEnabled || !isLoggedIn || vm.participantCount === 0) return form;
    return (
      <MemberResponse source="invite" meetingId={vm.meetingId} deadline={vm.responseDeadline}
        inviteUrl={`/invite/${token}`} summary={MeetingInfoCard}>
        {form}
      </MemberResponse>
    );
  }

  // ── 미로그인 — 로그인 / 비회원 선택 ──
  return (
    <div className="screen">
      <div style={{ padding: "14px 20px", background: "var(--color-surface)", borderBottom: "1px solid var(--color-line)", display: "flex", alignItems: "center" }}>
        <Logo size={24} />
      </div>

      <div className="scroll" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: 18 }}>
        {MeetingInfoCard}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 2 }}>
            어떻게 참여할까요?
          </div>

          {checking && <p className="t-cap" role="status">이 기기의 참여 정보를 확인하고 있어요.</p>}
          {restoreError && <p className="t-body2" role="alert">이전 참여 정보를 확인하지 못했어요. <button className="chip" onClick={() => window.location.reload()}>다시 확인</button></p>}
          {sessionNotice && <p role="status" className="t-body2">{sessionNotice}</p>}
          {saved && !checking && (
            <div className="card tight" style={{ display: "grid", gap: 12 }}>
              <strong>{saved.guestName}님으로 참여 중이에요</strong>
              <Button block primary onClick={() => {
                if (isClosed()) return;
                const active = loadParticipant(vm.meetingId);
                if (active?.participantId === saved.participantId && active.editToken === saved.editToken) {
                  router.push(`/invite/${token}/time-select`);
                } else {
                  setSaved(active);
                }
              }}>이어서 하기</Button>
              <ForgetGuestButton meetingId={vm.meetingId} participant={saved} onForgot={() => setSaved(null)} />
            </div>
          )}

          {/* 로그인 */}
          <button
            onClick={() => router.push(`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`)}
            style={{
              width: "100%", textAlign: "left",
              background: "var(--color-primary-soft)",
              border: "1.5px solid var(--color-primary)",
              borderRadius: 16, padding: "16px 18px",
              display: "flex", alignItems: "center", gap: 14,
              fontFamily: "inherit", cursor: "pointer",
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: "var(--color-primary)", letterSpacing: "-0.02em" }}>
                로그인하고 참여
              </div>
              <div className="t-cap" style={{ marginTop: 3, color: "var(--color-primary)" }}>
                내 모임 목록에서 참여 이력 확인 가능
              </div>
            </div>
            <ChevronRight size={18} color="var(--color-primary)" />
          </button>

          {/* 비회원 */}
          <button
            disabled={checking}
            onClick={() => {
              setGuestMode("register");
              setShowGuestForm(true);
            }}
            style={{
              width: "100%", textAlign: "left",
              background: "var(--color-surface)",
              border: "1px solid var(--color-line)",
              borderRadius: 16, padding: "16px 18px",
              display: "flex", alignItems: "center", gap: 14,
              fontFamily: "inherit", cursor: "pointer",
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: "-0.02em" }}>
                {saved ? "다른 이름으로 참여" : "비회원으로 입장"}
              </div>
              <div className="t-cap" style={{ marginTop: 3 }}>
                닉네임과 참여 PIN으로 참여
              </div>
            </div>
            <ChevronRight size={18} color="var(--color-text-muted)" />
          </button>
        </div>
      </div>
    </div>
  );
}

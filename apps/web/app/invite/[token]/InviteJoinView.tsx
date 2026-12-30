"use client";

import { listMeetings } from "@/lib/meetings";
import { MemberResponse } from "@/components/meeting/MemberResponse";
import { takeGuestNotice } from "./submission";
import { organizerParticipationEnabled } from "@/lib/organizerParticipation";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/primitives";
import { InviteHeader } from "./InviteHeader";
import { MeetingLoading } from "@/components/meeting/MeetingLoading";
import { Stamp } from "@/components/SkyArt";
import styles from "./invite.module.css";
import { ChevronRight } from "@/components/icons";
import { ApiError, getToken, storageAvailable, storageNotice } from "@/lib/api";
import { fetchMyPicks } from "@/lib/availability";
import { getMe } from "@/lib/auth";
import { getApiErrorMessage } from "@/lib/errors";
import { ForgetGuestButton } from "./ForgetGuestButton";
import { useInviteDeadline } from "./useInviteDeadline";
import { useRestoreLimit } from "./useRestoreLimit";
import { WaitingScreen } from "./InviteStatus";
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

  const [isOwner, setIsOwner] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [saved, setSaved] = useState<StoredParticipant | null>(null);
  const [checking, setChecking] = useState(true);
  const [restoreError, setRestoreError] = useState(false);
  const [forgotten, setForgotten] = useState(false);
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
    normalizedName.length >= 2 && normalizedName.length <= 12 && GUEST_NAME_PATTERN.test(normalizedName);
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
    !limited &&
    !nameError &&
    nameValid &&
    (isLoggedIn || (pinValid && (guestMode === "restore" || pin === pinConfirm)));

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
        .then(async (prior) => {
          if (!active) return;
          if (!prior && takeGuestNotice(vm.meetingId)) setForgotten(true);
          if (!storageAvailable()) setSessionNotice(storageNotice);
          if (prior?.editToken) {
            try {
              await fetchMyPicks(vm.meetingId, prior.editToken, prior.participantId);
            } catch (e) {
              if (!(e instanceof ApiError && e.code === "PARTICIPANT_EDIT_TOKEN_INVALID")) throw e;
              if (active && !loadParticipant(vm.meetingId))
                setSessionNotice(
                  "이전 참여 정보가 만료됐어요. 다시 참여하거나 닉네임과 PIN으로 응답을 찾아 주세요.",
                );
            }
          }
          if (active) update();
        })
        .catch(() => {
          if (active) setRestoreError(true);
        })
        .finally(() => {
          if (active) setChecking(false);
        });
    } else {
      // 회원은 등록 API가 현재 계정의 기존 참여자를 찾아 돌려준다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsLoggedIn(true);
      // 참여하지 않은 모임장도 관리할 수 있다. 닉네임이 아닌 내 목록의 역할만 사용한다.
      void listMeetings().then((meetings) => {
        if (active && getToken() === initialAuth) {
          setIsOwner(meetings.some((m) => m.meetingId === vm.meetingId && m.role === "ORGANIZER"));
        }
      }).catch(() => { /* 목록 조회 실패 시에도 응답은 계속할 수 있다. */ });
      getMe()
        .then((user) => {
          if (active) setName(user.nickname);
        })
        .catch((e) => {
          if (active) setError(getApiErrorMessage(e, "회원 정보를 불러오지 못했어요."));
        });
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
    if (!storageAvailable()) {
      setError(storageNotice);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res =
        !isLoggedIn && guestMode === "restore"
          ? await restoreParticipantSession(token, normalizedName, pin)
          : await registerParticipant(token, normalizedName, isLoggedIn, !isLoggedIn ? pin : undefined);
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
        setError(
          "이 기기에 참여 정보를 저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 기존 응답을 불러와 주세요.",
        );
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

  const stamp = (
    <Stamp
      category={vm.categoryLabel === "스터디" ? "study" : vm.categoryLabel === "비즈니스" ? "business" : "friend"}
    />
  );
  const manageLink = isOwner && (
    <Link prefetch={false} className={styles.manage} href={`/meetings/${vm.meetingId}/dashboard`}>모임 관리하기</Link>
  );
  const invitation = (pending = false) => (
    <div className={styles.invitation}>
      <h1>
        {isOwner ? <>내가 만든<br />모임이에요</> : pending ? <>모임<br />초대장이에요</> : vm.organizerName ? (
          <>
            <b>{vm.organizerName}</b>님이
            <br /> 초대했어요!
          </>
        ) : (
          "초대장이 도착했어요!"
        )}
      </h1>
      <div className={styles.envelope}>
        <section className={styles.letter}>
          {stamp}
          <small>INVITATION　·　{vm.categoryLabel}</small>
          <h2>{vm.title}</h2>
          {vm.description && <p>{vm.description}</p>}
          <dl>
            <dt>조율 기간</dt>
            <dd>{vm.periodLabel}</dd>
            <dt>예상 소요</dt>
            <dd>{vm.durationLabel}</dd>
            <dt>선택 시간대</dt>
            <dd>{vm.timeWindowLabel}</dd>
            <dt>응답 마감</dt>
            <dd>{vm.deadlineLabel}</dd>
          </dl>
        </section>
        <div className={styles.seal}>
          {Number.isInteger(vm.respondedCount) && (
            <span>
              {Number.isInteger(vm.participantCount) && `${vm.participantCount}명 중 `}
              {vm.respondedCount}명이 응답했어요
            </span>
          )}
        </div>
      </div>
    </div>
  );
  const inviteStatus = (content: React.ReactNode) => (
    <main className={styles.page}>
      <div className={styles.brand}><InviteHeader meetingId={vm.meetingId} /></div>
      <div className={styles.grid}>
        {invitation(true)}
        <section className={styles.choices}>
          {content}
          {manageLink}
        </section>
      </div>
    </main>
  );

  if (checking && !isLoggedIn) {
    return inviteStatus(<MeetingLoading label="참여 정보를 확인하고 있어요" />);
  }

  const MeetingInfoCard = (
    <section className={styles.summary}>
      {stamp}
      <h2>{vm.title}</h2>
      <p>{isOwner ? "내가 만든 모임이에요" : vm.organizerName && `${vm.organizerName}님이 초대했어요`}</p>
      {isLoggedIn && <>
        {vm.description && <p>{vm.description}</p>}
        <p>선택 시간대　{vm.timeWindowLabel}</p>
        <p>{vm.participantCount}명 중 {vm.respondedCount}명이 응답했어요</p>
      </>}
      <div>
        {vm.periodLabel} · {vm.durationLabel} <strong>{vm.deadlineLabel} 마감</strong>
      </div>
    </section>
  );

  // ── 로그인 상태 or 비회원 폼 단계 ──
  if (isLoggedIn || showGuestForm) {
    const form = (
      <main className={styles.page}>
        <div className={styles.brand}>
          <InviteHeader meetingId={vm.meetingId} />
        </div>
        <div className={styles.formGrid}>
          <section className={styles.guest}>
            <div className={styles.guestIntro}>
            <header>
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
                  className={styles.back}
                  aria-label="뒤로"
                >
                  〈
                </button>
              )}
              {isLoggedIn ? "모임 참여" : restoring ? "기존 응답 불러오기" : "비회원으로 입장"}
            </header>
              {MeetingInfoCard}
            </div>
            <div className={styles.guestForm}>
            <div className={styles.fields}>
              <h2>{restoring ? "기존 응답 불러오기" : "어떤 이름으로 참여할까요?"}</h2>
              <form
                id="join-form"
                inert={submitting}
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleStart();
                }}
                style={{ display: "grid", gap: 18 }}
              >
                <div style={{ display: "grid", gap: 8 }}>
                  <label htmlFor="participant-name" style={{ fontSize: 13, fontWeight: 700 }}>
                    닉네임 <output>{name.length} / 12</output>{" "}
                    <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
                      *
                    </span>
                  </label>
                  <input
                    id="participant-name"
                    className="input"
                    required
                    disabled={submitting}
                    placeholder={restoring ? "참여할 때 사용한 닉네임" : "단톡방에서 쓰는 이름이면 좋아요"}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      resetErrors();
                    }}
                    aria-invalid={!!nameError || (name.length > 0 && !nameValid)}
                    aria-describedby="participant-name-help"
                    autoFocus={!isLoggedIn}
                  />
                  <div
                    id="participant-name-help"
                    className="t-cap"
                    role={nameError ? "alert" : undefined}
                    style={{
                      color: nameError || (name && !nameValid) ? "var(--color-error)" : "var(--color-text-2)",
                    }}
                  >
                    {nameError ??
                      (isLoggedIn
                        ? nameValid
                          ? "이 모임에서만 사용하는 이름이에요."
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
                        onChange={(event) => {
                          setPin(event.target.value.replace(/\D/g, "").slice(0, 4));
                          setError(null);
                        }}
                        required
                        disabled={submitting}
                        aria-invalid={pinError}
                        maxLength={4}
                        aria-describedby="participant-pin-help"
                      />
                      <div
                        id="participant-pin-help"
                        className="t-cap"
                        aria-live="polite"
                        style={{ color: pinError ? "var(--color-error)" : undefined }}
                      >
                        {pinError
                          ? "숫자 4자리를 입력해 주세요."
                          : restoring
                            ? "이전에 설정한 PIN으로 내 응답을 불러와요."
                            : "다른 기기에서 응답을 불러올 때 사용할 PIN을 정해 주세요."}
                      </div>
                    </div>

                    {guestMode === "register" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <label htmlFor="participant-pin-confirm" style={{ fontSize: 13, fontWeight: 700 }}>
                          참여 PIN 확인{" "}
                          <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
                            *
                          </span>
                        </label>
                        <input
                          id="participant-pin-confirm"
                          className="input"
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="한 번 더 입력해 주세요"
                          value={pinConfirm}
                          onChange={(event) => {
                            setPinConfirm(event.target.value.replace(/\D/g, "").slice(0, 4));
                            setError(null);
                          }}
                          required
                          disabled={submitting}
                          aria-invalid={confirmError}
                          aria-describedby={confirmError ? "pin-confirm-error" : undefined}
                          maxLength={4}
                        />
                        {confirmError && (
                          <div
                            id="pin-confirm-error"
                            role="alert"
                            className="t-cap"
                            style={{ color: "var(--color-error)", fontWeight: 600 }}
                          >
                            {pinConfirm.length < 4 ? "숫자 4자리를 입력해 주세요." : "참여 PIN이 서로 달라요."}
                          </div>
                        )}
                      </div>
                    )}


                  </>
                )}
              </form>
            </div>

            <div className={styles.action}>
              {restoring && limit.canRetry && !error && <p role="status" className={styles.notice}>이제 다시 시도할 수 있어요. 닉네임과 참여 PIN을 확인해 주세요.</p>}
              {limited && (
                <div className={styles.limited}>
                  <p role="alert">{limit.reason}</p>
                  <p role="timer">
                    {Math.floor(limit.seconds / 60)}분 {limit.seconds % 60}초 후에 다시 시도할 수 있어요.
                  </p>
                </div>
              )}
              {(error || nameError) && (
                <p
                  className="t-cap"
                  role={error ? "alert" : undefined}
                  style={{ color: "var(--color-error)", fontWeight: 700 }}
                >
                  {error ?? "닉네임을 변경하거나 기존 응답을 불러와 주세요."}
                </p>
              )}
              <Button block primary form="join-form" type="submit" disabled={!valid || submitting}>
                {submitting
                  ? guestMode === "restore"
                    ? "불러오는 중..."
                    : "참여 중..."
                  : guestMode === "restore"
                    ? "기존 응답 불러오기"
                    : "참여 시작"}
              </Button>
              {manageLink}
              {!isLoggedIn && (
            <button
              type="button" disabled={submitting}
              onClick={() => {
                setGuestMode((current) => (current === "register" ? "restore" : "register"));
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
              )}
            </div>
            </div>
          </section>
        </div>
      </main>
    );
    if (!organizerParticipationEnabled || !isLoggedIn || vm.participantCount === 0) return form;
    return (
      <MemberResponse
        source="invite"
        meetingId={vm.meetingId}
        deadline={vm.responseDeadline}
        inviteUrl={`/invite/${token}`}
        renderStatus={inviteStatus}
        renderInvite={(guestName, action, responded) => (
          <main className={styles.page}>
            <div className={styles.brand}><InviteHeader meetingId={vm.meetingId} /></div>
            <div className={styles.grid}>
              {invitation()}
              <section className={styles.choices + " " + styles.reentry}>
                {isOwner && <span className="pill ok">모임장</span>}
                <h2>{guestName}님으로 참여 중이에요</h2>
                <p className="t-body2">
                  {responded ? <>응답을 제출했어요.<br />마감 전까지 내 응답을 수정할 수 있어요.</>
                    : <>아직 응답을 제출하지 않았어요.<br />참여할 수 있는 시간을 선택해 주세요.</>}
                </p>
                {action}
                {manageLink}
              </section>
            </div>
          </main>
        )}
      >
        {form}
      </MemberResponse>
    );
  }

  // ── 미로그인 — 로그인 / 비회원 선택 ──
  return (
    <main className={styles.page}>
      <div className={styles.brand}>
        <InviteHeader meetingId={vm.meetingId} />
      </div>
      <div className={styles.grid}>
        {invitation()}
        <section className={saved ? styles.choices + " " + styles.resume : styles.choices}>
          {!saved && !forgotten && <h2>어떻게 참여할까요?</h2>}
          {forgotten && <p role="status" className={styles.notice}>이 기기에서 참여 정보를 지웠어요. 제출한 응답은 그대로 남아 있어요.</p>}
          {restoreError && (
            <p className="t-body2" role="alert">
              이전 참여 정보를 확인하지 못했어요.{" "}
              <button className="chip" onClick={() => window.location.reload()}>
                다시 확인
              </button>
            </p>
          )}
          {sessionNotice && (
            <p role="status" className="t-body2">
              {sessionNotice}
            </p>
          )}
          {saved && (
            <div className="card tight" style={{ display: "grid", gap: 12 }}>
              <strong>{saved.guestName}님으로 참여 중이에요</strong>
              <p className="t-body2">마감 전까지 내 응답을 수정할 수 있어요.</p>
              <Button
                block
                primary
                onClick={() => {
                  if (isClosed()) return;
                  const active = loadParticipant(vm.meetingId);
                  if (active?.participantId === saved.participantId && active.editToken === saved.editToken) {
                    router.push(`/invite/${token}/time-select`);
                  } else {
                    setSaved(active);
                  }
                }}
              >
                이어서 하기
              </Button>
              <ForgetGuestButton meetingId={vm.meetingId} participant={saved} onForgot={() => { setSaved(null); setForgotten(true); }} />
            </div>
          )}

          <button
            className={styles.login}
            onClick={() => router.push(`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`)}
          >
            <span>
              로그인하고 참여<small>내 모임 목록에서 다시 볼 수 있어요</small>
            </span>
            <ChevronRight size={18} color="white" />
          </button>
          <button
            className={styles.enter}
            onClick={() => {
              setGuestMode("register");
              setShowGuestForm(true);
            }}
          >
            <span>
              {saved ? "다른 이름으로 참여" : "비회원으로 입장"}
              <small>닉네임과 참여 PIN으로 참여해요</small>
            </span>
            <ChevronRight size={18} color="currentColor" />
          </button>
          <p className="t-body2" style={{ textAlign: "center" }}>
            회원가입 없이도 가능한 시간을 고를 수 있어요.
          </p>
        </section>
      </div>
    </main>
  );
}

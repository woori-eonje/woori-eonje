// 초대 진입 — 서버 컴포넌트에서 모임 공개 정보를 fetch(SSR)하고,
// 닉네임 입력 등 인터랙션은 client 뷰(InviteJoinView)로 분리한다.
import Link from "next/link";
import { Mascot } from "@/components/SkyArt";
import { formatInTimeZone } from "date-fns-tz";
import { ko } from "date-fns/locale";
import { notFound } from "next/navigation";
import { Logo } from "@/components/primitives";
import { ApiError } from "@/lib/api";
import { fetchInvite, toInviteVM } from "@/lib/invite";
import type { InvitePublic } from "@whenwe/types";
import { InviteProgress, WaitingScreen } from "./InviteStatus";
import { CalendarDownload } from "./CalendarDownload";
import { InviteJoinView } from "./InviteJoinView";

function InfoScreen({ title, body }: { title: string; body: string }) {
  return (
    <div className="screen sky-notice">
      <div style={{ padding: "14px 20px", display: "flex", alignItems: "center" }}>
        <Logo size={24} />
      </div>
      <div className="scroll center" style={{ padding: "40px 20px" }}>
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: 8, maxWidth: 320 }}>
          <Mascot pose="lost" />
          <h2 className="t-h2">{title}</h2>
          <p className="t-body2">{body}</p>
          <Link className="btn outline" href="/" style={{ marginTop: 16 }}>홈으로 가기</Link>
        </div>
      </div>
    </div>
  );
}

const TZ = "Asia/Seoul";

function fmtConfirmed(startIso: string, endIso: string): string {
  const start = formatInTimeZone(startIso, TZ, "M월 d일 (EEE) a h:mm", { locale: ko });
  const end = formatInTimeZone(endIso, TZ, "a h:mm", { locale: ko });
  return `${start} – ${end}`;
}

function ConfirmedScreen({ dto, token }: { dto: InvitePublic; token: string }) {
  const dateRange = toInviteVM(dto).periodLabel;
  const confirmedLabel =
    dto.confirmedStartAt && dto.confirmedEndAt
      ? fmtConfirmed(dto.confirmedStartAt, dto.confirmedEndAt)
      : null;

  return (
    <div className="screen sky-confirmed">
      <div style={{ padding: "14px 20px", display: "flex", alignItems: "center" }}>
        <Logo size={24} />
      </div>
      <div className="scroll" style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 16 }}>
        <h1>{dto.status === "CLOSED" ? "종료된 모임이에요" : "모임 일정이 확정됐어요!"}</h1>
        <div style={{
          background: "var(--color-surface)",
          border: "1px solid var(--color-primary)",
          borderRadius: 16, padding: "16px 18px",
          display: "flex", flexDirection: "column", gap: 6,
        }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--color-primary)", letterSpacing: "0.04em" }}>
            {dto.status === "CLOSED" ? "종료된 모임" : "일정 확정됨"}
          </div>
          <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.03em" }}>{dto.title}</div>
          <InviteProgress invite={dto} />
          {dto.description && <p className="t-body2">{dto.description}</p>}
        </div>

        <div style={{
          background: "var(--color-surface)", border: "1px solid var(--color-line)",
          borderRadius: 16, padding: "16px 18px",
          display: "flex", flexDirection: "column", gap: 10,
        }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <div className="t-cap">조율 기간</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{dateRange}</div>
            </div>
            <div>
              <div className="t-cap">예상 소요</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{dto.durationHours}시간</div>
            </div>
          </div>
        </div>

        {confirmedLabel ? (
          <div style={{
            background: "var(--color-primary-soft)",
            border: "1px solid var(--color-primary)",
            borderRadius: 14, padding: "16px 18px",
            display: "flex", flexDirection: "column", gap: 6,
          }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--color-primary)", letterSpacing: "0.04em" }}>
              확정된 시간
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "var(--color-text)", letterSpacing: "-0.025em", lineHeight: 1.4 }}>
              {confirmedLabel}
            </div>
            <CalendarDownload token={token} meetingId={dto.meetingId} />
          </div>
        ) : (
          <div style={{
            background: "var(--color-primary-soft)", borderRadius: 14,
            padding: "12px 16px", fontSize: 13, color: "var(--color-primary)", lineHeight: 1.6, fontWeight: 600,
          }}>
            확정된 시간 표시 준비 중이에요.
            <br />
            <span style={{ fontWeight: 400, color: "var(--color-text-2)" }}>
              모임장에게 확정 시간을 확인하거나, 잠시 후 다시 접속해 주세요.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default async function InviteJoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let dto: InvitePublic | null = null;
  let errorKind: "expired" | "invalid" | "error" = "error";
  try {
    dto = await fetchInvite(token);
  } catch (e) {
    if (e instanceof ApiError && e.code === "INVITE_TOKEN_EXPIRED") errorKind = "expired";
    else if (e instanceof ApiError && e.code === "INVITE_TOKEN_INVALID") errorKind = "invalid";
    else errorKind = "error";
  }

  if (!dto) {
    if (errorKind === "invalid") notFound();
    const errorText = {
      expired: { title: "마감된 초대 링크예요", body: "응답이 마감되어 더 이상 참여할 수 없어요." },
      error:   { title: "잠시 후 다시 시도해 주세요", body: "일시적인 오류로 모임 정보를 불러오지 못했어요." },
    }[errorKind];
    return <InfoScreen {...errorText} />;
  }

  // 약속이 끝난(CLOSED) 뒤에도 확정 일정과 캘린더는 계속 보여준다(ADR 0004, #92).
  if (dto.status === "CONFIRMED" || dto.status === "CLOSED") {
    return <ConfirmedScreen dto={dto} token={token} />;
  }

  const vm = toInviteVM(dto);
  if (dto.status !== "COLLECTING" || Date.parse(dto.responseDeadline) <= new Date().getTime()) {
    return <WaitingScreen vm={vm} />;
  }

  return <InviteJoinView key={`${token}:${vm.responseDeadline}`} token={token} vm={vm} />;
}

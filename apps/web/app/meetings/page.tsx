"use client";

import { MeetingLoading } from "@/components/meeting/MeetingLoading";
import { onResume } from "@/lib/resume";
import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Mascot } from "@/components/SkyArt";
import { AccountNav } from "@/components/AccountNav";
import styles from "./list.module.css";
import { MeetingCard } from "@/components/meeting/MeetingCard";
import type { Meeting } from "@/types/meeting";
import { confirmedLabel } from "@/lib/invite";
import { listMeetings } from "@/lib/meetings";
import { ko } from "date-fns/locale";
import { formatInTimeZone } from "date-fns-tz";
import { getApiErrorMessage } from "@/lib/errors";
import { ApiError, getToken } from "@/lib/api";
import type { MeetingSummary, MeetingCategory } from "@whenwe/types";

type RoleKey = "ORGANIZER" | "PARTICIPANT";

const CATEGORY_MAP: Record<MeetingCategory, Meeting["category"]> = {
  FRIEND: "friend",
  STUDY: "study",
  BUSINESS: "business",
};

type TabKey = "active" | "confirm" | "confirmed" | "closed";

const TABS: { key: TabKey; label: string }[] = [
  { key: "active", label: "진행 중" },
  { key: "confirm", label: "확정 필요" },
  { key: "confirmed", label: "확정됨" },
  { key: "closed", label: "지난 모임" },
];

const FILTER: Record<TabKey, Meeting["status"][]> = {
  active: ["COLLECTING"],
  confirm: ["READY_TO_CONFIRM"],
  confirmed: ["CONFIRMED"],
  closed: ["CLOSED"],
};

function toMeeting(s: MeetingSummary): Meeting {
  const deadlineLabel = formatInTimeZone(s.responseDeadline, "Asia/Seoul", "M.d (EEE) a h:mm", { locale: ko });
  const dateRange = [s.startDate, s.endDate]
    .map((day) => formatInTimeZone(`${day.slice(0, 10)}T00:00:00+09:00`, "Asia/Seoul", "M.d (EEE)", { locale: ko }))
    .join(" – ");

  return {
    id: String(s.meetingId),
    title: s.title,
    category: CATEGORY_MAP[s.category] ?? "friend",
    status: s.status as unknown as Meeting["status"],
    dateRange,
    startDate: s.startDate,
    endDate: s.endDate,
    deadline: deadlineLabel,
    confirmedLabel: confirmedLabel(s),
    responseDeadline: s.responseDeadline,
    responseCount: s.respondedCount,
    totalCount: s.participantCount,
    role: s.role,
  };
}

function EmptyMeetings({ tab, role }: { tab: TabKey; role: RoleKey }) {
  const messages: Record<TabKey, { title: string; sub: string }> = {
    active: { title: "진행 중인 모임이 없어요", sub: "새 모임을 만들고 친구들과 만날 시간을 정해 볼까요?" },
    confirm: { title: "확정이 필요한 모임이 없어요", sub: "응답이 마감된 모임이 여기 나타나요." },
    confirmed: { title: "확정된 모임이 없어요", sub: "일정이 확정되면 여기서 확인할 수 있어요." },
    closed: { title: "지난 모임이 없어요", sub: "종료된 모임이 여기에 보관돼요." },
  };
  const msg =
    role === "PARTICIPANT"
      ? {
          title: `${TABS.find((item) => item.key === tab)?.label} 탭에 참여한 모임이 없어요`,
          sub: "다른 탭도 확인해 보세요. 로그인하고 참여한 모임이 여기에 표시돼요.",
        }
      : messages[tab];
  return (
    <div className={styles.empty}>
      <Mascot pose="rest" />
      <h2>{msg.title}</h2>
      <p>{msg.sub}</p>
    </div>
  );
}

export default function MyMeetingsPage() {
  return (
    <Suspense fallback={<MeetingLoading fullPage label="내 모임을 불러오고 있어요" />}>
      <MeetingList />
    </Suspense>
  );
}

function MeetingList() {
  const router = useRouter();
  const query = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  function select(role: RoleKey, status: TabKey) {
    const params = new URLSearchParams(query);
    params.delete("from");
    params.set("role", role.toLowerCase());
    params.set("tab", status);
    window.history.replaceState(null, "", "/meetings?" + params);
  }
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        const list = await listMeetings();
        if (current !== request) return;
        setMeetings(list.map(toMeeting));
        setError(null);
      } catch (e) {
        if (current === request && !(e instanceof ApiError && e.code === "UNAUTHENTICATED")) {
          setError(getApiErrorMessage(e, "모임 목록을 불러올 수 없어요."));
        }
      } finally {
        if (current === request) setLoading(false);
      }
    }
    void load();
    const stop = onResume(load);
    return () => {
      request++;
      stop();
    };
  }, [router, attempt]);

  useEffect(() => {
    let timer: number;
    const check = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const remaining = meetings
        .filter((m) => m.status === "COLLECTING")
        .map((m) => Date.parse(m.responseDeadline ?? "") - current)
        .filter((ms) => ms > 0);
      if (remaining.length) timer = window.setTimeout(check, Math.min(86_400_000, ...remaining));
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
    };
  }, [meetings]);

  // 어느 상태 버킷에도 속하지 않는 status(예: 미사용 DRAFT, 향후 추가 enum)는
  // '진행 중' 탭으로 흡수해 목록에서 조용히 사라지지 않게 한다.
  const KNOWN_STATUSES = new Set(Object.values(FILTER).flat());
  const currentMeetings = meetings.map((m): Meeting =>
    m.status === "COLLECTING" && Date.parse(m.responseDeadline ?? "") <= now
      ? { ...m, status: "READY_TO_CONFIRM" }
      : m,
  );
  // 초대 링크에서 돌아왔다면 내 목록에 있는 모임의 역할과 마감 상태로 탭을 찾는다.
  const from = query.get("from");
  const invited = currentMeetings.find((m) => m.id === from);
  const roleTab = invited?.role ?? (query.get("role") === "participant" ? "PARTICIPANT" : "ORGANIZER");
  const tab = TABS.find((t) => invited ? FILTER[t.key].includes(invited.status) : t.key === query.get("tab"))?.key ?? "active";
  const filtered = currentMeetings.filter((m) => {
    if ((m.role ?? "ORGANIZER") !== roleTab) return false;
    if (FILTER[tab].includes(m.status)) return true;
    return tab === "active" && !KNOWN_STATUSES.has(m.status);
  });

  return (
    <main className={styles.list}>
      <header>
        <AccountNav mobile />
        <h1>내 모임</h1>
      </header>
      <div className={styles.filters}>
        <div className={styles.roles}>
          {(["ORGANIZER", "PARTICIPANT"] as const).map((role) => (
            <button key={role} aria-pressed={roleTab === role} onClick={() => select(role, tab)}>
              {role === "ORGANIZER" ? "내가 만든" : "참여한"}
            </button>
          ))}
        </div>
        <div className="tab-bar">
          {TABS.map((t) => (
            <button
              key={t.key}
              className={tab === t.key ? "active" : ""}
              aria-pressed={tab === t.key}
              onClick={() => select(roleTab, t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.items}>
        {loading ? (
          <>
            <div className="skeleton" style={{ height: 120, borderRadius: 20 }} />
            <div className="skeleton" style={{ height: 120, borderRadius: 20 }} />
          </>
        ) : error ? (
          <div style={{ padding: "32px 20px", textAlign: "center" }}>
            <p className="t-body2" style={{ marginBottom: 12 }}>
              {error}
            </p>
            <button
              className="btn outline"
              onClick={() => {
                setError(null);
                setLoading(true);
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyMeetings tab={tab} role={roleTab} />
        ) : (
          filtered.map((m) => <MeetingCard key={m.id} meeting={m} />)
        )}
      </div>

      <div className={styles.action}>
        <Link href="/meetings/new" prefetch={false} className="btn primary">
          ＋&nbsp; 새 모임 만들기
        </Link>
      </div>
    </main>
  );
}

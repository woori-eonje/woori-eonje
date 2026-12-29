export interface WizardData {
  joinAsParticipant: boolean;
  name: string; desc: string; kind: string;
  from?: Date; to?: Date; due?: Date;
  duration: number; range: string;
  customStart: string; customEnd: string;
  /** 특정 날짜만 고르기 모드 */
  useSpecificDates: boolean;
  /** 선택된 특정 날짜(YMD) — useSpecificDates 일 때만 의미 */
  selectedDates: string[];
}

export const draftKey = "whenwe:new-meeting";
const ownerKey = "whenwe:member:draft:owner";

// 로그인 정보 자체는 임시 저장하지 않는다. 계정 전환 시 clearMemberSessions에서 식별자를 지운다.
export function draftOwner() {
  const owner = localStorage.getItem(ownerKey) || crypto.randomUUID();
  localStorage.setItem(ownerKey, owner);
  return owner;
}

export function parseDraft(raw: string | null, owner: string) {
  if (!raw) return null;
  try {
    const { data, step, dueTime, session } = JSON.parse(raw);
    if (owner !== session || ![1, 2, 3].includes(step) || typeof dueTime !== "string" ||
      typeof data?.name !== "string" || typeof data.desc !== "string" ||
      !["", "friend", "study", "business"].includes(data.kind) ||
      !["custom", "allday", "evening", "daytime"].includes(data.range) ||
      ![0, 1, 2, 3, 4, 5].includes(data.duration) ||
      ![data.customStart, data.customEnd].every(t => typeof t === "string" && /^([01]\d|2[0-3]):00$/.test(t)) ||
      typeof data.useSpecificDates !== "boolean" || !Array.isArray(data.selectedDates) ||
      !data.selectedDates.every((d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))) return null;
    // 옵션 도입 이전의 임시저장에는 이 필드가 없다.
    if (data.joinAsParticipant === undefined) data.joinAsParticipant = true;
    if (typeof data.joinAsParticipant !== "boolean") return null;
    for (const key of ["from", "to", "due"]) {
      if (!data[key]) continue;
      const date = new Date(data[key] + "T00:00:00");
      if (!Number.isFinite(date.getTime())) return null;
      data[key] = date;
    }
    if (data.from && data.to && (data.to < data.from || data.to - data.from > 30 * 86400000)) return null;
    if (step > 1 && (!data.kind || data.name.trim().length < 2)) return null;
    if (step === 3 && (!data.from || !data.to || !data.due || (data.useSpecificDates && !data.selectedDates.length))) return null;
    return { data: data as WizardData, step: step as number, dueTime };
  } catch {
    return null;
  }
}

export function encodeDraft(data: WizardData, step: number, dueTime: string, session: string) {
  const day = (value?: Date) => value?.toLocaleDateString("sv");
  return JSON.stringify({
    session, step, dueTime,
    data: { ...data, from: day(data.from), to: day(data.to), due: day(data.due) },
  });
}

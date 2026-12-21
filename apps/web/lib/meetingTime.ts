// 달력의 날짜는 기기 현지 시각의 자정이다. API에 보낼 때만 한국 시간으로 해석한다.
export function toYMD(date: Date) {
  return date.toLocaleDateString("sv");
}

export function firstCandidate(from?: Date, dates?: string[]) {
  if (!dates) return from;
  const first = [...dates].sort()[0];
  return first ? new Date(first + "T00:00:00") : undefined;
}

export function deadlineISO(day: Date, time: string) {
  return time ? `${toYMD(day)}T${time}:00+09:00` : "";
}

export function deadlineError(deadline: string, first: Date, startTime: string, now = Date.now()) {
  const cutoff = Date.parse(deadline);
  const start = Date.parse(deadlineISO(first, startTime));
  // 분 단위 입력이므로 첫 후보 1분 전이 마지막으로 고를 수 있는 마감 시각이다.
  if (start - 60_000 <= now) return "응답을 받을 시간이 없어요. 더 늦은 후보 시간이나 날짜를 골라주세요.";
  if (!Number.isFinite(cutoff)) return `첫 후보 시간인 ${startTime} 전에 마감할 시각을 골라주세요.`;
  if (cutoff <= now) return "마감 시각이 지났어요. 현재보다 늦은 시각을 골라주세요.";
  if (!Number.isFinite(start) || cutoff >= start) return `첫 후보 시간인 ${startTime} 전에 마감해 주세요.`;
  return null;
}

export function canConfirm(startAt: string, now = Date.now()) {
  return Date.parse(startAt) > now;
}

export function timeRangeError(start: string, end: string, duration: number) {
  const hours = parseInt(end, 10) - parseInt(start, 10);
  if (hours < 0) return "자정을 넘는 시간대는 아직 지원하지 않아요. 같은 날 안에서 시작과 종료 시간을 선택해 주세요.";
  if (!(hours >= duration)) return `같은 날 안에서 ${duration}시간 이상 이어지는 시간대를 골라주세요.`;
  return null;
}

// API는 후보를 다시 만들 때 슬롯 ID를 새로 발급한다. 정렬된 날짜별 슬롯을 비교한다.
export function slotIds(days: { slots: { slotId: number }[] }[]) {
  return days.flatMap(day => day.slots.map(slot => slot.slotId)).join(",");
}

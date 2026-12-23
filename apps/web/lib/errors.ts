import { ApiError } from "./api";

const ERROR_MESSAGES: Record<string, string> = {
  RESPONSE_ALREADY_EXISTS: "응답이 등록됐어요. 새로고침 후 모임명, 설명, 마감만 수정할 수 있어요.",
  INVITE_TOKEN_EXPIRED: "응답이 마감되어 더 이상 참여할 수 없어요.",
  INVITE_TOKEN_INVALID: "링크가 변경됐거나 더 이상 유효하지 않아요. 모임장에게 새 링크를 받아 주세요.",
  AVAILABILITY_CONFLICT: "다른 곳에서 응답을 저장했어요. 최신 응답을 확인하고 다시 제출해 주세요.",
  SLOTS_CHANGED: "후보 시간이 바뀌었어요. 최신 후보 시간을 불러와 주세요.",
  MEETING_EDIT_CONFLICT: "다른 곳에서 모임을 수정했어요. 최신 내용을 확인하고 다시 수정해 주세요.",
  AVAILABILITY_REQUIRED: "시간을 하나 이상 선택해 주세요.",
  PARTICIPANT_LOGIN_RATE_LIMITED: "요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.",
  PARTICIPANT_PIN_LOCKED: "PIN을 여러 번 틀려서 잠시 잠겼어요. 잠시 후 다시 시도해 주세요.",
  VALIDATION_ERROR: "입력한 내용과 형식을 다시 확인해 주세요.",
  MEETING_NOT_FOUND: "모임을 찾을 수 없어요. 삭제되었거나 접근할 수 없는 모임일 수 있어요.",
  FORBIDDEN_MEETING_OWNER_ONLY: "모임장만 이 작업을 할 수 있어요.",
  MEETING_NOT_EDITABLE: "현재 상태에서는 모임을 수정할 수 없어요.",
  MEETING_ALREADY_CONFIRMED: "이미 확정된 모임이에요.",
  RECOMMENDATION_NOT_READY: "아직 추천 결과가 준비되지 않았어요.",
  RECOMMENDATION_ALREADY_STARTED: "이미 시작한 시간이라 확정할 수 없어요. 다른 시간을 골라주세요.",
  NO_RESPONSES: "아직 응답이 없어 일정을 확정할 수 없어요.",
  MEETING_NOT_CONFIRMED: "아직 일정이 확정되지 않았어요.",
  RESPONSE_DEADLINE_PASSED: "응답 마감 시간이 지났어요.",
  PARTICIPANT_NOT_FOUND: "참여자를 찾을 수 없어요. 목록을 새로고침해 주세요.",
  PARTICIPANT_EDIT_TOKEN_INVALID: "참여자 인증 정보가 만료됐어요. 초대 링크에서 다시 접속해 주세요.",
  STORAGE_UNAVAILABLE: "브라우저의 사이트 저장 공간을 허용하고 다시 시도해 주세요.",
  NETWORK_ERROR: "서버에 연결할 수 없어요. 네트워크 연결을 확인해 주세요.",
  BAD_RESPONSE: "서버 응답을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
  NOT_FOUND: "요청한 내용을 찾을 수 없어요.",
  TOO_MANY_REQUESTS: "요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.",
  INTERNAL_ERROR: "서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요.",
};

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  // 코드별 문구가 먼저 — 429 라도 PIN 잠금과 IP 제한을 구분해 보여준다. 모르는 429 만 공통 문구.
  return (
    ERROR_MESSAGES[error.code] ??
    (error.status === 429 ? "요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요." : fallback)
  );
}

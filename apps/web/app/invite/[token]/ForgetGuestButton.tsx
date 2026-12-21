import { useState } from "react";
import { forgetGuest, type StoredParticipant } from "@/lib/participant";

export function ForgetGuestButton({ token, meetingId, participant, onForgot }: {
  token: string;
  meetingId: number;
  participant: StoredParticipant;
  onForgot: () => void;
}) {
  const [error, setError] = useState(false);
  if (participant.editToken === null) return null;

  function clear() {
    if (!window.confirm("이 기기에서 이 모임의 참여 정보와 임시 선택을 지울까요? 제출한 응답은 그대로 남아요. 다시 수정하려면 닉네임과 PIN이 필요해요. PIN을 설정하지 않았다면 다시 수정할 수 없어요.")) return;
    try {
      if (!forgetGuest(token, meetingId, participant)) {
        window.location.reload();
        return;
      }
      onForgot();
    } catch {
      setError(true);
    }
  }

  return (
    <div style={{ textAlign: "center" }}>
      <button type="button" className="t-cap" style={{ padding: 10, cursor: "pointer", textDecoration: "underline" }}
        onClick={clear}>이 기기에서 참여 정보 지우기</button>
      {error && <p role="alert" className="t-cap">참여 정보를 지우지 못했어요. 브라우저 저장소 설정을 확인해 주세요.</p>}
    </div>
  );
}

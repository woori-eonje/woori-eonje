import { ConfirmAction } from "@/components/ConfirmAction";
import { useState } from "react";
import { forgetGuest, type StoredParticipant } from "@/lib/participant";

export function ForgetGuestButton({ meetingId, participant, onForgot }: {
  meetingId: number;
  participant: StoredParticipant;
  onForgot: () => void;
}) {
  const [error, setError] = useState(false);
  const [target, setTarget] = useState<StoredParticipant | null>(null);
  if (participant.editToken === null) return null;

  function clear() {
    setTarget(null);
    try {
      if (!target || !forgetGuest(meetingId, target)) {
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
        onClick={() => setTarget(participant)}>이 기기에서 참여 정보 지우기</button>
      {target && (
        <ConfirmAction title="이 기기에서 참여 정보를 지울까요?" action="이 기기에서 지우기"
          onCancel={() => setTarget(null)} onConfirm={clear}>
          이 기기의 {target.guestName}님 참여 정보와 임시 선택이 지워져요. <b>이미 제출한 응답은 그대로 남아요.</b>
          <p>다시 수정하려면 닉네임과 참여 PIN이 필요해요. PIN을 설정하지 않았다면 이 정보를 지운 뒤에는 응답을 수정할 수 없어요.</p>
        </ConfirmAction>
      )}
      {error && <p role="alert" className="t-cap">참여 정보를 지우지 못했어요. 브라우저 저장소 설정을 확인해 주세요.</p>}
    </div>
  );
}

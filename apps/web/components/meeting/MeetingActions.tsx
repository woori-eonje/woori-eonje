"use client";

import { DeleteDialog } from "@/components/meeting/DeleteDialog";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/primitives";
import { getApiErrorMessage } from "@/lib/errors";
import { deleteMeeting } from "@/lib/meetings";
import { MeetingEditModal } from "./MeetingEditModal";
import type { MeetingDetail } from "@whenwe/types";

// 모임장 관리 액션(수정/삭제). 대시보드(데스크톱)·status(모바일) 공용.
export function MeetingActions({
  meeting,
  onUpdated,
}: {
  meeting: MeetingDetail;
  onUpdated?: (m: MeetingDetail) => void;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editable = meeting.status === "COLLECTING" && Date.parse(meeting.responseDeadline) > new Date().getTime();
  const editReason = "응답 수집 중에만 모임을 수정할 수 있어요.";

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteMeeting(meeting.meetingId);
      router.push("/meetings");
    } catch (e) {
      setError(getApiErrorMessage(e, "삭제 중 오류가 생겼어요."));
      setDeleting(false);
    }
  };

  return (
    <>
      <Button
        outline
        disabled={!editable}
        aria-describedby={editable ? undefined : "edit-reason"}
        onClick={() => setEditOpen(true)}
      >
        수정
      </Button>
      <Button danger outline onClick={() => setConfirmOpen(true)}>
        삭제
      </Button>

      {!editable && <p id="edit-reason" className="t-cap" style={{ width: "100%", color: "var(--color-text-2)" }}>{editReason}</p>}
      {editOpen && (
        <MeetingEditModal
          meeting={meeting}
          onClose={() => setEditOpen(false)}
          onUpdated={(m) => onUpdated?.(m)}
        />
      )}

      {confirmOpen && (
        <DeleteDialog title="모임을 삭제할까요?" description="참여자 응답과 추천 결과까지 모두 사라져요. 되돌릴 수 없어요."
          busy={deleting} error={error} cancel={() => { setConfirmOpen(false); setError(null); }} confirm={handleDelete} />
      )}
    </>
  );
}

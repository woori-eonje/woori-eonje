// 모임 API — POST|GET /api/meetings, GET|POST /api/meetings/{id}
import type {
  MeetingCreated,
  InvitePublic,
  MeetingSummary,
  MeetingDetail,
  CreateMeetingRequest,
  RecommendationsResponse,
  ConfirmResult,
  AggregateResponse,
  UpdateMeetingRequest,
  UpdateMeetingInfoRequest,
  ParticipantsResponse,
  Participant,
  VoteDetailsResponse,
} from "@whenwe/types";
import { authGet, authPost, authPatch, authDelete } from "./api";

export function createMeeting(body: CreateMeetingRequest): Promise<MeetingCreated> {
  return authPost<MeetingCreated>("/api/meetings", body);
}

export function listMeetings(): Promise<MeetingSummary[]> {
  return authGet<MeetingSummary[]>("/api/meetings");
}

export function reissueInvite(meetingId: number) {
  return authPost<MeetingDetail>(`/api/meetings/${meetingId}/invite-token`, undefined);
}

export function getParticipantView(meetingId: number) {
  return authGet<InvitePublic>(`/api/meetings/${meetingId}/participant-view`);
}

export function getMeeting(meetingId: number): Promise<MeetingDetail> {
  return authGet<MeetingDetail>(`/api/meetings/${meetingId}`);
}

export function getRecommendations(meetingId: number): Promise<RecommendationsResponse> {
  return authGet<RecommendationsResponse>(`/api/meetings/${meetingId}/recommendations`);
}

export function getAggregate(meetingId: number): Promise<AggregateResponse> {
  return authGet<AggregateResponse>(`/api/meetings/${meetingId}/aggregate`);
}

export function getVoteDetails(meetingId: number): Promise<VoteDetailsResponse> {
  return authGet<VoteDetailsResponse>(`/api/meetings/${meetingId}/vote-details`);
}

export function updateMeetingInfo(meetingId: number, body: UpdateMeetingInfoRequest) {
  return authPatch<MeetingDetail>(`/api/meetings/${meetingId}/info`, body);
}

export function updateMeeting(
  meetingId: number,
  body: UpdateMeetingRequest,
): Promise<MeetingDetail> {
  return authPatch<MeetingDetail>(`/api/meetings/${meetingId}`, body);
}

export function deleteMeeting(meetingId: number): Promise<Record<string, never>> {
  return authDelete<Record<string, never>>(`/api/meetings/${meetingId}`);
}

export function confirmMeeting(meetingId: number, recommendationId: number): Promise<ConfirmResult> {
  return authPost<ConfirmResult>(`/api/meetings/${meetingId}/confirm`, { recommendationId });
}

export function listParticipants(meetingId: number): Promise<ParticipantsResponse> {
  return authGet<ParticipantsResponse>(`/api/meetings/${meetingId}/participants`);
}

export function setParticipantRequired(
  meetingId: number,
  participantId: number,
  isRequired: boolean,
): Promise<Participant> {
  return authPatch<Participant>(
    `/api/meetings/${meetingId}/participants/${participantId}`,
    { isRequired },
  );
}

export function deleteParticipant(
  meetingId: number,
  participantId: number,
): Promise<Record<string, never>> {
  return authDelete<Record<string, never>>(
    `/api/meetings/${meetingId}/participants/${participantId}`,
  );
}

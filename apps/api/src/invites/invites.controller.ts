import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type {
  InvitePublic,
  ParticipantRegistered,
  ParticipantSessionRequest,
  ParticipantSessionResult,
  RegisterParticipantRequest,
} from '@whenwe/types';
import { SkipEnvelope } from '../common/skip-envelope.decorator';
import { InvitesService } from './invites.service';
import { ParticipantSessionThrottlerGuard } from './participant-session-throttler.guard';

@Controller('invites')
export class InvitesController {
  constructor(private readonly invitesService: InvitesService) {}

  // GET /api/invites/:inviteToken — 초대 토큰으로 모임 공개 정보 조회 (인증 불필요)
  @Get(':inviteToken')
  getInvite(@Param('inviteToken') inviteToken: string): Promise<InvitePublic> {
    return this.invitesService.getInvite(inviteToken);
  }

  // GET /api/invites/:inviteToken/calendar.ics — 확정 일정 iCalendar (인증 불필요, #33).
  // 모임장용 calendar.ics 와 같이 봉투 없이 raw text/calendar. 미확정이면 409(JSON 봉투).
  @Get(':inviteToken/calendar.ics')
  @SkipEnvelope()
  async getInviteCalendar(
    @Param('inviteToken') inviteToken: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const ics = await this.invitesService.getInviteCalendar(inviteToken);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="woori-eonje.ics"',
    );
    return ics;
  }

  // POST /api/invites/:inviteToken/participants — 참여자 등록.
  // Bearer 있으면 회원(MEMBER) 연동, 없으면 비회원(GUEST) + edit token 발급 + 참여 PIN 등록.
  @Post(':inviteToken/participants')
  @HttpCode(201)
  registerParticipant(
    @Param('inviteToken') inviteToken: string,
    @Body() body: RegisterParticipantRequest,
    @Headers('authorization') authHeader: string | undefined,
  ): Promise<ParticipantRegistered> {
    return this.invitesService.registerParticipant(
      inviteToken,
      body,
      authHeader,
    );
  }

  // POST /api/invites/:inviteToken/participants/session — 비회원 닉네임+PIN 재접속.
  // IP 단위 20회/분 제한 — 같은 와이파이(같은 공인 IP)의 여러 명이 재접속해도 막히지 않을 만큼.
  // 무차별 대입 상한은 서비스의 참여자별 시도 예약(10분당 5회, 동시 요청 포함)이 맡는다(ADR 0001).
  @Post(':inviteToken/participants/session')
  @HttpCode(200)
  @UseGuards(ParticipantSessionThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  participantSession(
    @Param('inviteToken') inviteToken: string,
    @Body() body: ParticipantSessionRequest,
  ): Promise<ParticipantSessionResult> {
    return this.invitesService.participantSession(inviteToken, body);
  }
}

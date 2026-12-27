import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { MeetingStatus } from '@whenwe/types';
import { PrismaService } from '../prisma/prisma.service';

// 상태 전환 스케줄러 — 응답 마감(responseDeadline)이 지난 COLLECTING 모임을
// READY_TO_CONFIRM 으로, 확정 종료 시각(confirmedEndAt)이 지난 CONFIRMED 모임을 CLOSED 로
// 자동 전환한다. 자동 확정(CONFIRMED)은 하지 않는다
// (모임장 수동 확정). docs/domain.md 모임 상태머신 참조.
@Injectable()
export class MeetingSchedulerService {
  private readonly logger = new Logger(MeetingSchedulerService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleExpiredMeetings(): Promise<void> {
    try {
      const transitioned = await this.transitionExpiredMeetings();
      if (transitioned > 0) {
        this.logger.log(
          `마감 경과 모임 ${transitioned}건 → READY_TO_CONFIRM 전환`,
        );
      }
    } catch (e) {
      // 틱 전체가 실패해도 다음 틱(5분 후)에 재시도된다.
      this.logger.error(
        '마감 전환 스케줄러 실행 실패',
        e instanceof Error ? e.stack : String(e),
      );
    }

    // 마감 전환이 실패해도 종료 전환은 따로 진행한다.
    try {
      const closed = await this.closeEndedMeetings();
      if (closed > 0) {
        this.logger.log(`종료된 모임 ${closed}건 → CLOSED 전환`);
      }
    } catch (e) {
      this.logger.error(
        '종료 전환 스케줄러 실행 실패',
        e instanceof Error ? e.stack : String(e),
      );
    }
  }

  // 마감이 지난 COLLECTING 모임을 READY_TO_CONFIRM 으로 전환하고 전환 건수를 반환.
  // now 를 주입 가능하게 분리해 테스트·수동 트리거가 쉽도록 한다.
  async transitionExpiredMeetings(now: Date = new Date()): Promise<number> {
    return this.transition(
      { status: MeetingStatus.COLLECTING, responseDeadline: { lte: now } },
      MeetingStatus.READY_TO_CONFIRM,
      'deadline_passed',
    );
  }

  // 약속이 끝난(확정 종료 시각 경과) CONFIRMED 모임을 CLOSED("지난 모임")로 전환한다(#92).
  // 결과 조회·캘린더는 종료 후에도 계속 제공한다(ADR 0004).
  async closeEndedMeetings(now: Date = new Date()): Promise<number> {
    return this.transition(
      { status: MeetingStatus.CONFIRMED, confirmedEndAt: { lte: now } },
      MeetingStatus.CLOSED,
      'meeting_ended',
    );
  }

  // 각 모임을 조회와 같은 조건의 updateMany 로 전환해 동시 confirm 및
  // 조회 직후의 마감 연장(PATCH /info, #30)과의 경합에서 안전하며, count===1 일 때만
  // state log 를 남겨 멱등성을 보장한다.
  private async transition(
    where: Prisma.MeetingWhereInput & { status: MeetingStatus },
    nextStatus: MeetingStatus,
    reason: string,
  ): Promise<number> {
    const targets = await this.prisma.meeting.findMany({
      where,
      select: { id: true },
    });

    let transitioned = 0;
    for (const { id } of targets) {
      try {
        const did = await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.meeting.updateMany({
            where: { ...where, id },
            data: { status: nextStatus },
          });
          if (count === 0) {
            // 그 사이 다른 경로(수동 확정·마감 연장 등)로 상태나 마감이 바뀜 — 건너뛴다.
            return false;
          }
          await tx.meetingStateLog.create({
            data: {
              meetingId: id,
              previousStatus: where.status,
              nextStatus,
              reason,
            },
          });
          return true;
        });
        if (did) transitioned += 1;
      } catch (e) {
        // 한 모임 전환 실패가 나머지 모임 처리를 막지 않도록 격리. 다음 틱에 재시도.
        this.logger.error(
          `모임 ${id} 상태 전환 실패`,
          e instanceof Error ? e.stack : String(e),
        );
      }
    }

    return transitioned;
  }
}

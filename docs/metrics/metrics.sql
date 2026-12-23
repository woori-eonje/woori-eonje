-- 우리 언제? 실사용 지표 — 설명은 docs/metrics/README.md
-- 실행: psql <DB> -v since=2026-12-23 -v until=2099-12-31 -v excluded=0 -f docs/metrics/metrics.sql
--   since    : 집계 시작일(KST, 포함). 이 날짜 0시 이후 생성된 모임만 센다.
--   until    : 집계 종료일(KST, 미포함). 응답 마감이 이 날짜 0시 전인 모임만 센다. 끝없이 보려면 2099-12-31.
--   → 응답 받기가 [since, until) 안에서 시작·마감된 모임만, 그리고 마감이 이미 지난 모임만 센다
--     (배포일 D로 나누면 전후 구간에 같은 화면으로 응답한 모임만 들어가고, 진행 중인 모임은 빠진다).
--   excluded : 제외할 모임장 user id 목록(개발자·테스트 계정, 예: 1,2). 없으면 0.
-- 데이터는 바꾸지 않는다(임시 뷰만 만들고 세션이 끝나면 사라진다). 타임스탬프는 UTC 저장 → 표시만 KST.

\set ON_ERROR_STOP on
\set QUIET on
\pset footer off

CREATE TEMP VIEW scope AS
SELECT m.*
FROM meetings m
WHERE m.created_at >= ((:'since')::timestamp AT TIME ZONE 'Asia/Seoul' AT TIME ZONE 'UTC')
  AND m.response_deadline < ((:'until')::timestamp AT TIME ZONE 'Asia/Seoul' AT TIME ZONE 'UTC')
  AND m.response_deadline < (now() AT TIME ZONE 'UTC')
  AND m.owner_id NOT IN (:excluded);

-- 참여자별: 참여 시각, 첫 응답 시각(현재 남은 응답 행 중 가장 이른 것), 제출 횟수
CREATE TEMP VIEW participant_stats AS
SELECT p.id,
       p.meeting_id,
       p.participant_type,
       p.created_at AS joined_at,
       p.availability_version AS submit_count,
       (SELECT min(pa.created_at) FROM participant_availability pa
         WHERE pa.participant_id = p.id) AS first_submit_at
FROM participants p
JOIN scope s ON s.id = p.meeting_id;

-- 모임별: 첫 확정 시각
CREATE TEMP VIEW meeting_stats AS
SELECT s.id,
       s.status,
       s.created_at,
       (SELECT min(l.created_at) FROM meeting_state_logs l
         WHERE l.meeting_id = s.id AND l.next_status = 'CONFIRMED') AS confirmed_at
FROM scope s;

\echo '== 1. 요약 =='
SELECT (SELECT count(*) FROM meeting_stats) AS 모임,
       (SELECT count(confirmed_at) FROM meeting_stats) AS 확정,
       count(*) AS 참여자,
       count(first_submit_at) AS 응답자,
       round(100.0 * count(first_submit_at) / nullif(count(*), 0), 1) AS "응답률(%)",
       round(avg(submit_count) FILTER (WHERE first_submit_at IS NOT NULL), 2) AS 평균제출횟수
FROM participant_stats;

\echo '== 2. 참여 → 첫 응답까지 (응답 입력 소요, 분) =='
SELECT coalesce(participant_type::text, '전체') AS 유형,
       count(*) AS 응답자,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_submit_at - joined_at)) / 60)::numeric, 1) AS 중앙값,
       round((percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM first_submit_at - joined_at)) / 60)::numeric, 1) AS p90
FROM participant_stats
WHERE first_submit_at IS NOT NULL
GROUP BY ROLLUP (participant_type)
ORDER BY participant_type NULLS LAST;

\echo '== 3. 모임 생성 → 확정까지 (시간) =='
SELECT count(*) AS 모임,
       count(confirmed_at) AS 확정,
       round(100.0 * count(confirmed_at) / nullif(count(*), 0), 1) AS "확정률(%)",
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM confirmed_at - created_at)) / 3600)::numeric, 1) AS 중앙값,
       round((max(extract(epoch FROM confirmed_at - created_at)) / 3600)::numeric, 1) AS 최대
FROM meeting_stats;

\echo '== 4. 모임별 상세 =='
SELECT m.id,
       to_char(m.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul', 'MM-DD HH24:MI') AS "생성(KST)",
       m.status AS 상태,
       count(p.id) AS 참여,
       count(p.first_submit_at) AS 응답,
       round((extract(epoch FROM m.confirmed_at - m.created_at) / 3600)::numeric, 1) AS "확정까지(h)"
FROM meeting_stats m
LEFT JOIN participant_stats p ON p.meeting_id = m.id
GROUP BY m.id, m.created_at, m.status, m.confirmed_at
ORDER BY m.id;

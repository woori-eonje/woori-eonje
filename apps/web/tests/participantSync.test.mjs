import assert from "node:assert/strict";
import test from "node:test";
import { notifyParticipantDeletion, watchParticipants } from "../lib/participantSync.ts";

const meeting = { participantCount: 2, respondedCount: 1, status: "COLLECTING" };
const empty = { ...meeting, participantCount: 1, respondedCount: 0 };

function setup(t, read, changed) {
  const win = new EventTarget();
  const doc = new EventTarget();
  const timers = new Map();
  let next = 0;
  win.setTimeout = (fn) => { timers.set(++next, fn); return next; };
  win.clearTimeout = (id) => timers.delete(id);
  globalThis.window = win;
  globalThis.document = doc;
  let count = 0;
  let failed = false;
  let resolve;
  const delivered = new Promise(done => { resolve = done; });
  const stop = watchParticipants(7, meeting, read, () => {
    count++;
    resolve();
  }, value => { failed = value; }, changed);
  t.after(() => {
    stop();
    delete globalThis.window;
    delete globalThis.document;
  });
  return {
    win, doc, stop, delivered, count: () => count, failed: () => failed,
    flush: () => {
      const jobs = [...timers.values()];
      timers.clear();
      return Promise.all(jobs.map(job => job()));
    },
  };
}

test("포커스와 탭 복귀가 겹쳐도 한 번만 조회하고, 응답자가 줄면 갱신한다", async t => {
  let reads = 0;
  const h = setup(t, async () => ++reads === 1 ? meeting : empty);
  h.win.dispatchEvent(new Event("focus"));
  h.doc.dispatchEvent(new Event("visibilitychange"));
  await h.flush();
  assert.equal(reads, 1);
  assert.equal(h.count(), 0);
  h.win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await h.flush();
  assert.equal(h.count(), 1);
});

test("늦게 도착한 과거 조회와 화면을 떠난 뒤 도착한 응답을 무시한다", async t => {
  const pending = [];
  const h = setup(t, () => new Promise(resolve => pending.push(resolve)));
  const focus = () => { h.win.dispatchEvent(new Event("focus")); return h.flush(); };
  const first = focus();
  const second = focus();
  pending[1](meeting);
  await second;
  pending[0](empty);
  await first;
  const last = focus();
  h.stop();
  pending[2](empty);
  await last;
  assert.equal(h.count(), 0);
});

test("다른 모임의 삭제 알림은 무시하고 같은 모임만 갱신한다", async t => {
  const h = setup(t, async () => meeting);
  notifyParticipantDeletion(8);
  notifyParticipantDeletion(7);
  await h.delivered;
  assert.equal(h.count(), 1);
});

test("복귀 시 일시적으로 조회에 실패해도 수정 중인 화면을 유지한다", async t => {
  let offline = true;
  const h = setup(t, async () => {
    if (offline) throw new Error("offline");
    return meeting;
  });
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  assert.equal(h.failed(), true);
  offline = false;
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  assert.equal(h.failed(), false);
  assert.equal(h.count(), 0);
});

test("참여자가 늘거나 마감이 변경되면 최신 모임 정보가 필요하다", async t => {
  let current = { ...meeting, participantCount: 3 };
  const h = setup(t, async () => current);
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  current = { ...meeting, responseDeadline: "2027-01-12T00:00:00Z" };
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  assert.equal(h.count(), 2);
});

test("모임 버전만 달라도 후보 변경을 감지하고 링크만 바뀐 경우도 갱신한다", async t => {
  const { meetingFieldsChanged } = await import("../lib/participantSync.ts");
  assert.ok(meetingFieldsChanged({ ...meeting, version: 0 }, { ...meeting, version: 1 }));
  assert.equal(meetingFieldsChanged(meeting, { ...meeting, inviteUrl: "new" }), false);
  const h = setup(t, async () => ({ ...meeting, inviteUrl: "new" }));
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  assert.equal(h.count(), 1);
});

test("응답자 수가 같아도 추천이 재계산되면 갱신한다", async t => {
  const h = setup(t, async () => meeting, async () => true);
  h.win.dispatchEvent(new Event("focus"));
  await h.flush();
  assert.equal(h.count(), 1);
});

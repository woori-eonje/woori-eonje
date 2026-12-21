import assert from "node:assert/strict";
import test from "node:test";
import { loadStored, migrateVerified, removeStoredGuest, saveParticipant } from "../lib/participantStorage.ts";

const old = "whenwe:participant:old";
const other = "whenwe:participant:other";
const guest = { participantId: 7, editToken: "test-only", guestName: "기존" };
const otherGuest = { participantId: 8, editToken: "other", guestName: "다른 모임" };

function setup(t) {
  class Store {
    getItem(key) { return this[key] ?? null; }
    setItem(key, value) { this[key] = value; }
    removeItem(key) { delete this[key]; }
  }
  globalThis.localStorage = new Store();
  globalThis.sessionStorage = new Store();
  localStorage.setItem(other, JSON.stringify(otherGuest));
  localStorage.setItem(old, JSON.stringify(guest));
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  });
}

test("재발급된 링크로 접속하면 검증된 참여자만 이전한다", async t => {
  setup(t);
  const found = await migrateVerified(3, "new", false, () => true,
    async p => p.participantId === 7 ? { guestName: "확인됨" } : null);
  assert.deepEqual(found, { ...guest, guestName: "확인됨" });
  assert.deepEqual(loadStored(3, false), found);
  assert.equal(loadStored(3, true), null);
  assert.equal(localStorage.getItem(old), null);
  assert.ok(localStorage.getItem(other));
});

test("이전 중 연결 실패, 계정 변경, 다른 탭의 참여 정보 삭제에 안전하다", async t => {
  setup(t);
  await assert.rejects(migrateVerified(3, "old", false, () => true, async () => { throw new Error("offline"); }));
  assert.ok(localStorage.getItem(old));
  let same = true;
  assert.equal(await migrateVerified(3, "old", false, () => same, async () => { same = false; return guest; }), null);
  assert.equal(await migrateVerified(3, "old", false, () => true, async p => {
    if (p.participantId !== guest.participantId) return null;
    localStorage.removeItem(old);
    return guest;
  }), null);
  assert.equal(loadStored(3, false), null);
});

test("PIN 복구 후 공용 기기에서 지우면 남아 있던 이전 키로 자동 복구되지 않는다", async t => {
  setup(t);
  saveParticipant(3, guest);
  assert.equal(localStorage.getItem(old), null);
  localStorage.setItem(old, JSON.stringify(guest));
  assert.equal(removeStoredGuest(3, otherGuest), false);
  assert.equal(removeStoredGuest(3, guest), true);
  assert.equal(await migrateVerified(3, "new", false, () => true, async p => p.participantId === 7 ? p : null), null);
  assert.ok(localStorage.getItem(other));
});

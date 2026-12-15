import test from "node:test";
import assert from "node:assert/strict";
import { cacheKeys } from "../utils/cacheKeys.js";
import { getCache, setCache, getOrSetCache, invalidateCache } from "../services/cache.service.js";
import { sessionKeys, createInterviewSession, getInterviewSession } from "../services/session.service.js";
import { isRedisReady } from "../dB/redis.js";

test("cacheKeys generate consistent namespaced keys", () => {
  assert.equal(cacheKeys.interviewConfig(), "interview:config");
  assert.equal(cacheKeys.interviewQuestions("abc"), "interview:questions:abc");
  assert.equal(cacheKeys.userInterviews("u1"), "interview:list:user:u1");
  assert.equal(cacheKeys.dashboardStats("u1"), "interview:stats:user:u1");
  assert.equal(cacheKeys.interviewReport("r1"), "interview:report:r1");
});

test("sessionKeys generate user-scoped session keys", () => {
  assert.equal(sessionKeys.session("u1", "i1"), "interview:session:u1:i1");
  assert.equal(sessionKeys.active("u1"), "interview:active:u1");
});

test("cache-aside falls back gracefully when Redis is unavailable", async () => {
  assert.equal(isRedisReady(), false);
  let calls = 0;
  const result = await getOrSetCache("test:fallback", 60, async () => {
    calls += 1;
    return { ok: true };
  });
  assert.equal(calls, 1);
  assert.equal(result.cacheHit, false);
  assert.deepEqual(result.data, { ok: true });
  assert.equal(await getCache("test:fallback"), null);
  assert.equal(await setCache("test:fallback", { ok: true }, 60), false);
  assert.equal(await invalidateCache("test:fallback"), 0);
});

test("session creation returns valid state even when Redis is offline", async () => {
  const session = await createInterviewSession({
    _id: "int-123",
    userId: "user-456",
    role: "Backend Engineer",
    mode: "Technical",
    questions: [{ timeLimit: 60 }, { timeLimit: 90 }],
  });
  assert.equal(session.interviewId, "int-123");
  assert.equal(session.userId, "user-456");
  assert.equal(session.totalQuestions, 2);
  assert.equal(session.status, "in_progress");
  assert.equal(await getInterviewSession("user-456", "int-123"), null);
});

import { redisClient, isRedisReady } from "../dB/redis.js";
import Interview from "../models/interview.model.js";

const SESSION_TTL_SECONDS = Number(process.env.INTERVIEW_SESSION_TTL || 3600);

export const sessionKeys = {
  session: (userId, interviewId) => `interview:session:${userId}:${interviewId}`,
  active: (userId) => `interview:active:${userId}`,
};

export const createInterviewSession = async (interview) => {
  const userId = String(interview.userId);
  const interviewId = String(interview._id);
  const now = Date.now();

  const session = {
    interviewId,
    userId,
    role: interview.role,
    mode: interview.mode,
    currentQuestion: 0,
    totalQuestions: interview.questions?.length || 0,
    answeredCount: 0,
    status: "in_progress",
    timeLimits: (interview.questions || []).map((q) => q.timeLimit || 60),
    startedAt: now,
    questionStartedAt: now,
    updatedAt: now,
  };

  if (isRedisReady()) {
    try {
      await redisClient.set(sessionKeys.session(userId, interviewId), JSON.stringify(session), "EX", SESSION_TTL_SECONDS);
      await redisClient.set(sessionKeys.active(userId), interviewId, "EX", SESSION_TTL_SECONDS);
    } catch (err) {
      console.warn("Failed to persist interview session in Redis:", err.message);
    }
  }

  return session;
};

export const getInterviewSession = async (userId, interviewId) => {
  if (!userId || !interviewId) return null;
  if (isRedisReady()) {
    try {
      const raw = await redisClient.get(sessionKeys.session(String(userId), String(interviewId)));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (String(parsed.userId) !== String(userId)) return null;
        return parsed;
      }
    } catch (err) {
      console.warn("Failed to read interview session from Redis:", err.message);
    }
  }
  return null;
};

export const getActiveSession = async (userId) => {
  if (!userId || !isRedisReady()) return null;
  try {
    const activeId = await redisClient.get(sessionKeys.active(String(userId)));
    if (!activeId) return null;
    return await getInterviewSession(userId, activeId);
  } catch (err) {
    console.warn("Failed to read active interview session from Redis:", err.message);
    return null;
  }
};

/**
 * Recovers session from Redis, or reconstructs from MongoDB if Redis expired/unavailable.
 */
export const recoverInterviewSession = async (userId, interviewId) => {
  const cached = await getInterviewSession(userId, interviewId);
  if (cached) return { session: cached, recoveredFrom: "redis" };

  const interview = await Interview.findById(interviewId);
  if (!interview || String(interview.userId) !== String(userId)) {
    return null;
  }

  const answeredCount = (interview.questions || []).filter((q) => q.answer !== undefined && q.answer !== null).length;
  const totalQuestions = interview.questions?.length || 0;
  const currentQuestion = Math.min(answeredCount, Math.max(totalQuestions - 1, 0));
  const now = Date.now();

  const rebuilt = {
    interviewId: String(interview._id),
    userId: String(interview.userId),
    role: interview.role,
    mode: interview.mode,
    currentQuestion,
    totalQuestions,
    answeredCount,
    status: interview.status === "completed" ? "completed" : "in_progress",
    timeLimits: (interview.questions || []).map((q) => q.timeLimit || 60),
    startedAt: interview.createdAt ? new Date(interview.createdAt).getTime() : now,
    questionStartedAt: now,
    updatedAt: now,
  };

  if (rebuilt.status === "in_progress" && isRedisReady()) {
    try {
      await redisClient.set(sessionKeys.session(userId, interviewId), JSON.stringify(rebuilt), "EX", SESSION_TTL_SECONDS);
      await redisClient.set(sessionKeys.active(userId), String(interviewId), "EX", SESSION_TTL_SECONDS);
    } catch (err) {
      console.warn("Failed to re-cache recovered session:", err.message);
    }
  }

  return { session: rebuilt, recoveredFrom: "mongodb" };
};

export const advanceInterviewSession = async (userId, interviewId, questionIndex) => {
  const existing = await getInterviewSession(userId, interviewId);
  if (!existing) return null;

  const nextIndex = Math.min(Number(questionIndex) + 1, Math.max(existing.totalQuestions - 1, 0));
  const updated = {
    ...existing,
    currentQuestion: nextIndex,
    answeredCount: Math.max(existing.answeredCount, Number(questionIndex) + 1),
    questionStartedAt: Date.now(),
    updatedAt: Date.now(),
  };

  if (isRedisReady()) {
    try {
      await redisClient.set(sessionKeys.session(userId, interviewId), JSON.stringify(updated), "EX", SESSION_TTL_SECONDS);
    } catch (err) {
      console.warn("Failed to advance interview session in Redis:", err.message);
    }
  }

  return updated;
};

export const updateInterviewSessionStatus = async (userId, interviewId, status) => {
  const existing = await getInterviewSession(userId, interviewId);
  if (!existing) return null;

  const updated = {
    ...existing,
    status,
    updatedAt: Date.now(),
  };

  if (isRedisReady()) {
    try {
      const ttl = status === "completed" ? 300 : SESSION_TTL_SECONDS;
      await redisClient.set(sessionKeys.session(userId, interviewId), JSON.stringify(updated), "EX", ttl);
      if (status === "completed") {
        await redisClient.del(sessionKeys.active(String(userId)));
      }
    } catch (err) {
      console.warn("Failed to update interview session status in Redis:", err.message);
    }
  }

  return updated;
};

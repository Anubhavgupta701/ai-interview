import { redisClient, isRedisReady } from "../dB/redis.js";
import { cacheKeys } from "../utils/cacheKeys.js";

export const getCache = async (key) => {
  if (!isRedisReady()) return null;
  try {
    const raw = await redisClient.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn(`Redis GET failed for key "${key}":`, err.message);
    return null;
  }
};

export const setCache = async (key, value, ttlSeconds = 300) => {
  if (!isRedisReady()) return false;
  try {
    const payload = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await redisClient.set(key, payload, "EX", ttlSeconds);
    } else {
      await redisClient.set(key, payload);
    }
    return true;
  } catch (err) {
    console.warn(`Redis SET failed for key "${key}":`, err.message);
    return false;
  }
};

/**
 * Cache-aside pattern with graceful fallback when Redis is unavailable.
 */
export const getOrSetCache = async (key, ttlSeconds, fetcher) => {
  const cached = await getCache(key);
  if (cached !== null) {
    return { data: cached, cacheHit: true };
  }

  const freshData = await fetcher();
  if (freshData !== undefined && freshData !== null) {
    await setCache(key, freshData, ttlSeconds);
  }
  return { data: freshData, cacheHit: false };
};

export const invalidateCache = async (...keys) => {
  if (!isRedisReady() || keys.length === 0) return 0;
  try {
    const validKeys = keys.filter(Boolean);
    if (validKeys.length === 0) return 0;
    return await redisClient.del(...validKeys);
  } catch (err) {
    console.warn("Redis DEL failed:", err.message);
    return 0;
  }
};

export const invalidateInterviewCaches = async (userId, interviewId) => {
  const keys = [];
  if (userId) {
    keys.push(cacheKeys.userInterviews(userId), cacheKeys.dashboardStats(userId));
  }
  if (interviewId) {
    keys.push(cacheKeys.interviewReport(interviewId), cacheKeys.interviewQuestions(interviewId));
  }
  return invalidateCache(...keys);
};

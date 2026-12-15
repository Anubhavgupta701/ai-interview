import Redis from "ioredis";

const getRedisOptions = (overrides = {}) => {
  const base = process.env.REDIS_URL
    ? {
        lazyConnect: true,
        connectTimeout: 5000,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      }
    : {
        host: process.env.REDIS_HOST || "127.0.0.1",
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        db: Number(process.env.REDIS_DB || 0),
        lazyConnect: true,
        connectTimeout: 5000,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      };

  return { ...base, ...overrides };
};

export const redisClient = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, getRedisOptions({ maxRetriesPerRequest: 2, enableOfflineQueue: false }))
  : new Redis(getRedisOptions({ maxRetriesPerRequest: 2, enableOfflineQueue: false }));

let lastErrorLogAt = 0;

redisClient.on("connect", () => {
  console.log("Redis client connected");
});

redisClient.on("ready", () => {
  console.log("Redis client ready");
});

redisClient.on("error", (err) => {
  const now = Date.now();
  if (now - lastErrorLogAt > 10000) {
    lastErrorLogAt = now;
    console.warn("Redis client error (graceful fallback active):", err.message);
  }
});

/**
 * BullMQ requires maxRetriesPerRequest: null and enableReadyCheck: false.
 */
export const createBullMQConnection = () => {
  const bullOpts = getRedisOptions({
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false,
  });

  const conn = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, bullOpts)
    : new Redis(bullOpts);

  conn.on("error", (err) => {
    const now = Date.now();
    if (now - lastErrorLogAt > 10000) {
      lastErrorLogAt = now;
      console.warn("BullMQ Redis connection error:", err.message);
    }
  });

  return conn;
};

export const connectRedis = async () => {
  try {
    if (redisClient.status === "wait") {
      await redisClient.connect();
    }
    await redisClient.ping();
    return true;
  } catch (err) {
    console.warn("Redis unavailable at startup; running with graceful fallback:", err.message);
    return false;
  }
};

export const isRedisReady = () => redisClient.status === "ready";

export const closeRedis = async () => {
  try {
    if (redisClient.status !== "end") {
      await redisClient.quit();
    }
  } catch {
    redisClient.disconnect();
  }
};

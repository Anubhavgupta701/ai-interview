import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redisClient } from "../dB/redis.js";

const createLimiter = ({ prefix, windowMs, max, message, keyGenerator }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true,
    keyGenerator:
      keyGenerator ||
      ((req) => (req.userId ? `user:${req.userId}` : `ip:${req.ip}`)),
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: (...args) => redisClient.call(...args),
    }),
    handler: (req, res, _next, options) => {
      const retryAfterSeconds = Math.ceil(options.windowMs / 1000);
      res.status(429).json({
        success: false,
        message,
        retryAfterSeconds,
      });
    },
  });

export const authLimiter = createLimiter({
  prefix: "auth",
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AUTH_MAX || 25),
  message: "Too many authentication attempts. Please try again later.",
  keyGenerator: (req) => `ip:${req.ip}`,
});

export const aiGenerationLimiter = createLimiter({
  prefix: "ai-gen",
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AI_GEN_MAX || 15),
  message: "Too many AI interview generation requests. Please wait before starting another.",
});

export const aiEvaluationLimiter = createLimiter({
  prefix: "ai-eval",
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AI_EVAL_MAX || 40),
  message: "Too many answer or evaluation requests. Please slow down.",
});

export const apiReadLimiter = createLimiter({
  prefix: "api-read",
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_READ_MAX || 120),
  message: "Too many API requests. Please try again shortly.",
});

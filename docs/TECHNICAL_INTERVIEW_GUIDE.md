# Technical Implementation & Interview Guide

This document explains how each major infrastructure and backend feature works internally, why it was chosen, and how it handles edge cases.

---

## 1. Redis Cache-Aside Caching

- **Problem solved:** Repeated reads to MongoDB for interview lists, dashboard statistics, interview reports, and configuration add unnecessary database latency.
- **Why Redis + Cache-Aside:** Redis provides sub-millisecond in-memory reads with native TTL expiration (`EX`), and cache-aside ensures MongoDB remains the single source of truth.
- **Implementation files:**
  - [backend/dB/redis.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/dB/redis.js)
  - [backend/utils/cacheKeys.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/utils/cacheKeys.js)
  - [backend/services/cache.service.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/services/cache.service.js)
  - [backend/controllers/interview.controller.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/controllers/interview.controller.js)
- **Internal flow:**
  1. `getMyInterviews`, `getDashboardStats`, `getInterviewConfig`, and `getInterviewReport` call `getOrSetCache(key, ttl, fetcher)`.
  2. On cache hit, JSON is parsed and returned immediately with `X-Cache: HIT`.
  3. On cache miss (`X-Cache: MISS`), `fetcher` queries MongoDB, stores the result in Redis with `EX`, and returns it.
  4. On mutations (`generateQuestion`, `submitAnswer`, `finishInterview`, and BullMQ worker completion), `invalidateInterviewCaches(userId, interviewId)` deletes affected keys.
- **Limitations & failure scenarios:** If Redis is down, `isRedisReady()` returns `false` and `getOrSetCache` bypasses Redis and queries MongoDB directly.

---

## 2. Interview Session Management

- **Problem solved:** Tracking ephemeral interview progress (current question index, answered count, active status, timestamps) without writing temporary state to MongoDB on every UI check.
- **Why Redis:** Ephemeral state maps naturally to Redis keys with automatic TTL expiration (`INTERVIEW_SESSION_TTL=3600`).
- **Implementation files:**
  - [backend/services/session.service.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/services/session.service.js)
  - [backend/controllers/interview.controller.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/controllers/interview.controller.js)
- **Internal flow:**
  1. `generateQuestion` calls `createInterviewSession(newInterview)`, writing `interview:session:<userId>:<interviewId>` and `interview:active:<userId>`.
  2. `submitAnswer` calls `advanceInterviewSession` to increment `currentQuestion` and `answeredCount`.
  3. `GET /api/interview/session/:interviewId` calls `recoverInterviewSession`, which reads from Redis (`recoveredFrom: "redis"`) or reconstructs state from MongoDB (`recoveredFrom: "mongodb"`) if Redis expired or restarted.
  4. `isAuth` JWT middleware ensures `req.userId` matches `session.userId`.
- **Limitations & failure scenarios:** If a user's Redis session expires after 1 hour, recovery seamlessly rebuilds progress from MongoDB's persisted `questions` array.

---

## 3. BullMQ Background Job Processing & Worker Architecture

- **Problem solved:** Finalizing an interview and running LLM evaluation can be slow and prone to transient network/API errors; blocking the HTTP request risks timeouts.
- **Why BullMQ:** Built on Redis, BullMQ provides persistent job queues, idempotent `jobId`s, automatic retries with exponential backoff, and horizontal worker scaling.
- **Implementation files:**
  - [backend/queues/evaluation.queue.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/queues/evaluation.queue.js)
  - [backend/workers/evaluation.worker.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/workers/evaluation.worker.js)
  - [backend/services/evaluation.service.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/services/evaluation.service.js)
  - [backend/models/interview.model.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/models/interview.model.js)
- **Internal flow:**
  1. `finishInterview` calls `enqueueEvaluationJob(interview._id, req.userId)` using `jobId: eval-${interviewId}` to prevent duplicate jobs.
  2. MongoDB records `evaluationStatus: "processing"` and `evaluationJobId`, and the API responds with HTTP `202` immediately.
  3. The separate `worker` process (`concurrency: 3`) picks up the job, runs `evaluateAndFinalizeInterview(interviewId)` (reusing `askAi`), saves final scores and `evaluationStatus: "completed"` in MongoDB, and invalidates Redis caches.
  4. Frontend/clients poll `GET /api/interview/evaluation-status/:id` for status and final results.
- **Limitations & failure scenarios:** If all 4 retry attempts fail (e.g., invalid `OPENROUTER_API` key), the worker's `failed` handler sets `evaluationStatus: "failed"` and stores `evaluationError` in MongoDB. If Redis is offline when `finishInterview` is called, the controller falls back to synchronous evaluation.

---

## 4. Redis-Backed API Rate Limiting

- **Problem solved:** Protects expensive LLM, auth, and database endpoints from abuse and runaway loops across multiple backend instances.
- **Why `express-rate-limit` + `rate-limit-redis`:** Stores counters centrally in Redis so limits are enforced consistently across horizontal replicas.
- **Implementation files:**
  - [backend/midleware/rateLimiter.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/midleware/rateLimiter.js)
  - [backend/routes/auth.route.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/routes/auth.route.js)
  - [backend/routes/interview.route.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/backend/routes/interview.route.js)
- **Internal flow:**
  1. Authenticated routes key by `user:<req.userId>`; auth routes key by `ip:<req.ip>`.
  2. Exceeding the window limit returns HTTP `429` with `{ success: false, message, retryAfterSeconds }`.
- **Limitations & failure scenarios:** `passOnStoreError: true` ensures that if Redis becomes unreachable, legitimate traffic is not rejected with `500` errors.

---

## 5. Dockerization & CI/CD Automation

- **Implementation files:**
  - `docker-compose.yml`, `backend/Dockerfile`, `frontend/vite-project/Dockerfile`, `frontend/vite-project/nginx.conf`, `mongo/init-mongo.js`
  - `.github/workflows/ci-frontend.yml`, `ci-backend.yml`, `ci-docker.yml`, `cd-deploy.yml`
- **Internal flow:**
  - Docker Compose runs `mongo:7` (least-privilege app user + `mongo_data`), `redis:7-alpine` (`appendonly yes` + `redis_data`, internal-only), `backend`, `worker`, and `frontend`.
  - GitHub Actions runs path-filtered CI on PRs/feature branches, and gates `main` deployments on all 3 CI workflows before pushing SHA-tagged images to GHCR and deploying to Railway/Vercel.

# Interviewer — AI Mock Interview Platform

An end-to-end MERN stack AI mock interview platform that parses resumes, generates role-specific interview questions, conducts voice/text interviews, evaluates responses via OpenRouter LLM, manages credits/payments via Razorpay, and runs with **Redis** (caching, session state, BullMQ background evaluation, and distributed rate limiting), **Docker Compose**, and **GitHub Actions CI/CD**.

---

## 1. System Architecture

```mermaid
flowchart TD
    U["Browser (React 19 + Vite 8)"] -->|"http://localhost:5173"| N["Nginx Alpine (:80)"]
    N -->|"/api/* proxy or :8000"| API["Express 5 Backend (:8000)"]
    API -->|"Mongoose 9"| MDB[("MongoDB 7 (interviewer_rk)")]
    API -->|"ioredis: Cache / Sessions / Rate Limits"| RDS[("Redis 7 Alpine (:6379)")]
    API -->|"BullMQ Enqueue (eval-<interviewId>)"| RDS
    WRK["BullMQ Worker (evaluation.worker.js)"] -->|"Consume Jobs (concurrency=3)"| RDS
    WRK -->|"Save Final Scores & Status"| MDB
    API -->|"LLM Requests"| OR["OpenRouter API"]
    WRK -->|"LLM Evaluation"| OR
```

For deeper architectural diagrams and sequence flows, see [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) and [docs/TECHNICAL_INTERVIEW_GUIDE.md](./docs/TECHNICAL_INTERVIEW_GUIDE.md).

---

## 2. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8, Tailwind CSS 4, Redux Toolkit, React Router DOM 7, Axios, Firebase Auth, Motion, React Icons, `oxlint` |
| **Backend** | Node.js 22 (ESM), Express 5, Mongoose 9, `jsonwebtoken`, `cookie-parser`, `cors`, `multer`, `pdfjs-dist`, `razorpay`, `axios` |
| **Redis & Queueing** | `ioredis`, `bullmq`, `express-rate-limit`, `rate-limit-redis` |
| **Database** | MongoDB 7 (`mongo:7`) with `mongo_data` named volume |
| **Containers** | Multi-stage `frontend/vite-project/Dockerfile` (`node:22-alpine` → `nginx:alpine`), `backend/Dockerfile` (`node:22-alpine`), `docker-compose.yml` |
| **CI/CD** | GitHub Actions (`ci-frontend.yml`, `ci-backend.yml`, `ci-docker.yml`, `cd-deploy.yml`), GHCR, Railway, Vercel |

---

## 3. Frontend & Backend Architecture

- **Frontend (`frontend/vite-project/`):** Single-Page Application built with Vite 8 and React 19. Served in Docker by Nginx (`nginx.conf`) with `try_files $uri $uri/ /index.html` for React Router routes (`/`, `/auth`) and an `/api/` reverse proxy to `http://backend:8000`.
- **Backend (`backend/`):** Modular Express 5 ESM server (`server.js`) mounting:
  - `/api/health` — MongoDB and Redis connectivity status
  - `/api/auth` — Google sign-in & logout (`routes/auth.route.js`)
  - `/api/user` — Current authenticated user (`routes/user.route.js`)
  - `/api/interview` — Resume parsing, question generation, answer submission, session recovery, caching, async evaluation (`routes/interview.route.js`)
  - `/api/payment` — Razorpay order creation & verification (`routes/payment.route.js`)

---

## 4. MongoDB Integration & Models

Connected via `backend/dB/db.js` (`mongoose.connect(process.env.MONGO_URL)`):
- **`User` (`backend/models/user.models.js`):** `username`, `email` (unique), `credits` (default `100`), timestamps.
- **`Interview` (`backend/models/interview.model.js`):** `userId` (ref `User`), `role`, `experience`, `mode` (`HR` | `Technical`), `resumeText`, `questions[]` (`question`, `difficulty`, `timeLimit`, `answer`, `feedback`, `score`, `confidence`, `communication`, `correctness`), `finalScore`, `status` (`Incompleted` | `completed`), `evaluationStatus` (`pending` | `processing` | `completed` | `failed`), `evaluationJobId`, `evaluationError`, timestamps.
- **`Payment` (`backend/models/payment.model.js`):** `userId` (ref `User`), `planId`, `amount`, `credits`, `razorpayOrderId`, `razorpayPaymentId`, `status` (`success` | `failed` | `pending`), timestamps.

---

## 5. Redis Integrations

Implemented via `backend/dB/redis.js` (`redisClient` with `enableOfflineQueue: false` for fast fallback, plus `createBullMQConnection()` with `maxRetriesPerRequest: null` for BullMQ):

1. **Cache-Aside Caching (`backend/services/cache.service.js`, `backend/utils/cacheKeys.js`):**
   - Caches interview config (`interview:config`, 3600s), generated questions (`interview:questions:<id>`, 300s), user interview lists (`interview:list:user:<userId>`, 120s), dashboard stats (`interview:stats:user:<userId>`, 120s), and completed reports (`interview:report:<id>`, 600s).
   - Automatically invalidates affected keys on `generateQuestion`, `submitAnswer`, `finishInterview`, and worker completion.
   - Falls back to MongoDB transparently if Redis is unavailable.
2. **Interview Session Management (`backend/services/session.service.js`):**
   - Tracks temporary state in `interview:session:<userId>:<interviewId>` and `interview:active:<userId>` (default TTL `3600s`): `currentQuestion`, `totalQuestions`, `answeredCount`, `status`, `timeLimits`, and timestamps.
   - Enforces `req.userId` ownership and reconstructs session state from MongoDB if Redis expires.
3. **BullMQ Background Job Processing (`backend/queues/evaluation.queue.js`, `backend/workers/evaluation.worker.js`, `backend/services/evaluation.service.js`):**
   - `POST /api/interview/finish` enqueues an idempotent job (`jobId: eval-<interviewId>`) on queue `interview-evaluation` with `attempts: 4` and exponential backoff (`2000ms` base) and returns HTTP `202` immediately.
   - A standalone worker container (`worker`) processes jobs with configurable `WORKER_CONCURRENCY` (default `3`), runs AI evaluation via `openRouter.service.js`, updates MongoDB, invalidates caches, and handles permanent failures.
   - Falls back to synchronous evaluation if Redis is offline.
4. **Redis-Backed API Rate Limiting (`backend/midleware/rateLimiter.js`):**
   - Uses `express-rate-limit` + `rate-limit-redis` with `passOnStoreError: true`, returning HTTP `429` JSON responses across multiple backend instances:
     - `authLimiter`: `25` req / 15 min per IP (`/api/auth/google`)
     - `aiGenerationLimiter`: `15` req / 15 min per user/IP (`/api/interview/resume`, `/api/interview/generate-questions`)
     - `aiEvaluationLimiter`: `40` req / 15 min per user/IP (`/api/interview/submit-answer`, `/api/interview/finish`)
     - `apiReadLimiter`: `120` req / 15 min per user/IP (read, stats, session, status, report routes)

---

## 6. API Endpoints

| Method | Endpoint | Auth | Rate Limiter | Purpose |
|---|---|---|---|---|
| `GET` | `/api/health` | Public | — | MongoDB & Redis health status |
| `POST` | `/api/auth/google` | Public | `authLimiter` | Google sign-in & JWT cookie |
| `GET` | `/api/auth/logout` | Public | — | Clear auth cookie |
| `GET` | `/api/user/currentUser` | `isAuth` | — | Fetch current user |
| `GET` | `/api/interview/config` | Public | `apiReadLimiter` | Cached interview config |
| `POST` | `/api/interview/resume` | Public | `aiGenerationLimiter` | Parse PDF resume & extract skills |
| `POST` | `/api/interview/generate-questions` | `isAuth` | `aiGenerationLimiter` | Generate 5 questions & start session |
| `POST` | `/api/interview/submit-answer` | `isAuth` | `aiEvaluationLimiter` | Score answer & advance session |
| `POST` | `/api/interview/finish` | `isAuth` | `aiEvaluationLimiter` | Queue async BullMQ evaluation |
| `GET` | `/api/interview/get-interview` | `isAuth` | `apiReadLimiter` | Cached user interview history |
| `GET` | `/api/interview/dashboard-stats` | `isAuth` | `apiReadLimiter` | Cached user dashboard metrics |
| `GET` | `/api/interview/session` | `isAuth` | `apiReadLimiter` | Active Redis interview session |
| `GET` | `/api/interview/session/:interviewId` | `isAuth` | `apiReadLimiter` | Recover session (Redis or MongoDB) |
| `GET` | `/api/interview/evaluation-status/:id` | `isAuth` | `apiReadLimiter` | BullMQ job status & final summary |
| `GET` | `/api/interview/report/:id` | `isAuth` | `apiReadLimiter` | Cached interview report |
| `POST` | `/api/payment/order` | `isAuth` | — | Create Razorpay order |
| `POST` | `/api/payment/verify` | `isAuth` | — | Verify Razorpay signature |

---

## 7. Docker Compose Services

Defined in `docker-compose.yml` on bridge network `app_network`:
- `mongo` (`mongo:7`, `127.0.0.1:27017:27017`, `mongo_data:/data/db`, root + least-privilege `readWrite` user via `mongo/init-mongo.js`)
- `redis` (`redis:7-alpine`, internal only, `--appendonly yes`, `redis_data:/data`, `redis-cli ping` health check)
- `backend` (`./backend/Dockerfile`, `:8000`, depends on healthy `mongo` and `redis`)
- `worker` (`./backend/Dockerfile`, runs `node workers/evaluation.worker.js`, depends on healthy `mongo` and `redis`)
- `frontend` (`./frontend/vite-project/Dockerfile`, `:5173:80`, depends on healthy `backend`)
- `mongo-express` *(optional `--profile debug`, `127.0.0.1:8081:8081`)*

```powershell
docker compose up -d --build   # Build and start all services
docker compose stop            # Stop containers (preserves volumes)
docker compose down            # Remove containers/network (preserves volumes)
```

> **Warning:** `docker compose down -v` deletes `mongo_data` and `redis_data` volumes.

---

## 8. GitHub Actions CI/CD

- **`.github/workflows/ci-frontend.yml`**: `npm ci`, `npm run lint` (`oxlint`), `npm run build` (`vite build`).
- **`.github/workflows/ci-backend.yml`**: `npm ci`, `node --check` on `server.js`, `evaluation.worker.js`, and all modules, plus startup smoke test against a `mongo:7` service container.
- **`.github/workflows/ci-docker.yml`**: `docker compose config --quiet` and Buildx builds for frontend and backend Dockerfiles.
- **`.github/workflows/cd-deploy.yml`**: On `push` to `main`, gates on all 3 CI workflows via `workflow_call`, pushes `<sha>` and `latest` images to GHCR (`ghcr.io`), and triggers Railway / Vercel deployments when secrets are configured. See [CI_CD_SETUP.md](./CI_CD_SETUP.md).

---

## 9. Environment Variables & Testing

- **Root `.env`** (from `.env.example`): `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD`, `MONGO_DB_NAME`, `BACKEND_PORT`, `FRONTEND_PORT`, `CORS_ORIGIN`, `VITE_FIREBASE_API_KEY`, `VITE_RAZORPAY_KEY_ID`, `VITE_SERVER_URL`, `WORKER_CONCURRENCY`.
- **Backend `backend/.env`** (from `backend/.env.example`): `PORT`, `NODE_ENV`, `MONGO_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `OPENROUTER_API`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `WORKER_CONCURRENCY`, `INTERVIEW_SESSION_TTL`.

Run local checks:
```powershell
cd backend; npm test; node --check server.js; node --check workers/evaluation.worker.js
cd ..\frontend\vite-project; npm run lint; npm run build
```

---

## 10. Error Handling & Security

- JWT cookie authentication (`isAuth.js`) with ownership checks (`String(interview.userId) === String(req.userId)`) on interview submission, finishing, session recovery, evaluation status, and reports.
- Redis operations degrade gracefully (`enableOfflineQueue: false`, `passOnStoreError: true`, synchronous evaluation fallback).
- Graceful `SIGINT`/`SIGTERM` shutdown closes the HTTP server, BullMQ worker/queue, Redis client, and Mongoose connection.
- `.gitignore` excludes `.env`, `.env.*`, `backups/`, `*.archive.gz`, `node_modules/`, and `dist/`.

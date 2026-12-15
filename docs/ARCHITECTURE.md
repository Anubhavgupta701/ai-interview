# System Architecture

## 1. High-Level Container & Service Topology

```mermaid
flowchart LR
    subgraph Client
        B["Browser (React 19 + Vite 8)"]
    end

    subgraph DockerNetwork["Docker Bridge Network (app_network)"]
        FE["frontend (nginx:alpine :80 -> :5173)"]
        BE["backend (node:22-alpine :8000)"]
        WK["worker (node:22-alpine)"]
        MG[("mongo (mongo:7 :27017)")]
        RD[("redis (redis:7-alpine :6379)")]
    end

    subgraph External
        OR["OpenRouter API"]
        RP["Razorpay API"]
        FB["Firebase Auth"]
    end

    B -->|"HTTPS/HTTP"| FE
    B -->|"Auth"| FB
    FE -->|"/api/* proxy"| BE
    BE -->|"Mongoose 9"| MG
    BE -->|"ioredis"| RD
    WK -->|"BullMQ Worker"| RD
    WK -->|"Mongoose 9"| MG
    BE --> OR
    BE --> RP
    WK --> OR
```

---

## 2. End-to-End Interview & Async Evaluation Flow

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant API as Express Backend
    participant R as Redis
    participant M as MongoDB
    participant W as BullMQ Worker
    participant AI as OpenRouter AI

    U->>API: POST /api/interview/generate-questions
    API->>AI: Generate 5 role-specific questions
    API->>M: Save Interview + deduct 50 credits
    API->>R: SET interview:session:<userId>:<id> (TTL 3600s)
    API->>R: SET interview:questions:<id> (TTL 300s)
    API->>R: DEL interview:list:user:<userId>, interview:stats:user:<userId>
    API-->>U: 200 { interviewId, questions }

    loop Each Question
        U->>API: POST /api/interview/submit-answer
        API->>AI: Evaluate answer (or handle empty/timeout)
        API->>M: Save answer, score, feedback
        API->>R: Update session currentQuestion & answeredCount
        API->>R: Invalidate user/interview caches
        API-->>U: 200 { feedback }
    end

    U->>API: POST /api/interview/finish
    API->>R: Enqueue BullMQ job (jobId: eval-<interviewId>)
    API->>M: Save evaluationStatus="processing", evaluationJobId
    API-->>U: 202 { evaluationStatus: "processing", jobId }

    W->>R: Pick up job (concurrency=3)
    W->>M: Load Interview
    W->>AI: Evaluate any pending answers
    W->>M: Save finalScore, status="completed", evaluationStatus="completed"
    W->>R: Invalidate caches & mark session completed
```

---

## 3. Redis Keyspace & TTL Design

| Key Pattern | Purpose | TTL |
|---|---|---|
| `interview:config` | Static/global interview configuration | `3600s` |
| `interview:questions:<interviewId>` | Generated questions for an interview | `300s` |
| `interview:list:user:<userId>` | User's interview history list | `120s` |
| `interview:stats:user:<userId>` | User's dashboard summary metrics | `120s` |
| `interview:report:<interviewId>` | Computed interview report summary | `600s` |
| `interview:session:<userId>:<interviewId>` | Active interview progress & timer metadata | `3600s` (`INTERVIEW_SESSION_TTL`) |
| `interview:active:<userId>` | Pointer to user's currently active `interviewId` | `3600s` |
| `rl:<prefix>:<userId\|ip>` | Sliding/fixed window counters for `express-rate-limit` | `900s` (15 min) |
| `bull:interview-evaluation:*` | BullMQ queue, job state, and retry metadata | Managed by BullMQ |

---

## 4. Resilience & Failure Degradation

- **Redis unavailable:**
  - `redisClient` uses `enableOfflineQueue: false` and `maxRetriesPerRequest: 2`, so cache reads/writes return `null`/`false` immediately without blocking API responses.
  - `getOrSetCache` falls back directly to MongoDB.
  - `recoverInterviewSession` reconstructs session progress from MongoDB if Redis has no record.
  - `finishInterview` falls back to synchronous `evaluateAndFinalizeInterview()` if `enqueueEvaluationJob()` returns `null`.
  - Rate limiters set `passOnStoreError: true` so API traffic is not blocked if Redis goes down.
- **Worker retries:** BullMQ retries failed evaluation jobs up to `4` times with exponential backoff (`2000ms` base). On final failure, `evaluationStatus` is set to `"failed"` with `evaluationError` recorded in MongoDB.
- **Graceful shutdown:** Both `backend/server.js` and `backend/workers/evaluation.worker.js` trap `SIGINT` and `SIGTERM` to close HTTP listeners, BullMQ workers/queues, Redis connections, and Mongoose cleanly.

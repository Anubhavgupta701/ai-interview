import { Queue } from "bullmq";
import { createBullMQConnection, isRedisReady } from "../dB/redis.js";

export const EVALUATION_QUEUE_NAME = "interview-evaluation";

let evaluationQueue = null;
let queueConnection = null;

export const getEvaluationQueue = () => {
  if (!evaluationQueue) {
    queueConnection = createBullMQConnection();
    evaluationQueue = new Queue(EVALUATION_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        attempts: 4,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 200 },
      },
    });
  }
  return evaluationQueue;
};

/**
 * Enqueues an idempotent evaluation job (jobId = eval-<interviewId>).
 */
export const enqueueEvaluationJob = async (interviewId, userId) => {
  if (!isRedisReady()) {
    return null;
  }

  const queue = getEvaluationQueue();
  const jobId = `eval-${interviewId}`;

  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === "waiting" || state === "active" || state === "delayed") {
      return existing;
    }
    if (state === "failed" || state === "completed") {
      await existing.remove();
    }
  }

  return queue.add(
    "evaluate-interview",
    { interviewId: String(interviewId), userId: String(userId) },
    { jobId }
  );
};

export const closeEvaluationQueue = async () => {
  if (evaluationQueue) {
    await evaluationQueue.close();
    evaluationQueue = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection.disconnect());
    queueConnection = null;
  }
};

import "dotenv/config";
import mongoose from "mongoose";
import { Worker } from "bullmq";
import connectdB from "../dB/db.js";
import { createBullMQConnection, connectRedis, closeRedis } from "../dB/redis.js";
import { EVALUATION_QUEUE_NAME } from "../queues/evaluation.queue.js";
import { evaluateAndFinalizeInterview } from "../services/evaluation.service.js";
import Interview from "../models/interview.model.js";

const concurrency = Number(process.env.WORKER_CONCURRENCY || 3);

const startWorker = async () => {
  await connectdB();
  await connectRedis();

  const connection = createBullMQConnection();

  const worker = new Worker(
    EVALUATION_QUEUE_NAME,
    async (job) => {
      const { interviewId } = job.data;
      console.log(`[Worker] Processing evaluation job ${job.id} for interview ${interviewId} (attempt ${job.attemptsMade + 1})`);
      await evaluateAndFinalizeInterview(interviewId);
      return { interviewId, status: "completed" };
    },
    {
      connection,
      concurrency,
    }
  );

  worker.on("completed", (job) => {
    console.log(`[Worker] Completed job ${job.id}`);
  });

  worker.on("failed", async (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
    if (job && job.attemptsMade >= (job.opts?.attempts || 1)) {
      try {
        await Interview.findByIdAndUpdate(job.data.interviewId, {
          evaluationStatus: "failed",
          evaluationError: err.message,
        });
      } catch (dbErr) {
        console.error("[Worker] Failed to record evaluation error:", dbErr.message);
      }
    }
  });

  const shutdown = async (signal) => {
    console.log(`[Worker] Received ${signal}, shutting down gracefully...`);
    await worker.close();
    await connection.quit().catch(() => connection.disconnect());
    await closeRedis();
    await mongoose.connection.close();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  console.log(`[Worker] BullMQ evaluation worker listening on "${EVALUATION_QUEUE_NAME}" (concurrency=${concurrency})`);
};

startWorker().catch((err) => {
  console.error("[Worker] Fatal startup error:", err);
  process.exit(1);
});

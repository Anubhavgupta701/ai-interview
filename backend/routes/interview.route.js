import express from "express";
import { isAuth } from "../midleware/isAuth.js";
import { upload } from "../midleware/multer.js";
import {
  aiGenerationLimiter,
  aiEvaluationLimiter,
  apiReadLimiter,
} from "../midleware/rateLimiter.js";
import {
  analyzeResume,
  finishInterview,
  generateQuestion,
  submitAnswer,
  getMyInterviews,
  getInterviewReport,
  getInterviewConfig,
  getDashboardStats,
  getInterviewSessionState,
  getActiveInterviewSession,
  getEvaluationStatus,
} from "../controllers/interview.controller.js";

const interviewRouter = express.Router();

interviewRouter.get("/config", apiReadLimiter, getInterviewConfig);
interviewRouter.post("/resume", aiGenerationLimiter, upload.single("resume"), analyzeResume);
interviewRouter.post("/generate-questions", isAuth, aiGenerationLimiter, generateQuestion);
interviewRouter.post("/submit-answer", isAuth, aiEvaluationLimiter, submitAnswer);
interviewRouter.post("/finish", isAuth, aiEvaluationLimiter, finishInterview);

interviewRouter.get("/get-interview", isAuth, apiReadLimiter, getMyInterviews);
interviewRouter.get("/dashboard-stats", isAuth, apiReadLimiter, getDashboardStats);
interviewRouter.get("/session", isAuth, apiReadLimiter, getActiveInterviewSession);
interviewRouter.get("/session/:interviewId", isAuth, apiReadLimiter, getInterviewSessionState);
interviewRouter.get("/evaluation-status/:id", isAuth, apiReadLimiter, getEvaluationStatus);
interviewRouter.get("/report/:id", isAuth, apiReadLimiter, getInterviewReport);

export default interviewRouter;

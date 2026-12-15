import Interview from "../models/interview.model.js";
import { askAi } from "./openRouter.service.js";
import { invalidateInterviewCaches } from "./cache.service.js";
import { updateInterviewSessionStatus } from "./session.service.js";

const EVALUATION_SYSTEM_PROMPT = `
You are a professional human interviewer evaluating a candidate's answer in a real interview.

Evaluate naturally and fairly, like a real person would.

Score the answer in these areas (0 to 10):

1. Confidence – Does the answer sound clear, confident, and well-presented?
2. Communication – Is the language simple, clear, and easy to understand?
3. Correctness – Is the answer accurate, relevant, and complete?

Rules:
- Be realistic and unbiased.
- Do not give random high scores.
- If the answer is weak, score low.
- If the answer is strong and detailed, score high.
- Consider clarity, structure, and relevance.

Calculate:
finalScore = average of confidence, communication, and correctness (rounded to nearest whole number).

Feedback Rules:
- Write natural human feedback.
- 10 to 15 words only.
- Sound like real interview feedback.
- Can suggest improvement if needed.
- Do NOT repeat the question.
- Do NOT explain scoring.
- Keep tone professional and honest.

Return ONLY valid JSON in this format:

{
  "confidence": number,
  "communication": number,
  "correctness": number,
  "finalScore": number,
  "feedback": "short human feedback"
}
`;

export const evaluateAnswerWithAi = async (questionText, answerText) => {
  const messages = [
    { role: "system", content: EVALUATION_SYSTEM_PROMPT },
    { role: "user", content: `\nQuestion: ${questionText}\nAnswer: ${answerText}\n` },
  ];

  const aiResponse = await askAi(messages);
  const cleaned = aiResponse.replace(/```json/gi, "").replace(/```/g, "").trim();
  return JSON.parse(cleaned);
};

export const buildInterviewSummary = (interview) => {
  const totalQuestions = interview.questions.length;
  let totalScore = 0;
  let totalConfidence = 0;
  let totalCommunication = 0;
  let totalCorrectness = 0;

  interview.questions.forEach((q) => {
    totalScore += q.score || 0;
    totalConfidence += q.confidence || 0;
    totalCommunication += q.communication || 0;
    totalCorrectness += q.correctness || 0;
  });

  const finalScore = totalQuestions ? totalScore / totalQuestions : 0;
  const avgConfidence = totalQuestions ? totalConfidence / totalQuestions : 0;
  const avgCommunication = totalQuestions ? totalCommunication / totalQuestions : 0;
  const avgCorrectness = totalQuestions ? totalCorrectness / totalQuestions : 0;

  return {
    finalScore: Number(finalScore.toFixed(1)),
    confidence: Number(avgConfidence.toFixed(1)),
    communication: Number(avgCommunication.toFixed(1)),
    correctness: Number(avgCorrectness.toFixed(1)),
    questionWiseScore: interview.questions.map((q) => ({
      question: q.question,
      feedback: q.feedback || "",
      score: q.score || 0,
      confidence: q.confidence || 0,
      communication: q.communication || 0,
      correctness: q.correctness || 0,
    })),
  };
};

export const evaluateAndFinalizeInterview = async (interviewId) => {
  const interview = await Interview.findById(interviewId);
  if (!interview) {
    throw new Error(`Interview not found: ${interviewId}`);
  }

  for (const q of interview.questions) {
    const hasAnswer = typeof q.answer === "string" && q.answer.trim().length > 0;
    const needsEval = hasAnswer && !q.feedback && process.env.OPENROUTER_API;
    if (needsEval) {
      const parsed = await evaluateAnswerWithAi(q.question, q.answer);
      q.confidence = parsed.confidence;
      q.communication = parsed.communication;
      q.correctness = parsed.correctness;
      q.score = parsed.finalScore;
      q.feedback = parsed.feedback;
    }
  }

  const summary = buildInterviewSummary(interview);
  interview.finalScore = summary.finalScore;
  interview.status = "completed";
  interview.evaluationStatus = "completed";
  interview.evaluationError = null;
  await interview.save();

  await invalidateInterviewCaches(String(interview.userId), String(interview._id));
  await updateInterviewSessionStatus(String(interview.userId), String(interview._id), "completed");

  return { interview, summary };
};

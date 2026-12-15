import fs from "fs"
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs"
import { askAi } from "../services/openRouter.service.js";
import User from "../models/user.models.js";
import Interview from "../models/interview.model.js";
import { CACHE_TTL, cacheKeys } from "../utils/cacheKeys.js";
import { getOrSetCache, setCache, invalidateInterviewCaches } from "../services/cache.service.js";
import {
    createInterviewSession,
    advanceInterviewSession,
    updateInterviewSessionStatus,
    recoverInterviewSession,
    getActiveSession,
} from "../services/session.service.js";
import {
    evaluateAnswerWithAi,
    buildInterviewSummary,
    evaluateAndFinalizeInterview,
} from "../services/evaluation.service.js";
import { enqueueEvaluationJob } from "../queues/evaluation.queue.js";

export const analyzeResume = async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ message: "Resume required" });
        }
        const fileBuffer = req.file.buffer;
        const uint8Array = new Uint8Array(fileBuffer);

        let resumeText = "";

        const pdf = await pdfjsLib.getDocument({ data: uint8Array }).promise;

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
            const page = await pdf.getPage(pageNum);
            const content = await page.getTextContent();

            const pageText = content.items.map(item => item.str).join(" ");
            resumeText += pageText + "\n";
        }
        resumeText = resumeText.replace(/\s+/g, " ").trim();

        const messages = [
            {
                role: "system",
                content: `Extract structured data from resume
                                Return Strictly json:
                                {
                                    "role":"string",
                                    "experience":"string",
                                    "projects":["project1","project2"],
                                    "skills":["skill1","skill2"]
                                }`

            },
            {
                role: "user",
                content: resumeText
            }
        ];

        let parsed = {};
        if (!process.env.OPENROUTER_API) {
            parsed = {
                role: "Sample Role",
                experience: "2 years",
                projects: ["Project A", "Project B"],
                skills: ["JavaScript", "React"]
            };
        } else {
            const aiResponse = await askAi(messages);
            try {
                const cleanedResponse = aiResponse.replace(/```json/gi, "").replace(/```/g, "").trim();
                parsed = JSON.parse(cleanedResponse);
            } catch (err) {
                console.error('Failed to parse AI response as JSON:', aiResponse);
                throw new Error(`Invalid AI response format: ${err.message}`);
            }
        }

        res.json({
            role: parsed.role || "",
            experience: parsed.experience || "",
            projects: parsed.projects || [],
            skills: parsed.skills || [],
            resumeText
        })

    } catch (error) {
        console.error("analyzeResume error:", error);
        return res.status(500).json({ message: error.message });
    }
}

export const generateQuestion = async (req, res) => {
    try {
        let { role, experience, mode, resumeText, projects, skills } = req.body;
        role = role?.trim();
        experience = experience?.trim();
        mode = mode?.trim();
        if (!role || !experience || !mode) {
            return res.status(400).json({ message: "Role,Experience and Mode are required" })
        }
        const user = await User.findById(req.userId)

        if (!user) {
            return res.status(404).json({ message: "User not found" })
        }
        if (user.credits < 50) {
            return res.status(404).json({ message: "Not enough credits. Min 1 credit required." })
        }

        const projectText = Array.isArray(projects) && projects.length ? projects.join(",") : "None";
        const skillsText = Array.isArray(skills) && skills.length ? skills.join(",") : "None";

        const safeResume = resumeText?.trim() || "None";

        const userPrompt = `
        Role:${role}
        Experience:${experience}
        InterviewMode:${mode}
        Projects:${projectText}
        Skills:${skillsText}
        Resume:${safeResume}

        `

        if (!userPrompt.trim()) {
            return res.status(400).json({
                message: "Prompt content is empty"
            });
        }

        const messages = [
            {
                role: "system",
                content: `You are an expert technical interviewer. Generate exactly 5 interview questions for the given role, experience level, and mode.

Rules:
- Return ONLY 5 questions, one per line, numbered 1-5.
- No extra text, no explanations, no JSON.
- For Technical mode: ask coding/system design/concept questions.
- For HR mode: ask behavioral/situational questions.
- Tailor questions to the candidate's projects and skills if provided.
- Match difficulty to experience level.

Format:
1. [question]
2. [question]
3. [question]
4. [question]
5. [question]`
            },
            {
                role: "user",
                content: userPrompt
            }
        ];

        const aiResponse = await askAi(messages)
        if (!aiResponse || !aiResponse.trim()) {
            return res.status(500).json({
                message: "AI returned empty response"
            })
        }
        const questionsArray = aiResponse
            .split("\n")
            .map(q => q.replace(/^\d+\.\s*/, "").trim())
            .filter(q => q.length > 0)
            .slice(0, 5);

        if (questionsArray.length === 0) {
            return res.status(500).json({
                message: "AI failed to generate questions"
            })
        }

        user.credits -= 50;
        await user.save();

        const newInterview = await Interview.create({
            userId: user.id,
            role,
            experience,
            mode,
            resumeText: safeResume,
            questions: questionsArray.map((q, index) => ({
                question: q,
                difficulty: ["easy", "easy", "medium", "hard", "hard"][index],
                timeLimit: [60, 60, 90, 120, 120][index],
            }))
        })

        await createInterviewSession(newInterview);
        await setCache(cacheKeys.interviewQuestions(newInterview._id), newInterview.questions, CACHE_TTL.INTERVIEW_QUESTIONS);
        await invalidateInterviewCaches(String(user.id), null);

        res.json({
            interviewId: newInterview._id,
            creditsLeft: user.credits,
            userName: user.username,
            questions: newInterview.questions
        })



    } catch (error) {
        return res.status(500).json({
            message: error.message
        })

    }
}

export const submitAnswer = async (req, res) => {
    try {
        const { interviewId, questionIndex, answer, timeTaken } = req.body;
        const interview = await Interview.findById(interviewId)
        if (!interview || String(interview.userId) !== String(req.userId)) {
            return res.status(404).json({ message: "Interview not found" });
        }
        const question = interview.questions[questionIndex]
        if (!question) {
            return res.status(400).json({ message: "Invalid question index" });
        }

        if (!answer) {
            question.score = 0;
            question.feedback = "You did not submit an answer";
            question.answer = "";
            await interview.save();
            await advanceInterviewSession(String(req.userId), String(interviewId), questionIndex);
            await invalidateInterviewCaches(String(req.userId), String(interviewId));

            return res.json({
                feedback: question.feedback
            })
        }

        if (timeTaken > question.timeLimit) {
            question.score = 0;
            question.feedback = "Time limit Exceeded";
            question.answer = answer;
            await interview.save();
            await advanceInterviewSession(String(req.userId), String(interviewId), questionIndex);
            await invalidateInterviewCaches(String(req.userId), String(interviewId));

            return res.json({
                feedback: question.feedback
            })
        }

        const parsed = await evaluateAnswerWithAi(question.question, answer);

        question.answer = answer;
        question.confidence = parsed.confidence;
        question.communication = parsed.communication;
        question.correctness = parsed.correctness;
        question.score = parsed.finalScore;
        question.feedback = parsed.feedback;

        await interview.save();
        await advanceInterviewSession(String(req.userId), String(interviewId), questionIndex);
        await invalidateInterviewCaches(String(req.userId), String(interviewId));

        return res.status(200).json({ feedback: parsed.feedback })




    } catch (error) {
        return res.status(500).json({
            message: `failed to submit answer ${error}`
        })

    }
}

export const finishInterview = async (req, res) => {
    try {
        const { interviewId } = req.body;
        const interview = await Interview.findById(interviewId)
        if (!interview || String(interview.userId) !== String(req.userId)) return res.status(404).json({
            message: "Failed to find interview"
        })

        const job = await enqueueEvaluationJob(interview._id, req.userId);
        if (job) {
            interview.status = "completed";
            interview.evaluationStatus = "processing";
            interview.evaluationJobId = String(job.id);
            await interview.save();
            await updateInterviewSessionStatus(String(req.userId), String(interview._id), "evaluating");
            await invalidateInterviewCaches(String(req.userId), String(interview._id));

            const currentSummary = buildInterviewSummary(interview);
            return res.status(202).json({
                ...currentSummary,
                interviewId: interview._id,
                evaluationStatus: "processing",
                jobId: String(job.id),
            });
        }

        const { summary } = await evaluateAndFinalizeInterview(interview._id);
        return res.status(200).json({
            ...summary,
            interviewId: interview._id,
            evaluationStatus: "completed",
        });

    } catch (error) {
         return res.status(500).json({
                message:    `failed o finish Interview ${error}`
            })

    }
}

export const getMyInterviews=async(req,res)=>{
    try {
        const { data, cacheHit } = await getOrSetCache(
            cacheKeys.userInterviews(req.userId),
            CACHE_TTL.INTERVIEW_LIST,
            async () =>
                Interview.find({ userId: req.userId })
                    .sort({ createdAt: -1 })
                    .select("role experience mode finalScore status evaluationStatus createdAt")
                    .lean()
        );
        res.setHeader("X-Cache", cacheHit ? "HIT" : "MISS");
        return res.status(200).json(data);
    } catch (error) {
          return res.status(500).json({
                message:    `failed o finish curentuser ${error}`
            })
    }
}

export const getInterviewReport= async(req,res)=>{
    try {
         const { data: interviewMeta } = await getOrSetCache(
            cacheKeys.interviewReport(req.params.id),
            CACHE_TTL.INTERVIEW_REPORT,
            async () => {
                const doc = await Interview.findById(req.params.id).lean();
                if (!doc) return null;
                return {
                    userId: String(doc.userId),
                    evaluationStatus: doc.evaluationStatus,
                    ...buildInterviewSummary(doc),
                };
            }
         );
         if(!interviewMeta){
            return res.status(404).json({
                message:"failed to find interview"
            })
         }
         if (String(interviewMeta.userId) !== String(req.userId)) {
            return res.status(403).json({ message: "Forbidden" });
         }

         return res.json({
            finalScore: interviewMeta.finalScore,
            confidence: interviewMeta.confidence,
            communication: interviewMeta.communication,
            correctness: interviewMeta.correctness,
            evaluationStatus: interviewMeta.evaluationStatus,
            questionWiseScore: interviewMeta.questionWiseScore,
         });
    } catch (error) {
          return res.status(500).json({
                message:    `failed o get interview report ${error}`
            })
    }
}

export const getInterviewConfig = async (req, res) => {
    try {
        const { data, cacheHit } = await getOrSetCache(
            cacheKeys.interviewConfig(),
            CACHE_TTL.INTERVIEW_CONFIG,
            async () => ({
                modes: ["Technical", "HR"],
                creditCostPerInterview: 50,
                questionsPerInterview: 5,
                difficulties: ["easy", "easy", "medium", "hard", "hard"],
                timeLimitsSeconds: [60, 60, 90, 120, 120],
            })
        );
        res.setHeader("X-Cache", cacheHit ? "HIT" : "MISS");
        return res.status(200).json(data);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getDashboardStats = async (req, res) => {
    try {
        const { data, cacheHit } = await getOrSetCache(
            cacheKeys.dashboardStats(req.userId),
            CACHE_TTL.DASHBOARD_STATS,
            async () => {
                const interviews = await Interview.find({ userId: req.userId }).select("mode status finalScore").lean();
                const completed = interviews.filter((i) => i.status === "completed");
                const avgScore = completed.length
                    ? Number((completed.reduce((sum, i) => sum + (i.finalScore || 0), 0) / completed.length).toFixed(1))
                    : 0;
                return {
                    totalInterviews: interviews.length,
                    completedInterviews: completed.length,
                    averageScore: avgScore,
                    byMode: {
                        Technical: interviews.filter((i) => i.mode === "Technical").length,
                        HR: interviews.filter((i) => i.mode === "HR").length,
                    },
                };
            }
        );
        res.setHeader("X-Cache", cacheHit ? "HIT" : "MISS");
        return res.status(200).json(data);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getInterviewSessionState = async (req, res) => {
    try {
        const { interviewId } = req.params;
        const result = await recoverInterviewSession(String(req.userId), String(interviewId));
        if (!result) {
            return res.status(404).json({ message: "Interview session not found" });
        }
        return res.status(200).json(result);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getActiveInterviewSession = async (req, res) => {
    try {
        const session = await getActiveSession(String(req.userId));
        if (!session) {
            return res.status(404).json({ message: "No active interview session" });
        }
        return res.status(200).json({ session });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getEvaluationStatus = async (req, res) => {
    try {
        const interview = await Interview.findById(req.params.id).lean();
        if (!interview || String(interview.userId) !== String(req.userId)) {
            return res.status(404).json({ message: "Interview not found" });
        }
        return res.status(200).json({
            interviewId: interview._id,
            status: interview.status,
            evaluationStatus: interview.evaluationStatus,
            jobId: interview.evaluationJobId,
            error: interview.evaluationError,
            result: interview.evaluationStatus === "completed" ? buildInterviewSummary(interview) : null,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
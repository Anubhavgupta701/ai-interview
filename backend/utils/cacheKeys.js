export const CACHE_TTL = {
  INTERVIEW_CONFIG: 3600,
  INTERVIEW_QUESTIONS: 300,
  INTERVIEW_LIST: 120,
  DASHBOARD_STATS: 120,
  INTERVIEW_REPORT: 600,
  USER_PROFILE: 180,
};

export const cacheKeys = {
  interviewConfig: () => "interview:config",
  interviewQuestions: (interviewId) => `interview:questions:${interviewId}`,
  userInterviews: (userId) => `interview:list:user:${userId}`,
  dashboardStats: (userId) => `interview:stats:user:${userId}`,
  interviewReport: (interviewId) => `interview:report:${interviewId}`,
  userProfile: (userId) => `user:profile:${userId}`,
};

/**
 * Backend API client for EduAgent UHV — Student, Faculty & Admin Academic Portal V2.0.
 * Uses HTTP-only session cookies (credentials: "include") — never stores passwords or tokens in localStorage.
 */
(() => {
  "use strict";

  const API_BASE = (window.PORTAL_API_BASE || "").replace(/\/+$/, "");

  async function request(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), options.timeoutMs || 15000) : null;
    let resp;
    try {
      resp = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: "include",
        signal: controller ? controller.signal : options.signal
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("Request timed out. Please check your connection and try again.");
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    let data = null;
    const text = await resp.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { detail: text };
    }
    if (!resp.ok) {
      const err = new Error((data && data.detail) || `Request failed (${resp.status})`);
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  window.PORTAL_API = {
    API_BASE,
    // Auth
    getAuthConfig: () => request("/api/auth/config"),
    getMe: () => request("/api/auth/me"),
    studentLogin: (registration_number, password) =>
      request("/api/auth/student/login", {
        method: "POST",
        body: JSON.stringify({ registration_number, password })
      }),
    facultyLogin: (faculty_number, password) =>
      request("/api/auth/faculty/login", {
        method: "POST",
        body: JSON.stringify({ faculty_number, password })
      }),
    adminLogin: (admin_id, password) =>
      request("/api/auth/admin/login", {
        method: "POST",
        body: JSON.stringify({ admin_id, password })
      }),
    changePassword: (current_password, new_password) =>
      request("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password, new_password })
      }),
    logout: () => request("/api/auth/logout", { method: "POST" }),

    // Existing Student & Faculty Portals
    getStudentPortal: () => request("/api/student/me"),
    saveStudentLearning: (learning) =>
      request("/api/student/me/learning", {
        method: "PUT",
        body: JSON.stringify({ learning })
      }),
    getFacultyPortal: () => request("/api/faculty/me"),
    saveFacultyPortal: (faculty_data) =>
      request("/api/faculty/me", {
        method: "PUT",
        body: JSON.stringify({ faculty_data })
      }),
    searchStudents: (q = "") => request(`/api/faculty/students?q=${encodeURIComponent(q)}`),
    getStudentRecord: (regNo) => request(`/api/faculty/students/${encodeURIComponent(regNo)}`),
    saveStudentRecord: (regNo, student_data, learning_state = null) =>
      request(`/api/faculty/students/${encodeURIComponent(regNo)}`, {
        method: "PUT",
        body: JSON.stringify({ student_data, learning_state })
      }),

    // Study Materials
    listMaterials: (params = {}) => {
      const sp = new URLSearchParams();
      if (params.module) sp.set("module", params.module);
      if (params.q) sp.set("q", params.q);
      const qs = sp.toString();
      return request(`/api/materials${qs ? `?${qs}` : ""}`);
    },
    uploadMaterial: (formData) => request("/api/materials/upload", { method: "POST", body: formData }),
    updateMaterial: (id, payload) =>
      request(`/api/materials/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
    deleteMaterial: (id) => request(`/api/materials/${id}`, { method: "DELETE" }),
    reindexMaterial: (id) => request(`/api/materials/${id}/reindex`, { method: "POST" }),
    materialDownloadUrl: (id) => `${API_BASE}/api/materials/${id}/download`,

    // Classroom Assignments & Grading
    listAssignments: (category = "all") =>
      request(`/api/assignments?category=${encodeURIComponent(category)}`),
    createAssignment: (payload) =>
      request("/api/assignments", { method: "POST", body: JSON.stringify(payload) }),
    deleteAssignment: (id) => request(`/api/assignments/${id}`, { method: "DELETE" }),
    extendDeadline: (id, payload) =>
      request(`/api/assignments/${id}/extend-deadline`, { method: "POST", body: JSON.stringify(payload) }),
    submitAssignment: (id, formData) =>
      request(`/api/assignments/${id}/submit`, { method: "POST", body: formData }),
    listSubmissions: (assignmentId) =>
      request(`/api/assignments/${assignmentId}/submissions`),
    submissionDownloadUrl: (subId) => `${API_BASE}/api/assignments/submissions/${subId}/download`,
    aiEvaluateSubmission: (subId) =>
      request(`/api/assignments/submissions/${subId}/ai-evaluate`, { method: "POST" }),
    gradeSubmission: (subId, payload) =>
      request(`/api/assignments/submissions/${subId}/grade`, { method: "POST", body: JSON.stringify(payload) }),
    getGradingHistory: (subId) =>
      request(`/api/assignments/submissions/${subId}/grading-history`),

    // AI UHV Teaching Assistant
    getAiStatus: () => request("/api/ai/status"),
    getSuggestedQuestions: () => request("/api/ai/suggested-questions"),
    listConversations: () => request("/api/ai/conversations"),
    createConversation: (title) =>
      request("/api/ai/conversations", { method: "POST", body: JSON.stringify({ title }) }),
    deleteConversation: (id) => request(`/api/ai/conversations/${id}`, { method: "DELETE" }),
    getMessages: (convId) => request(`/api/ai/conversations/${convId}/messages`),
    sendAiChat: (conversation_id, message) =>
      request("/api/ai/chat", { method: "POST", body: JSON.stringify({ conversation_id, message }) }),

    // Quizzes & Question Bank
    listQuizzes: (module = "") =>
      request(`/api/quizzes${module ? `?module=${encodeURIComponent(module)}` : ""}`),
    createQuiz: (payload) =>
      request("/api/quizzes", { method: "POST", body: JSON.stringify(payload) }),
    deleteQuiz: (id) => request(`/api/quizzes/${id}`, { method: "DELETE" }),
    listQuestionBank: (quizId = null) =>
      request(`/api/quizzes/questions/bank${quizId ? `?quiz_id=${quizId}` : ""}`),
    createQuestion: (payload) =>
      request("/api/quizzes/questions", { method: "POST", body: JSON.stringify(payload) }),
    approveQuestion: (qid, approved = true) =>
      request(`/api/quizzes/questions/${qid}/approve?approved=${approved}`, { method: "POST" }),
    deleteQuestion: (qid) => request(`/api/quizzes/questions/${qid}`, { method: "DELETE" }),
    aiGenerateQuestions: (payload) =>
      request("/api/quizzes/questions/ai-generate", { method: "POST", body: JSON.stringify(payload) }),
    takeQuiz: (quizId) => request(`/api/quizzes/${quizId}/take`),
    submitQuizAttempt: (quizId, answers) =>
      request(`/api/quizzes/${quizId}/attempt`, { method: "POST", body: JSON.stringify({ answers }) }),
    myQuizAttempts: () => request("/api/quizzes/my-attempts"),
    getQuizResults: (quizId) => request(`/api/quizzes/${quizId}/results`),

    // Reflections & Concerns
    getReflectionCategories: () => request("/api/reflections/categories"),
    categorizeReflection: (text) =>
      request("/api/reflections/categorize", { method: "POST", body: JSON.stringify({ text }) }),
    listMyReflections: (entryType = "") =>
      request(`/api/reflections/my${entryType ? `?entry_type=${encodeURIComponent(entryType)}` : ""}`),
    createReflection: (payload) =>
      request("/api/reflections", { method: "POST", body: JSON.stringify(payload) }),
    deleteReflection: (id) => request(`/api/reflections/${id}`, { method: "DELETE" }),
    getReflectionAnalytics: () => request("/api/reflections/faculty-analytics"),

    // Announcements, Notifications, Performance & Gradebook
    listAnnouncements: () => request("/api/announcements"),
    createAnnouncement: (payload) =>
      request("/api/announcements", { method: "POST", body: JSON.stringify(payload) }),
    deleteAnnouncement: (id) => request(`/api/announcements/${id}`, { method: "DELETE" }),
    listNotifications: () => request("/api/notifications"),
    markNotificationRead: (id) => request(`/api/notifications/${id}/read`, { method: "POST" }),
    markAllNotificationsRead: () => request("/api/notifications/read-all", { method: "POST" }),
    getStudentPerformance: () => request("/api/performance/student"),
    getFacultyGradebook: () => request("/api/performance/gradebook"),
    gradebookExportUrl: () => `${API_BASE}/api/performance/gradebook/export`,

    // Admin
    adminListAccounts: () => request("/api/admin/accounts"),
    adminCreateAccount: (payload) =>
      request("/api/admin/accounts", { method: "POST", body: JSON.stringify(payload) }),
    adminToggleStatus: (identifier, is_active) =>
      request(`/api/admin/accounts/${encodeURIComponent(identifier)}/status`, {
        method: "POST",
        body: JSON.stringify({ is_active })
      }),
    adminResetPassword: (identifier, new_password) =>
      request(`/api/admin/accounts/${encodeURIComponent(identifier)}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ new_password })
      }),
    adminListCourses: () => request("/api/admin/courses"),
    adminCreateCourse: (payload) =>
      request("/api/admin/courses", { method: "POST", body: JSON.stringify(payload) }),
    adminUpdateCourse: (id, payload) =>
      request(`/api/admin/courses/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
    adminListClasses: () => request("/api/admin/classes"),
    adminCreateClass: (payload) =>
      request("/api/admin/classes", { method: "POST", body: JSON.stringify(payload) }),
    adminAllocateFaculty: (payload) =>
      request("/api/admin/allocations/faculty", { method: "POST", body: JSON.stringify(payload) }),
    adminEnrollStudent: (payload) =>
      request("/api/admin/allocations/student", { method: "POST", body: JSON.stringify(payload) }),
    adminListSettings: () => request("/api/admin/settings"),
    adminUpdateSetting: (key, value) =>
      request("/api/admin/settings", { method: "PUT", body: JSON.stringify({ key, value }) }),
    adminGetReports: () => request("/api/admin/reports"),
    adminGetAuditLogs: () => request("/api/admin/audit-logs"),

    // EduNexus 3.0: Attendance, Messages, Calendar, Search, Analytics & Concern Responses
    markAttendance: (payload) =>
      request("/api/attendance/mark", { method: "POST", body: JSON.stringify(payload) }),
    getMyAttendance: () => request("/api/attendance/my"),
    getClassAttendance: () => request("/api/attendance/class"),
    respondToReflection: (id, payload) =>
      request(`/api/reflections/${id}/respond`, { method: "POST", body: JSON.stringify(payload) }),
    listMessages: () => request("/api/messages"),
    sendMessage: (payload) =>
      request("/api/messages", { method: "POST", body: JSON.stringify(payload) }),
    resolveMessage: (id) => request(`/api/messages/${id}/resolve`, { method: "POST" }),
    listEvents: () => request("/api/events"),
    createEvent: (payload) =>
      request("/api/events", { method: "POST", body: JSON.stringify(payload) }),
    deleteEvent: (id) => request(`/api/events/${id}`, { method: "DELETE" }),
    globalSearch: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),
    getAnalyticsOverview: () => request("/api/analytics/overview")
  };
})();

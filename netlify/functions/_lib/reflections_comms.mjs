import { notifyUsers, query } from "./db.mjs";
import { getCurrentUser, requireRole } from "./auth.mjs";
import { json } from "./multipart.mjs";
import { callGemini, parseJsonSafely } from "./ai.mjs";

const CONCERN_CATEGORIES = [
  "Physical Facility",
  "Academic",
  "Faculty & Teaching",
  "Wellbeing & Safety",
  "Fees & Administration",
];

const PHYSICAL_FACILITY_SUBCATEGORIES = [
  "Classrooms",
  "Library",
  "Labs",
  "Washrooms",
  "Drinking Water",
  "Canteen",
  "Sports Ground",
];

export async function handleReflectionsAndComms(req, method, path, url) {
  if (method === "GET" && path === "/reflections/categories") {
    return json({
      concern_categories: CONCERN_CATEGORIES,
      physical_facility_subcategories: PHYSICAL_FACILITY_SUBCATEGORIES,
    });
  }
  if (method === "POST" && path === "/reflections/categorize") {
    await requireRole(req, "student", "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const text = String(body.text || "").trim();
    if (!text) return json({ detail: "Text is required for AI categorisation." }, 422);
    const raw = await callGemini(
      `Classify the student concern into JSON: {"category": one of ${JSON.stringify(CONCERN_CATEGORIES)}, "subcategory": one of ${JSON.stringify(PHYSICAL_FACILITY_SUBCATEGORIES)} or "", "summary": "1-sentence summary preserving original meaning"}.`,
      text,
      true
    );
    const parsed = parseJsonSafely(raw);
    if (!parsed) return json({ detail: "AI returned unexpected format." }, 502);
    return json({ ok: true, suggestion: parsed });
  }
  if (method === "GET" && path === "/reflections/my") {
    const user = await requireRole(req, "student");
    const entries = await query("SELECT * FROM reflection_entries WHERE student_user_id = $1 ORDER BY updated_at DESC", [user.id]);
    return json({ entries });
  }
  if (method === "POST" && path === "/reflections") {
    const user = await requireRole(req, "student");
    const body = await req.json().catch(() => ({}));
    const initHist = JSON.stringify([{ status: "Submitted", by: user.full_name, at: new Date().toISOString() }]);
    const ins = await query(
      `INSERT INTO reflection_entries (student_user_id, entry_type, category, subcategory, title, content, self_assessment, is_private, status, status_history_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Submitted', $9) RETURNING id`,
      [
        user.id,
        String(body.entry_type || "reflection"),
        String(body.category || "Academic"),
        String(body.subcategory || ""),
        String(body.title || "").trim(),
        String(body.content || "").trim(),
        String(body.self_assessment || ""),
        body.is_private !== false,
        initHist,
      ]
    );
    return json({ ok: true, id: ins[0].id });
  }
  if (method === "DELETE" && path.startsWith("/reflections/")) {
    const user = await requireRole(req, "student");
    const eid = Number(path.slice("/reflections/".length));
    await query("DELETE FROM reflection_entries WHERE id = $1 AND student_user_id = $2", [eid, user.id]);
    return json({ ok: true });
  }
  if (method === "GET" && path === "/reflections/faculty-analytics") {
    await requireRole(req, "faculty", "admin");
    const all = await query("SELECT entry_type, category, is_private FROM reflection_entries");
    const shared = await query(
      `SELECT r.*, u.identifier AS student_identifier, u.full_name AS student_name
       FROM reflection_entries r JOIN users u ON r.student_user_id = u.id
       WHERE r.is_private = FALSE ORDER BY r.updated_at DESC`
    );
    return json({
      total_entries: all.length,
      private_count: all.filter((e) => e.is_private).length,
      shared_count: shared.length,
      shared_entries: shared,
    });
  }

  // Announcements & Notifications
  if (method === "GET" && path === "/announcements") {
    await getCurrentUser(req);
    const announcements = await query("SELECT * FROM announcements ORDER BY created_at DESC");
    return json({ announcements });
  }
  if (method === "POST" && path === "/announcements") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const ins = await query(
      "INSERT INTO announcements (course_id, author_id, author_name, title, body) VALUES ($1, $2, $3, $4, $5) RETURNING id, title, body",
      [Number(body.course_id || 1), user.id, user.full_name, String(body.title || "").trim(), String(body.body || "").trim()]
    );
    const stuRows = await query("SELECT id FROM users WHERE role = 'student' AND is_active = TRUE");
    await notifyUsers(stuRows.map((s) => s.id), "announcement", `Announcement: ${ins[0].title}`, ins[0].body.slice(0, 160));
    return json({ ok: true, id: ins[0].id });
  }
  if (method === "DELETE" && path.startsWith("/announcements/")) {
    await requireRole(req, "faculty", "admin");
    const aid = Number(path.slice("/announcements/".length));
    await query("DELETE FROM announcements WHERE id = $1", [aid]);
    return json({ ok: true });
  }
  if (method === "GET" && path === "/notifications") {
    const user = await getCurrentUser(req);
    const notifications = await query("SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 80", [user.id]);
    return json({ unread_count: notifications.filter((n) => !n.is_read).length, notifications });
  }
  if (method === "POST" && path === "/notifications/read-all") {
    const user = await getCurrentUser(req);
    await query("UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE", [user.id]);
    return json({ ok: true });
  }
  if (method === "POST" && path.startsWith("/notifications/") && path.endsWith("/read")) {
    const user = await getCurrentUser(req);
    const nid = Number(path.slice("/notifications/".length, -"/read".length));
    await query("UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2", [nid, user.id]);
    return json({ ok: true });
  }

  // Performance & Gradebook
  if (method === "GET" && path === "/performance/student") {
    const user = await requireRole(req, "student");
    const subs = await query(
      `SELECT s.*, a.title, a.module, a.max_marks FROM submissions s JOIN assignments a ON s.assignment_id = a.id
       WHERE s.student_user_id = $1`,
      [user.id]
    );
    const assignmentMarks = subs
      .filter((s) => s.is_published && s.final_score !== null)
      .map((s) => ({ assignment_id: s.assignment_id, title: s.title, module: s.module, score: s.final_score, max_marks: s.max_marks, feedback: s.final_feedback, published_at: s.published_at }));
    const pendingEvaluations = subs.filter((s) => !s.is_published).length;

    const attempts = await query(
      `SELECT qa.id AS attempt_id, qa.quiz_id, q.title, q.module, qa.score, qa.max_score, qa.submitted_at
       FROM quiz_attempts qa JOIN quizzes q ON qa.quiz_id = q.id WHERE qa.student_user_id = $1 ORDER BY qa.submitted_at DESC`,
      [user.id]
    );
    const totalEarned = assignmentMarks.reduce((acc, m) => acc + Number(m.score), 0) + attempts.reduce((acc, q) => acc + Number(q.score), 0);
    const totalPossible = assignmentMarks.reduce((acc, m) => acc + Number(m.max_marks), 0) + attempts.reduce((acc, q) => acc + Number(q.max_score), 0);
    const enrolledCourses = await query(
      `SELECT c.id AS course_id, c.code, c.title, cs.id AS class_id, cs.name AS class_name, cs.department
       FROM class_enrollments ce
       JOIN class_sections cs ON ce.class_id = cs.id
       JOIN courses c ON cs.course_id = c.id
       WHERE ce.student_user_id = $1`,
      [user.id]
    );
    const assignedFaculty = await query(
      `SELECT DISTINCT u.identifier, u.full_name, cs.name AS class_name
       FROM class_enrollments ce
       JOIN class_sections cs ON ce.class_id = cs.id
       JOIN class_faculty_allocations cfa ON cfa.class_id = cs.id
       JOIN users u ON cfa.faculty_user_id = u.id
       WHERE ce.student_user_id = $1`,
      [user.id]
    );
    return json({
      courses: enrolledCourses.length
        ? enrolledCourses
        : [{ course_id: 1, code: "UHV-101", title: "Universal Human Values (UHV-I)", class_name: "CSE-CORE A", department: "CSE-CORE" }],
      assigned_faculty: assignedFaculty,
      assignment_marks: assignmentMarks,
      quiz_marks: attempts,
      pending_evaluations: pendingEvaluations,
      total_earned: Math.round(totalEarned * 100) / 100,
      total_possible: Math.round(totalPossible * 100) / 100,
      percentage: totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 1000) / 10 : 0,
    });
  }

  if (method === "GET" && (path === "/performance/gradebook" || path === "/performance/gradebook/export")) {
    await requireRole(req, "faculty", "admin");
    const students = await query("SELECT id, identifier, full_name FROM users WHERE role = 'student' ORDER BY identifier ASC");
    const rows = [];
    for (const st of students) {
      const subs = await query(
        "SELECT s.final_score, a.max_marks FROM submissions s JOIN assignments a ON s.assignment_id = a.id WHERE s.student_user_id = $1 AND s.is_published = TRUE",
        [st.id]
      );
      const atts = await query("SELECT score, max_score FROM quiz_attempts WHERE student_user_id = $1", [st.id]);
      const aE = subs.reduce((a, r) => a + Number(r.final_score || 0), 0);
      const aM = subs.reduce((a, r) => a + Number(r.max_marks || 0), 0);
      const qE = atts.reduce((a, r) => a + Number(r.score || 0), 0);
      const qM = atts.reduce((a, r) => a + Number(r.max_score || 0), 0);
      const tE = Math.round((aE + qE) * 100) / 100;
      const tM = Math.round((aM + qM) * 100) / 100;
      rows.push({
        registration_number: st.identifier,
        full_name: st.full_name,
        published_assignments: subs.length,
        assignment_score: aE,
        assignment_max: aM,
        quiz_attempts: atts.length,
        quiz_score: qE,
        quiz_max: qM,
        total_score: tE,
        total_max: tM,
        percentage: tM > 0 ? Math.round((tE / tM) * 1000) / 10 : 0,
      });
    }
    if (path === "/performance/gradebook/export") {
      const header = "Registration Number,Full Name,Assignments,Assignment Score,Assignment Max,Quiz Attempts,Quiz Score,Quiz Max,Total Score,Total Max,Percentage\n";
      const csv = header + rows.map((r) => [r.registration_number, `"${r.full_name}"`, r.published_assignments, r.assignment_score, r.assignment_max, r.quiz_attempts, r.quiz_score, r.quiz_max, r.total_score, r.total_max, r.percentage].join(",")).join("\n");
      return new Response(csv, {
        status: 200,
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="uhv_gradebook.csv"' },
      });
    }
    return json({ gradebook: rows });
  }

  return null;
}

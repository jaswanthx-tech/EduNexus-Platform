import { query } from "./db.mjs";
import { logAudit, requireRole } from "./auth.mjs";
import { json } from "./multipart.mjs";

export async function handleAdminExtra(req, method, path) {
  if (method === "GET" && path === "/admin/courses") {
    await requireRole(req, "admin");
    const courses = await query("SELECT * FROM courses ORDER BY code ASC");
    return json({ courses });
  }
  if (method === "POST" && path === "/admin/courses") {
    const admin = await requireRole(req, "admin");
    const body = await req.json().catch(() => ({}));
    const code = String(body.code || "").trim().toUpperCase();
    const ins = await query(
      "INSERT INTO courses (code, title, description, department, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id, code",
      [code, String(body.title || "").trim(), String(body.description || ""), String(body.department || "CSE-CORE")]
    );
    await logAudit(admin, "admin_create_course", code, body.title || "");
    return json({ ok: true, id: ins[0].id, code: ins[0].code });
  }
  if (method === "GET" && path === "/admin/classes") {
    await requireRole(req, "admin");
    const classes = await query(
      `SELECT cs.*, c.code AS course_code, c.title AS course_title FROM class_sections cs LEFT JOIN courses c ON cs.course_id = c.id`
    );
    return json({ classes: classes.map((c) => ({ ...c, faculty: [], students: [] })) });
  }
  if (method === "POST" && path === "/admin/classes") {
    const admin = await requireRole(req, "admin");
    const body = await req.json().catch(() => ({}));
    const ins = await query(
      "INSERT INTO class_sections (course_id, name, semester, department) VALUES ($1, $2, $3, $4) RETURNING id",
      [Number(body.course_id || 1), String(body.name || "").trim(), String(body.semester || "2026-27"), String(body.department || "CSE-CORE")]
    );
    await logAudit(admin, "admin_create_class", body.name || "", "");
    return json({ ok: true, id: ins[0].id });
  }
  if (method === "GET" && path === "/admin/settings") {
    await requireRole(req, "admin");
    const settings = await query("SELECT key, value, updated_at FROM system_settings ORDER BY key ASC");
    return json({ settings });
  }
  if (method === "GET" && path === "/admin/reports") {
    await requireRole(req, "admin");
    const users = await query("SELECT role, is_active FROM users");
    const cMats = await query("SELECT COUNT(*)::int AS cnt FROM study_materials");
    const cAss = await query("SELECT COUNT(*)::int AS cnt FROM assignments");
    const cSub = await query("SELECT COUNT(*)::int AS cnt FROM submissions");
    const cQz = await query("SELECT COUNT(*)::int AS cnt FROM quizzes");
    const cQa = await query("SELECT COUNT(*)::int AS cnt FROM quiz_attempts");
    const refs = await query("SELECT is_private FROM reflection_entries");
    return json({
      users: {
        total: users.length,
        students: users.filter((u) => u.role === "student").length,
        faculty: users.filter((u) => u.role === "faculty").length,
        admins: users.filter((u) => u.role === "admin").length,
        active: users.filter((u) => u.is_active).length,
      },
      academics: {
        materials: Number(cMats[0]?.cnt || 0),
        assignments: Number(cAss[0]?.cnt || 0),
        submissions: Number(cSub[0]?.cnt || 0),
        quizzes: Number(cQz[0]?.cnt || 0),
        quiz_attempts: Number(cQa[0]?.cnt || 0),
        reflections_total: refs.length,
        reflections_private: refs.filter((r) => r.is_private).length,
      },
    });
  }
  return null;
}

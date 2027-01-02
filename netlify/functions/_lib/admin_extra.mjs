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
  if (method === "PUT" && path.startsWith("/admin/courses/")) {
    const admin = await requireRole(req, "admin");
    const cid = Number(path.slice("/admin/courses/".length));
    const body = await req.json().catch(() => ({}));
    await query(
      "UPDATE courses SET title = COALESCE(NULLIF($1, ''), title), description = COALESCE($2, description), department = COALESCE(NULLIF($3, ''), department), is_active = COALESCE($4, is_active) WHERE id = $5",
      [String(body.title || ""), body.description ?? null, String(body.department || ""), typeof body.is_active === "boolean" ? body.is_active : null, cid]
    );
    await logAudit(admin, "admin_update_course", String(cid), `is_active=${body.is_active}`);
    return json({ ok: true });
  }
  if (method === "GET" && path === "/admin/classes") {
    await requireRole(req, "admin");
    const classes = await query(
      `SELECT cs.*, c.code AS course_code, c.title AS course_title FROM class_sections cs LEFT JOIN courses c ON cs.course_id = c.id`
    );
    for (const sec of classes) {
      sec.faculty = await query(
        `SELECT u.identifier, u.full_name FROM class_faculty_allocations cfa JOIN users u ON cfa.faculty_user_id = u.id WHERE cfa.class_id = $1`,
        [sec.id]
      );
      sec.students = await query(
        `SELECT u.identifier, u.full_name FROM class_enrollments ce JOIN users u ON ce.student_user_id = u.id WHERE ce.class_id = $1`,
        [sec.id]
      );
    }
    return json({ classes });
  }
  if (method === "POST" && path === "/admin/allocations/faculty") {
    const admin = await requireRole(req, "admin");
    const body = await req.json().catch(() => ({}));
    const ident = String(body.identifier || "").trim().toUpperCase();
    const fac = (await query("SELECT id FROM users WHERE identifier = $1 AND role = 'faculty'", [ident]))[0];
    if (!fac) return json({ detail: "Faculty account not found." }, 404);
    const exists = await query("SELECT id FROM class_faculty_allocations WHERE class_id = $1 AND faculty_user_id = $2", [Number(body.class_id), fac.id]);
    if (!exists[0]) {
      await query("INSERT INTO class_faculty_allocations (class_id, faculty_user_id) VALUES ($1, $2)", [Number(body.class_id), fac.id]);
      await logAudit(admin, "admin_allocate_faculty", ident, `class_id=${body.class_id}`);
    }
    return json({ ok: true });
  }
  if (method === "POST" && path === "/admin/allocations/student") {
    const admin = await requireRole(req, "admin");
    const body = await req.json().catch(() => ({}));
    const ident = String(body.identifier || "").trim().toUpperCase();
    const stu = (await query("SELECT id FROM users WHERE identifier = $1 AND role = 'student'", [ident]))[0];
    if (!stu) return json({ detail: "Student account not found." }, 404);
    const exists = await query("SELECT id FROM class_enrollments WHERE class_id = $1 AND student_user_id = $2", [Number(body.class_id), stu.id]);
    if (!exists[0]) {
      await query("INSERT INTO class_enrollments (class_id, student_user_id) VALUES ($1, $2)", [Number(body.class_id), stu.id]);
      await logAudit(admin, "admin_enroll_student", ident, `class_id=${body.class_id}`);
    }
    return json({ ok: true });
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

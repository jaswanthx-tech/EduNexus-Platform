import { notifyUsers, query } from "./db.mjs";
import { getCurrentUser, logAudit, requireRole } from "./auth.mjs";
import { json } from "./multipart.mjs";

export async function handleEduNexus3(req, method, path, url) {
  // 1. ATTENDANCE MANAGEMENT
  if (method === "POST" && path === "/attendance/mark") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const courseId = Number(body.course_id || 1);
    const dateStr = String(body.attendance_date || "").slice(0, 10);
    const records = Array.isArray(body.records) ? body.records : [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || records.length === 0) {
      return json({ detail: "Valid attendance_date (YYYY-MM-DD) and records array are required." }, 422);
    }

    let saved = 0;
    const absentIds = [];
    for (const rec of records) {
      const ident = String(rec.student_identifier || "").trim().toUpperCase();
      const status = String(rec.status || "present").toLowerCase();
      if (!["present", "absent", "late"].includes(status)) continue;
      const stu = (await query("SELECT id FROM users WHERE identifier = $1 AND role = 'student'", [ident]))[0];
      if (!stu) continue;
      await query(
        `INSERT INTO attendance_records (course_id, student_user_id, faculty_user_id, attendance_date, status, remarks)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (course_id, student_user_id, attendance_date)
         DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks, faculty_user_id = EXCLUDED.faculty_user_id`,
        [courseId, stu.id, user.id, dateStr, status, String(rec.remarks || "").slice(0, 300)]
      );
      saved++;
      if (status === "absent") absentIds.push(stu.id);
    }
    if (absentIds.length > 0) {
      await notifyUsers(absentIds, "attendance", `Attendance Alert (${dateStr})`, "You were marked absent. Please review your attendance summary.");
    }
    await logAudit(user, "attendance_mark", dateStr, `Marked ${saved} student(s)`);
    return json({ ok: true, saved });
  }

  if (method === "GET" && path === "/attendance/my") {
    const user = await requireRole(req, "student");
    const rows = await query(
      `SELECT id, course_id, attendance_date, status, remarks, created_at
       FROM attendance_records WHERE student_user_id = $1 ORDER BY attendance_date DESC LIMIT 120`,
      [user.id]
    );
    const total = rows.length;
    const present = rows.filter((r) => r.status === "present" || r.status === "late").length;
    const pct = total > 0 ? Math.round((present / total) * 1000) / 10 : 100;
    return json({
      summary: { total_classes: total, attended: present, absent: total - present, percentage: pct },
      records: rows,
    });
  }

  if (method === "GET" && path === "/attendance/class") {
    await requireRole(req, "faculty", "admin");
    const students = await query("SELECT id, identifier, full_name FROM users WHERE role = 'student' AND is_active = TRUE ORDER BY identifier ASC");
    const rows = await query(
      `SELECT ar.*, u.identifier AS student_identifier, u.full_name AS student_name
       FROM attendance_records ar JOIN users u ON ar.student_user_id = u.id
       ORDER BY ar.attendance_date DESC, u.identifier ASC LIMIT 200`
    );
    const summary = students.map((st) => {
      const mine = rows.filter((r) => r.student_user_id === st.id);
      const att = mine.filter((r) => r.status === "present" || r.status === "late").length;
      return {
        registration_number: st.identifier,
        full_name: st.full_name,
        total_classes: mine.length,
        attended: att,
        percentage: mine.length > 0 ? Math.round((att / mine.length) * 1000) / 10 : 100,
      };
    });
    return json({ summary, records: rows });
  }

  // 2. CONCERN TRACKING & FACULTY RESPONSE
  if (method === "POST" && path.startsWith("/reflections/") && path.endsWith("/respond")) {
    const user = await requireRole(req, "faculty", "admin");
    const rid = Number(path.slice("/reflections/".length, -"/respond".length));
    const body = await req.json().catch(() => ({}));
    const allowedStatuses = ["Submitted", "Under Review", "Assigned", "In Progress", "Resolved", "Closed", "open", "in_review", "resolved"];
    const status = String(body.status || "Under Review");
    if (!allowedStatuses.includes(status)) {
      return json({ detail: "Invalid status." }, 422);
    }
    const existing = (await query("SELECT id, student_user_id, is_private, title, status_history_json FROM reflection_entries WHERE id = $1", [rid]))[0];
    if (!existing || existing.is_private) {
      return json({ detail: "Shared reflection/concern not found." }, 404);
    }
    const hist = JSON.parse(existing.status_history_json || "[]");
    hist.push({ status, by: user.full_name, assigned_to: String(body.assigned_to || ""), at: new Date().toISOString() });
    await query(
      "UPDATE reflection_entries SET status = $1, assigned_to = $2, faculty_response = $3, status_history_json = $4, updated_at = NOW() WHERE id = $5",
      [status, String(body.assigned_to || "").trim(), String(body.faculty_response || "").trim(), JSON.stringify(hist), rid]
    );
    await notifyUsers([existing.student_user_id], "concern", `Concern Update: ${existing.title}`, `Status: ${status}`);
    await logAudit(user, "concern_respond", String(rid), `status=${status}`);
    return json({ ok: true, status });
  }

  // 3. FACULTY-STUDENT COMMUNICATION (Q&A)
  if (method === "GET" && path === "/messages") {
    const user = await getCurrentUser(req);
    let rows;
    if (user.role === "student") {
      rows = await query(
        `SELECT fm.*, u.identifier AS student_identifier, u.full_name AS student_name
         FROM faculty_messages fm JOIN users u ON fm.student_user_id = u.id
         WHERE fm.student_user_id = $1 ORDER BY fm.created_at DESC LIMIT 100`,
        [user.id]
      );
    } else {
      rows = await query(
        `SELECT fm.*, u.identifier AS student_identifier, u.full_name AS student_name
         FROM faculty_messages fm JOIN users u ON fm.student_user_id = u.id
         ORDER BY fm.created_at DESC LIMIT 100`
      );
    }
    return json({ messages: rows });
  }

  if (method === "POST" && path === "/messages") {
    const user = await getCurrentUser(req);
    const body = await req.json().catch(() => ({}));
    const subject = String(body.subject || "Academic Query").trim().slice(0, 200);
    const message = String(body.message || "").trim().slice(0, 4000);
    if (!message) return json({ detail: "Message is required." }, 422);

    let studentUserId = user.id;
    let facultyUserId = null;
    if (user.role === "student") {
      const fac = (await query("SELECT id FROM users WHERE role = 'faculty' AND is_active = TRUE ORDER BY id ASC LIMIT 1"))[0];
      facultyUserId = fac?.id || null;
      if (facultyUserId) {
        await notifyUsers([facultyUserId], "message", `Student Query: ${subject}`, `${user.full_name}: ${message.slice(0, 120)}`);
      }
    } else {
      const ident = String(body.student_identifier || "").trim().toUpperCase();
      const stu = (await query("SELECT id FROM users WHERE identifier = $1 AND role = 'student'", [ident]))[0];
      if (!stu) return json({ detail: "Target student_identifier not found." }, 404);
      studentUserId = stu.id;
      facultyUserId = user.id;
      await notifyUsers([studentUserId], "message", `Faculty Reply: ${subject}`, `${user.full_name}: ${message.slice(0, 120)}`);
    }

    const ins = await query(
      `INSERT INTO faculty_messages (student_user_id, faculty_user_id, sender_role, sender_name, subject, message)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
      [studentUserId, facultyUserId, user.role, user.full_name, subject, message]
    );
    return json({ ok: true, id: ins[0].id, created_at: ins[0].created_at });
  }

  if (method === "POST" && path.startsWith("/messages/") && path.endsWith("/resolve")) {
    await requireRole(req, "faculty", "admin");
    const mid = Number(path.slice("/messages/".length, -"/resolve".length));
    await query("UPDATE faculty_messages SET is_resolved = TRUE WHERE id = $1", [mid]);
    return json({ ok: true });
  }

  // 4. ACADEMIC CALENDAR & EVENTS
  if (method === "GET" && path === "/events") {
    await getCurrentUser(req);
    const events = await query("SELECT * FROM academic_events ORDER BY event_date ASC LIMIT 100");
    return json({ events });
  }

  if (method === "POST" && path === "/events") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const title = String(body.title || "").trim();
    const dateStr = String(body.event_date || "").slice(0, 10);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return json({ detail: "Title and valid event_date (YYYY-MM-DD) are required." }, 422);
    }
    const ins = await query(
      `INSERT INTO academic_events (course_id, created_by_id, created_by_name, title, event_type, event_date, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [Number(body.course_id || 1), user.id, user.full_name, title, String(body.event_type || "academic"), dateStr, String(body.description || "")]
    );
    const stuIds = (await query("SELECT id FROM users WHERE role = 'student' AND is_active = TRUE")).map((r) => r.id);
    await notifyUsers(stuIds, "event", `Upcoming Event (${dateStr}): ${title}`, String(body.description || "").slice(0, 120));
    return json({ ok: true, id: ins[0].id });
  }

  if (method === "DELETE" && path.startsWith("/events/")) {
    await requireRole(req, "faculty", "admin");
    const eid = Number(path.slice("/events/".length));
    await query("DELETE FROM academic_events WHERE id = $1", [eid]);
    return json({ ok: true });
  }

  // 5. GLOBAL ROLE-AWARE SEARCH
  if (method === "GET" && path === "/search") {
    const user = await getCurrentUser(req);
    const q = (url.searchParams.get("q") || "").trim();
    if (q.length < 2) return json({ results: [] });
    const like = `%${q.toLowerCase()}%`;
    const results = [];

    const mats = await query(
      `SELECT id, title, module, topic, is_published FROM study_materials
       WHERE (LOWER(title) LIKE $1 OR LOWER(module) LIKE $1 OR LOWER(topic) LIKE $1) LIMIT 10`,
      [like]
    );
    for (const m of mats) {
      if (user.role === "student" && !m.is_published) continue;
      results.push({ type: "Material", id: m.id, title: m.title, subtitle: `${m.module} ${m.topic || ""}`.trim() });
    }

    const assigns = await query(
      `SELECT id, title, module, status FROM assignments WHERE LOWER(title) LIKE $1 OR LOWER(module) LIKE $1 LIMIT 10`,
      [like]
    );
    for (const a of assigns) {
      if (user.role === "student" && a.status !== "published") continue;
      results.push({ type: "Assignment", id: a.id, title: a.title, subtitle: a.module });
    }

    const anns = await query("SELECT id, title, author_name FROM announcements WHERE LOWER(title) LIKE $1 OR LOWER(body) LIKE $1 LIMIT 8", [like]);
    for (const an of anns) {
      results.push({ type: "Announcement", id: an.id, title: an.title, subtitle: an.author_name });
    }

    if (user.role === "faculty" || user.role === "admin") {
      const stus = await query(
        "SELECT identifier, full_name FROM users WHERE role = 'student' AND (LOWER(identifier) LIKE $1 OR LOWER(full_name) LIKE $1) LIMIT 10",
        [like]
      );
      for (const s of stus) {
        results.push({ type: "Student", id: s.identifier, title: `${s.full_name} (${s.identifier})`, subtitle: "Student Record" });
      }
    }

    if (user.role === "admin") {
      const facs = await query(
        "SELECT identifier, full_name FROM users WHERE role = 'faculty' AND (LOWER(identifier) LIKE $1 OR LOWER(full_name) LIKE $1) LIMIT 10",
        [like]
      );
      for (const f of facs) {
        results.push({ type: "Faculty", id: f.identifier, title: `${f.full_name} (${f.identifier})`, subtitle: "Faculty Account" });
      }
    }

    return json({ results });
  }

  // 6. ROLE-AWARE ACADEMIC ANALYTICS
  if (method === "GET" && path === "/analytics/overview") {
    const user = await getCurrentUser(req);
    if (user.role === "student") {
      const att = await query("SELECT status FROM attendance_records WHERE student_user_id = $1", [user.id]);
      const attTotal = att.length;
      const attPresent = att.filter((r) => r.status === "present" || r.status === "late").length;
      const totalAssigns = Number((await query("SELECT COUNT(*)::int AS cnt FROM assignments WHERE status = 'published'"))[0]?.cnt || 0);
      const mySubs = await query("SELECT final_score, is_published FROM submissions WHERE student_user_id = $1", [user.id]);
      const myQuizzes = await query("SELECT score, max_score FROM quiz_attempts WHERE student_user_id = $1", [user.id]);
      return json({
        role: "student",
        attendance_pct: attTotal > 0 ? Math.round((attPresent / attTotal) * 1000) / 10 : 100,
        attendance_classes: attTotal,
        assignment_completion_pct: totalAssigns > 0 ? Math.round((mySubs.length / totalAssigns) * 100) : 0,
        submitted_count: mySubs.length,
        published_assignments: totalAssigns,
        quiz_avg_pct: myQuizzes.length
          ? Math.round((myQuizzes.reduce((a, q) => a + (q.max_score > 0 ? q.score / q.max_score : 0), 0) / myQuizzes.length) * 100)
          : 0,
        quiz_attempts: myQuizzes.length,
      });
    }

    const stuCount = Number((await query("SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'student' AND is_active = TRUE"))[0]?.cnt || 0);
    const subCount = Number((await query("SELECT COUNT(*)::int AS cnt FROM submissions"))[0]?.cnt || 0);
    const attAll = await query("SELECT status FROM attendance_records");
    const attPres = attAll.filter((r) => r.status === "present" || r.status === "late").length;
    const qAtts = await query("SELECT score, max_score FROM quiz_attempts");
    const openConcerns = Number((await query("SELECT COUNT(*)::int AS cnt FROM reflection_entries WHERE is_private = FALSE AND status != 'resolved'"))[0]?.cnt || 0);

    return json({
      role: user.role,
      active_students: stuCount,
      total_submissions: subCount,
      class_attendance_pct: attAll.length > 0 ? Math.round((attPres / attAll.length) * 1000) / 10 : 100,
      class_quiz_avg_pct: qAtts.length
        ? Math.round((qAtts.reduce((a, q) => a + (q.max_score > 0 ? q.score / q.max_score : 0), 0) / qAtts.length) * 100)
        : 0,
      open_shared_concerns: openConcerns,
    });
  }

  return null;
}

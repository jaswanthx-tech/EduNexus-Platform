import crypto from "node:crypto";
import { ensureLmsColumns, notifyUsers, query } from "./db.mjs";
import { getCurrentUser, logAudit, requireRole } from "./auth.mjs";
import { ALLOWED_SUBMISSION_EXTS, extractTextSegments, getExt, json, parseMultipart } from "./multipart.mjs";
import { callGemini, parseJsonSafely } from "./ai.mjs";

export async function handleAssignments(req, method, path, url) {
  await ensureLmsColumns();

  if (method === "GET" && path === "/assignments") {
    const user = await getCurrentUser(req);
    const catFilter = (url.searchParams.get("category") || "all").toLowerCase();
    let rows = await query("SELECT * FROM assignments ORDER BY deadline_at ASC");
    if (user.role === "student") rows = rows.filter((a) => a.status === "published");
    else if (user.role === "faculty") rows = rows.filter((a) => a.created_by_id === user.id);

    const now = Date.now();
    const out = [];
    for (const a of rows) {
      let effectiveDeadline = new Date(a.deadline_at);
      let mySub = null;
      if (user.role === "student") {
        const exts = await query(
          "SELECT extended_deadline_at FROM deadline_extensions WHERE assignment_id = $1 AND student_user_id = $2",
          [a.id, user.id]
        );
        if (exts[0]) effectiveDeadline = new Date(exts[0].extended_deadline_at);
        const subs = await query(
          "SELECT * FROM submissions WHERE assignment_id = $1 AND student_user_id = $2",
          [a.id, user.id]
        );
        mySub = subs[0] || null;
      }
      const isClosed = now > effectiveDeadline.getTime() || a.status === "archived";
      let category = "pending";
      if (mySub) category = mySub.is_published ? "evaluated" : "submitted";
      else if (isClosed) category = "overdue";

      if (catFilter !== "all" && catFilter !== category) continue;

      out.push({
        id: a.id,
        course_id: a.course_id,
        title: a.title,
        description: a.description,
        instructions: a.instructions,
        module: a.module,
        deadline_at: a.deadline_at,
        effective_deadline: effectiveDeadline.toISOString(),
        max_marks: a.max_marks,
        status: a.status,
        is_closed: isClosed,
        category,
        created_by_name: a.created_by_name,
        my_submission: mySub
          ? {
              id: mySub.id,
              submitted_at: mySub.submitted_at,
              is_published: mySub.is_published,
              final_score: mySub.is_published ? mySub.final_score : null,
              final_feedback: mySub.is_published ? mySub.final_feedback : null,
            }
          : null,
      });
    }
    return json({ assignments: out });
  }

  if (method === "POST" && path === "/assignments") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const rows = await query(
      `INSERT INTO assignments (course_id, created_by_id, created_by_name, title, description, instructions, module, deadline_at, max_marks, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        Number(body.course_id || 1),
        user.id,
        user.full_name,
        String(body.title || "Untitled").trim(),
        String(body.description || "").trim(),
        String(body.instructions || "").trim(),
        String(body.module || "Module 1").trim(),
        body.deadline_at,
        Number(body.max_marks || 10),
        String(body.status || "published"),
      ]
    );
    const a = rows[0];
    if (a.status === "published") {
      const stuRows = await query("SELECT id FROM users WHERE role = 'student' AND is_active = TRUE");
      await notifyUsers(stuRows.map((s) => s.id), "assignment", `New Assignment: ${a.title}`, `Module: ${a.module}`);
    }
    await logAudit(user, "assignment_create", String(a.id), a.title);
    return json({ ok: true, assignment: a });
  }

  if (method === "DELETE" && path.startsWith("/assignments/") && !path.includes("/submissions")) {
    const user = await requireRole(req, "faculty", "admin");
    const aid = Number(path.slice("/assignments/".length));
    await query("DELETE FROM submissions WHERE assignment_id = $1", [aid]);
    await query("DELETE FROM deadline_extensions WHERE assignment_id = $1", [aid]);
    await query("DELETE FROM assignments WHERE id = $1", [aid]);
    await logAudit(user, "assignment_delete", String(aid), "Deleted assignment");
    return json({ ok: true });
  }

  if (method === "POST" && path.startsWith("/assignments/") && path.endsWith("/extend-deadline")) {
    const user = await requireRole(req, "faculty", "admin");
    const aid = Number(path.slice("/assignments/".length, -"/extend-deadline".length));
    const body = await req.json().catch(() => ({}));
    const ident = String(body.student_identifier || "").trim().toUpperCase();
    const stuRows = await query("SELECT id FROM users WHERE identifier = $1 AND role = 'student'", [ident]);
    const stu = stuRows[0];
    if (!stu) return json({ detail: "Student not found." }, 404);
    const ex = await query(
      "SELECT id FROM deadline_extensions WHERE assignment_id = $1 AND student_user_id = $2",
      [aid, stu.id]
    );
    if (ex[0]) {
      await query(
        "UPDATE deadline_extensions SET extended_deadline_at = $1, reason = $2, granted_by_id = $3 WHERE id = $4",
        [body.extended_deadline_at, String(body.reason || ""), user.id, ex[0].id]
      );
    } else {
      await query(
        "INSERT INTO deadline_extensions (assignment_id, student_user_id, extended_deadline_at, reason, granted_by_id) VALUES ($1, $2, $3, $4, $5)",
        [aid, stu.id, body.extended_deadline_at, String(body.reason || ""), user.id]
      );
    }
    await notifyUsers([stu.id], "deadline", "Assignment Deadline Extended", `Extended to ${body.extended_deadline_at}`);
    return json({ ok: true });
  }

  if (method === "POST" && path.startsWith("/assignments/") && path.endsWith("/submit")) {
    const user = await requireRole(req, "student");
    const aid = Number(path.slice("/assignments/".length, -"/submit".length));
    const aRows = await query("SELECT * FROM assignments WHERE id = $1 AND status = 'published'", [aid]);
    const a = aRows[0];
    if (!a) return json({ detail: "Assignment not found." }, 404);

    let effectiveDeadline = new Date(a.deadline_at);
    const exts = await query(
      "SELECT extended_deadline_at FROM deadline_extensions WHERE assignment_id = $1 AND student_user_id = $2",
      [aid, user.id]
    );
    if (exts[0]) effectiveDeadline = new Date(exts[0].extended_deadline_at);
    if (Date.now() > effectiveDeadline.getTime()) {
      return json({ detail: "Submission Closed: deadline has passed." }, 403);
    }

    const { fields, file } = await parseMultipart(req);
    const textResp = String(fields.text_response || "").trim();
    let origName = "";
    let storedName = "";
    let fileB64 = "";
    let fileSize = 0;
    let extracted = textResp;

    if (file) {
      const ext = getExt(file.filename);
      if (!ALLOWED_SUBMISSION_EXTS.has(ext)) {
        return json({ detail: `Unsupported submission file type '${ext}'.` }, 400);
      }
      origName = file.filename;
      storedName = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${file.filename}`;
      fileSize = file.buffer.length;
      fileB64 = file.buffer.toString("base64");
      const segs = await extractTextSegments(file.filename, file.buffer);
      const fileTxt = segs.map((s) => s[1]).join("\n");
      extracted = [textResp, fileTxt].filter(Boolean).join("\n\n");
    }

    const existing = await query(
      "SELECT id, attempt_number FROM submissions WHERE assignment_id = $1 AND student_user_id = $2",
      [aid, user.id]
    );
    let sub;
    if (existing[0]) {
      const upd = await query(
        `UPDATE submissions SET text_response = $1, original_filename = $2, stored_filename = $3, file_size_bytes = $4,
         extracted_text = $5, file_data_b64 = $6, attempt_number = $7, submitted_at = NOW(), updated_at = NOW()
         WHERE id = $8 RETURNING *`,
        [textResp, origName, storedName, fileSize, extracted, fileB64, (existing[0].attempt_number || 1) + 1, existing[0].id]
      );
      sub = upd[0];
    } else {
      const ins = await query(
        `INSERT INTO submissions (assignment_id, student_user_id, text_response, original_filename, stored_filename, file_size_bytes, extracted_text, file_data_b64)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [aid, user.id, textResp, origName, storedName, fileSize, extracted, fileB64]
      );
      sub = ins[0];
    }
    return json({ ok: true, submission: { id: sub.id, submitted_at: sub.submitted_at } });
  }

  if (method === "GET" && path.startsWith("/assignments/") && path.endsWith("/submissions")) {
    await requireRole(req, "faculty", "admin");
    const aid = Number(path.slice("/assignments/".length, -"/submissions".length));
    const rows = await query(
      `SELECT s.*, u.identifier AS student_identifier, u.full_name AS student_name
       FROM submissions s JOIN users u ON s.student_user_id = u.id
       WHERE s.assignment_id = $1 ORDER BY s.submitted_at DESC`,
      [aid]
    );
    return json({ submissions: rows });
  }

  if (method === "GET" && path.startsWith("/assignments/submissions/") && path.endsWith("/download")) {
    const user = await getCurrentUser(req);
    const subId = Number(path.slice("/assignments/submissions/".length, -"/download".length));
    const rows = await query("SELECT * FROM submissions WHERE id = $1", [subId]);
    const sub = rows[0];
    if (!sub) return json({ detail: "Submission not found." }, 404);
    if (user.role === "student" && sub.student_user_id !== user.id) {
      return json({ detail: "Access denied." }, 403);
    }
    const buf = Buffer.from(sub.file_data_b64 || "", "base64");
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${sub.original_filename || "submission.txt"}"`,
      },
    });
  }

  if (method === "POST" && path.startsWith("/assignments/submissions/") && path.endsWith("/ai-evaluate")) {
    await requireRole(req, "faculty", "admin");
    const subId = Number(path.slice("/assignments/submissions/".length, -"/ai-evaluate".length));
    const rows = await query(
      `SELECT s.*, a.title AS assign_title, a.instructions, a.max_marks, a.rubric_json
       FROM submissions s JOIN assignments a ON s.assignment_id = a.id WHERE s.id = $1`,
      [subId]
    );
    const sub = rows[0];
    if (!sub) return json({ detail: "Submission not found." }, 404);
    const raw = await callGemini(
      `Evaluate the student UHV submission against max_marks=${sub.max_marks}. Return JSON: {"suggested_score": number, "feedback": "...", "strengths": "...", "improvements": "..."}`,
      `Assignment: ${sub.assign_title}\nInstructions: ${sub.instructions}\nSubmission:\n${sub.extracted_text || sub.text_response}`,
      true
    );
    const parsed = parseJsonSafely(raw);
    if (!parsed) return json({ detail: "AI returned unexpected format." }, 502);
    await query(
      `UPDATE submissions SET ai_suggested_score = $1, ai_feedback = $2, ai_strengths = $3, ai_improvements = $4, ai_status = 'completed' WHERE id = $5`,
      [Number(parsed.suggested_score || 0), String(parsed.feedback || ""), String(parsed.strengths || ""), String(parsed.improvements || ""), subId]
    );
    return json({ ok: true, ai_evaluation: parsed });
  }

  if (method === "POST" && path.startsWith("/assignments/submissions/") && path.endsWith("/grade")) {
    const user = await requireRole(req, "faculty", "admin");
    const subId = Number(path.slice("/assignments/submissions/".length, -"/grade".length));
    const body = await req.json().catch(() => ({}));
    const rows = await query("SELECT * FROM submissions WHERE id = $1", [subId]);
    const sub = rows[0];
    if (!sub) return json({ detail: "Submission not found." }, 404);

    const score = Number(body.score);
    const feedback = String(body.feedback || "");
    const publish = Boolean(body.publish);
    const prevScore = sub.final_score ?? sub.ai_suggested_score;

    await query(
      `UPDATE submissions SET final_score = $1, final_feedback = $2, is_published = $3, graded_by_id = $4, graded_by_name = $5,
       published_at = CASE WHEN $3 THEN NOW() ELSE published_at END, updated_at = NOW() WHERE id = $6`,
      [score, feedback, publish, user.id, user.full_name, subId]
    );
    await query(
      `INSERT INTO grading_audit_logs (submission_id, assignment_id, student_user_id, faculty_user_id, faculty_name, action, original_ai_score, modified_score, final_published_score, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [subId, sub.assignment_id, sub.student_user_id, user.id, user.full_name, String(body.action || "override"), sub.ai_suggested_score, score, publish ? score : null, String(body.reason || "")]
    );
    if (publish) {
      await notifyUsers([sub.student_user_id], "grade", "Assignment Grade Published", `Score: ${score}`);
    }
    return json({ ok: true, final_score: score, is_published: publish });
  }

  if (method === "GET" && path.startsWith("/assignments/submissions/") && path.endsWith("/grading-history")) {
    await requireRole(req, "faculty", "admin");
    const subId = Number(path.slice("/assignments/submissions/".length, -"/grading-history".length));
    const history = await query(
      "SELECT * FROM grading_audit_logs WHERE submission_id = $1 ORDER BY created_at DESC",
      [subId]
    );
    return json({ history });
  }

  return null;
}

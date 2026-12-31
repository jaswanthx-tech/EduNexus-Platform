import { notifyUsers, query } from "./db.mjs";
import { getCurrentUser, requireRole } from "./auth.mjs";
import { json } from "./multipart.mjs";
import { callGemini, parseJsonSafely, retrieveRelevantChunks } from "./ai.mjs";

export async function handleQuizzes(req, method, path, url) {
  if (method === "GET" && path === "/quizzes") {
    const user = await getCurrentUser(req);
    const mod = url.searchParams.get("module") || "";
    let rows = await query("SELECT * FROM quizzes ORDER BY created_at DESC");
    if (user.role === "student") rows = rows.filter((q) => q.is_published);
    else if (user.role === "faculty") rows = rows.filter((q) => q.created_by_id === user.id);
    if (mod) rows = rows.filter((q) => q.module === mod);

    const out = [];
    for (const qz of rows) {
      const qCount = await query("SELECT COUNT(*)::int AS cnt FROM questions WHERE quiz_id = $1 AND is_approved = TRUE", [qz.id]);
      const item = { ...qz, question_count: Number(qCount[0]?.cnt || 0) };
      if (user.role === "student") {
        const atts = await query("SELECT score, max_score FROM quiz_attempts WHERE quiz_id = $1 AND student_user_id = $2 ORDER BY submitted_at DESC", [qz.id, user.id]);
        item.attempts_used = atts.length;
        item.best_score = atts.length ? Math.max(...atts.map((a) => a.score)) : null;
        item.max_score = atts[0]?.max_score ?? null;
      }
      out.push(item);
    }
    return json({ quizzes: out });
  }

  if (method === "POST" && path === "/quizzes") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const ins = await query(
      `INSERT INTO quizzes (course_id, created_by_id, created_by_name, title, description, module, topic, quiz_type, difficulty, duration_minutes, negative_marking, attempt_limit, randomize_questions, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id, is_published, title, module, duration_minutes`,
      [
        Number(body.course_id || 1),
        user.id,
        user.full_name,
        String(body.title || "Untitled Quiz").trim(),
        String(body.description || "").trim(),
        String(body.module || "Module 1").trim(),
        String(body.topic || "").trim(),
        String(body.quiz_type || "practice"),
        String(body.difficulty || "medium"),
        Number(body.duration_minutes || 15),
        Number(body.negative_marking || 0),
        Number(body.attempt_limit || 3),
        body.randomize_questions !== false,
        body.is_published !== false,
      ]
    );
    const qz = ins[0];
    if (qz.is_published) {
      const stuRows = await query("SELECT id FROM users WHERE role = 'student' AND is_active = TRUE");
      await notifyUsers(stuRows.map((s) => s.id), "quiz", `New Quiz Available: ${qz.title}`, `${qz.module} · ${qz.duration_minutes} min`);
    }
    return json({ ok: true, id: qz.id });
  }

  if (method === "DELETE" && path.startsWith("/quizzes/") && !path.includes("/questions") && !path.includes("/attempts")) {
    const user = await requireRole(req, "faculty", "admin");
    const qid = Number(path.slice("/quizzes/".length));
    await query("UPDATE questions SET quiz_id = NULL WHERE quiz_id = $1", [qid]);
    await query("DELETE FROM quiz_attempts WHERE quiz_id = $1", [qid]);
    await query("DELETE FROM quizzes WHERE id = $1", [qid]);
    return json({ ok: true });
  }

  if (method === "GET" && path === "/quizzes/questions/bank") {
    await requireRole(req, "faculty", "admin");
    const qzId = url.searchParams.get("quiz_id");
    const rows = qzId
      ? await query("SELECT * FROM questions WHERE quiz_id = $1 ORDER BY created_at DESC", [Number(qzId)])
      : await query("SELECT * FROM questions ORDER BY created_at DESC");
    return json({
      questions: rows.map((r) => ({ ...r, options: JSON.parse(r.options_json || "[]") })),
    });
  }

  if (method === "POST" && path === "/quizzes/questions") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const ins = await query(
      `INSERT INTO questions (course_id, quiz_id, created_by_id, module, topic, qtype, difficulty, prompt, options_json, correct_answer, explanation, marks, is_approved, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE, 'manual') RETURNING id`,
      [
        Number(body.course_id || 1),
        body.quiz_id ? Number(body.quiz_id) : null,
        user.id,
        String(body.module || "Module 1"),
        String(body.topic || ""),
        String(body.qtype || "mcq"),
        String(body.difficulty || "medium"),
        String(body.prompt || "").trim(),
        JSON.stringify(body.options || []),
        String(body.correct_answer || "").trim(),
        String(body.explanation || "").trim(),
        Number(body.marks || 1.0),
      ]
    );
    return json({ ok: true, id: ins[0].id });
  }

  if (method === "POST" && path === "/quizzes/questions/ai-generate") {
    const user = await requireRole(req, "faculty", "admin");
    const body = await req.json().catch(() => ({}));
    const chunks = await retrieveRelevantChunks(`${body.module || ""} ${body.topic || ""}`, 4);
    const ctx = chunks.length ? chunks.map((c) => c.excerpt).join("\n\n") : "General UHV-I syllabus concepts.";
    const raw = await callGemini(
      'Return JSON only: {"questions": [{"qtype": "mcq", "prompt": "...", "options": ["..."], "correct_answer": "...", "explanation": "...", "marks": 1.0}]}',
      `Generate ${Number(body.count || 3)} ${body.difficulty || "medium"} UHV questions for ${body.topic}.\nContext:\n${ctx}`,
      true
    );
    const parsed = parseJsonSafely(raw);
    if (!parsed || !Array.isArray(parsed.questions)) return json({ detail: "AI returned unexpected format." }, 502);
    const ids = [];
    for (const item of parsed.questions) {
      const ins = await query(
        `INSERT INTO questions (course_id, quiz_id, created_by_id, module, topic, qtype, difficulty, prompt, options_json, correct_answer, explanation, marks, is_approved, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, FALSE, 'ai_draft') RETURNING id`,
        [
          Number(body.course_id || 1),
          body.quiz_id ? Number(body.quiz_id) : null,
          user.id,
          String(body.module || "Module 1"),
          String(body.topic || ""),
          "mcq",
          String(body.difficulty || "medium"),
          String(item.prompt || "Draft"),
          JSON.stringify(item.options || []),
          String(item.correct_answer || ""),
          String(item.explanation || ""),
          Number(item.marks || 1.0),
        ]
      );
      ids.push(ins[0].id);
    }
    return json({ ok: true, created_count: ids.length, question_ids: ids });
  }

  if (method === "GET" && path === "/quizzes/my-attempts") {
    const user = await requireRole(req, "student");
    const rows = await query(
      `SELECT qa.*, q.title AS quiz_title, q.module FROM quiz_attempts qa JOIN quizzes q ON qa.quiz_id = q.id
       WHERE qa.student_user_id = $1 ORDER BY qa.submitted_at DESC`,
      [user.id]
    );
    return json({
      attempts: rows.map((a) => ({ ...a, results: JSON.parse(a.results_json || "[]") })),
    });
  }

  if (method === "GET" && path.startsWith("/quizzes/") && path.endsWith("/take")) {
    const user = await requireRole(req, "student");
    const qzId = Number(path.slice("/quizzes/".length, -"/take".length));
    const qzs = await query("SELECT * FROM quizzes WHERE id = $1 AND is_published = TRUE", [qzId]);
    const qz = qzs[0];
    if (!qz) return json({ detail: "Quiz not found." }, 404);
    const used = await query("SELECT COUNT(*)::int AS cnt FROM quiz_attempts WHERE quiz_id = $1 AND student_user_id = $2", [qzId, user.id]);
    const usedCnt = Number(used[0]?.cnt || 0);
    if (usedCnt >= qz.attempt_limit) return json({ detail: "Maximum attempt limit reached." }, 403);
    const qs = await query("SELECT id, qtype, difficulty, prompt, options_json, marks FROM questions WHERE quiz_id = $1 AND is_approved = TRUE", [qzId]);
    return json({
      quiz: {
        id: qz.id,
        title: qz.title,
        description: qz.description,
        module: qz.module,
        duration_minutes: qz.duration_minutes,
        negative_marking: qz.negative_marking,
        attempts_used: usedCnt,
        attempt_limit: qz.attempt_limit,
      },
      questions: qs.map((q) => ({ id: q.id, qtype: q.qtype, difficulty: q.difficulty, prompt: q.prompt, options: JSON.parse(q.options_json || "[]"), marks: q.marks })),
    });
  }

  if (method === "POST" && path.startsWith("/quizzes/") && path.endsWith("/attempt")) {
    const user = await requireRole(req, "student");
    const qzId = Number(path.slice("/quizzes/".length, -"/attempt".length));
    const qzs = await query("SELECT * FROM quizzes WHERE id = $1 AND is_published = TRUE", [qzId]);
    const qz = qzs[0];
    if (!qz) return json({ detail: "Quiz not found." }, 404);
    const used = await query("SELECT COUNT(*)::int AS cnt FROM quiz_attempts WHERE quiz_id = $1 AND student_user_id = $2", [qzId, user.id]);
    if (Number(used[0]?.cnt || 0) >= qz.attempt_limit) return json({ detail: "Attempt limit reached." }, 403);

    const body = await req.json().catch(() => ({}));
    const answers = body.answers || {};
    const qs = await query("SELECT * FROM questions WHERE quiz_id = $1 AND is_approved = TRUE", [qzId]);
    let score = 0;
    let maxScore = 0;
    const results = [];
    for (const q of qs) {
      maxScore += Number(q.marks);
      const given = String(answers[String(q.id)] || "").trim();
      const isCorrect = Boolean(given) && given.toLowerCase() === String(q.correct_answer || "").trim().toLowerCase();
      const awarded = isCorrect ? Number(q.marks) : (given ? -Number(qz.negative_marking || 0) : 0);
      score += awarded;
      results.push({ question_id: q.id, prompt: q.prompt, qtype: q.qtype, given_answer: given, correct_answer: q.correct_answer, is_correct: isCorrect, awarded_marks: awarded, max_marks: q.marks, explanation: q.explanation });
    }
    score = Math.max(0, Math.round(score * 100) / 100);
    maxScore = Math.round(maxScore * 100) / 100;
    const ins = await query(
      `INSERT INTO quiz_attempts (quiz_id, student_user_id, answers_json, results_json, score, max_score, needs_manual_review)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE) RETURNING id`,
      [qzId, user.id, JSON.stringify(answers), JSON.stringify(results), score, maxScore]
    );
    return json({ ok: true, attempt_id: ins[0].id, score, max_score: maxScore, needs_manual_review: false, results });
  }

  return null;
}

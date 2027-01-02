/**
 * EduAgent UHV Digital Classroom UI (Student, Faculty & Admin LMS Modules).
 * Connects directly to FastAPI backend via window.PORTAL_API.
 */
(() => {
  "use strict";

  const API = window.PORTAL_API;
  if (!API) return;

  let currentUser = null;
  let activeStudentTab = "dashboard";
  let activeFacultyTab = "dashboard";
  let activeAdminTab = "accounts";
  let activeConvId = null;
  let activeQuizTake = null;
  let activeAssignmentIdForSubs = null;
  let studentRenderToken = 0;
  let facultyRenderToken = 0;
  let adminRenderToken = 0;
  let cachedUnreadCount = null;
  let cachedUnreadAt = 0;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  function showNotice(el, msg, isErr = false) {
    if (!el) return;
    el.hidden = !msg;
    el.className = `access-feedback${isErr ? " is-error" : " is-success"}`;
    el.textContent = msg;
  }

  function renderSearchBoxHtml(prefix) {
    return `
      <form class="lms-search-bar" id="${prefix}-global-search-form">
        <input type="text" id="${prefix}-global-search-input" placeholder="Search materials, assignments, announcements${prefix !== "stu" ? ", students" : ""}..." />
        <button type="submit" class="btn btn-outline btn-sm">Search</button>
      </form>
      <div id="${prefix}-global-search-results" class="lms-list" style="margin-bottom:0.85rem;" hidden></div>
    `;
  }

  function bindGlobalSearch(prefix) {
    const form = document.getElementById(`${prefix}-global-search-form`);
    const input = document.getElementById(`${prefix}-global-search-input`);
    const box = document.getElementById(`${prefix}-global-search-results`);
    if (!form || !input || !box) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (q.length < 2) {
        box.hidden = true;
        return;
      }
      try {
        const res = await API.globalSearch(q);
        const items = res.results || [];
        box.hidden = false;
        box.innerHTML = items.length
          ? items.map((r) => `<div class="lms-item"><strong>${esc(r.title)}</strong> <span class="lms-status-pill">${esc(r.type)}</span><p class="lms-meta">${esc(r.subtitle)}</p></div>`).join("")
          : `<p class="lms-meta">No results found for "${esc(q)}".</p>`;
      } catch (err) {
        box.hidden = false;
        box.innerHTML = `<p class="access-feedback is-error">${esc(err.message)}</p>`;
      }
    });
  }

  /* ==================== STUDENT LMS ==================== */
  async function renderStudentHub() {
    const token = ++studentRenderToken;
    const root = document.getElementById("student-lms-root");
    if (!root) return;

    let unread = cachedUnreadCount || 0;
    if (cachedUnreadCount === null || Date.now() - cachedUnreadAt > 15000 || activeStudentTab === "comms") {
      try {
        const n = await API.listNotifications();
        unread = n.unread_count || 0;
        cachedUnreadCount = unread;
        cachedUnreadAt = Date.now();
      } catch {
        unread = cachedUnreadCount || 0;
      }
    }
    if (token !== studentRenderToken) return;

    const tabs = [
      ["dashboard", "Dashboard"],
      ["attendance", "Attendance"],
      ["materials", "Study Materials"],
      ["ai", "AI UHV Assistant"],
      ["assignments", "Classroom Assignments"],
      ["quizzes", "Practice & Quizzes"],
      ["performance", "My Performance"],
      ["reflection", "UHV Reflection"],
      ["messages", "Faculty Q&A"],
      ["calendar", "Calendar"],
      ["comms", `Notifications${unread ? ` (${unread})` : ""}`],
      ["security", "Password"]
    ];

    root.innerHTML = `
      <div class="lms-header">
        <div>
          <span class="portal-pill pill-indigo">EduAgent UHV Classroom</span>
          <h2 style="margin:0.35rem 0 0;">Student Learning &amp; Assessment Hub</h2>
        </div>
        <span class="lms-meta">Signed in as <strong>${esc(currentUser?.identifier)}</strong></span>
      </div>
      ${renderSearchBoxHtml("stu")}
      <div class="lms-tabs" id="stu-lms-tabs">
        ${tabs.map(([id, label]) => `<button type="button" class="lms-tab${activeStudentTab === id ? " is-active" : ""}" data-stu-tab="${id}">${esc(label)}</button>`).join("")}
      </div>
      <div id="stu-lms-body"><p class="lms-meta">Loading...</p></div>
    `;
    bindGlobalSearch("stu");

    root.querySelectorAll("[data-stu-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeStudentTab = btn.dataset.stuTab;
        renderStudentHub();
      });
    });

    const body = document.getElementById("stu-lms-body");
    try {
      const subBody = document.createElement("div");
      if (activeStudentTab === "dashboard") await renderStudentDashboard(subBody);
      else if (activeStudentTab === "attendance") await renderStudentAttendance(subBody);
      else if (activeStudentTab === "materials") await renderStudentMaterials(subBody);
      else if (activeStudentTab === "ai") await renderStudentAI(subBody);
      else if (activeStudentTab === "assignments") await renderStudentAssignments(subBody);
      else if (activeStudentTab === "quizzes") await renderStudentQuizzes(subBody);
      else if (activeStudentTab === "performance") await renderStudentPerformance(subBody);
      else if (activeStudentTab === "reflection") await renderStudentReflections(subBody);
      else if (activeStudentTab === "messages") await renderMessagesTab(subBody, "student");
      else if (activeStudentTab === "calendar") await renderCalendarTab(subBody, false);
      else if (activeStudentTab === "comms") await renderStudentComms(subBody);
      else if (activeStudentTab === "security") renderPasswordTab(subBody);
      if (token !== studentRenderToken) return;
      body.replaceChildren(...subBody.childNodes);
    } catch (err) {
      if (token !== studentRenderToken) return;
      body.innerHTML = `<p class="access-feedback is-error">${esc(err.message)}</p>`;
    }
  }

  async function renderStudentDashboard(body) {
    const [perf, assigns, mats, anns, ana] = await Promise.all([
      API.getStudentPerformance(),
      API.listAssignments("all"),
      API.listMaterials(),
      API.listAnnouncements(),
      API.getAnalyticsOverview().catch(() => ({ attendance_pct: 100, assignment_completion_pct: 0, quiz_avg_pct: 0 }))
    ]);
    const pending = (assigns.assignments || []).filter((a) => a.category === "pending" || a.category === "upcoming").length;
    const courseText = (perf.courses || []).map((c) => `${c.code} (${c.class_name})`).join(", ") || "UHV-101";
    const facText = (perf.assigned_faculty || []).map((f) => f.full_name).join(", ") || "Assigned Faculty";

    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Enrolled Course &amp; Section</h4><p><strong>${esc(courseText)}</strong></p><p class="lms-meta">Faculty: ${esc(facText)}</p></div>
        <div class="lms-card"><h4>Attendance</h4><div class="lms-kpi">${esc(ana.attendance_pct)}%</div><div class="lms-bar-track"><div class="lms-bar-fill" style="width:${Math.min(100, Number(ana.attendance_pct || 0))}%"></div></div></div>
        <div class="lms-card"><h4>Overall Score</h4><div class="lms-kpi">${esc(perf.percentage)}%</div><p class="lms-meta">${esc(perf.total_earned)} / ${esc(perf.total_possible)} pts</p><div class="lms-bar-track"><div class="lms-bar-fill" style="width:${Math.min(100, Number(perf.percentage || 0))}%"></div></div></div>
        <div class="lms-card"><h4>Assignment Completion</h4><div class="lms-kpi">${esc(ana.assignment_completion_pct)}%</div><p class="lms-meta">Pending: ${pending} · Materials: ${(mats.materials || []).length}</p><div class="lms-bar-track"><div class="lms-bar-fill" style="width:${Math.min(100, Number(ana.assignment_completion_pct || 0))}%"></div></div></div>
      </div>
      <div class="lms-grid">
        <div class="lms-card">
          <h4>Recent Announcements</h4>
          ${(anns.announcements || []).slice(0, 3).map((a) => `<div class="lms-item" style="margin-bottom:0.5rem;"><strong>${esc(a.title)}</strong><p class="lms-meta">${esc(a.author_name)} · ${fmtDate(a.created_at)}</p><p style="margin:0.25rem 0 0;font-size:0.86rem;">${esc(a.body)}</p></div>`).join("") || `<p class="lms-meta">No announcements yet.</p>`}
        </div>
        <div class="lms-card">
          <h4>Upcoming / Pending Assignments</h4>
          ${(assigns.assignments || []).slice(0, 3).map((a) => `<div class="lms-item" style="margin-bottom:0.5rem;"><strong>${esc(a.title)}</strong> <span class="lms-status-pill">${esc(a.category)}</span><p class="lms-meta">Deadline: ${fmtDate(a.effective_deadline)} · Max: ${esc(a.max_marks)}</p></div>`).join("") || `<p class="lms-meta">No assignments yet.</p>`}
        </div>
      </div>
    `;
  }

  async function renderStudentAttendance(body) {
    const data = await API.getMyAttendance();
    const s = data.summary || { total_classes: 0, attended: 0, absent: 0, percentage: 100 };
    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Attendance Rate</h4><div class="lms-kpi">${s.percentage}%</div><div class="lms-bar-track"><div class="lms-bar-fill" style="width:${Math.min(100, s.percentage)}%"></div></div></div>
        <div class="lms-card"><h4>Classes Attended</h4><div class="lms-kpi">${s.attended} / ${s.total_classes}</div><p class="lms-meta">Absences: ${s.absent}</p></div>
      </div>
      <h4>Attendance History</h4>
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>Date</th><th>Status</th><th>Remarks</th></tr></thead>
          <tbody>
            ${(data.records || []).map((r) => `<tr><td>${esc(String(r.attendance_date).slice(0, 10))}</td><td><span class="lms-status-pill ${r.status === "present" ? "is-ok" : r.status === "late" ? "is-warn" : "is-bad"}">${esc(r.status)}</span></td><td>${esc(r.remarks || "—")}</td></tr>`).join("") || `<tr><td colspan="3">No attendance records marked yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderStudentMaterials(body) {
    const data = await API.listMaterials();
    const mats = data.materials || [];
    body.innerHTML = `
      <div class="lms-form-grid">
        <label class="form-field"><span>Search Materials</span><input type="text" id="stu-mat-search" placeholder="Search title, topic, module..." /></label>
      </div>
      <div class="lms-list" id="stu-mat-list"></div>
    `;
    const listEl = document.getElementById("stu-mat-list");
    const draw = (q = "") => {
      const ql = q.toLowerCase();
      const filtered = mats.filter((m) => !ql || [m.title, m.module, m.topic, m.description].join(" ").toLowerCase().includes(ql));
      listEl.innerHTML = filtered.map((m) => `
        <div class="lms-item">
          <div class="lms-item-top">
            <div><strong>${esc(m.title)}</strong> <span class="lms-status-pill">${esc(m.module)}</span> <span class="lms-status-pill">${esc(m.resource_type)}</span></div>
            <span class="lms-meta">${fmtDate(m.created_at)}</span>
          </div>
          <p style="margin:0.25rem 0;font-size:0.88rem;">${esc(m.description || "No description")}</p>
          <p class="lms-meta">File: ${esc(m.original_filename)} · By ${esc(m.uploaded_by_name)}</p>
          <div class="lms-actions">
            <a class="btn btn-outline btn-sm" href="${API.materialDownloadUrl(m.id)}" target="_blank" rel="noopener">Download Material</a>
          </div>
        </div>
      `).join("") || `<p class="lms-meta">No published study materials found.</p>`;
    };
    draw();
    document.getElementById("stu-mat-search").addEventListener("input", (e) => draw(e.target.value));
  }

  async function renderStudentAI(body) {
    const [status, sugg, convs] = await Promise.all([
      API.getAiStatus(),
      API.getSuggestedQuestions(),
      API.listConversations()
    ]);
    const convList = convs.conversations || [];
    if (!activeConvId && convList.length > 0) activeConvId = convList[0].id;
    let msgs = [];
    if (activeConvId) {
      try {
        msgs = (await API.getMessages(activeConvId)).messages || [];
      } catch {
        activeConvId = null;
      }
    }

    body.innerHTML = `
      <div class="lms-card" style="margin-bottom:0.85rem;">
        <div class="lms-item-top">
          <div>
            <strong>AI UHV Teaching Assistant</strong>
            <span class="lms-status-pill ${status.ai_enabled ? "is-ok" : "is-warn"}">${status.ai_enabled ? `Gemini Ready (${esc(status.model)})` : "GEMINI_API_KEY Not Configured"}</span>
          </div>
          <span class="lms-meta">KB Indexed: ${status.indexed_materials} files (${status.indexed_chunks} chunks)</span>
        </div>
        ${!status.ai_enabled ? `<p class="lms-meta" style="margin-top:0.4rem;">Set <code>GEMINI_API_KEY</code> in <code>backend/.env</code> to enable live Gemini RAG responses. Non-UHV questions are automatically filtered.</p>` : ""}
      </div>
      <div class="lms-actions" style="margin-bottom:0.75rem;">
        <button type="button" class="btn btn-primary btn-sm" id="ai-new-conv">+ New Conversation</button>
        <select id="ai-conv-select" style="padding:0.4rem 0.6rem;border-radius:8px;border:1px solid #cbd5e1;">
          <option value="">New Chat</option>
          ${convList.map((c) => `<option value="${c.id}" ${c.id === activeConvId ? "selected" : ""}>${esc(c.title)}</option>`).join("")}
        </select>
        ${activeConvId ? `<button type="button" class="btn btn-outline btn-sm" id="ai-del-conv">Clear Conversation</button>` : ""}
      </div>
      <div class="lms-actions" style="margin-bottom:0.75rem;">
        ${(sugg.questions || []).slice(0, 3).map((q) => `<button type="button" class="lms-tab ai-sugg-btn" data-q="${esc(q)}">${esc(q)}</button>`).join("")}
      </div>
      <div class="lms-chat-box" id="ai-chat-box">
        ${msgs.map((m) => `
          <div class="lms-msg ${m.role === "user" ? "is-user" : "is-assistant"}">
            <div>${esc(m.content)}</div>
            ${(m.sources && m.sources.length) ? `<div class="lms-meta" style="margin-top:0.35rem;">Sources: ${m.sources.map((s) => `${esc(s.title)} (${esc(s.page_or_slide)})`).join("; ")}</div>` : ""}
          </div>
        `).join("") || `<p class="lms-meta">Ask any Universal Human Values (UHV) question below.</p>`}
      </div>
      <form id="ai-chat-form" style="display:flex;gap:0.5rem;">
        <input type="text" id="ai-chat-input" placeholder="Ask a UHV question..." style="flex:1;padding:0.55rem 0.8rem;border:1px solid #cbd5e1;border-radius:10px;" required />
        <button type="submit" class="btn btn-primary btn-sm">Send</button>
      </form>
      <p class="access-feedback" id="ai-chat-feedback" hidden></p>
    `;

    document.getElementById("ai-new-conv").addEventListener("click", async () => {
      const c = await API.createConversation("UHV Doubt Session");
      activeConvId = c.id;
      renderStudentAI(body);
    });
    document.getElementById("ai-conv-select").addEventListener("change", (e) => {
      activeConvId = e.target.value ? Number(e.target.value) : null;
      renderStudentAI(body);
    });
    const delBtn = document.getElementById("ai-del-conv");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        await API.deleteConversation(activeConvId);
        activeConvId = null;
        renderStudentAI(body);
      });
    }
    body.querySelectorAll(".ai-sugg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.getElementById("ai-chat-input").value = b.dataset.q;
      });
    });
    document.getElementById("ai-chat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("ai-chat-input");
      const fb = document.getElementById("ai-chat-feedback");
      const msg = input.value.trim();
      if (!msg) return;
      try {
        showNotice(fb, "", false);
        const res = await API.sendAiChat(activeConvId, msg);
        activeConvId = res.conversation_id;
        renderStudentAI(body);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
  }

  async function renderStudentAssignments(body) {
    const data = await API.listAssignments("all");
    const items = data.assignments || [];
    body.innerHTML = `
      <div class="lms-list">
        ${items.map((a) => {
          const sub = a.my_submission;
          return `
            <div class="lms-item">
              <div class="lms-item-top">
                <div><strong>${esc(a.title)}</strong> <span class="lms-status-pill">${esc(a.module)}</span> <span class="lms-status-pill ${a.is_closed ? "is-bad" : "is-ok"}">${a.is_closed ? "Submission Closed" : esc(a.category)}</span></div>
                <span class="lms-meta">Max Marks: ${esc(a.max_marks)} · Deadline: ${fmtDate(a.effective_deadline)}</span>
              </div>
              <p style="margin:0.25rem 0;font-size:0.88rem;">${esc(a.description)}</p>
              <p class="lms-meta">${esc(a.instructions)}</p>
              ${sub ? `
                <div class="lms-card" style="margin-top:0.5rem;">
                  <strong>Your Submission</strong> (Submitted: ${fmtDate(sub.submitted_at)})
                  ${sub.is_published ? `<p style="margin:0.3rem 0 0;"><strong>Published Score: ${esc(sub.final_score)} / ${esc(a.max_marks)}</strong> — ${esc(sub.final_feedback || "")}</p>` : `<p class="lms-meta" style="margin:0.25rem 0 0;">Status: Pending Faculty Evaluation</p>`}
                </div>
              ` : ""}
              ${!a.is_closed ? `
                <form class="stu-sub-form" data-aid="${a.id}" style="margin-top:0.6rem;">
                  <textarea name="text_response" rows="2" placeholder="Write your response or summary..." style="width:100%;padding:0.5rem;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:0.4rem;"></textarea>
                  <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;">
                    <input type="file" name="file" />
                    <button type="submit" class="btn btn-primary btn-sm">${sub ? "Resubmit Work" : "Submit Assignment"}</button>
                  </div>
                  <p class="access-feedback" hidden></p>
                </form>
              ` : ""}
            </div>
          `;
        }).join("") || `<p class="lms-meta">No assignments published yet.</p>`}
      </div>
    `;

    body.querySelectorAll(".stu-sub-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fb = form.querySelector(".access-feedback");
        const fd = new FormData(form);
        try {
          await API.submitAssignment(form.dataset.aid, fd);
          renderStudentAssignments(body);
        } catch (err) {
          showNotice(fb, err.message, true);
        }
      });
    });
  }

  async function renderStudentQuizzes(body) {
    if (activeQuizTake) {
      const { quiz, questions } = activeQuizTake;
      body.innerHTML = `
        <div class="lms-card">
          <div class="lms-item-top">
            <h3>${esc(quiz.title)} (${esc(quiz.module)})</h3>
            <button type="button" class="btn btn-outline btn-sm" id="qz-cancel">Back to Quizzes</button>
          </div>
          <p class="lms-meta">Duration: ${quiz.duration_minutes} min · Negative Marking: ${quiz.negative_marking}</p>
          <form id="qz-take-form">
            ${questions.map((q, idx) => `
              <div class="lms-item" style="margin:0.65rem 0;">
                <strong>Q${idx + 1}. ${esc(q.prompt)} (${q.marks} marks)</strong>
                ${(q.options && q.options.length) ? q.options.map((opt) => `
                  <label style="display:block;margin-top:0.35rem;font-size:0.88rem;">
                    <input type="radio" name="q_${q.id}" value="${esc(opt)}" /> ${esc(opt)}
                  </label>
                `).join("") : `<input type="text" name="q_${q.id}" placeholder="Your answer..." style="margin-top:0.4rem;width:100%;" />`}
              </div>
            `).join("")}
            <button type="submit" class="btn btn-primary btn-sm">Submit Quiz</button>
            <p class="access-feedback" id="qz-take-fb" hidden></p>
          </form>
        </div>
      `;
      document.getElementById("qz-cancel").addEventListener("click", () => {
        activeQuizTake = null;
        renderStudentQuizzes(body);
      });
      document.getElementById("qz-take-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const answers = {};
        for (const q of questions) {
          const checked = body.querySelector(`input[name="q_${q.id}"]:checked`);
          const text = body.querySelector(`input[type="text"][name="q_${q.id}"]`);
          answers[String(q.id)] = checked ? checked.value : (text ? text.value : "");
        }
        try {
          const res = await API.submitQuizAttempt(quiz.id, answers);
          activeQuizTake = null;
          alert(`Quiz Submitted! Score: ${res.score} / ${res.max_score}`);
          renderStudentQuizzes(body);
        } catch (err) {
          showNotice(document.getElementById("qz-take-fb"), err.message, true);
        }
      });
      return;
    }

    const [qzData, attData] = await Promise.all([API.listQuizzes(), API.myQuizAttempts()]);
    const quizzes = qzData.quizzes || [];
    const attempts = attData.attempts || [];
    body.innerHTML = `
      <h4>Available Quizzes &amp; Mock Tests</h4>
      <div class="lms-list" style="margin-bottom:1rem;">
        ${quizzes.map((q) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(q.title)}</strong> <span class="lms-status-pill">${esc(q.module)}</span> <span class="lms-status-pill">${esc(q.difficulty)}</span></div>
              <span class="lms-meta">${q.question_count} Qs · ${q.duration_minutes} min · Attempts: ${q.attempts_used || 0}/${q.attempt_limit}</span>
            </div>
            <p class="lms-meta">${esc(q.description || "")} ${q.best_score !== null && q.best_score !== undefined ? `· Best: ${q.best_score}/${q.max_score}` : ""}</p>
            <div class="lms-actions">
              <button type="button" class="btn btn-primary btn-sm stu-start-quiz" data-qid="${q.id}">Start Quiz</button>
            </div>
          </div>
        `).join("") || `<p class="lms-meta">No quizzes published yet.</p>`}
      </div>
      <h4>My Quiz History</h4>
      <div class="lms-list">
        ${attempts.map((a) => `<div class="lms-item"><strong>${esc(a.quiz_title)}</strong> — Score: <strong>${a.score} / ${a.max_score}</strong> <span class="lms-meta">(${fmtDate(a.submitted_at)})</span></div>`).join("") || `<p class="lms-meta">No attempts yet.</p>`}
      </div>
    `;
    body.querySelectorAll(".stu-start-quiz").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          activeQuizTake = await API.takeQuiz(b.dataset.qid);
          renderStudentQuizzes(body);
        } catch (err) {
          alert(err.message);
        }
      });
    });
  }

  async function renderStudentPerformance(body) {
    const perf = await API.getStudentPerformance();
    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Total Earned</h4><div class="lms-kpi">${perf.total_earned} / ${perf.total_possible}</div><p class="lms-meta">${perf.percentage}% Overall</p></div>
        <div class="lms-card"><h4>Published Assignments</h4><div class="lms-kpi">${perf.assignment_marks.length}</div><p class="lms-meta">Pending Evaluations: ${perf.pending_evaluations}</p></div>
        <div class="lms-card"><h4>Quiz Attempts</h4><div class="lms-kpi">${perf.quiz_marks.length}</div></div>
      </div>
      <h4>Published Assignment Marks</h4>
      <div class="lms-table-wrap" style="margin-bottom:1rem;">
        <table class="lms-table">
          <thead><tr><th>Assignment</th><th>Module</th><th>Score</th><th>Feedback</th></tr></thead>
          <tbody>
            ${perf.assignment_marks.map((m) => `<tr><td>${esc(m.title)}</td><td>${esc(m.module)}</td><td><strong>${m.score} / ${m.max_marks}</strong></td><td>${esc(m.feedback || "—")}</td></tr>`).join("") || `<tr><td colspan="4">No published assignment grades yet.</td></tr>`}
          </tbody>
        </table>
      </div>
      <h4>Quiz Marks</h4>
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>Quiz</th><th>Module</th><th>Score</th><th>Date</th></tr></thead>
          <tbody>
            ${perf.quiz_marks.map((q) => `<tr><td>${esc(q.title)}</td><td>${esc(q.module)}</td><td><strong>${q.score} / ${q.max_score}</strong></td><td>${fmtDate(q.submitted_at)}</td></tr>`).join("") || `<tr><td colspan="4">No quiz attempts yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderStudentReflections(body) {
    const [catsData, myData] = await Promise.all([API.getReflectionCategories(), API.listMyReflections()]);
    const cats = catsData.concern_categories || [];
    const subCats = catsData.physical_facility_subcategories || [];
    const entries = myData.entries || [];
    body.innerHTML = `
      <form id="stu-ref-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>Add UHV Reflection / Aspiration / Achievement / Concern</h4>
        <div class="lms-form-grid">
          <label class="form-field"><span>Type</span>
            <select name="entry_type" id="stu-ref-type">
              <option value="reflection">UHV Reflection Journal</option>
              <option value="aspiration">Aspiration</option>
              <option value="achievement">Achievement</option>
              <option value="concern">Concern</option>
            </select>
          </label>
          <label class="form-field"><span>Category</span>
            <select name="category" id="stu-ref-cat">
              ${cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
            </select>
          </label>
          <label class="form-field" id="stu-ref-subcat-wrap"><span>Subcategory (Physical Facility)</span>
            <select name="subcategory" id="stu-ref-subcat">
              <option value="">— Optional —</option>
              ${subCats.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
            </select>
          </label>
          <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
          <label class="form-field"><span>Privacy</span>
            <select name="is_private">
              <option value="true">Private (Only Me)</option>
              <option value="false">Shared with Faculty</option>
            </select>
          </label>
        </div>
        <label class="form-field"><span>Reflection / Details</span><textarea name="content" id="stu-ref-content" rows="2" required></textarea></label>
        <div class="lms-actions">
          <button type="submit" class="btn btn-primary btn-sm">Save Entry</button>
          <button type="button" class="btn btn-outline btn-sm" id="stu-ref-ai-cat">AI Suggest Category</button>
        </div>
        <p class="access-feedback" id="stu-ref-fb" hidden></p>
      </form>
      <div class="lms-list">
        ${entries.map((e) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(e.title)}</strong> <span class="lms-status-pill">${esc(e.entry_type)}</span> <span class="lms-status-pill">${esc(e.category)}${e.subcategory ? ` · ${esc(e.subcategory)}` : ""}</span> <span class="lms-status-pill ${e.is_private ? "is-warn" : "is-ok"}">${e.is_private ? "Private" : "Shared"}</span> <span class="lms-status-pill">${esc(e.status || "Submitted")}</span></div>
              <button type="button" class="btn btn-outline btn-sm stu-del-ref" data-id="${e.id}">Delete</button>
            </div>
            <p style="margin:0.3rem 0 0;font-size:0.88rem;">${esc(e.content)}</p>
            ${e.faculty_response ? `<p class="lms-meta" style="margin-top:0.35rem;"><strong>Official Response:</strong> ${esc(e.faculty_response)}</p>` : ""}
          </div>
        `).join("") || `<p class="lms-meta">No reflection entries recorded yet.</p>`}
      </div>
    `;
    const aiBtn = document.getElementById("stu-ref-ai-cat");
    if (aiBtn) {
      aiBtn.addEventListener("click", async () => {
        const fb = document.getElementById("stu-ref-fb");
        const txt = document.getElementById("stu-ref-content").value.trim();
        if (!txt) {
          showNotice(fb, "Write your concern or reflection first so AI can suggest a category.", true);
          return;
        }
        try {
          const res = await API.categorizeReflection(txt);
          const s = res.suggestion || {};
          if (s.category) document.getElementById("stu-ref-cat").value = s.category;
          if (s.subcategory) document.getElementById("stu-ref-subcat").value = s.subcategory;
          showNotice(fb, `AI suggested: ${s.category || ""}${s.subcategory ? ` / ${s.subcategory}` : ""}. Review before saving.`, false);
        } catch (err) {
          showNotice(fb, err.message, true);
        }
      });
    }
    document.getElementById("stu-ref-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.createReflection({
        entry_type: fd.get("entry_type"),
        category: fd.get("category"),
        subcategory: fd.get("subcategory") || "",
        title: fd.get("title"),
        content: fd.get("content"),
        is_private: fd.get("is_private") === "true"
      });
      renderStudentReflections(body);
    });
    body.querySelectorAll(".stu-del-ref").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.deleteReflection(b.dataset.id);
        renderStudentReflections(body);
      });
    });
  }

  async function renderStudentComms(body) {
    const [anns, notifs] = await Promise.all([API.listAnnouncements(), API.listNotifications()]);
    body.innerHTML = `
      <div class="lms-item-top">
        <h4>Notifications (${notifs.unread_count} unread)</h4>
        <button type="button" class="btn btn-outline btn-sm" id="stu-read-all">Mark All Read</button>
      </div>
      <div class="lms-list" style="margin-bottom:1rem;">
        ${(notifs.notifications || []).map((n) => `
          <div class="lms-item" style="${n.is_read ? "opacity:0.75;" : "border-color:#4f46e5;"}">
            <div class="lms-item-top">
              <strong>${esc(n.title)}</strong>
              ${!n.is_read ? `<button type="button" class="btn btn-outline btn-sm stu-mark-read" data-id="${n.id}">Mark Read</button>` : `<span class="lms-meta">Read</span>`}
            </div>
            <p class="lms-meta">${esc(n.message)} · ${fmtDate(n.created_at)}</p>
          </div>
        `).join("") || `<p class="lms-meta">No notifications.</p>`}
      </div>
      <h4>Announcements</h4>
      <div class="lms-list">
        ${(anns.announcements || []).map((a) => `<div class="lms-item"><strong>${esc(a.title)}</strong><p class="lms-meta">${esc(a.author_name)} · ${fmtDate(a.created_at)}</p><p style="margin:0.25rem 0 0;">${esc(a.body)}</p></div>`).join("") || `<p class="lms-meta">No announcements.</p>`}
      </div>
    `;
    document.getElementById("stu-read-all").addEventListener("click", async () => {
      await API.markAllNotificationsRead();
      renderStudentHub();
    });
    body.querySelectorAll(".stu-mark-read").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.markNotificationRead(b.dataset.id);
        renderStudentHub();
      });
    });
  }

  /* ==================== FACULTY LMS ==================== */
  async function renderFacultyHub() {
    const token = ++facultyRenderToken;
    const root = document.getElementById("faculty-lms-root");
    if (!root) return;

    const tabs = [
      ["dashboard", "Dashboard"],
      ["attendance", "Attendance"],
      ["materials", "Study Materials & KB"],
      ["assignments", "Assignments"],
      ["grading", "Submissions & Grading"],
      ["quizzes", "Quizzes & Question Bank"],
      ["gradebook", "Gradebook & Export"],
      ["reflections", "Reflections & Concerns"],
      ["messages", "Student Q&A"],
      ["calendar", "Calendar"],
      ["comms", "Announcements"],
      ["security", "Password"]
    ];

    root.innerHTML = `
      <div class="lms-header">
        <div>
          <span class="portal-pill pill-teal">EduAgent UHV Faculty Hub</span>
          <h2 style="margin:0.35rem 0 0;">Course, Assessment &amp; Grading Management</h2>
        </div>
        <span class="lms-meta">Signed in as <strong>${esc(currentUser?.identifier)}</strong></span>
      </div>
      ${renderSearchBoxHtml("fac")}
      <div class="lms-tabs">
        ${tabs.map(([id, label]) => `<button type="button" class="lms-tab is-teal${activeFacultyTab === id ? " is-active" : ""}" data-fac-tab="${id}">${esc(label)}</button>`).join("")}
      </div>
      <div id="fac-lms-body"><p class="lms-meta">Loading...</p></div>
    `;
    bindGlobalSearch("fac");

    root.querySelectorAll("[data-fac-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFacultyTab = btn.dataset.facTab;
        renderFacultyHub();
      });
    });

    const body = document.getElementById("fac-lms-body");
    try {
      const subBody = document.createElement("div");
      if (activeFacultyTab === "dashboard") await renderFacultyDashboard(subBody);
      else if (activeFacultyTab === "attendance") await renderFacultyAttendance(subBody);
      else if (activeFacultyTab === "materials") await renderFacultyMaterials(subBody);
      else if (activeFacultyTab === "assignments") await renderFacultyAssignments(subBody);
      else if (activeFacultyTab === "grading") await renderFacultyGrading(subBody);
      else if (activeFacultyTab === "quizzes") await renderFacultyQuizzes(subBody);
      else if (activeFacultyTab === "gradebook") await renderFacultyGradebook(subBody);
      else if (activeFacultyTab === "reflections") await renderFacultyReflections(subBody);
      else if (activeFacultyTab === "messages") await renderMessagesTab(subBody, "faculty");
      else if (activeFacultyTab === "calendar") await renderCalendarTab(subBody, true);
      else if (activeFacultyTab === "comms") await renderFacultyComms(subBody);
      else if (activeFacultyTab === "security") renderPasswordTab(subBody);
      if (token !== facultyRenderToken) return;
      body.replaceChildren(...subBody.childNodes);
    } catch (err) {
      if (token !== facultyRenderToken) return;
      body.innerHTML = `<p class="access-feedback is-error">${esc(err.message)}</p>`;
    }
  }

  async function renderFacultyDashboard(body) {
    const [mats, assigns, quizzes, gb, ana] = await Promise.all([
      API.listMaterials(),
      API.listAssignments("all"),
      API.listQuizzes(),
      API.getFacultyGradebook(),
      API.getAnalyticsOverview().catch(() => ({ class_attendance_pct: 100, class_quiz_avg_pct: 0, open_shared_concerns: 0 }))
    ]);
    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Class Attendance</h4><div class="lms-kpi is-teal">${esc(ana.class_attendance_pct)}%</div><div class="lms-bar-track"><div class="lms-bar-fill is-teal" style="width:${Math.min(100, Number(ana.class_attendance_pct || 0))}%"></div></div></div>
        <div class="lms-card"><h4>Quiz Average</h4><div class="lms-kpi is-teal">${esc(ana.class_quiz_avg_pct)}%</div><div class="lms-bar-track"><div class="lms-bar-fill is-teal" style="width:${Math.min(100, Number(ana.class_quiz_avg_pct || 0))}%"></div></div></div>
        <div class="lms-card"><h4>Materials / Assignments</h4><div class="lms-kpi is-teal">${(mats.materials || []).length} / ${(assigns.assignments || []).length}</div><p class="lms-meta">Quizzes: ${(quizzes.quizzes || []).length}</p></div>
        <div class="lms-card"><h4>Students / Open Concerns</h4><div class="lms-kpi is-teal">${(gb.gradebook || []).length} / ${esc(ana.open_shared_concerns)}</div></div>
      </div>
    `;
  }

  async function renderFacultyAttendance(body) {
    const data = await API.getClassAttendance();
    const today = new Date().toISOString().slice(0, 10);
    body.innerHTML = `
      <form id="fac-att-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>Mark Student Attendance</h4>
        <div class="lms-form-grid">
          <label class="form-field"><span>Student Reg No</span><input type="text" name="student_identifier" placeholder="e.g., 2026CSE001" required /></label>
          <label class="form-field"><span>Date</span><input type="date" name="attendance_date" value="${today}" required /></label>
          <label class="form-field"><span>Status</span>
            <select name="status"><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select>
          </label>
          <label class="form-field"><span>Remarks</span><input type="text" name="remarks" placeholder="Optional note" /></label>
        </div>
        <button type="submit" class="btn btn-teal btn-sm">Save Attendance</button>
        <p class="access-feedback" hidden></p>
      </form>
      <h4>Class Attendance Summary</h4>
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>Reg No</th><th>Student</th><th>Attended</th><th>Total</th><th>%</th></tr></thead>
          <tbody>
            ${(data.summary || []).map((s) => `<tr><td>${esc(s.registration_number)}</td><td>${esc(s.full_name)}</td><td>${s.attended}</td><td>${s.total_classes}</td><td><strong>${s.percentage}%</strong></td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById("fac-att-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fb = e.target.querySelector(".access-feedback");
      try {
        await API.markAttendance({
          course_id: 1,
          attendance_date: fd.get("attendance_date"),
          records: [{ student_identifier: fd.get("student_identifier"), status: fd.get("status"), remarks: fd.get("remarks") }]
        });
        renderFacultyAttendance(body);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
  }

  async function renderFacultyMaterials(body) {
    const mats = (await API.listMaterials()).materials || [];
    body.innerHTML = `
      <form id="fac-mat-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>Upload Study Material (Auto-Indexed to AI Knowledge Base)</h4>
        <div class="lms-form-grid">
          <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
          <label class="form-field"><span>Module</span><input type="text" name="module" value="Module 1" /></label>
          <label class="form-field"><span>Topic</span><input type="text" name="topic" placeholder="e.g., Happiness &amp; Prosperity" /></label>
          <label class="form-field"><span>Type</span>
            <select name="resource_type"><option value="ppt">PPT / Slides</option><option value="pdf">PDF</option><option value="notes">Lecture Notes</option><option value="doc">Document</option></select>
          </label>
          <label class="form-field"><span>File (PDF, PPTX, DOCX, TXT, MD)</span><input type="file" name="file" required /></label>
        </div>
        <label class="form-field"><span>Description</span><textarea name="description" rows="2"></textarea></label>
        <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Upload &amp; Index Material</button></div>
        <p class="access-feedback" hidden></p>
      </form>
      <div class="lms-list">
        ${mats.map((m) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(m.title)}</strong> <span class="lms-status-pill">${esc(m.module)}</span> <span class="lms-status-pill ${m.kb_indexed ? "is-ok" : "is-warn"}">${m.kb_indexed ? `KB: ${m.kb_chunk_count} chunks` : "Not Indexed"}</span></div>
              <div class="lms-actions" style="margin:0;">
                <button type="button" class="btn btn-outline btn-sm fac-reindex-mat" data-id="${m.id}">Reindex KB</button>
                <button type="button" class="btn btn-outline btn-sm fac-del-mat" data-id="${m.id}">Delete</button>
              </div>
            </div>
            <p class="lms-meta">${esc(m.original_filename)} · ${esc(m.description || "")}</p>
          </div>
        `).join("") || `<p class="lms-meta">No materials uploaded yet.</p>`}
      </div>
    `;
    document.getElementById("fac-mat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fb = e.target.querySelector(".access-feedback");
      try {
        await API.uploadMaterial(new FormData(e.target));
        renderFacultyMaterials(body);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
    body.querySelectorAll(".fac-reindex-mat").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.reindexMaterial(b.dataset.id);
        renderFacultyMaterials(body);
      });
    });
    body.querySelectorAll(".fac-del-mat").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.deleteMaterial(b.dataset.id);
        renderFacultyMaterials(body);
      });
    });
  }

  async function renderFacultyAssignments(body) {
    const assigns = (await API.listAssignments("all")).assignments || [];
    body.innerHTML = `
      <form id="fac-assign-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>Create Assignment</h4>
        <div class="lms-form-grid">
          <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
          <label class="form-field"><span>Module</span><input type="text" name="module" value="Module 1" /></label>
          <label class="form-field"><span>Deadline</span><input type="datetime-local" name="deadline_at" required /></label>
          <label class="form-field"><span>Max Marks</span><input type="number" name="max_marks" value="10" min="1" max="100" /></label>
        </div>
        <label class="form-field"><span>Description &amp; Instructions</span><textarea name="instructions" rows="2" required></textarea></label>
        <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Publish Assignment</button></div>
        <p class="access-feedback" hidden></p>
      </form>
      <div class="lms-list">
        ${assigns.map((a) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(a.title)}</strong> <span class="lms-status-pill">${esc(a.module)}</span></div>
              <div class="lms-actions" style="margin:0;">
                <button type="button" class="btn btn-outline btn-sm fac-view-subs" data-id="${a.id}">Review Submissions</button>
                <button type="button" class="btn btn-outline btn-sm fac-del-assign" data-id="${a.id}">Delete</button>
              </div>
            </div>
            <p class="lms-meta">Deadline: ${fmtDate(a.deadline_at)} · Max Marks: ${a.max_marks}</p>
            <form class="fac-ext-form" data-id="${a.id}" style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-top:0.5rem;">
              <input type="text" name="student_identifier" placeholder="Student Reg No (e.g., DEMO_STU_001)" required style="padding:0.35rem 0.5rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <input type="datetime-local" name="extended_deadline_at" required style="padding:0.35rem 0.5rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <input type="text" name="reason" placeholder="Extension reason" style="padding:0.35rem 0.5rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <button type="submit" class="btn btn-outline btn-sm">Grant Extension</button>
            </form>
          </div>
        `).join("") || `<p class="lms-meta">No assignments created yet.</p>`}
      </div>
    `;
    document.getElementById("fac-assign-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.createAssignment({
        course_id: 1,
        title: fd.get("title"),
        module: fd.get("module"),
        description: fd.get("instructions"),
        instructions: fd.get("instructions"),
        deadline_at: new Date(fd.get("deadline_at")).toISOString(),
        max_marks: Number(fd.get("max_marks")),
        status: "published"
      });
      renderFacultyAssignments(body);
    });
    body.querySelectorAll(".fac-view-subs").forEach((b) => {
      b.addEventListener("click", () => {
        activeAssignmentIdForSubs = Number(b.dataset.id);
        activeFacultyTab = "grading";
        renderFacultyHub();
      });
    });
    body.querySelectorAll(".fac-del-assign").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.deleteAssignment(b.dataset.id);
        renderFacultyAssignments(body);
      });
    });
    body.querySelectorAll(".fac-ext-form").forEach((f) => {
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        try {
          await API.extendDeadline(f.dataset.id, {
            student_identifier: fd.get("student_identifier"),
            extended_deadline_at: new Date(fd.get("extended_deadline_at")).toISOString(),
            reason: fd.get("reason") || ""
          });
          alert("Deadline extension granted and student notified.");
        } catch (err) {
          alert(err.message);
        }
      });
    });
  }

  async function renderFacultyGrading(body) {
    const assigns = (await API.listAssignments("all")).assignments || [];
    if (!activeAssignmentIdForSubs && assigns.length > 0) activeAssignmentIdForSubs = assigns[0].id;
    let subs = [];
    if (activeAssignmentIdForSubs) {
      subs = (await API.listSubmissions(activeAssignmentIdForSubs)).submissions || [];
    }
    body.innerHTML = `
      <div class="lms-form-grid">
        <label class="form-field"><span>Select Assignment</span>
          <select id="fac-grade-assign-select">
            ${assigns.map((a) => `<option value="${a.id}" ${a.id === activeAssignmentIdForSubs ? "selected" : ""}>${esc(a.title)} (Max ${a.max_marks})</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="lms-list">
        ${subs.map((s) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(s.student_name)} (${esc(s.student_identifier)})</strong> <span class="lms-status-pill ${s.is_published ? "is-ok" : "is-warn"}">${s.is_published ? `Published: ${s.final_score}` : "Unpublished"}</span></div>
              <span class="lms-meta">Submitted: ${fmtDate(s.submitted_at)}</span>
            </div>
            <p style="margin:0.3rem 0;font-size:0.88rem;">${esc(s.text_response || "(File submission)")}</p>
            ${s.original_filename ? `<a class="btn btn-outline btn-sm" href="${API.submissionDownloadUrl(s.id)}" target="_blank" rel="noopener">Download ${esc(s.original_filename)}</a>` : ""}
            ${s.ai_suggested_score !== null && s.ai_suggested_score !== undefined ? `<p class="lms-meta">AI Suggested: <strong>${s.ai_suggested_score}</strong> — ${esc(s.ai_feedback || "")}</p>` : ""}
            <div class="lms-actions">
              <button type="button" class="btn btn-outline btn-sm fac-ai-eval" data-id="${s.id}">Run AI Evaluation</button>
              <button type="button" class="btn btn-outline btn-sm fac-hist-btn" data-id="${s.id}">Audit History</button>
            </div>
            <form class="fac-grade-form" data-id="${s.id}" style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-top:0.55rem;">
              <input type="number" step="0.5" name="score" value="${s.final_score ?? s.ai_suggested_score ?? ""}" placeholder="Score" required style="width:90px;padding:0.35rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <input type="text" name="feedback" value="${esc(s.final_feedback || s.ai_feedback || "")}" placeholder="Faculty feedback" style="flex:1;min-width:180px;padding:0.35rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <input type="text" name="reason" placeholder="Override reason (optional)" style="width:180px;padding:0.35rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <button type="submit" class="btn btn-teal btn-sm">Approve &amp; Publish</button>
            </form>
          </div>
        `).join("") || `<p class="lms-meta">No submissions for this assignment yet.</p>`}
      </div>
    `;
    const sel = document.getElementById("fac-grade-assign-select");
    if (sel) {
      sel.addEventListener("change", (e) => {
        activeAssignmentIdForSubs = Number(e.target.value);
        renderFacultyGrading(body);
      });
    }
    body.querySelectorAll(".fac-ai-eval").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await API.aiEvaluateSubmission(b.dataset.id);
          renderFacultyGrading(body);
        } catch (err) {
          alert(err.message);
        }
      });
    });
    body.querySelectorAll(".fac-hist-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        const res = await API.getGradingHistory(b.dataset.id);
        alert((res.history || []).map((h) => `${h.created_at}: ${h.action} (${h.previous_score} -> ${h.modified_score}) by ${h.faculty_name} — ${h.reason}`).join("\n") || "No grading history yet.");
      });
    });
    body.querySelectorAll(".fac-grade-form").forEach((f) => {
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        await API.gradeSubmission(f.dataset.id, {
          action: "override",
          score: Number(fd.get("score")),
          feedback: fd.get("feedback"),
          reason: fd.get("reason") || "Faculty review",
          publish: true
        });
        renderFacultyGrading(body);
      });
    });
  }

  async function renderFacultyQuizzes(body) {
    const [qzData, qbData] = await Promise.all([API.listQuizzes(), API.listQuestionBank()]);
    const quizzes = qzData.quizzes || [];
    const bank = qbData.questions || [];
    body.innerHTML = `
      <div class="lms-grid">
        <form id="fac-qz-form" class="lms-card">
          <h4>Create Quiz / Mock Exam</h4>
          <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
          <label class="form-field"><span>Module</span><input type="text" name="module" value="Module 1" /></label>
          <label class="form-field"><span>Duration (min)</span><input type="number" name="duration_minutes" value="15" /></label>
          <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Create Quiz</button></div>
        </form>
        <form id="fac-qn-form" class="lms-card">
          <h4>Add Question to Quiz</h4>
          <label class="form-field"><span>Quiz</span>
            <select name="quiz_id">${quizzes.map((q) => `<option value="${q.id}">${esc(q.title)}</option>`).join("")}</select>
          </label>
          <label class="form-field"><span>Prompt</span><input type="text" name="prompt" required /></label>
          <label class="form-field"><span>Options (comma-separated)</span><input type="text" name="options" placeholder="Option A, Option B, Option C" required /></label>
          <label class="form-field"><span>Correct Answer (exact)</span><input type="text" name="correct_answer" required /></label>
          <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Add Question</button></div>
        </form>
      </div>
      <h4>Question Bank (${bank.length})</h4>
      <div class="lms-list">
        ${bank.slice(0, 15).map((q) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <strong>${esc(q.prompt)}</strong>
              <span class="lms-status-pill ${q.is_approved ? "is-ok" : "is-warn"}">${q.is_approved ? "Approved" : "Draft"}</span>
            </div>
            <p class="lms-meta">Answer: ${esc(q.correct_answer)} · Marks: ${q.marks}</p>
          </div>
        `).join("") || `<p class="lms-meta">No questions yet.</p>`}
      </div>
    `;
    document.getElementById("fac-qz-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.createQuiz({
        course_id: 1,
        title: fd.get("title"),
        module: fd.get("module"),
        duration_minutes: Number(fd.get("duration_minutes"))
      });
      renderFacultyQuizzes(body);
    });
    document.getElementById("fac-qn-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.createQuestion({
        course_id: 1,
        quiz_id: fd.get("quiz_id") ? Number(fd.get("quiz_id")) : null,
        qtype: "mcq",
        prompt: fd.get("prompt"),
        options: String(fd.get("options")).split(",").map((s) => s.trim()).filter(Boolean),
        correct_answer: fd.get("correct_answer")
      });
      renderFacultyQuizzes(body);
    });
  }

  async function renderFacultyGradebook(body) {
    const gb = (await API.getFacultyGradebook()).gradebook || [];
    body.innerHTML = `
      <div class="lms-item-top" style="margin-bottom:0.75rem;">
        <h4>Class Gradebook</h4>
        <a class="btn btn-teal btn-sm" href="${API.gradebookExportUrl()}" target="_blank" rel="noopener">Export CSV</a>
      </div>
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>Reg No</th><th>Student</th><th>Assignments</th><th>Quizzes</th><th>Total</th><th>%</th></tr></thead>
          <tbody>
            ${gb.map((r) => `<tr><td>${esc(r.registration_number)}</td><td>${esc(r.full_name)}</td><td>${r.assignment_score}/${r.assignment_max}</td><td>${r.quiz_score}/${r.quiz_max}</td><td><strong>${r.total_score}/${r.total_max}</strong></td><td>${r.percentage}%</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderFacultyReflections(body) {
    const ana = await API.getReflectionAnalytics();
    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Total Entries</h4><div class="lms-kpi is-teal">${ana.total_entries}</div></div>
        <div class="lms-card"><h4>Private (Protected)</h4><div class="lms-kpi is-teal">${ana.private_count}</div></div>
        <div class="lms-card"><h4>Shared with Faculty</h4><div class="lms-kpi is-teal">${ana.shared_count}</div></div>
      </div>
      <h4>Shared Student Reflections &amp; Concerns</h4>
      <div class="lms-list">
        ${(ana.shared_entries || []).map((e) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(e.title)}</strong> <span class="lms-status-pill">${esc(e.entry_type)}</span> <span class="lms-status-pill">${esc(e.category)}</span> <span class="lms-status-pill is-warn">${esc(e.status || "open")}</span></div>
              <span class="lms-meta">${esc(e.student_name)} (${esc(e.student_identifier)})</span>
            </div>
            <p style="margin:0.25rem 0;">${esc(e.content)}</p>
            ${e.faculty_response ? `<p class="lms-meta"><strong>Faculty Response:</strong> ${esc(e.faculty_response)}</p>` : ""}
            <form class="fac-ref-resp-form" data-id="${e.id}" style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-top:0.45rem;">
              <select name="status" style="padding:0.35rem;border:1px solid #cbd5e1;border-radius:8px;">
                <option value="Submitted" ${(e.status || "Submitted") === "Submitted" ? "selected" : ""}>Submitted</option>
                <option value="Under Review" ${e.status === "Under Review" ? "selected" : ""}>Under Review</option>
                <option value="Assigned" ${e.status === "Assigned" ? "selected" : ""}>Assigned</option>
                <option value="In Progress" ${e.status === "In Progress" ? "selected" : ""}>In Progress</option>
                <option value="Resolved" ${e.status === "Resolved" ? "selected" : ""}>Resolved</option>
                <option value="Closed" ${e.status === "Closed" ? "selected" : ""}>Closed</option>
              </select>
              <input type="text" name="faculty_response" value="${esc(e.faculty_response || "")}" placeholder="Write response to student..." style="flex:1;min-width:180px;padding:0.35rem;border:1px solid #cbd5e1;border-radius:8px;" />
              <button type="submit" class="btn btn-teal btn-sm">Update</button>
            </form>
          </div>
        `).join("") || `<p class="lms-meta">No shared reflections yet.</p>`}
      </div>
    `;
    body.querySelectorAll(".fac-ref-resp-form").forEach((f) => {
      f.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(f);
        await API.respondToReflection(f.dataset.id, { status: fd.get("status"), faculty_response: fd.get("faculty_response") });
        renderFacultyReflections(body);
      });
    });
  }

  async function renderMessagesTab(body, role) {
    const msgs = (await API.listMessages()).messages || [];
    body.innerHTML = `
      <form id="shared-msg-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>${role === "student" ? "Ask Faculty a Question" : "Reply to Student"}</h4>
        <div class="lms-form-grid">
          ${role !== "student" ? `<label class="form-field"><span>Student Reg No</span><input type="text" name="student_identifier" placeholder="e.g., 2026CSE001" required /></label>` : ""}
          <label class="form-field"><span>Subject</span><input type="text" name="subject" required /></label>
        </div>
        <label class="form-field"><span>Message</span><textarea name="message" rows="2" required></textarea></label>
        <div class="lms-actions"><button type="submit" class="btn btn-primary btn-sm">Send Message</button></div>
        <p class="access-feedback" hidden></p>
      </form>
      <div class="lms-list">
        ${msgs.map((m) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(m.subject)}</strong> <span class="lms-status-pill ${m.is_resolved ? "is-ok" : "is-warn"}">${m.is_resolved ? "Resolved" : m.sender_role}</span></div>
              <span class="lms-meta">${esc(m.sender_name)} · ${fmtDate(m.created_at)}</span>
            </div>
            <p style="margin:0.25rem 0 0;font-size:0.88rem;">${esc(m.message)}</p>
            ${role !== "student" && !m.is_resolved ? `<div class="lms-actions"><button type="button" class="btn btn-outline btn-sm msg-resolve-btn" data-id="${m.id}">Mark Resolved</button></div>` : ""}
          </div>
        `).join("") || `<p class="lms-meta">No messages yet.</p>`}
      </div>
    `;
    document.getElementById("shared-msg-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fb = e.target.querySelector(".access-feedback");
      try {
        await API.sendMessage({
          student_identifier: fd.get("student_identifier") || undefined,
          subject: fd.get("subject"),
          message: fd.get("message")
        });
        renderMessagesTab(body, role);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
    body.querySelectorAll(".msg-resolve-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.resolveMessage(b.dataset.id);
        renderMessagesTab(body, role);
      });
    });
  }

  async function renderCalendarTab(body, canEdit) {
    const events = (await API.listEvents()).events || [];
    body.innerHTML = `
      ${canEdit ? `
        <form id="cal-event-form" class="lms-card" style="margin-bottom:1rem;">
          <h4>Add Academic Calendar Event</h4>
          <div class="lms-form-grid">
            <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
            <label class="form-field"><span>Date</span><input type="date" name="event_date" required /></label>
            <label class="form-field"><span>Type</span><select name="event_type"><option value="academic">Academic</option><option value="exam">Exam</option><option value="deadline">Deadline</option><option value="holiday">Holiday</option></select></label>
          </div>
          <label class="form-field"><span>Description</span><textarea name="description" rows="2"></textarea></label>
          <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Add Event</button></div>
        </form>
      ` : ""}
      <div class="lms-list">
        ${events.map((ev) => `
          <div class="lms-item">
            <div class="lms-item-top">
              <div><strong>${esc(ev.title)}</strong> <span class="lms-status-pill">${esc(ev.event_type)}</span></div>
              <span class="lms-meta">${esc(String(ev.event_date).slice(0, 10))}</span>
            </div>
            <p style="margin:0.25rem 0 0;font-size:0.88rem;">${esc(ev.description || "")}</p>
            ${canEdit ? `<div class="lms-actions"><button type="button" class="btn btn-outline btn-sm cal-del-btn" data-id="${ev.id}">Delete</button></div>` : ""}
          </div>
        `).join("") || `<p class="lms-meta">No upcoming academic events.</p>`}
      </div>
    `;
    const form = document.getElementById("cal-event-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        await API.createEvent({ title: fd.get("title"), event_date: fd.get("event_date"), event_type: fd.get("event_type"), description: fd.get("description") });
        renderCalendarTab(body, canEdit);
      });
    }
    body.querySelectorAll(".cal-del-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.deleteEvent(b.dataset.id);
        renderCalendarTab(body, canEdit);
      });
    });
  }

  async function renderFacultyComms(body) {
    const anns = (await API.listAnnouncements()).announcements || [];
    body.innerHTML = `
      <form id="fac-ann-form" class="lms-card" style="margin-bottom:1rem;">
        <h4>Post Announcement</h4>
        <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
        <label class="form-field"><span>Message</span><textarea name="body" rows="2" required></textarea></label>
        <div class="lms-actions"><button type="submit" class="btn btn-teal btn-sm">Publish Announcement</button></div>
      </form>
      <div class="lms-list">
        ${anns.map((a) => `<div class="lms-item"><div class="lms-item-top"><strong>${esc(a.title)}</strong><button type="button" class="btn btn-outline btn-sm fac-del-ann" data-id="${a.id}">Delete</button></div><p class="lms-meta">${fmtDate(a.created_at)}</p><p style="margin:0.25rem 0 0;">${esc(a.body)}</p></div>`).join("")}
      </div>
    `;
    document.getElementById("fac-ann-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.createAnnouncement({ course_id: 1, title: fd.get("title"), body: fd.get("body") });
      renderFacultyComms(body);
    });
    body.querySelectorAll(".fac-del-ann").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.deleteAnnouncement(b.dataset.id);
        renderFacultyComms(body);
      });
    });
  }

  /* ==================== ADMIN PORTAL ==================== */
  async function renderAdminHub() {
    const token = ++adminRenderToken;
    const root = document.getElementById("admin-lms-root");
    if (!root) return;

    const tabs = [
      ["accounts", "Accounts"],
      ["courses", "Courses & Classes"],
      ["reports", "Reports & Settings"],
      ["logs", "Audit Logs"],
      ["security", "Password"]
    ];

    root.innerHTML = `
      <div class="lms-header">
        <div>
          <span class="portal-pill pill-indigo">EduAgent UHV Admin Portal</span>
          <h2 style="margin:0.35rem 0 0;">Institutional Management &amp; Governance</h2>
        </div>
        <span class="lms-meta">Signed in as <strong>${esc(currentUser?.identifier)}</strong></span>
      </div>
      <div class="lms-tabs">
        ${tabs.map(([id, label]) => `<button type="button" class="lms-tab${activeAdminTab === id ? " is-active" : ""}" data-adm-tab="${id}">${esc(label)}</button>`).join("")}
      </div>
      <div id="adm-lms-body"><p class="lms-meta">Loading...</p></div>
    `;

    root.querySelectorAll("[data-adm-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeAdminTab = btn.dataset.admTab;
        renderAdminHub();
      });
    });

    const body = document.getElementById("adm-lms-body");
    try {
      const subBody = document.createElement("div");
      if (activeAdminTab === "accounts") await renderAdminAccounts(subBody);
      else if (activeAdminTab === "courses") await renderAdminCourses(subBody);
      else if (activeAdminTab === "reports") await renderAdminReports(subBody);
      else if (activeAdminTab === "logs") await renderAdminLogs(subBody);
      else if (activeAdminTab === "security") renderPasswordTab(subBody);
      if (token !== adminRenderToken) return;
      body.replaceChildren(...subBody.childNodes);
    } catch (err) {
      if (token !== adminRenderToken) return;
      body.innerHTML = `<p class="access-feedback is-error">${esc(err.message)}</p>`;
    }
  }

  async function renderAdminAccounts(body) {
    const accounts = (await API.adminListAccounts()).accounts || [];
    body.innerHTML = `
      <form id="adm-create-acc" class="lms-card" style="margin-bottom:1rem;">
        <h4>Create Student / Faculty Account</h4>
        <div class="lms-form-grid">
          <label class="form-field"><span>Identifier (Reg No / Fac ID)</span><input type="text" name="identifier" required /></label>
          <label class="form-field"><span>Role</span><select name="role"><option value="student">Student</option><option value="faculty">Faculty</option></select></label>
          <label class="form-field"><span>Full Name</span><input type="text" name="full_name" required /></label>
          <label class="form-field"><span>Initial Password (8+ chars)</span><input type="password" name="password" minlength="8" required /></label>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Create Account</button>
        <p class="access-feedback" hidden></p>
      </form>
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>ID</th><th>Name</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${accounts.map((a) => `
              <tr>
                <td><strong>${esc(a.identifier)}</strong></td>
                <td>${esc(a.full_name)}</td>
                <td>${esc(a.role)}</td>
                <td><span class="lms-status-pill ${a.is_active ? "is-ok" : "is-bad"}">${a.is_active ? "Active" : "Disabled"}</span></td>
                <td>
                  ${a.role !== "admin" ? `<button type="button" class="btn btn-outline btn-sm adm-toggle" data-id="${esc(a.identifier)}" data-next="${!a.is_active}">${a.is_active ? "Disable" : "Activate"}</button>` : ""}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById("adm-create-acc").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fb = e.target.querySelector(".access-feedback");
      try {
        await API.adminCreateAccount({
          identifier: fd.get("identifier"),
          role: fd.get("role"),
          full_name: fd.get("full_name"),
          password: fd.get("password")
        });
        renderAdminAccounts(body);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
    body.querySelectorAll(".adm-toggle").forEach((b) => {
      b.addEventListener("click", async () => {
        await API.adminToggleStatus(b.dataset.id, b.dataset.next === "true");
        renderAdminAccounts(body);
      });
    });
  }

  async function renderAdminCourses(body) {
    const [coursesData, classesData] = await Promise.all([API.adminListCourses(), API.adminListClasses()]);
    const courses = coursesData.courses || [];
    const classes = classesData.classes || [];
    body.innerHTML = `
      <div class="lms-grid">
        <form id="adm-course-form" class="lms-card">
          <h4>Create Course</h4>
          <label class="form-field"><span>Code</span><input type="text" name="code" required /></label>
          <label class="form-field"><span>Title</span><input type="text" name="title" required /></label>
          <button type="submit" class="btn btn-primary btn-sm" style="margin-top:0.5rem;">Add Course</button>
        </form>
        <form id="adm-class-form" class="lms-card">
          <h4>Create Class Section</h4>
          <label class="form-field"><span>Course</span><select name="course_id">${courses.map((c) => `<option value="${c.id}">${esc(c.code)} - ${esc(c.title)}</option>`).join("")}</select></label>
          <label class="form-field"><span>Section Name</span><input type="text" name="name" placeholder="e.g., CSE-CORE B" required /></label>
          <button type="submit" class="btn btn-primary btn-sm" style="margin-top:0.5rem;">Add Section</button>
        </form>
      </div>
      <h4>Class Sections &amp; Allocations</h4>
      <div class="lms-list" style="margin-bottom:1rem;">
        ${classes.map((c) => `
          <div class="lms-item">
            <strong>${esc(c.course_code)} — ${esc(c.name)}</strong>
            <p class="lms-meta">Faculty: ${(c.faculty || []).map((f) => `${esc(f.full_name)} (${esc(f.identifier)})`).join(", ") || "None"} · Students (${(c.students || []).length}): ${(c.students || []).map((s) => esc(s.identifier)).join(", ") || "None"}</p>
          </div>
        `).join("")}
      </div>
      <div class="lms-grid">
        <form id="adm-alloc-fac-form" class="lms-card">
          <h4>Assign Faculty to Section</h4>
          <label class="form-field"><span>Section</span><select name="class_id">${classes.map((c) => `<option value="${c.id}">${esc(c.course_code)} - ${esc(c.name)}</option>`).join("")}</select></label>
          <label class="form-field"><span>Faculty ID</span><input type="text" name="identifier" placeholder="e.g., FAC001" required /></label>
          <button type="submit" class="btn btn-primary btn-sm" style="margin-top:0.5rem;">Assign Faculty</button>
        </form>
        <form id="adm-enroll-stu-form" class="lms-card">
          <h4>Enroll Student in Section</h4>
          <label class="form-field"><span>Section</span><select name="class_id">${classes.map((c) => `<option value="${c.id}">${esc(c.course_code)} - ${esc(c.name)}</option>`).join("")}</select></label>
          <label class="form-field"><span>Student Reg No</span><input type="text" name="identifier" placeholder="e.g., 2026CSE001" required /></label>
          <button type="submit" class="btn btn-primary btn-sm" style="margin-top:0.5rem;">Enroll Student</button>
        </form>
      </div>
    `;
    document.getElementById("adm-course-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.adminCreateCourse({ code: fd.get("code"), title: fd.get("title") });
      renderAdminCourses(body);
    });
    document.getElementById("adm-class-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.adminCreateClass({ course_id: Number(fd.get("course_id")), name: fd.get("name") });
      renderAdminCourses(body);
    });
    document.getElementById("adm-alloc-fac-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.adminAllocateFaculty({ class_id: Number(fd.get("class_id")), identifier: fd.get("identifier") });
      renderAdminCourses(body);
    });
    document.getElementById("adm-enroll-stu-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await API.adminEnrollStudent({ class_id: Number(fd.get("class_id")), identifier: fd.get("identifier") });
      renderAdminCourses(body);
    });
  }

  async function renderAdminReports(body) {
    const [rep, sets] = await Promise.all([API.adminGetReports(), API.adminListSettings()]);
    body.innerHTML = `
      <div class="lms-grid">
        <div class="lms-card"><h4>Users</h4><div class="lms-kpi">${rep.users.total}</div><p class="lms-meta">Students: ${rep.users.students} · Faculty: ${rep.users.faculty}</p></div>
        <div class="lms-card"><h4>Materials &amp; Assignments</h4><div class="lms-kpi">${rep.academics.materials} / ${rep.academics.assignments}</div><p class="lms-meta">Submissions: ${rep.academics.submissions}</p></div>
        <div class="lms-card"><h4>Quizzes &amp; Attempts</h4><div class="lms-kpi">${rep.academics.quizzes} / ${rep.academics.quiz_attempts}</div></div>
        <div class="lms-card"><h4>Reflections</h4><div class="lms-kpi">${rep.academics.reflections_total}</div><p class="lms-meta">Private Protected: ${rep.academics.reflections_private}</p></div>
      </div>
      <h4>System Settings</h4>
      <div class="lms-list">
        ${(sets.settings || []).map((s) => `<div class="lms-item"><strong>${esc(s.key)}</strong>: ${esc(s.value)}</div>`).join("")}
      </div>
    `;
  }

  async function renderAdminLogs(body) {
    const logs = (await API.adminGetAuditLogs()).logs || [];
    body.innerHTML = `
      <div class="lms-table-wrap">
        <table class="lms-table">
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
          <tbody>
            ${logs.map((l) => `<tr><td>${fmtDate(l.created_at)}</td><td>${esc(l.actor)}</td><td>${esc(l.action)}</td><td>${esc(l.target)}</td><td>${esc(l.details)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderPasswordTab(body) {
    body.innerHTML = `
      <form id="shared-pw-form" class="lms-card" style="max-width:440px;">
        <h4>Change Account Password</h4>
        <label class="form-field"><span>Current Password</span><input type="password" name="current_password" required /></label>
        <label class="form-field"><span>New Password (8+ chars)</span><input type="password" name="new_password" minlength="8" required /></label>
        <div class="lms-actions"><button type="submit" class="btn btn-primary btn-sm">Update Password</button></div>
        <p class="access-feedback" hidden></p>
      </form>
    `;
    document.getElementById("shared-pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fb = e.target.querySelector(".access-feedback");
      try {
        await API.changePassword(fd.get("current_password"), fd.get("new_password"));
        e.target.reset();
        showNotice(fb, "Password updated successfully.", false);
      } catch (err) {
        showNotice(fb, err.message, true);
      }
    });
  }

  window.LMS_UI = {
    async onSessionReady(user) {
      currentUser = user;
      if (user.role === "student") await renderStudentHub();
      else if (user.role === "faculty") await renderFacultyHub();
      else if (user.role === "admin") await renderAdminHub();
    },
    onLogout() {
      currentUser = null;
      activeConvId = null;
      activeQuizTake = null;
      ["student-lms-root", "faculty-lms-root", "admin-lms-root"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.replaceChildren();
      });
    }
  };
})();

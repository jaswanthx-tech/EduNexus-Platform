/**
 * Version 2.0 real backend authentication (Student, Faculty, Admin — no CAPTCHA),
 * role-based view gating, and Faculty Student Search/Edit synchronisation.
 */
(() => {
  "use strict";

  const API = window.PORTAL_API;
  const BRIDGE = window.PORTAL_V2_BRIDGE;
  if (!API || !BRIDGE) return;

  let activeEditedStudent = null;

  function showEl(id, visible) {
    const node = document.getElementById(id);
    if (node) node.hidden = !visible;
  }

  function setFeedback(id, msg, isError = false) {
    const node = document.getElementById(id);
    if (!node) return;
    node.hidden = !msg;
    node.className = `access-feedback${isError ? " is-error" : " is-success"}`;
    node.textContent = msg;
  }

  function resetAllGates() {
    showEl("student-auth-gate", true);
    showEl("student-portal-content", false);
    showEl("faculty-auth-gate", true);
    showEl("faculty-portal-content", false);
    showEl("admin-auth-gate", true);
    showEl("admin-portal-content", false);
  }

  async function hydrateSession(throwOnError = false) {
    try {
      const me = await API.getMe();
      BRIDGE.setUser(me);
      resetAllGates();

      if (me.role === "student") {
        const payload = await API.getStudentPortal();
        BRIDGE.applyStudentPayload(payload);
        showEl("student-auth-gate", false);
        showEl("student-portal-content", true);
      } else if (me.role === "faculty") {
        const payload = await API.getFacultyPortal();
        BRIDGE.applyFacultyPayload(payload);
        showEl("faculty-auth-gate", false);
        showEl("faculty-portal-content", true);
        await runStudentSearch("");
      } else if (me.role === "admin") {
        showEl("admin-auth-gate", false);
        showEl("admin-portal-content", true);
      }

      if (window.LMS_UI && typeof window.LMS_UI.onSessionReady === "function") {
        await window.LMS_UI.onSessionReady(me);
      }
    } catch (err) {
      BRIDGE.clearSession();
      resetAllGates();
      if (window.LMS_UI && typeof window.LMS_UI.onLogout === "function") {
        window.LMS_UI.onLogout();
      }
      if (throwOnError) throw err;
    }
  }

  function bindLoginForms() {
    const stuForm = document.getElementById("student-login-form");
    if (stuForm) {
      stuForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const reg = document.getElementById("student-reg-no").value.trim();
        const pw = document.getElementById("student-login-password").value;
        if (!reg || !pw) {
          setFeedback("student-login-feedback", "Please enter both Registration Number and Password.", true);
          return;
        }
        try {
          setFeedback("student-login-feedback", "", false);
          await API.studentLogin(reg, pw);
          document.getElementById("student-login-password").value = "";
          await hydrateSession(true);
          BRIDGE.setActivePortal("student");
        } catch (err) {
          setFeedback("student-login-feedback", err.message, true);
        }
      });
    }

    const facForm = document.getElementById("faculty-login-form");
    if (facForm) {
      facForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fno = document.getElementById("faculty-no").value.trim();
        const pw = document.getElementById("faculty-login-password").value;
        if (!fno || !pw) {
          setFeedback("faculty-login-feedback", "Please enter both Faculty Number and Password.", true);
          return;
        }
        try {
          setFeedback("faculty-login-feedback", "", false);
          await API.facultyLogin(fno, pw);
          document.getElementById("faculty-login-password").value = "";
          await hydrateSession(true);
          BRIDGE.setActivePortal("faculty");
        } catch (err) {
          setFeedback("faculty-login-feedback", err.message, true);
        }
      });
    }

    const admForm = document.getElementById("admin-login-form");
    if (admForm) {
      admForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const aid = document.getElementById("admin-id").value.trim();
        const pw = document.getElementById("admin-login-password").value;
        if (!aid || !pw) {
          setFeedback("admin-login-feedback", "Please enter both Admin ID and Password.", true);
          return;
        }
        try {
          setFeedback("admin-login-feedback", "", false);
          await API.adminLogin(aid, pw);
          document.getElementById("admin-login-password").value = "";
          await hydrateSession(true);
          BRIDGE.setActivePortal("admin");
        } catch (err) {
          setFeedback("admin-login-feedback", err.message, true);
        }
      });
    }

    const logoutBtn = document.getElementById("global-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        try {
          await API.logout();
        } catch {
          // Proceed clearing local UI state
        }
        activeEditedStudent = null;
        showEl("faculty-student-editor-card", false);
        BRIDGE.clearSession();
        resetAllGates();
        if (window.LMS_UI && typeof window.LMS_UI.onLogout === "function") {
          window.LMS_UI.onLogout();
        }
        BRIDGE.setActivePortal("home");
      });
    }
  }

  function getMetric(data, label) {
    const found = (data.metrics || []).find((m) => m.label === label);
    return found ? found.value : "";
  }

  function setMetric(data, label, value) {
    data.metrics = data.metrics || [];
    const found = data.metrics.find((m) => m.label === label);
    if (found) {
      found.value = value;
    } else if (value) {
      data.metrics.push({ label, value });
    }
  }

  async function runStudentSearch(query) {
    const resultsBox = document.getElementById("faculty-student-results");
    if (!resultsBox) return;
    resultsBox.replaceChildren();
    try {
      const data = await API.searchStudents(query);
      if (!data.students || data.students.length === 0) {
        const empty = document.createElement("p");
        empty.className = "section-hint";
        empty.textContent = query ? `No student found matching "${query}".` : "No student records in database yet.";
        resultsBox.appendChild(empty);
        return;
      }
      for (const stu of data.students) {
        const card = document.createElement("article");
        card.className = "student-result-card";

        const title = document.createElement("h4");
        title.textContent = `${stu.full_name} (${stu.registration_number})`;
        const meta = document.createElement("p");
        meta.className = "student-result-meta";
        const ts = stu.updated_at ? new Date(stu.updated_at).toLocaleString() : "—";
        meta.textContent = `Dept: ${stu.department || "—"} · CGPA: ${stu.current_cgpa || "—"} → ${stu.target_cgpa || "—"} · Updated: ${ts}`;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-outline btn-sm";
        btn.textContent = "View & Edit Record";
        btn.addEventListener("click", () => openStudentEditor(stu.registration_number));

        card.append(title, meta, btn);
        resultsBox.appendChild(card);
      }
    } catch (err) {
      const p = document.createElement("p");
      p.className = "access-feedback is-error";
      p.textContent = err.message;
      resultsBox.appendChild(p);
    }
  }

  async function openStudentEditor(regNo) {
    try {
      const rec = await API.getStudentRecord(regNo);
      activeEditedStudent = rec;
      const d = rec.student_data || {};

      document.getElementById("faculty-editing-title").textContent = `Editing: ${d.fullName || rec.full_name} (${rec.registration_number})`;
      const ts = rec.updated_at ? new Date(rec.updated_at).toLocaleString() : "—";
      document.getElementById("faculty-editing-meta").textContent = `Last updated: ${ts}${rec.updated_by_name ? ` by ${rec.updated_by_name}` : ""}`;

      document.getElementById("fe-fullname").value = d.fullName || rec.full_name || "";
      document.getElementById("fe-dept").value = getMetric(d, "Department");
      document.getElementById("fe-root").value = getMetric(d, "Root / Home");
      document.getElementById("fe-cgpa").value = getMetric(d, "Current CGPA");
      document.getElementById("fe-target-cgpa").value = getMetric(d, "Target CGPA");
      document.getElementById("fe-hackathon").value = getMetric(d, "Hackathon");
      document.getElementById("fe-tagline").value = d.tagline || "";
      document.getElementById("fe-new-achievement").value = "";
      document.getElementById("faculty-student-save-feedback").textContent = "";

      showEl("faculty-student-editor-card", true);
    } catch (err) {
      alert(err.message);
    }
  }

  function bindFacultyStudentManager() {
    const searchForm = document.getElementById("faculty-student-search-form");
    if (searchForm) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const q = document.getElementById("faculty-student-search-input").value.trim();
        runStudentSearch(q);
      });
    }

    const closeBtn = document.getElementById("faculty-close-student-editor");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        activeEditedStudent = null;
        showEl("faculty-student-editor-card", false);
      });
    }

    const editForm = document.getElementById("faculty-student-edit-form");
    if (editForm) {
      editForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!activeEditedStudent) return;

        const d = activeEditedStudent.student_data || {};
        d.fullName = document.getElementById("fe-fullname").value.trim();
        d.tagline = document.getElementById("fe-tagline").value.trim();
        setMetric(d, "Department", document.getElementById("fe-dept").value.trim());
        setMetric(d, "Root / Home", document.getElementById("fe-root").value.trim());
        setMetric(d, "Current CGPA", document.getElementById("fe-cgpa").value.trim());
        setMetric(d, "Target CGPA", document.getElementById("fe-target-cgpa").value.trim());
        setMetric(d, "Hackathon", document.getElementById("fe-hackathon").value.trim());

        const newAch = document.getElementById("fe-new-achievement").value.trim();
        if (newAch) {
          d.achievements = d.achievements || [];
          d.achievements.push({
            id: `ach-${Date.now()}`,
            icon: "🏅",
            tag: "Faculty Verified",
            title: newAch,
            impact: "Added by authorized faculty via the shared database.",
            detail: `Recorded in official portfolio for ${activeEditedStudent.registration_number}.`
          });
        }

        const fb = document.getElementById("faculty-student-save-feedback");
        try {
          const res = await API.saveStudentRecord(activeEditedStudent.registration_number, d);
          document.getElementById("fe-new-achievement").value = "";
          fb.className = "assignment-save-note is-saved";
          fb.textContent = `Saved to database at ${new Date(res.updated_at).toLocaleString()}! Changes now reflect in Student Portal.`;
          document.getElementById("faculty-editing-meta").textContent = `Last updated: ${new Date(res.updated_at).toLocaleString()} by ${res.updated_by_name}`;
          await runStudentSearch(document.getElementById("faculty-student-search-input").value.trim());
        } catch (err) {
          fb.className = "access-feedback is-error";
          fb.textContent = err.message;
        }
      });
    }
  }

  async function initV2() {
    bindLoginForms();
    bindFacultyStudentManager();
    await hydrateSession();
  }

  initV2();
})();

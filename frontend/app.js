(() => {
  "use strict";

  const DEFAULT_DATA = window.PORTAL_DATA;
  const DATA_STORAGE_KEY = "sf_portal_state_v2";
  const LEARNING_STORAGE_KEY = "sf_portal_learning_v1";
  const PASS_STORAGE_KEY = "sf_portal_pass_hash_v2";
  const SESSION_UNLOCK_KEY = "sf_portal_unlocked_v2";

  const DEFAULT_SHA256_HASH = "14f3591dcaf7031aaf9c62c60e34af4dfc38dcc5c4b4fa735ec83f2ad4503cc0";
  const DEFAULT_FALLBACK_HASH = "b167403daf92d791";

  let activeState = loadState();
  let learningState = loadLearningState();
  let isUnlocked = loadSessionUnlocked();
  const openAssignmentIds = new Set();

  /**
   * Deep-clone plain JSON data safely.
   */
  function cloneData(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Deterministic SHA-256 hex digest with pure-JS fallback for non-HTTPS file:// contexts.
   */
  async function hashPassword(password) {
    const input = `sf-portal::${password}`;
    if (window.crypto && window.crypto.subtle && window.isSecureContext) {
      const bytes = new TextEncoder().encode(input);
      const buf = await window.crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    // Lightweight deterministic fallback hash when crypto.subtle is unavailable on file://
    let h1 = 0x811c9dc5;
    let h2 = 0xdeadbeef;
    for (let i = 0; i < input.length; i += 1) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
    }
    return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
  }

  async function getExpectedHash() {
    try {
      const saved = localStorage.getItem(PASS_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // Ignore storage read issues
    }
    return window.crypto && window.crypto.subtle && window.isSecureContext
      ? DEFAULT_SHA256_HASH
      : DEFAULT_FALLBACK_HASH;
  }

  function loadSessionUnlocked() {
    try {
      return sessionStorage.getItem(SESSION_UNLOCK_KEY) === "true";
    } catch {
      return false;
    }
  }

  function setSessionUnlocked(unlocked) {
    isUnlocked = unlocked;
    try {
      sessionStorage.setItem(SESSION_UNLOCK_KEY, String(unlocked));
    } catch {
      // Ignore sessionStorage errors
    }
  }

  function loadState() {
    const base = {
      student: cloneData(DEFAULT_DATA.STUDENT_DATA),
      faculty: cloneData(DEFAULT_DATA.FACULTY_DATA)
    };
    try {
      const raw = localStorage.getItem(DATA_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      return {
        student: { ...base.student, ...(parsed.student || {}) },
        faculty: { ...base.faculty, ...(parsed.faculty || {}) }
      };
    } catch {
      return base;
    }
  }

  let v2CurrentUser = null;

  function saveState() {
    if (v2CurrentUser && v2CurrentUser.role === "faculty" && window.PORTAL_API) {
      window.PORTAL_API.saveFacultyPortal(activeState.faculty).catch(() => {});
      return;
    }
    try {
      localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(activeState));
    } catch {
      // Ignore storage quota errors
    }
  }

  function resetAllData() {
    activeState = {
      student: cloneData(DEFAULT_DATA.STUDENT_DATA),
      faculty: cloneData(DEFAULT_DATA.FACULTY_DATA)
    };
    try {
      localStorage.removeItem(DATA_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  /**
   * Learning & Assignments Workspace state (strictly isolated in sf_portal_learning_v1).
   */
  function buildDefaultLearningState() {
    const learning = DEFAULT_DATA.LEARNING_DATA || { sessions: [], assignments: [] };
    const records = {};
    for (const def of learning.assignments || []) {
      const completed = Boolean(def.defaultCompleted);
      records[def.id] = {
        completed,
        updatedAt: completed ? "Pre-filled from portfolio & session analysis" : "",
        answer: cloneData(def.defaultAnswer || {})
      };
    }
    return {
      activeSessionId: learning.sessions?.[0]?.id || "session-1-2",
      filterStatus: "all",
      records
    };
  }

  function sanitizeArrayOfObjects(candidate, fallback, allowedKeys) {
    if (!Array.isArray(candidate)) return cloneData(fallback);
    return candidate
      .filter((item) => item && typeof item === "object" && !Array.isArray(item))
      .map((item) => {
        const clean = {};
        for (const key of allowedKeys) {
          clean[key] = typeof item[key] === "string" ? item[key] : String(item[key] ?? "");
        }
        return clean;
      });
  }

  function sanitizeLearningAnswer(def, rawAnswer) {
    const fallback = cloneData(def.defaultAnswer || {});
    if (!rawAnswer || typeof rawAnswer !== "object" || Array.isArray(rawAnswer)) {
      return fallback;
    }

    if (def.kind === "batchmate_notes") {
      return {
        summaryNote: typeof rawAnswer.summaryNote === "string" ? rawAnswer.summaryNote : fallback.summaryNote,
        entries: sanitizeArrayOfObjects(rawAnswer.entries, fallback.entries, ["name", "details"])
      };
    }

    if (def.kind === "reflection_and_table") {
      const clean = { rows: sanitizeArrayOfObjects(rawAnswer.rows, fallback.rows, ["col1", "col2", "col3"]) };
      for (const f of def.fields || []) {
        clean[f.key] = typeof rawAnswer[f.key] === "string" ? rawAnswer[f.key] : (fallback[f.key] || "");
      }
      return clean;
    }

    if (def.kind === "assignment_3_1") {
      return {
        items: sanitizeArrayOfObjects(rawAnswer.items, fallback.items, ["item", "rightUnderstanding", "relationship", "physicalFacility"]),
        timeLogs: sanitizeArrayOfObjects(rawAnswer.timeLogs, fallback.timeLogs, ["activity", "totalHours", "rightUnderstandingHours", "relationshipHours", "physicalFacilityHours"]),
        conclusions: typeof rawAnswer.conclusions === "string" ? rawAnswer.conclusions : (fallback.conclusions || "")
      };
    }

    if (def.kind === "needs_table") {
      return {
        rows: sanitizeArrayOfObjects(rawAnswer.rows, fallback.rows, ["need", "belongsTo", "timeType", "notes"]),
        conclusion: typeof rawAnswer.conclusion === "string" ? rawAnswer.conclusion : (fallback.conclusion || "")
      };
    }

    const clean = {};
    for (const f of def.fields || []) {
      clean[f.key] = typeof rawAnswer[f.key] === "string" ? rawAnswer[f.key] : (fallback[f.key] || "");
    }
    return clean;
  }

  function loadLearningState() {
    const base = buildDefaultLearningState();
    const learning = DEFAULT_DATA.LEARNING_DATA || { sessions: [], assignments: [] };
    try {
      const raw = localStorage.getItem(LEARNING_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return base;

      const validSessionIds = new Set((learning.sessions || []).map((s) => s.id));
      if (typeof parsed.activeSessionId === "string" && validSessionIds.has(parsed.activeSessionId)) {
        base.activeSessionId = parsed.activeSessionId;
      }
      if (parsed.filterStatus === "all" || parsed.filterStatus === "pending" || parsed.filterStatus === "completed") {
        base.filterStatus = parsed.filterStatus;
      }
      if (parsed.records && typeof parsed.records === "object" && !Array.isArray(parsed.records)) {
        for (const def of learning.assignments || []) {
          const savedRec = parsed.records[def.id];
          if (savedRec && typeof savedRec === "object" && !Array.isArray(savedRec)) {
            base.records[def.id] = {
              completed: Boolean(savedRec.completed),
              updatedAt: typeof savedRec.updatedAt === "string" ? savedRec.updatedAt : "",
              answer: sanitizeLearningAnswer(def, savedRec.answer)
            };
          }
        }
      }
      return base;
    } catch {
      return base;
    }
  }

  let learningAutosaveTimer = null;

  function saveLearningState() {
    if (learningAutosaveTimer) {
      clearTimeout(learningAutosaveTimer);
      learningAutosaveTimer = null;
    }
    if (v2CurrentUser && v2CurrentUser.role === "student" && window.PORTAL_API) {
      window.PORTAL_API.saveStudentLearning(learningState).catch(() => {});
      return;
    }
    try {
      localStorage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(learningState));
    } catch {
      // Ignore storage quota errors safely
    }
  }

  function scheduleLearningAutosave(rec, noteEl) {
    if (!isUnlocked) return;
    if (rec) {
      rec.updatedAt = new Date().toLocaleString();
    }
    if (noteEl && rec) {
      noteEl.className = "assignment-save-note is-saved";
      noteEl.textContent = `Autosaved: ${rec.updatedAt}`;
    }
    if (learningAutosaveTimer) clearTimeout(learningAutosaveTimer);
    learningAutosaveTimer = setTimeout(() => {
      saveLearningState();
    }, 200);
  }

  function resetLearningState() {
    learningState = buildDefaultLearningState();
    openAssignmentIds.clear();
    try {
      localStorage.removeItem(LEARNING_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  function getInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "BM";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  /**
   * Section registry describing how each block collection is structured and edited.
   */
  const SECTION_CONFIG = {
    "student.personalBlocks": {
      label: "Personal Detail Block",
      kind: "details",
      defaultIcon: "📝",
      getList: () => activeState.student.personalBlocks
    },
    "student.batchmates": {
      label: "Batchmate Profile",
      kind: "batchmate",
      defaultIcon: "👤",
      getList: () => activeState.student.batchmates
    },
    "student.visionBlocks": {
      label: "Aspiration / Expectation / Hope Block",
      kind: "bullets",
      defaultIcon: "✨",
      getList: () => activeState.student.visionBlocks
    },
    "student.achievements": {
      label: "Achievement Block",
      kind: "achievement",
      defaultIcon: "🏆",
      getList: () => activeState.student.achievements
    },
    "student.reflectionBlocks": {
      label: "Concern / Question Block",
      kind: "bullets",
      defaultIcon: "📌",
      getList: () => activeState.student.reflectionBlocks
    },
    "faculty.profileBlocks": {
      label: "Faculty Profile Block",
      kind: "details",
      defaultIcon: "🏛️",
      getList: () => activeState.faculty.profileBlocks
    },
    "faculty.researchInterests": {
      label: "Research Interest Block",
      kind: "interest",
      defaultIcon: "🔬",
      getList: () => activeState.faculty.researchInterests
    },
    "faculty.publications": {
      label: "Research Publication",
      kind: "publication",
      defaultIcon: "📄",
      getList: () => activeState.faculty.publications
    },
    "faculty.visionBlocks": {
      label: "Teaching & Research Vision Block",
      kind: "bullets",
      defaultIcon: "🌟",
      getList: () => activeState.faculty.visionBlocks
    }
  };

  /**
   * Reusable clickable block builder.
   * Shows Edit & Remove buttons inside the expanded panel ONLY when edit access is unlocked.
   */
  function createClickableBlock({
    id,
    icon = "",
    avatarText = "",
    category = "",
    accent = "",
    title,
    summary,
    cueText = "Click block to view details",
    sectionKey = "",
    itemIndex = -1,
    startOpen = false,
    renderBody
  }) {
    const card = el("article", `info-block${accent ? ` accent-${accent}` : ""}${startOpen ? " is-open" : ""}`);
    const panelId = `panel-${id}-${Math.random().toString(36).slice(2, 6)}`;

    const trigger = el("button", "block-trigger");
    trigger.type = "button";
    trigger.setAttribute("aria-expanded", String(startOpen));
    trigger.setAttribute("aria-controls", panelId);

    const topRow = el("div", "block-top-row");
    const badgeGroup = el("div", "block-badge-group");

    if (avatarText) {
      badgeGroup.appendChild(el("span", "bm-avatar", avatarText));
    } else if (icon) {
      const iconBox = el("span", "block-icon", icon);
      iconBox.setAttribute("aria-hidden", "true");
      badgeGroup.appendChild(iconBox);
    }

    if (category) {
      badgeGroup.appendChild(el("span", "block-category", category));
    }

    const chevron = el("span", "block-chevron", "▾");
    chevron.setAttribute("aria-hidden", "true");

    topRow.append(badgeGroup, chevron);
    trigger.appendChild(topRow);
    trigger.appendChild(el("h3", "block-title", title));

    if (summary) {
      trigger.appendChild(el("p", "block-summary", summary));
    }

    trigger.appendChild(el("span", "click-cue", cueText));

    const panel = el("div", "block-panel");
    panel.id = panelId;
    panel.hidden = !startOpen;
    renderBody(panel);

    if (isUnlocked && sectionKey && itemIndex >= 0) {
      const allowEdit =
        (v2CurrentUser && v2CurrentUser.role === "faculty" && sectionKey.startsWith("faculty.")) ||
        !v2CurrentUser;
      if (allowEdit) {
        const editBar = el("div", "block-edit-bar");
        const editBtn = el("button", "btn btn-outline btn-sm", "Edit Matter");
        editBtn.type = "button";
        editBtn.addEventListener("click", () => openBlockEditor(sectionKey, itemIndex));

        const removeBtn = el("button", "btn btn-danger-outline btn-sm", "Remove Block");
        removeBtn.type = "button";
        removeBtn.addEventListener("click", () => removeBlock(sectionKey, itemIndex, title));

        editBar.append(editBtn, removeBtn);
        panel.appendChild(editBar);
      }
    }

    trigger.addEventListener("click", () => {
      const willOpen = panel.hidden;
      panel.hidden = !willOpen;
      trigger.setAttribute("aria-expanded", String(willOpen));
      card.classList.toggle("is-open", willOpen);
    });

    card.append(trigger, panel);
    return card;
  }

  function appendDetailPairs(container, details) {
    const list = el("ul", "detail-list");
    for (const item of details) {
      const li = el("li", "detail-item");
      li.appendChild(el("span", "detail-item-label", item.label));
      li.appendChild(el("p", "detail-item-value", item.value));
      list.appendChild(li);
    }
    container.appendChild(list);
  }

  function appendBulletItems(container, items) {
    const ul = el("ul", "bullet-list");
    for (const text of items) {
      ul.appendChild(el("li", "", text));
    }
    container.appendChild(ul);
  }

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportUpdatedDataJs() {
    const content = `/**\n * Exported live Student & Faculty Portal data.\n */\n\nwindow.PORTAL_DATA = window.PORTAL_DATA || {};\n\nwindow.PORTAL_DATA.STUDENT_DATA = ${JSON.stringify(activeState.student, null, 2)};\n\nwindow.PORTAL_DATA.FACULTY_DATA = ${JSON.stringify(activeState.faculty, null, 2)};\n`;
    downloadBlob("data.js", content, "application/javascript;charset=utf-8");
  }

  function exportLiveCaseStudyDoc() {
    const s = activeState.student;
    const f = activeState.faculty;

    const renderBlockHtml = (list, kind) =>
      list
        .map((item, idx) => {
          if (kind === "details") {
            const rows = (item.details || [])
              .map((d) => `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</li>`)
              .join("");
            return `<p><strong>${idx + 1}. ${escapeHtml(item.title)}</strong> — ${escapeHtml(item.summary)}</p><ul>${rows}</ul>`;
          }
          if (kind === "bullets") {
            const rows = (item.items || []).map((pt) => `<li>${escapeHtml(pt)}</li>`).join("");
            return `<p><strong>${escapeHtml(item.title)}</strong> — ${escapeHtml(item.subtitle || "")}</p><ul>${rows}</ul>`;
          }
          if (kind === "batchmate") {
            return `<tr><td>${idx + 1}</td><td><strong>${escapeHtml(item.name)}</strong><br/>${escapeHtml(item.hometown)}</td><td>${escapeHtml(item.role)}<br/><em>${escapeHtml(item.collaboration)}</em><br/>${escapeHtml(item.about)}</td></tr>`;
          }
          if (kind === "achievement") {
            return `<tr><td>${idx + 1}</td><td><strong>${escapeHtml(item.title)}</strong> (${escapeHtml(item.tag)})</td><td>${escapeHtml(item.impact)}<br/>${escapeHtml(item.detail)}</td></tr>`;
          }
          if (kind === "publication") {
            return `<tr><td>${idx + 1}</td><td><strong>${escapeHtml(item.title)}</strong></td><td>${escapeHtml(item.domain)}<br/>${escapeHtml(item.overview)}</td></tr>`;
          }
          return "";
        })
        .join("");

    const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
<meta charset="utf-8"/>
<title>Student &amp; Faculty Portal — Case Study Report</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #1e293b; line-height: 1.45; margin: 36pt; }
  .cover { text-align: center; page-break-after: always; padding-top: 70pt; }
  .kicker { color: #2b579a; font-size: 13pt; font-weight: bold; letter-spacing: 1pt; }
  h1.title { color: #1b365d; font-size: 26pt; margin: 14pt 0 8pt; }
  .subtitle { font-size: 12pt; color: #334155; margin-bottom: 28pt; }
  h1 { color: #1b365d; font-size: 16pt; margin-top: 20pt; border-bottom: 1pt solid #cbd5e1; padding-bottom: 4pt; }
  h2 { color: #2b579a; font-size: 12.5pt; margin-top: 14pt; }
  table { width: 100%; border-collapse: collapse; margin: 10pt 0 16pt; font-size: 10pt; }
  th { background: #1b365d; color: #ffffff; text-align: left; padding: 6pt 8pt; border: 1pt solid #1b365d; }
  td { padding: 6pt 8pt; border: 1pt solid #cbd5e1; vertical-align: top; }
  ul { margin: 4pt 0 10pt 18pt; }
</style>
</head>
<body>
  <div class="cover">
    <div class="kicker">ACADEMIC WEB PORTAL · CASE STUDY REPORT</div>
    <h1 class="title">STUDENT &amp; FACULTY PORTAL</h1>
    <p class="subtitle">An interactive client-side web application with clickable profile blocks, peer introductions, research overview, and password-gated edit access</p>
    <table>
      <tr><th>Programme / Student</th><th>Department &amp; Institution</th></tr>
      <tr><td><strong>${escapeHtml(s.fullName)}</strong><br/>Root: Demo Region</td><td><strong>CSE-CORE</strong><br/>School of Computer Science &amp; Engineering</td></tr>
      <tr><td><strong>Faculty Featured:</strong> ${escapeHtml(f.fullName)}</td><td><strong>Email:</strong> ${escapeHtml(f.email)} (${escapeHtml(f.campus)})</td></tr>
    </table>
    <p style="margin-top:36pt;font-weight:bold;">CASE STUDY REPORT (LIVE EXPORT)</p>
  </div>

  <h1>1. Student Portal Case Study — ${escapeHtml(s.fullName)}</h1>
  <p>${escapeHtml(s.tagline)}</p>
  <h2>1.1 Personal Details &amp; Background</h2>
  ${renderBlockHtml(s.personalBlocks, "details")}

  <h2>1.2 Batchmate Introductions (${s.batchmates.length} Profiles)</h2>
  <table>
    <tr><th>No.</th><th>Batchmate &amp; Root</th><th>Role, Collaboration &amp; Introduction</th></tr>
    ${renderBlockHtml(s.batchmates, "batchmate")}
  </table>

  <h2>1.3 Aspirations, Expectations &amp; Nation's Hopes</h2>
  ${renderBlockHtml(s.visionBlocks, "bullets")}

  <h2>1.4 Achievements (${s.achievements.length} Milestones)</h2>
  <table>
    <tr><th>No.</th><th>Achievement</th><th>Impact &amp; Details</th></tr>
    ${renderBlockHtml(s.achievements, "achievement")}
  </table>

  <h2>1.5 Concerns, Fears, Confusions &amp; Questions</h2>
  ${renderBlockHtml(s.reflectionBlocks, "bullets")}

  <h2>1.6 Required Three-Column Assignment Table</h2>
  <table>
    <tr><th>Aspirations</th><th>Achievements</th><th>Concerns</th></tr>
    ${s.assignmentTable
      .map((r) => `<tr><td>${escapeHtml(r.aspiration)}</td><td>${escapeHtml(r.achievement)}</td><td>${escapeHtml(r.concern)}</td></tr>`)
      .join("")}
  </table>

  <h1>2. Faculty Portal Case Study — ${escapeHtml(f.fullName)}</h1>
  <h2>2.1 Academic Profile &amp; Credentials</h2>
  ${renderBlockHtml(f.profileBlocks, "details")}

  <h2>2.2 Research Interests</h2>
  <ul>${f.researchInterests.map((ri) => `<li><strong>${escapeHtml(ri.title)}:</strong> ${escapeHtml(ri.summary)} — ${escapeHtml(ri.detail)}</li>`).join("")}</ul>

  <h2>2.3 Research Publications (${f.publications.length} Papers)</h2>
  <table>
    <tr><th>No.</th><th>Publication Title</th><th>Domain &amp; Overview</th></tr>
    ${renderBlockHtml(f.publications, "publication")}
  </table>

  <h2>2.4 Faculty Overview Table</h2>
  <table>
    <tr><th>Education &amp; Credentials</th><th>Research Publications</th><th>Research Interests &amp; Focus</th></tr>
    ${f.overviewTable
      .map((r) => `<tr><td>${escapeHtml(r.credentials)}</td><td>${escapeHtml(r.publications)}</td><td>${escapeHtml(r.focus)}</td></tr>`)
      .join("")}
  </table>

  <h1>3. Teacher / Reviewer Verification</h1>
  <table>
    <tr><th>Demonstrated and verified on: ____________________</th><th>Faculty name: ____________________</th></tr>
    <tr><td>Remarks: ____________________________________</td><td>Faculty signature: ____________________</td></tr>
  </table>
</body>
</html>`;

    downloadBlob("Student_Faculty_Portal_Live_Case_Study.doc", docHtml, "application/msword;charset=utf-8");
  }

  /**
   * Build the clickable Access Settings block (rendered on Home, Student, and Faculty portals).
   */
  function createAccessSettingsBlock(slotId) {
    return createClickableBlock({
      id: `access-${slotId}`,
      icon: isUnlocked ? "🔓" : "🔒",
      category: isUnlocked ? "Edit Access Granted" : "Protected · Read-Only Mode",
      title: "Access Settings (Password-Protected Editing)",
      summary: isUnlocked
        ? "Unlocked: You can currently add, edit, and remove blocks across the portal."
        : "Locked: Enter the owner password here to unlock adding, editing, or removing blocks.",
      cueText: "Click to open Access Settings",
      startOpen: false,
      renderBody: (panel) => {
        const wrap = el("div", "access-settings-wrap");

        const statusBanner = el("div", `access-status-banner${isUnlocked ? " is-unlocked" : ""}`);
        const statusText = el(
          "div",
          "",
          isUnlocked
            ? "Status: Unlocked — Adding, editing, and removing blocks is enabled."
            : "Status: Locked — Viewers cannot add, edit, or remove blocks."
        );
        statusBanner.appendChild(statusText);

        if (isUnlocked) {
          const lockBtn = el("button", "btn btn-outline btn-sm", "Lock Access");
          lockBtn.type = "button";
          lockBtn.addEventListener("click", () => {
            setSessionUnlocked(false);
            renderAll();
          });
          statusBanner.appendChild(lockBtn);
        }

        wrap.appendChild(statusBanner);

        if (!isUnlocked) {
          const form = el("form", "access-form-row");
          const field = el("label", "form-field");
          field.appendChild(el("span", "", "Owner Password"));
          const input = document.createElement("input");
          input.type = "password";
          input.placeholder = "Enter password to unlock edit access";
          input.required = true;
          input.autocomplete = "current-password";
          field.appendChild(input);

          const unlockBtn = el("button", "btn btn-primary btn-sm", "Unlock Edit Access");
          unlockBtn.type = "submit";

          const feedback = el("p", "access-feedback");
          feedback.hidden = true;

          form.append(field, unlockBtn);
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const enteredHash = await hashPassword(input.value);
            const expectedHash = await getExpectedHash();
            if (enteredHash === expectedHash) {
              setSessionUnlocked(true);
              renderAll();
            } else {
              feedback.hidden = false;
              feedback.className = "access-feedback is-error";
              feedback.textContent = "Incorrect password. Edit access denied.";
              input.select();
            }
          });

          wrap.append(form, feedback);
        } else {
          const adminGrid = el("div", "access-admin-grid");

          // Change password subcard
          const passCard = el("form", "access-subcard");
          passCard.appendChild(el("h4", "", "Change Owner Password"));

          const curField = el("label", "form-field");
          curField.appendChild(el("span", "", "Current Password"));
          const curInput = document.createElement("input");
          curInput.type = "password";
          curInput.required = true;
          curField.appendChild(curInput);

          const newField = el("label", "form-field");
          newField.appendChild(el("span", "", "New Password (min 4 characters)"));
          const newInput = document.createElement("input");
          newInput.type = "password";
          newInput.minLength = 4;
          newInput.required = true;
          newField.appendChild(newInput);

          const passFeedback = el("p", "access-feedback");
          passFeedback.hidden = true;

          const updatePassBtn = el("button", "btn btn-primary btn-sm", "Update Password");
          updatePassBtn.type = "submit";

          passCard.append(curField, newField, updatePassBtn, passFeedback);
          passCard.addEventListener("submit", async (e) => {
            e.preventDefault();
            const curHash = await hashPassword(curInput.value);
            const expectedHash = await getExpectedHash();
            if (curHash !== expectedHash) {
              passFeedback.hidden = false;
              passFeedback.className = "access-feedback is-error";
              passFeedback.textContent = "Current password does not match.";
              return;
            }
            const nextHash = await hashPassword(newInput.value);
            try {
              localStorage.setItem(PASS_STORAGE_KEY, nextHash);
              passFeedback.hidden = false;
              passFeedback.className = "access-feedback is-success";
              passFeedback.textContent = "Password updated successfully.";
              curInput.value = "";
              newInput.value = "";
            } catch {
              passFeedback.hidden = false;
              passFeedback.className = "access-feedback is-error";
              passFeedback.textContent = "Could not save password to browser storage.";
            }
          });

          // Reset & Export content subcard
          const resetCard = el("div", "access-subcard");
          resetCard.appendChild(el("h4", "", "Portal Content & Live Report Export"));
          resetCard.appendChild(
            el(
              "p",
              "dialog-note",
              "Your edits are saved in this browser. Export a live Case Study (.doc) with your changes, download updated data.js, or restore defaults."
            )
          );

          const exportDocBtn = el("button", "btn btn-primary btn-sm", "Export Live Case Study (.doc)");
          exportDocBtn.type = "button";
          exportDocBtn.addEventListener("click", exportLiveCaseStudyDoc);

          const exportJsBtn = el("button", "btn btn-outline btn-sm", "Download Updated data.js");
          exportJsBtn.type = "button";
          exportJsBtn.addEventListener("click", exportUpdatedDataJs);

          const resetBtn = el("button", "btn btn-danger-outline btn-sm", "Restore Default Content");
          resetBtn.type = "button";
          resetBtn.addEventListener("click", () => {
            if (window.confirm("Restore all Student and Faculty blocks and tables back to defaults?")) {
              resetAllData();
              renderAll();
            }
          });
          resetCard.append(exportDocBtn, exportJsBtn, resetBtn);

          adminGrid.append(passCard, resetCard);
          wrap.appendChild(adminGrid);
        }

        panel.appendChild(wrap);
      }
    });
  }

  function syncAccessUI() {
    const pill = document.getElementById("global-access-pill");
    const logoutBtn = document.getElementById("global-logout-btn");
    if (pill) {
      if (v2CurrentUser) {
        pill.classList.add("is-unlocked");
        pill.classList.remove("is-locked");
        pill.textContent = `${v2CurrentUser.role.toUpperCase()}: ${v2CurrentUser.identifier}`;
      } else {
        pill.classList.remove("is-unlocked");
        pill.classList.add("is-locked");
        pill.textContent = "Not Signed In";
      }
    }
    if (logoutBtn) {
      logoutBtn.hidden = !v2CurrentUser;
    }

    // Student official records are strictly read-only; faculty can edit own faculty profile.
    const canEditFaculty = Boolean(v2CurrentUser && v2CurrentUser.role === "faculty");
    document.querySelectorAll("#view-student .edit-only").forEach((node) => {
      node.hidden = true;
    });
    document.querySelectorAll("#view-faculty .edit-only").forEach((node) => {
      node.hidden = !canEditFaculty;
    });
    document.querySelectorAll("#view-learning .edit-only").forEach((node) => {
      node.hidden = !(v2CurrentUser && v2CurrentUser.role === "student");
    });

    ["home-access-slot", "student-access-slot", "faculty-access-slot"].forEach((slotId) => {
      const slot = document.getElementById(slotId);
      if (slot) {
        slot.replaceChildren(createAccessSettingsBlock(slotId));
      }
    });
  }

  /**
   * Render Student Portal blocks and table.
   */
  function renderStudentPortal() {
    const student = activeState.student;
    const stuTitle = document.getElementById("student-title");
    if (stuTitle && student.fullName) stuTitle.textContent = student.fullName;
    const stuAvatar = document.querySelector(".avatar-student");
    if (stuAvatar && student.fullName) stuAvatar.textContent = getInitials(student.fullName);
    document.getElementById("student-tagline").textContent = student.tagline;

    const metricsEl = document.getElementById("student-metrics");
    metricsEl.replaceChildren();
    for (const metric of student.metrics) {
      const box = el("div", "metric-box");
      box.appendChild(el("span", "metric-label", metric.label));
      box.appendChild(el("span", "metric-value", metric.value));
      metricsEl.appendChild(box);
    }

    const personalGrid = document.getElementById("student-personal-grid");
    personalGrid.replaceChildren();
    student.personalBlocks.forEach((block, idx) => {
      personalGrid.appendChild(
        createClickableBlock({
          id: block.id,
          icon: block.icon,
          category: block.category,
          title: block.title,
          summary: block.summary,
          sectionKey: "student.personalBlocks",
          itemIndex: idx,
          renderBody: (panel) => appendDetailPairs(panel, block.details)
        })
      );
    });

    const batchmatesGrid = document.getElementById("student-batchmates-grid");
    batchmatesGrid.replaceChildren();
    student.batchmates.forEach((bm, idx) => {
      batchmatesGrid.appendChild(
        createClickableBlock({
          id: bm.id,
          avatarText: getInitials(bm.name),
          category: `${bm.department} · ${bm.hometown}`,
          title: bm.name,
          summary: `${bm.role} — click to read detailed introduction`,
          sectionKey: "student.batchmates",
          itemIndex: idx,
          renderBody: (panel) => {
            appendDetailPairs(panel, [
              { label: "Hometown / Root", value: bm.hometown },
              { label: "Department & Role", value: `${bm.department} · ${bm.role}` },
              { label: "Project Collaboration", value: bm.collaboration },
              { label: "Detailed Introduction", value: bm.about }
            ]);
            if (bm.interests?.length) {
              const tags = el("div", "tag-row");
              for (const interest of bm.interests) {
                tags.appendChild(el("span", "tag-chip", interest));
              }
              panel.appendChild(tags);
            }
          }
        })
      );
    });

    const visionGrid = document.getElementById("student-vision-grid");
    visionGrid.replaceChildren();
    student.visionBlocks.forEach((block, idx) => {
      visionGrid.appendChild(
        createClickableBlock({
          id: block.id,
          icon: block.icon,
          category: block.category || "Purpose",
          accent: block.accent,
          title: block.title,
          summary: block.subtitle,
          sectionKey: "student.visionBlocks",
          itemIndex: idx,
          renderBody: (panel) => appendBulletItems(panel, block.items)
        })
      );
    });

    const achievementsGrid = document.getElementById("student-achievements-grid");
    achievementsGrid.replaceChildren();
    student.achievements.forEach((ach, idx) => {
      achievementsGrid.appendChild(
        createClickableBlock({
          id: ach.id,
          icon: ach.icon,
          category: ach.tag,
          title: ach.title,
          summary: ach.impact,
          sectionKey: "student.achievements",
          itemIndex: idx,
          renderBody: (panel) =>
            appendDetailPairs(panel, [
              { label: "Key Impact", value: ach.impact },
              { label: "Details", value: ach.detail }
            ])
        })
      );
    });

    const reflectionsGrid = document.getElementById("student-reflections-grid");
    reflectionsGrid.replaceChildren();
    student.reflectionBlocks.forEach((block, idx) => {
      reflectionsGrid.appendChild(
        createClickableBlock({
          id: block.id,
          icon: block.icon,
          category: block.category || "Reflection",
          accent: block.accent,
          title: block.title,
          summary: block.subtitle,
          sectionKey: "student.reflectionBlocks",
          itemIndex: idx,
          renderBody: (panel) => appendBulletItems(panel, block.items)
        })
      );
    });

    renderPortalTable("student", student.assignmentTable, "student-table-body", ["aspiration", "achievement", "concern"]);
  }

  /**
   * Render Faculty Portal blocks and table.
   */
  function renderFacultyPortal() {
    const faculty = activeState.faculty;
    const facTitle = document.getElementById("faculty-title");
    if (facTitle && faculty.fullName) facTitle.textContent = faculty.fullName;
    const facAvatar = document.querySelector(".avatar-faculty");
    if (facAvatar && faculty.fullName) facAvatar.textContent = getInitials(faculty.fullName);

    const metricsEl = document.getElementById("faculty-metrics");
    metricsEl.replaceChildren();
    for (const metric of faculty.metrics) {
      const box = el("div", "metric-box");
      box.appendChild(el("span", "metric-label", metric.label));
      box.appendChild(el("span", "metric-value", metric.value));
      metricsEl.appendChild(box);
    }

    const profileGrid = document.getElementById("faculty-profile-grid");
    profileGrid.replaceChildren();
    faculty.profileBlocks.forEach((block, idx) => {
      profileGrid.appendChild(
        createClickableBlock({
          id: block.id,
          icon: block.icon,
          category: block.category,
          title: block.title,
          summary: block.summary,
          sectionKey: "faculty.profileBlocks",
          itemIndex: idx,
          renderBody: (panel) => appendDetailPairs(panel, block.details)
        })
      );
    });

    const interestsGrid = document.getElementById("faculty-interests-grid");
    interestsGrid.replaceChildren();
    faculty.researchInterests.forEach((interest, idx) => {
      interestsGrid.appendChild(
        createClickableBlock({
          id: interest.id,
          icon: interest.icon,
          category: interest.category || "Research Domain",
          title: interest.title,
          summary: interest.summary,
          sectionKey: "faculty.researchInterests",
          itemIndex: idx,
          renderBody: (panel) =>
            appendDetailPairs(panel, [
              { label: "Domain Scope", value: interest.summary },
              { label: "Research Focus", value: interest.detail }
            ])
        })
      );
    });

    const pubGrid = document.getElementById("faculty-publications-grid");
    pubGrid.replaceChildren();
    faculty.publications.forEach((pub, idx) => {
      pubGrid.appendChild(
        createClickableBlock({
          id: pub.id,
          icon: pub.icon,
          category: `Publication ${idx + 1} · ${pub.yearTag}`,
          title: pub.title,
          summary: pub.domain,
          sectionKey: "faculty.publications",
          itemIndex: idx,
          renderBody: (panel) =>
            appendDetailPairs(panel, [
              { label: "Research Area", value: pub.domain },
              { label: "Publication Overview", value: pub.overview },
              { label: "Author", value: `${faculty.fullName} (${faculty.campus})` }
            ])
        })
      );
    });

    const visionGrid = document.getElementById("faculty-vision-grid");
    visionGrid.replaceChildren();
    faculty.visionBlocks.forEach((block, idx) => {
      visionGrid.appendChild(
        createClickableBlock({
          id: block.id,
          icon: block.icon,
          category: block.category || "Academic Vision",
          accent: block.accent,
          title: block.title,
          summary: block.subtitle,
          sectionKey: "faculty.visionBlocks",
          itemIndex: idx,
          renderBody: (panel) => appendBulletItems(panel, block.items)
        })
      );
    });

    renderPortalTable("faculty", faculty.overviewTable, "faculty-table-body", ["credentials", "publications", "focus"]);
  }

  function renderPortalTable(portalKey, rows, tbodyId, cols) {
    const tbody = document.getElementById(tbodyId);
    tbody.replaceChildren();
    const rowList = Array.isArray(rows) ? rows : [];
    rowList.forEach((row, idx) => {
      const tr = el("tr");
      cols.forEach((key) => {
        tr.appendChild(el("td", "", row[key] || ""));
      });

      if (isUnlocked) {
        const actionTd = el("td", "table-action-col");
        const box = el("div", "table-row-actions");

        const editBtn = el("button", "btn btn-outline btn-sm", "Edit");
        editBtn.type = "button";
        editBtn.addEventListener("click", () => openTableRowEditor(portalKey, idx));

        const delBtn = el("button", "btn btn-danger-outline btn-sm", "Remove");
        delBtn.type = "button";
        delBtn.addEventListener("click", () => {
          if (window.confirm("Remove this table row?")) {
            rows.splice(idx, 1);
            saveState();
            renderAll();
          }
        });

        box.append(editBtn, delBtn);
        actionTd.appendChild(box);
        tr.appendChild(actionTd);
      }

      tbody.appendChild(tr);
    });
  }

  /**
   * Reusable Learning Workspace helpers & rendering (10 assignments across 4 sessions).
   */
  function createLearningField(labelText, value, placeholder, onInput, multiline = true) {
    const wrap = el("div", "assignment-field");
    const label = el("label", "", labelText);
    const ctrl = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) ctrl.type = "text";
    ctrl.className = multiline ? "assignment-textarea" : "assignment-input";
    ctrl.value = value || "";
    ctrl.placeholder = placeholder || "";
    ctrl.disabled = !isUnlocked;
    ctrl.addEventListener("input", () => {
      if (isUnlocked) onInput(ctrl.value);
    });
    wrap.append(label, ctrl);
    return wrap;
  }

  function createEditableTableCard({ title, addLabel, columns, rows, onAddRow, onRemoveRow, onCommitChange }) {
    const wrap = el("div", "assignment-subtable-wrap");
    const head = el("div", "assignment-subtable-head");
    head.appendChild(el("h4", "", title));

    if (isUnlocked) {
      const addBtn = el("button", "btn btn-outline btn-sm", addLabel);
      addBtn.type = "button";
      addBtn.addEventListener("click", onAddRow);
      head.appendChild(addBtn);
    }
    wrap.appendChild(head);

    const scroll = el("div", "table-scroll");
    const table = el("table", "assignment-table");
    const thead = document.createElement("thead");
    const htr = document.createElement("tr");
    for (const col of columns) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = col.label;
      htr.appendChild(th);
    }
    if (isUnlocked) {
      const thAct = document.createElement("th");
      thAct.scope = "col";
      thAct.textContent = "Action";
      htr.appendChild(thAct);
    }
    thead.appendChild(htr);

    const tbody = document.createElement("tbody");
    rows.forEach((row, rIdx) => {
      const tr = document.createElement("tr");
      columns.forEach((col) => {
        const td = document.createElement("td");
        let ctrl;
        if (col.options) {
          ctrl = document.createElement("select");
          ctrl.className = "assignment-select";
          for (const optVal of col.options) {
            const opt = document.createElement("option");
            opt.value = optVal;
            opt.textContent = optVal;
            ctrl.appendChild(opt);
          }
          ctrl.value = col.options.includes(row[col.key]) ? row[col.key] : col.options[0];
          ctrl.addEventListener("change", () => {
            if (!isUnlocked) return;
            row[col.key] = ctrl.value;
            if (onCommitChange) onCommitChange();
          });
        } else {
          ctrl = document.createElement("input");
          ctrl.type = col.type || "text";
          if (col.type === "number") {
            ctrl.min = "0";
            ctrl.step = "0.5";
          }
          ctrl.className = "assignment-input";
          ctrl.value = row[col.key] ?? "";
          ctrl.placeholder = col.placeholder || "";
          ctrl.addEventListener("input", () => {
            if (!isUnlocked) return;
            row[col.key] = ctrl.value;
            if (onCommitChange) onCommitChange();
          });
        }
        ctrl.disabled = !isUnlocked;
        td.appendChild(ctrl);
        tr.appendChild(td);
      });

      if (isUnlocked) {
        const tdAct = document.createElement("td");
        const rmBtn = el("button", "btn btn-danger-outline btn-sm", "Remove");
        rmBtn.type = "button";
        rmBtn.addEventListener("click", () => onRemoveRow(rIdx));
        tdAct.appendChild(rmBtn);
        tr.appendChild(tdAct);
      }

      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    scroll.appendChild(table);
    wrap.appendChild(scroll);
    return { wrap, table, tbody };
  }

  function updateAssignmentTotalsRow(tbody, timeLogs) {
    const existing = tbody.querySelector(".totals-row");
    if (existing) existing.remove();
    const sum = (key) =>
      timeLogs.reduce((acc, row) => {
        const n = parseFloat(row[key]);
        return acc + (Number.isFinite(n) ? n : 0);
      }, 0);
    const tr = el("tr", "totals-row");
    tr.appendChild(el("td", "", "Total Daily Hours"));
    tr.appendChild(el("td", "", `${sum("totalHours")} hrs`));
    tr.appendChild(el("td", "", `${sum("rightUnderstandingHours")} hrs`));
    tr.appendChild(el("td", "", `${sum("relationshipHours")} hrs`));
    tr.appendChild(el("td", "", `${sum("physicalFacilityHours")} hrs`));
    if (isUnlocked) tr.appendChild(el("td", "", ""));
    tbody.appendChild(tr);
  }

  function renderAssignmentBody(bodyEl, def, rec) {
    bodyEl.replaceChildren();
    const ans = rec.answer;
    let noteElRef = null;
    const triggerAutosave = () => scheduleLearningAutosave(rec, noteElRef);

    if (def.kind === "batchmate_notes") {
      const fieldsBox = el("div", "assignment-fields");
      fieldsBox.appendChild(
        createLearningField("Batchmate Introduction Summary", ans.summaryNote, "Summarize your interactions with 5+ batchmates...", (val) => {
          ans.summaryNote = val;
          triggerAutosave();
        })
      );
      bodyEl.appendChild(fieldsBox);

      const { wrap } = createEditableTableCard({
        title: "Detailed Batchmate Profiles (At Least 5 Recommended)",
        addLabel: "+ Add Batchmate Entry",
        columns: [
          { key: "name", label: "Batchmate Name", placeholder: "Full name" },
          { key: "details", label: "Root, Dept, Hobby, Family, Relation, Aspiration & Education Expectation", placeholder: "Specific details..." }
        ],
        rows: ans.entries,
        onAddRow: () => {
          ans.entries.push({ name: "", details: "" });
          saveLearningState();
          renderLearningWorkspace();
        },
        onRemoveRow: (idx) => {
          ans.entries.splice(idx, 1);
          saveLearningState();
          renderLearningWorkspace();
        },
        onCommitChange: triggerAutosave
      });
      bodyEl.appendChild(wrap);
    } else if (def.kind === "reflection_and_table") {
      const fieldsBox = el("div", "assignment-fields");
      for (const f of def.fields) {
        fieldsBox.appendChild(
          createLearningField(f.label, ans[f.key], f.placeholder, (val) => {
            ans[f.key] = val;
            triggerAutosave();
          })
        );
      }
      bodyEl.appendChild(fieldsBox);

      const { wrap } = createEditableTableCard({
        title: "Three-Column Notebook Table (Aspirations | Achievements | Concerns)",
        addLabel: "+ Add Table Row",
        columns: [
          { key: "col1", label: "Aspirations", placeholder: "Aspiration..." },
          { key: "col2", label: "Achievements", placeholder: "Achievement..." },
          { key: "col3", label: "Concerns", placeholder: "Concern..." }
        ],
        rows: ans.rows,
        onAddRow: () => {
          ans.rows.push({ col1: "", col2: "", col3: "" });
          saveLearningState();
          renderLearningWorkspace();
        },
        onRemoveRow: (idx) => {
          ans.rows.splice(idx, 1);
          saveLearningState();
          renderLearningWorkspace();
        },
        onCommitChange: triggerAutosave
      });
      bodyEl.appendChild(wrap);
    } else if (def.kind === "assignment_3_1") {
      const partA = createEditableTableCard({
        title: "Part A — Classify Aspirations & Concerns Across Three Requirements",
        addLabel: "+ Add Item",
        columns: [
          { key: "item", label: "Aspiration / Concern", placeholder: "e.g., Good health, Money, Placement..." },
          { key: "rightUnderstanding", label: "Right Understanding (Clarity)", placeholder: "Clarity needed..." },
          { key: "relationship", label: "Relationship (Right Feeling)", placeholder: "Feelings / support..." },
          { key: "physicalFacility", label: "Physical Facility / Body", placeholder: "Resources needed..." }
        ],
        rows: ans.items,
        onAddRow: () => {
          ans.items.push({ item: "", rightUnderstanding: "", relationship: "", physicalFacility: "" });
          saveLearningState();
          renderLearningWorkspace();
        },
        onRemoveRow: (idx) => {
          ans.items.splice(idx, 1);
          saveLearningState();
          renderLearningWorkspace();
        },
        onCommitChange: triggerAutosave
      });
      bodyEl.appendChild(partA.wrap);

      let partBRef = null;
      partBRef = createEditableTableCard({
        title: "Part B — Estimated Daily Time & Effort Spent Across the Three Areas",
        addLabel: "+ Add Activity",
        columns: [
          { key: "activity", label: "Daily Activity", placeholder: "e.g., College work, Eating, Sleeping..." },
          { key: "totalHours", label: "Total (hrs)", type: "number", placeholder: "0" },
          { key: "rightUnderstandingHours", label: "Right Understanding (hrs)", type: "number", placeholder: "0" },
          { key: "relationshipHours", label: "Relationship (hrs)", type: "number", placeholder: "0" },
          { key: "physicalFacilityHours", label: "Physical Facility / Body (hrs)", type: "number", placeholder: "0" }
        ],
        rows: ans.timeLogs,
        onAddRow: () => {
          ans.timeLogs.push({ activity: "", totalHours: "0", rightUnderstandingHours: "0", relationshipHours: "0", physicalFacilityHours: "0" });
          saveLearningState();
          renderLearningWorkspace();
        },
        onRemoveRow: (idx) => {
          ans.timeLogs.splice(idx, 1);
          saveLearningState();
          renderLearningWorkspace();
        },
        onCommitChange: () => {
          if (partBRef) updateAssignmentTotalsRow(partBRef.tbody, ans.timeLogs);
          triggerAutosave();
        }
      });
      updateAssignmentTotalsRow(partBRef.tbody, ans.timeLogs);
      bodyEl.appendChild(partBRef.wrap);

      const fieldsBox = el("div", "assignment-fields");
      fieldsBox.appendChild(
        createLearningField(
          "Part C — Conclusions from Assignment 3.1",
          ans.conclusions,
          "Record conclusions on what is required for fulfilling aspirations/concerns and where most daily effort goes...",
          (val) => {
            ans.conclusions = val;
            triggerAutosave();
          }
        )
      );
      bodyEl.appendChild(fieldsBox);
    } else if (def.kind === "needs_table") {
      const needsTable = createEditableTableCard({
        title: "Needs Classification (Continuous vs. Temporary)",
        addLabel: "+ Add Need",
        columns: [
          { key: "need", label: "Need", placeholder: "e.g., Respect, Trust, Food, Shelter..." },
          { key: "belongsTo", label: "Belongs To", options: ["Self (I)", "Body"] },
          { key: "timeType", label: "Time Nature", options: ["Continuous", "Temporary"] },
          { key: "notes", label: "Fulfilled By / Notes", placeholder: "Right understanding / Physio-chemical..." }
        ],
        rows: ans.rows,
        onAddRow: () => {
          ans.rows.push({ need: "", belongsTo: "Self (I)", timeType: "Continuous", notes: "" });
          saveLearningState();
          renderLearningWorkspace();
        },
        onRemoveRow: (idx) => {
          ans.rows.splice(idx, 1);
          saveLearningState();
          renderLearningWorkspace();
        },
        onCommitChange: triggerAutosave
      });
      bodyEl.appendChild(needsTable.wrap);

      const fieldsBox = el("div", "assignment-fields");
      fieldsBox.appendChild(
        createLearningField("Summary Conclusion on Needs of Self and Body", ans.conclusion, "Summarize the difference between needs of Self and Body...", (val) => {
          ans.conclusion = val;
          triggerAutosave();
        })
      );
      bodyEl.appendChild(fieldsBox);
    } else {
      const fieldsBox = el("div", "assignment-fields");
      for (const f of def.fields || []) {
        fieldsBox.appendChild(
          createLearningField(f.label, ans[f.key], f.placeholder, (val) => {
            ans[f.key] = val;
            triggerAutosave();
          })
        );
      }
      bodyEl.appendChild(fieldsBox);
    }

    // Action row (Save + Completion toggle)
    const actionsRow = el("div", "assignment-actions");
    const btnGroup = el("div", "assignment-btn-group");

    const saveBtn = el("button", "btn btn-primary btn-sm", "Save Answer");
    saveBtn.type = "button";
    saveBtn.disabled = !isUnlocked;

    const statusBtn = el("button", rec.completed ? "btn btn-outline btn-sm" : "btn btn-teal btn-sm", rec.completed ? "Mark as Pending" : "Mark as Completed");
    statusBtn.type = "button";
    statusBtn.disabled = !isUnlocked;

    const noteEl = el(
      "span",
      `assignment-save-note${rec.updatedAt ? " is-saved" : ""}`,
      isUnlocked
        ? (rec.updatedAt ? `Last saved: ${rec.updatedAt}` : "Ready to save locally in browser")
        : "Locked: Unlock Access Settings in Student Portal to edit or save"
    );
    noteElRef = noteEl;

    saveBtn.addEventListener("click", () => {
      if (!isUnlocked) return;
      rec.updatedAt = new Date().toLocaleString();
      saveLearningState();
      renderLearningWorkspace();
    });

    statusBtn.addEventListener("click", () => {
      if (!isUnlocked) return;
      rec.completed = !rec.completed;
      rec.updatedAt = new Date().toLocaleString();
      saveLearningState();
      renderLearningWorkspace();
    });

    btnGroup.append(saveBtn, statusBtn);
    actionsRow.append(btnGroup, noteEl);
    bodyEl.appendChild(actionsRow);
  }

  function renderLearningPrintSummary() {
    const summaryRoot = document.getElementById("learning-print-summary");
    if (!summaryRoot) return;
    summaryRoot.replaceChildren();

    const learning = DEFAULT_DATA.LEARNING_DATA;
    const header = el("div", "section-header");
    const left = el("div");
    left.appendChild(el("span", "section-kicker", "Complete Coursework Summary"));
    left.appendChild(el("h2", "", `All ${learning.assignments.length} Assignments — Structured Record`));
    header.appendChild(left);
    summaryRoot.appendChild(header);

    for (const session of learning.sessions) {
      summaryRoot.appendChild(el("h3", "block-title", `${session.shortLabel}: ${session.title}`));
      const sessionAssignments = learning.assignments.filter((a) => a.sessionId === session.id);
      for (const def of sessionAssignments) {
        const rec = learningState.records[def.id];
        const card = el("div", "detail-item");
        card.appendChild(el("span", "detail-item-label", `${def.code} — ${def.title} (${rec.completed ? "Completed" : "Pending"})`));

        const lines = [];
        const ans = rec.answer || {};
        if (def.kind === "batchmate_notes") {
          if (ans.summaryNote) lines.push(ans.summaryNote);
          (ans.entries || []).forEach((e, i) => lines.push(`${i + 1}. ${e.name}: ${e.details}`));
        } else if (def.kind === "reflection_and_table") {
          for (const f of def.fields || []) {
            if (ans[f.key]) lines.push(`${f.label}: ${ans[f.key]}`);
          }
          (ans.rows || []).forEach((r) => lines.push(`• Aspirations: ${r.col1} | Achievements: ${r.col2} | Concerns: ${r.col3}`));
        } else if (def.kind === "assignment_3_1") {
          (ans.items || []).forEach((r) => lines.push(`• ${r.item} -> Right Understanding: ${r.rightUnderstanding} | Relationship: ${r.relationship} | Physical Facility: ${r.physicalFacility}`));
          (ans.timeLogs || []).forEach((t) => lines.push(`• ${t.activity}: Total ${t.totalHours}h (RU ${t.rightUnderstandingHours}h, Rel ${t.relationshipHours}h, PF ${t.physicalFacilityHours}h)`));
          if (ans.conclusions) lines.push(`Conclusions: ${ans.conclusions}`);
        } else if (def.kind === "needs_table") {
          (ans.rows || []).forEach((r) => lines.push(`• ${r.need} [${r.belongsTo} | ${r.timeType}] — ${r.notes}`));
          if (ans.conclusion) lines.push(`Conclusion: ${ans.conclusion}`);
        } else {
          for (const f of def.fields || []) {
            if (ans[f.key]) lines.push(`${f.label}: ${ans[f.key]}`);
          }
        }

        if (lines.length === 0) {
          card.appendChild(el("p", "detail-item-value", "No response recorded yet."));
        } else {
          for (const ln of lines) {
            card.appendChild(el("p", "detail-item-value", ln));
          }
        }
        summaryRoot.appendChild(card);
      }
    }
  }

  function renderLearningWorkspace() {
    const learning = DEFAULT_DATA.LEARNING_DATA;
    if (!learning) return;

    document.getElementById("learning-subtitle").textContent = learning.subtitle;

    // 1. Overall progress across all 10 individual assignments
    const totalCount = learning.assignments.length;
    const completedCount = learning.assignments.filter((a) => learningState.records[a.id]?.completed).length;
    const pendingCount = totalCount - completedCount;
    const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

    document.getElementById("learning-progress-text").textContent = `${completedCount} / ${totalCount} Completed (${pct}%)`;
    const track = document.getElementById("learning-progress-track");
    track.setAttribute("aria-valuemax", String(totalCount));
    track.setAttribute("aria-valuenow", String(completedCount));
    document.getElementById("learning-progress-fill").style.width = `${pct}%`;

    // 2. Access notice banner
    const banner = document.getElementById("learning-access-banner");
    banner.replaceChildren();
    banner.classList.toggle("is-unlocked", isUnlocked);
    const bannerMsg = el(
      "p",
      "",
      isUnlocked
        ? "🔓 Edit Access Active — You can write, edit, save answers, add/remove rows, and mark assignments completed."
        : "🔒 Read-Only Mode — You can view all sessions, concepts, and saved answers. Unlock Access Settings in the Student Portal to edit or mark assignments."
    );
    banner.appendChild(bannerMsg);

    if (!isUnlocked) {
      const goBtn = el("button", "btn btn-outline btn-sm", "Open Access Settings");
      goBtn.type = "button";
      goBtn.addEventListener("click", () => {
        setActivePortal("student");
        setTimeout(() => {
          document.getElementById("s-access")?.scrollIntoView({ behavior: "smooth" });
        }, 60);
      });
      banner.appendChild(goBtn);
    }

    // 3. Filter pill counts & active state
    document.querySelectorAll("[data-learning-filter]").forEach((btn) => {
      const f = btn.dataset.learningFilter;
      btn.classList.toggle("is-active", learningState.filterStatus === f);
      if (f === "all") btn.textContent = `All (${totalCount})`;
      else if (f === "pending") btn.textContent = `Pending (${pendingCount})`;
      else if (f === "completed") btn.textContent = `Completed (${completedCount})`;
    });

    // 4. Session tabs with per-session completion count
    const tabsRoot = document.getElementById("learning-session-tabs");
    tabsRoot.replaceChildren();
    for (const session of learning.sessions) {
      const sAssignments = learning.assignments.filter((a) => a.sessionId === session.id);
      const sDone = sAssignments.filter((a) => learningState.records[a.id]?.completed).length;
      const isCurrent = session.id === learningState.activeSessionId;

      const tab = el("button", `session-tab${isCurrent ? " is-active" : ""}`);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(isCurrent));
      tab.appendChild(document.createTextNode(session.shortLabel));
      tab.appendChild(el("span", "session-badge", `${sDone}/${sAssignments.length}`));
      tab.addEventListener("click", () => {
        learningState.activeSessionId = session.id;
        saveLearningState();
        renderLearningWorkspace();
      });
      tabsRoot.appendChild(tab);
    }

    // 5. Active session concepts & assignments
    const activeSession = learning.sessions.find((s) => s.id === learningState.activeSessionId) || learning.sessions[0];
    document.getElementById("learning-session-kicker").textContent = activeSession.shortLabel;
    document.getElementById("learning-concepts-heading").textContent = activeSession.title;
    document.getElementById("learning-session-desc").textContent = activeSession.subtitle;

    const conceptsGrid = document.getElementById("learning-concepts-grid");
    conceptsGrid.replaceChildren();
    for (const concept of activeSession.concepts) {
      conceptsGrid.appendChild(
        createClickableBlock({
          id: concept.id,
          icon: concept.icon,
          category: concept.category,
          title: concept.title,
          summary: concept.summary,
          renderBody: (panel) => appendDetailPairs(panel, concept.details)
        })
      );
    }

    const sessionAssignments = learning.assignments.filter((a) => a.sessionId === activeSession.id);
    const filteredAssignments = sessionAssignments.filter((a) => {
      const done = Boolean(learningState.records[a.id]?.completed);
      if (learningState.filterStatus === "completed") return done;
      if (learningState.filterStatus === "pending") return !done;
      return true;
    });

    document.getElementById("learning-assignments-hint").textContent = `Showing ${filteredAssignments.length} of ${sessionAssignments.length} assignments in ${activeSession.shortLabel}.`;

    const listEl = document.getElementById("learning-assignments-list");
    listEl.replaceChildren();

    if (filteredAssignments.length === 0) {
      listEl.appendChild(
        el(
          "div",
          "learning-empty-state",
          `No ${learningState.filterStatus} assignments in ${activeSession.shortLabel}. Switch the status filter to "All" or select another session tab.`
        )
      );
      return;
    }

    for (const def of filteredAssignments) {
      const rec = learningState.records[def.id];
      const isOpen = openAssignmentIds.has(def.id);
      const card = el("article", `assignment-card${rec.completed ? " is-completed" : ""}${isOpen ? " is-open" : ""}`);
      const bodyId = `assign-body-${def.id.replace(".", "-")}`;

      const head = el("button", "assignment-head");
      head.type = "button";
      head.setAttribute("aria-expanded", String(isOpen));
      head.setAttribute("aria-controls", bodyId);

      const meta = el("div", "assignment-meta");
      const codeRow = el("div", "assignment-code-row");
      codeRow.appendChild(el("span", "assignment-code", def.code));
      meta.appendChild(codeRow);
      meta.appendChild(el("h3", "assignment-title", def.title));
      meta.appendChild(el("p", "assignment-desc", def.description));

      const headRight = el("div", "assignment-head-right");
      headRight.appendChild(el("span", `status-badge ${rec.completed ? "is-done" : "is-pending"}`, rec.completed ? "Completed" : "Pending"));
      const chevron = el("span", "block-chevron", "▾");
      chevron.setAttribute("aria-hidden", "true");
      headRight.appendChild(chevron);

      head.append(meta, headRight);

      const body = el("div", "assignment-body");
      body.id = bodyId;
      body.hidden = !isOpen;
      renderAssignmentBody(body, def, rec);

      head.addEventListener("click", () => {
        const willOpen = body.hidden;
        body.hidden = !willOpen;
        head.setAttribute("aria-expanded", String(willOpen));
        card.classList.toggle("is-open", willOpen);
        if (willOpen) openAssignmentIds.add(def.id);
        else openAssignmentIds.delete(def.id);
      });

      card.append(head, body);
      listEl.appendChild(card);
    }
  }

  function renderAll() {
    renderStudentPortal();
    renderFacultyPortal();
    renderLearningWorkspace();
    syncAccessUI();
  }

  function removeBlock(sectionKey, index, title) {
    if (!isUnlocked) return;
    const cfg = SECTION_CONFIG[sectionKey];
    if (!cfg) return;
    if (!window.confirm(`Remove "${title}"?`)) return;
    cfg.getList().splice(index, 1);
    saveState();
    renderAll();
  }

  /**
   * Add or edit any block via native <dialog> (guarded by isUnlocked).
   */
  const blockDialog = document.getElementById("block-editor-dialog");
  const blockForm = document.getElementById("block-editor-form");
  const blockFieldsBox = document.getElementById("block-dialog-fields");
  const blockTitleEl = document.getElementById("block-dialog-title");
  const blockKickerEl = document.getElementById("block-dialog-kicker");
  let activeEditorSubmit = null;

  function addFormInput(name, labelText, value = "", multiline = false, placeholder = "", required = true) {
    const label = el("label", "form-field");
    label.appendChild(el("span", "", labelText));
    const ctrl = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) ctrl.type = "text";
    else ctrl.rows = 4;
    ctrl.name = name;
    ctrl.value = value;
    ctrl.placeholder = placeholder;
    ctrl.required = required;
    label.appendChild(ctrl);
    blockFieldsBox.appendChild(label);
    return ctrl;
  }

  function openBlockEditor(sectionKey, itemIndex = -1) {
    if (!isUnlocked) return;
    const cfg = SECTION_CONFIG[sectionKey];
    if (!cfg) return;

    const list = cfg.getList();
    const isNew = itemIndex < 0;
    const item = isNew ? {} : list[itemIndex];

    blockKickerEl.textContent = isNew ? `Add ${cfg.label}` : `Edit ${cfg.label}`;
    blockTitleEl.textContent = isNew ? `New ${cfg.label}` : `Edit: ${item.title || item.name || cfg.label}`;
    blockFieldsBox.replaceChildren();

    if (cfg.kind === "details") {
      const detailText = (item.details || []).map((d) => `${d.label}: ${d.value}`).join("\n");
      addFormInput("icon", "Icon (Emoji)", item.icon || cfg.defaultIcon, false);
      addFormInput("category", "Category", item.category || "", false, "e.g., Personal Identity");
      addFormInput("title", "Block Title", item.title || "", false);
      addFormInput("summary", "Short Summary", item.summary || "", false);
      addFormInput(
        "details",
        "Detailed Lines (format: Label: Value, one per line)",
        detailText,
        true,
        "Origin: Andhra Pradesh\nNote: Details here..."
      );

      activeEditorSubmit = (fd) => {
        const lines = fd
          .get("details")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((line) => {
            const colonIdx = line.indexOf(":");
            if (colonIdx > 0) {
              return { label: line.slice(0, colonIdx).trim(), value: line.slice(colonIdx + 1).trim() };
            }
            return { label: "Detail", value: line };
          });

        const nextObj = {
          id: item.id || `blk-${Date.now()}`,
          icon: fd.get("icon").trim() || cfg.defaultIcon,
          category: fd.get("category").trim(),
          title: fd.get("title").trim(),
          summary: fd.get("summary").trim(),
          details: lines
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    } else if (cfg.kind === "batchmate") {
      addFormInput("name", "Batchmate Name", item.name || "", false);
      addFormInput("hometown", "Hometown / Root", item.hometown || "", false);
      addFormInput("department", "Department", item.department || "CSE-CORE", false);
      addFormInput("role", "Role / Strength", item.role || "", false);
      addFormInput("interests", "Interests (comma-separated)", (item.interests || []).join(", "), false);
      addFormInput("collaboration", "Project Collaboration", item.collaboration || "", true);
      addFormInput("about", "Detailed Introduction", item.about || "", true);

      activeEditorSubmit = (fd) => {
        const nextObj = {
          id: item.id || `bm-${Date.now()}`,
          name: fd.get("name").trim(),
          hometown: fd.get("hometown").trim(),
          department: fd.get("department").trim(),
          role: fd.get("role").trim(),
          interests: fd
            .get("interests")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          collaboration: fd.get("collaboration").trim(),
          about: fd.get("about").trim()
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    } else if (cfg.kind === "bullets") {
      addFormInput("icon", "Icon (Emoji)", item.icon || cfg.defaultIcon, false);
      addFormInput("category", "Category", item.category || "", false);
      addFormInput("title", "Block Title", item.title || "", false);
      addFormInput("subtitle", "Subtitle", item.subtitle || "", false);
      addFormInput("items", "Points (one item per line)", (item.items || []).join("\n"), true);

      activeEditorSubmit = (fd) => {
        const nextObj = {
          id: item.id || `vis-${Date.now()}`,
          icon: fd.get("icon").trim() || cfg.defaultIcon,
          category: fd.get("category").trim(),
          title: fd.get("title").trim(),
          subtitle: fd.get("subtitle").trim(),
          accent: item.accent || "indigo",
          items: fd
            .get("items")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    } else if (cfg.kind === "achievement") {
      addFormInput("icon", "Icon (Emoji)", item.icon || cfg.defaultIcon, false);
      addFormInput("tag", "Tag / Category", item.tag || "", false);
      addFormInput("title", "Achievement Title", item.title || "", false);
      addFormInput("impact", "Key Impact", item.impact || "", true);
      addFormInput("detail", "Details", item.detail || "", true);

      activeEditorSubmit = (fd) => {
        const nextObj = {
          id: item.id || `ach-${Date.now()}`,
          icon: fd.get("icon").trim() || cfg.defaultIcon,
          tag: fd.get("tag").trim(),
          title: fd.get("title").trim(),
          impact: fd.get("impact").trim(),
          detail: fd.get("detail").trim()
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    } else if (cfg.kind === "interest") {
      addFormInput("icon", "Icon (Emoji)", item.icon || cfg.defaultIcon, false);
      addFormInput("category", "Category", item.category || "Research Domain", false);
      addFormInput("title", "Research Domain", item.title || "", false);
      addFormInput("summary", "Domain Scope", item.summary || "", true);
      addFormInput("detail", "Research Focus", item.detail || "", true);

      activeEditorSubmit = (fd) => {
        const nextObj = {
          id: item.id || `ri-${Date.now()}`,
          icon: fd.get("icon").trim() || cfg.defaultIcon,
          category: fd.get("category").trim(),
          title: fd.get("title").trim(),
          summary: fd.get("summary").trim(),
          detail: fd.get("detail").trim()
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    } else if (cfg.kind === "publication") {
      addFormInput("icon", "Icon (Emoji)", item.icon || cfg.defaultIcon, false);
      addFormInput("yearTag", "Topic Tag", item.yearTag || "", false);
      addFormInput("title", "Publication Title", item.title || "", false);
      addFormInput("domain", "Research Domain", item.domain || "", false);
      addFormInput("overview", "Publication Overview", item.overview || "", true);

      activeEditorSubmit = (fd) => {
        const nextObj = {
          id: item.id || `pub-${Date.now()}`,
          icon: fd.get("icon").trim() || cfg.defaultIcon,
          yearTag: fd.get("yearTag").trim(),
          title: fd.get("title").trim(),
          domain: fd.get("domain").trim(),
          overview: fd.get("overview").trim()
        };
        if (isNew) list.push(nextObj);
        else list[itemIndex] = nextObj;
      };
    }

    blockDialog.showModal();
  }

  function openTableRowEditor(portalKey, rowIndex = -1) {
    if (!isUnlocked) return;
    const isStudent = portalKey === "student";
    const rows = isStudent ? activeState.student.assignmentTable : activeState.faculty.overviewTable;
    const isNew = rowIndex < 0;
    const row = isNew ? {} : rows[rowIndex];

    blockKickerEl.textContent = isNew ? "Add Table Row" : "Edit Table Row";
    blockTitleEl.textContent = isStudent ? "Assignment Table Row" : "Faculty Overview Table Row";
    blockFieldsBox.replaceChildren();

    if (isStudent) {
      addFormInput("col1", "Aspirations", row.aspiration || "", true);
      addFormInput("col2", "Achievements", row.achievement || "", true);
      addFormInput("col3", "Concerns", row.concern || "", true);

      activeEditorSubmit = (fd) => {
        const nextRow = {
          aspiration: fd.get("col1").trim(),
          achievement: fd.get("col2").trim(),
          concern: fd.get("col3").trim()
        };
        if (isNew) rows.push(nextRow);
        else rows[rowIndex] = nextRow;
      };
    } else {
      addFormInput("col1", "Education & Credentials", row.credentials || "", true);
      addFormInput("col2", "Research Publications", row.publications || "", true);
      addFormInput("col3", "Research Interests & Focus", row.focus || "", true);

      activeEditorSubmit = (fd) => {
        const nextRow = {
          credentials: fd.get("col1").trim(),
          publications: fd.get("col2").trim(),
          focus: fd.get("col3").trim()
        };
        if (isNew) rows.push(nextRow);
        else rows[rowIndex] = nextRow;
      };
    }

    blockDialog.showModal();
  }

  function setupBlockEditorDialog() {
    document.getElementById("block-dialog-close").addEventListener("click", () => blockDialog.close());
    document.getElementById("block-dialog-cancel").addEventListener("click", () => blockDialog.close());

    blockDialog.addEventListener("click", (event) => {
      if (event.target === blockDialog) blockDialog.close();
    });

    blockForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!isUnlocked || !activeEditorSubmit) return;
      const fd = new FormData(blockForm);
      activeEditorSubmit(fd);
      saveState();
      renderAll();
      blockDialog.close();
    });
  }

  function setAllBlocksState(viewSelector, open) {
    const view = document.querySelector(viewSelector);
    if (!view) return;
    view.querySelectorAll(".info-block").forEach((card) => {
      const trigger = card.querySelector(".block-trigger");
      const panel = card.querySelector(".block-panel");
      if (!trigger || !panel) return;
      panel.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
      card.classList.toggle("is-open", open);
    });
    if (viewSelector === "#view-learning") {
      view.querySelectorAll(".assignment-card").forEach((card) => {
        const head = card.querySelector(".assignment-head");
        const body = card.querySelector(".assignment-body");
        if (!head || !body) return;
        body.hidden = !open;
        head.setAttribute("aria-expanded", String(open));
        card.classList.toggle("is-open", open);
      });
      const learning = DEFAULT_DATA.LEARNING_DATA;
      if (learning) {
        const activeSession = learning.sessions.find((s) => s.id === learningState.activeSessionId);
        if (open && activeSession) {
          activeSession.assignmentIds.forEach((id) => openAssignmentIds.add(id));
        } else if (!open && activeSession) {
          activeSession.assignmentIds.forEach((id) => openAssignmentIds.delete(id));
        }
      }
    }
  }

  function setActivePortal(target, updateHash = true) {
    const validTargets = new Set(["home", "student", "faculty", "learning", "admin"]);
    const next = validTargets.has(target) ? target : "home";

    document.querySelectorAll(".portal-view").forEach((section) => {
      const isMatch = section.id === `view-${next}`;
      section.hidden = !isMatch;
      section.classList.toggle("is-active", isMatch);
    });

    const activeNavTarget = next === "learning" ? "student" : next;
    document.querySelectorAll(".primary-nav .nav-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.nav === activeNavTarget);
    });

    if (updateHash) {
      history.replaceState(null, "", `#${next}`);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setupLoginPreviewForms() {
    // Handled by v2-auth-sync.js using real FastAPI backend authentication.
  }

  window.PORTAL_V2_BRIDGE = {
    setUser(user) {
      v2CurrentUser = user;
      isUnlocked = Boolean(user);
      syncAccessUI();
    },
    applyStudentPayload(payload) {
      activeState.student = cloneData(payload.student_data);
      if (payload.learning_state && typeof payload.learning_state === "object") {
        const learning = DEFAULT_DATA.LEARNING_DATA || { sessions: [], assignments: [] };
        const base = buildDefaultLearningState();
        if (payload.learning_state.records && typeof payload.learning_state.records === "object") {
          for (const def of learning.assignments || []) {
            const r = payload.learning_state.records[def.id];
            if (r && typeof r === "object") {
              base.records[def.id] = {
                completed: Boolean(r.completed),
                updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
                answer: sanitizeLearningAnswer(def, r.answer)
              };
            }
          }
        }
        learningState = base;
      }
      renderStudentPortal();
      renderLearningWorkspace();

      // Render read-only shared faculty profile inside Student Portal
      const sharedGrid = document.getElementById("student-shared-faculty-grid");
      const sharedMeta = document.getElementById("student-shared-faculty-meta");
      if (sharedGrid && payload.shared_faculty && payload.shared_faculty.faculty_data) {
        const f = payload.shared_faculty.faculty_data;
        sharedGrid.replaceChildren();
        if (sharedMeta) {
          const ts = payload.shared_faculty.updated_at ? new Date(payload.shared_faculty.updated_at).toLocaleString() : "";
          sharedMeta.textContent = `Read-only live view from central database${ts ? ` · Last updated: ${ts}` : ""}`;
        }
        for (const blk of f.profileBlocks || []) {
          sharedGrid.appendChild(
            createClickableBlock({
              id: `shared-${blk.id}`,
              icon: blk.icon,
              category: blk.category,
              title: blk.title,
              summary: blk.summary,
              renderBody: (panel) => appendDetailPairs(panel, blk.details || [])
            })
          );
        }
        for (const pub of f.publications || []) {
          sharedGrid.appendChild(
            createClickableBlock({
              id: `shared-${pub.id}`,
              icon: pub.icon || "📄",
              category: `Publication · ${pub.yearTag || pub.domain || ""}`,
              title: pub.title,
              summary: pub.domain || "",
              renderBody: (panel) => appendDetailPairs(panel, [
                { label: "Domain", value: pub.domain || "" },
                { label: "Overview", value: pub.overview || "" }
              ])
            })
          );
        }
      }

      // Show official last-updated indicator on Student Portal
      const banner = document.getElementById("student-readonly-banner");
      if (banner) {
        const updatedInfo = payload.updated_at ? ` Last updated: ${new Date(payload.updated_at).toLocaleString()}` : "";
        const byInfo = payload.updated_by_name ? ` by ${payload.updated_by_name}` : "";
        banner.replaceChildren(
          el(
            "p",
            "",
            `Read-Only Official Information: Your official Student Portal records can only be updated by authorized faculty.${updatedInfo}${byInfo}.`
          )
        );
      }

      syncAccessUI();
    },
    applyFacultyPayload(payload) {
      activeState.faculty = cloneData(payload.faculty_data);
      renderFacultyPortal();
      syncAccessUI();
    },
    clearSession() {
      v2CurrentUser = null;
      isUnlocked = false;
      syncAccessUI();
    },
    setActivePortal
  };

  function init() {
    renderAll();
    setupBlockEditorDialog();
    setupLoginPreviewForms();

    document.addEventListener("click", (event) => {
      const navTrigger = event.target.closest("[data-nav]");
      if (navTrigger) {
        setActivePortal(navTrigger.dataset.nav);
        return;
      }

      const filterBtn = event.target.closest("[data-learning-filter]");
      if (filterBtn) {
        learningState.filterStatus = filterBtn.dataset.learningFilter;
        saveLearningState();
        renderLearningWorkspace();
        return;
      }

      const addBlockBtn = event.target.closest("[data-add-section]");
      if (addBlockBtn && isUnlocked) {
        openBlockEditor(addBlockBtn.dataset.addSection, -1);
        return;
      }

      const addRowBtn = event.target.closest("[data-add-row]");
      if (addRowBtn && isUnlocked) {
        openTableRowEditor(addRowBtn.dataset.addRow, -1);
      }
    });

    document.getElementById("student-expand-all").addEventListener("click", () => {
      setAllBlocksState("#view-student", true);
    });
    document.getElementById("student-collapse-all").addEventListener("click", () => {
      setAllBlocksState("#view-student", false);
    });

    document.getElementById("faculty-expand-all").addEventListener("click", () => {
      setAllBlocksState("#view-faculty", true);
    });
    document.getElementById("faculty-collapse-all").addEventListener("click", () => {
      setAllBlocksState("#view-faculty", false);
    });

    document.getElementById("learning-expand-all").addEventListener("click", () => {
      setAllBlocksState("#view-learning", true);
    });
    document.getElementById("learning-collapse-all").addEventListener("click", () => {
      setAllBlocksState("#view-learning", false);
    });

    document.getElementById("learning-print-btn").addEventListener("click", () => {
      renderLearningPrintSummary();
      document.body.classList.add("print-learning-only");
      const cleanup = () => {
        document.body.classList.remove("print-learning-only");
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      window.print();
      setTimeout(cleanup, 1500);
    });

    document.getElementById("learning-reset-btn").addEventListener("click", () => {
      if (!isUnlocked) return;
      const confirmed = window.confirm(
        "Reset ONLY the Learning & Assignments Workspace data (all 10 assignment answers and completion status)?\n\nYour Student Portal and Faculty Portal information will NOT be affected."
      );
      if (!confirmed) return;
      resetLearningState();
      renderLearningWorkspace();
    });

    const hash = window.location.hash.replace("#", "").toLowerCase();
    if (hash === "student" || hash === "faculty" || hash === "learning" || hash === "admin") {
      setActivePortal(hash, false);
    } else {
      setActivePortal("home", false);
    }

    window.addEventListener("hashchange", () => {
      const nextHash = window.location.hash.replace("#", "").toLowerCase();
      if (nextHash === "home" || nextHash === "student" || nextHash === "faculty" || nextHash === "learning" || nextHash === "admin") {
        setActivePortal(nextHash, false);
      }
    });

    window.addEventListener("beforeunload", () => {
      if (learningAutosaveTimer) {
        saveLearningState();
      }
    });
  }

  init();
})();

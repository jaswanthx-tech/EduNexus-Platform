import { ensureSchemaAndSeed, query } from "./_lib/db.mjs";
import {
  checkRateLimit,
  createSession,
  getCurrentUser,
  hashPassword,
  logAudit,
  recordLoginAttempt,
  requireRole,
  revokeSession,
  verifyPassword,
} from "./_lib/auth.mjs";
import { handleMaterials } from "./_lib/materials.mjs";
import { handleAssignments } from "./_lib/assignments.mjs";
import { handleAi } from "./_lib/ai.mjs";
import { handleQuizzes } from "./_lib/quizzes.mjs";
import { handleReflectionsAndComms } from "./_lib/reflections_comms.mjs";
import { handleAdminExtra } from "./_lib/admin_extra.mjs";
import { handleEduNexus3 } from "./_lib/edunexus3.mjs";

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function getApiPath(req) {
  const url = new URL(req.url);
  let p = url.pathname;
  if (p.startsWith("/.netlify/functions/api")) {
    p = p.slice("/.netlify/functions/api".length) || "/";
  } else if (p.startsWith("/api")) {
    p = p.slice("/api".length) || "/";
  }
  return { path: p, url };
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function getMetric(data, label) {
  const found = (data?.metrics || []).find((m) => m.label === label);
  return found ? found.value : "";
}

async function handleLogin(req, expectedRole, idField) {
  const body = await readBody(req);
  const ident = String(body[idField] || "").trim().toUpperCase();
  const password = String(body.password || "");
  if (ident.length < 2 || !password) {
    return json({ detail: "Identifier and password are required." }, 422);
  }
  const ip = req.headers.get("x-nf-client-connection-ip") || "unknown";
  await checkRateLimit(ident);

  const users = await query(
    "SELECT id, identifier, role, full_name, password_hash, is_active FROM users WHERE identifier = $1 AND role = $2",
    [ident, expectedRole]
  );
  const user = users[0];
  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    await recordLoginAttempt(ident, ip, false);
    return json({ detail: "Invalid credentials. Please check your ID and password." }, 401);
  }

  await recordLoginAttempt(ident, ip, true);
  const cookie = await createSession(user.id, req);
  return json(
    { id: user.id, identifier: user.identifier, role: user.role, full_name: user.full_name },
    200,
    { "Set-Cookie": cookie }
  );
}

export default async function handler(req) {
  try {
    await ensureSchemaAndSeed();
    const method = req.method.toUpperCase();
    const { path, url } = getApiPath(req);

    // Health & Config
    if (method === "GET" && path === "/health") {
      return json({
        status: "ok",
        version: "3.0.0-netlify",
        runtime: "netlify-functions-nodejs",
        db_engine: "postgresql",
      });
    }
    if (method === "GET" && path === "/auth/config") {
      return json({
        db_engine: "postgresql",
        ai_enabled: Boolean((process.env.GEMINI_API_KEY || "").trim()),
        ai_model: process.env.GEMINI_MODEL || "gemini-2.0-flash",
        captcha_enabled: false,
      });
    }

    // Auth endpoints
    if (method === "POST" && path === "/auth/student/login") return handleLogin(req, "student", "registration_number");
    if (method === "POST" && path === "/auth/faculty/login") return handleLogin(req, "faculty", "faculty_number");
    if (method === "POST" && path === "/auth/admin/login") return handleLogin(req, "admin", "admin_id");

    if (method === "GET" && path === "/auth/me") {
      const u = await getCurrentUser(req);
      return json({ id: u.id, identifier: u.identifier, role: u.role, full_name: u.full_name });
    }
    if (method === "POST" && path === "/auth/change-password") {
      const u = await getCurrentUser(req);
      const body = await readBody(req);
      if (!verifyPassword(String(body.current_password || ""), u.password_hash)) {
        return json({ detail: "Current password is incorrect." }, 400);
      }
      const nextPw = String(body.new_password || "");
      if (nextPw.length < 8) return json({ detail: "New password must be at least 8 characters." }, 422);
      await query("UPDATE users SET password_hash = $1 WHERE id = $2", [hashPassword(nextPw), u.id]);
      await logAudit(u, "password_changed", u.identifier, "User changed own password");
      return json({ ok: true, message: "Password updated successfully." });
    }
    if (method === "POST" && path === "/auth/logout") {
      const clearCookie = await revokeSession(req);
      return json({ ok: true }, 200, { "Set-Cookie": clearCookie });
    }

    // Student Portal (with short in-isolate faculty cache)
    if (method === "GET" && path === "/student/me") {
      const u = await requireRole(req, "student");
      const spRows = await query("SELECT * FROM student_profiles WHERE user_id = $1", [u.id]);
      const sp = spRows[0];
      if (!sp) return json({ detail: "Student profile not found." }, 404);
      const nowMs = Date.now();
      if (!globalThis.__sharedFacultyCache || globalThis.__sharedFacultyCache.exp < nowMs) {
        const fpRows = await query("SELECT * FROM faculty_profiles ORDER BY id ASC LIMIT 1");
        const fp = fpRows[0];
        globalThis.__sharedFacultyCache = {
          exp: nowMs + 15000,
          val: fp ? { faculty_data: JSON.parse(fp.profile_json), updated_at: fp.updated_at } : null,
        };
      }
      return json({
        registration_number: sp.registration_number,
        student_data: JSON.parse(sp.profile_json),
        learning_state: JSON.parse(sp.learning_json),
        shared_faculty: globalThis.__sharedFacultyCache.val,
        updated_at: sp.updated_at,
        updated_by_name: sp.updated_by_name || "",
      });
    }
    if (method === "PUT" && path === "/student/me/learning") {
      const u = await requireRole(req, "student");
      const body = await readBody(req);
      await query(
        "UPDATE student_profiles SET learning_json = $1, updated_at = NOW() WHERE user_id = $2",
        [JSON.stringify(body.learning || {}), u.id]
      );
      return json({ ok: true });
    }

    // Faculty Portal
    if (method === "GET" && path === "/faculty/me") {
      const u = await requireRole(req, "faculty");
      const fpRows = await query("SELECT * FROM faculty_profiles WHERE user_id = $1", [u.id]);
      const fp = fpRows[0];
      if (!fp) return json({ detail: "Faculty profile not found." }, 404);
      return json({
        faculty_number: fp.faculty_number,
        faculty_data: JSON.parse(fp.profile_json),
        updated_at: fp.updated_at,
      });
    }
    if (method === "PUT" && path === "/faculty/me") {
      const u = await requireRole(req, "faculty");
      const body = await readBody(req);
      await query(
        "UPDATE faculty_profiles SET profile_json = $1, updated_at = NOW() WHERE user_id = $2",
        [JSON.stringify(body.faculty_data || {}), u.id]
      );
      globalThis.__sharedFacultyCache = null;
      await logAudit(u, "faculty_update_profile", u.identifier, "Updated own faculty profile");
      return json({ ok: true });
    }
    if (method === "GET" && path === "/faculty/students") {
      await requireRole(req, "faculty");
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const rows = await query(
        `SELECT sp.registration_number, sp.profile_json, sp.updated_at, u.full_name
         FROM student_profiles sp JOIN users u ON sp.user_id = u.id
         ORDER BY sp.registration_number ASC`
      );
      const students = rows
        .map((r) => {
          const d = JSON.parse(r.profile_json);
          return {
            registration_number: r.registration_number,
            full_name: d.fullName || r.full_name,
            department: getMetric(d, "Department"),
            current_cgpa: getMetric(d, "Current CGPA"),
            target_cgpa: getMetric(d, "Target CGPA"),
            updated_at: r.updated_at,
          };
        })
        .filter((s) => !q || s.registration_number.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q));
      return json({ students });
    }
    if (path.startsWith("/faculty/students/")) {
      const u = await requireRole(req, "faculty");
      const regNo = decodeURIComponent(path.slice("/faculty/students/".length)).trim().toUpperCase();
      const rows = await query(
        `SELECT sp.*, u.full_name FROM student_profiles sp JOIN users u ON sp.user_id = u.id WHERE sp.registration_number = $1`,
        [regNo]
      );
      const sp = rows[0];
      if (!sp) return json({ detail: "Student not found." }, 404);
      if (method === "GET") {
        return json({
          registration_number: sp.registration_number,
          full_name: sp.full_name,
          student_data: JSON.parse(sp.profile_json),
          learning_state: JSON.parse(sp.learning_json),
          updated_at: sp.updated_at,
          updated_by_name: sp.updated_by_name || "",
        });
      }
      if (method === "PUT") {
        const body = await readBody(req);
        const sdata = body.student_data || {};
        const nextLearning = body.learning_state ? JSON.stringify(body.learning_state) : sp.learning_json;
        const upd = await query(
          `UPDATE student_profiles SET profile_json = $1, learning_json = $2, updated_by_id = $3, updated_by_name = $4, updated_at = NOW()
           WHERE registration_number = $5 RETURNING updated_at`,
          [JSON.stringify(sdata), nextLearning, u.id, u.full_name, regNo]
        );
        if (sdata.fullName) {
          await query("UPDATE users SET full_name = $1 WHERE id = $2", [sdata.fullName, sp.user_id]);
        }
        await logAudit(u, "faculty_update_student", regNo, "Updated student record");
        return json({ ok: true, updated_at: upd[0].updated_at, updated_by_name: u.full_name });
      }
    }

    // Admin Portal (Phase 1 core accounts & audit logs)
    if (method === "GET" && path === "/admin/accounts") {
      await requireRole(req, "admin");
      const accounts = await query(
        "SELECT id, identifier, role, full_name, is_active, created_at FROM users ORDER BY role ASC, identifier ASC"
      );
      return json({ accounts });
    }
    if (method === "POST" && path === "/admin/accounts") {
      const admin = await requireRole(req, "admin");
      const body = await readBody(req);
      const ident = String(body.identifier || "").trim().toUpperCase();
      const role = String(body.role || "");
      const fullName = String(body.full_name || "").trim();
      const password = String(body.password || "");
      if (!["student", "faculty"].includes(role) || ident.length < 2 || password.length < 8) {
        return json({ detail: "Invalid account payload." }, 422);
      }
      const existing = await query("SELECT id FROM users WHERE identifier = $1", [ident]);
      if (existing.length > 0) return json({ detail: `Account ${ident} already exists.` }, 409);
      const inserted = await query(
        "INSERT INTO users (identifier, role, full_name, password_hash, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id",
        [ident, role, fullName, hashPassword(password)]
      );
      const uid = inserted[0].id;
      if (role === "student") {
        await query(
          "INSERT INTO student_profiles (user_id, registration_number, profile_json, learning_json) VALUES ($1, $2, $3, $4)",
          [uid, ident, JSON.stringify({ fullName, metrics: [] }), JSON.stringify({ activeSessionId: "session-1-2", filterStatus: "all", records: {} })]
        );
      } else {
        await query(
          "INSERT INTO faculty_profiles (user_id, faculty_number, profile_json) VALUES ($1, $2, $3)",
          [uid, ident, JSON.stringify({ fullName, metrics: [] })]
        );
      }
      await logAudit(admin, "admin_create_account", ident, `Created ${role} account`);
      return json({ ok: true, identifier: ident, role });
    }
    if (method === "POST" && path.startsWith("/admin/accounts/") && path.endsWith("/status")) {
      const admin = await requireRole(req, "admin");
      const ident = decodeURIComponent(path.slice("/admin/accounts/".length, -"/status".length)).trim().toUpperCase();
      if (ident === admin.identifier) return json({ detail: "Cannot deactivate your own admin account." }, 400);
      const body = await readBody(req);
      const upd = await query("UPDATE users SET is_active = $1 WHERE identifier = $2 RETURNING id", [Boolean(body.is_active), ident]);
      if (!upd.length) return json({ detail: "Account not found." }, 404);
      await logAudit(admin, "admin_toggle_status", ident, `is_active=${Boolean(body.is_active)}`);
      return json({ ok: true, identifier: ident, is_active: Boolean(body.is_active) });
    }
    if (method === "POST" && path.startsWith("/admin/accounts/") && path.endsWith("/reset-password")) {
      const admin = await requireRole(req, "admin");
      const ident = decodeURIComponent(path.slice("/admin/accounts/".length, -"/reset-password".length)).trim().toUpperCase();
      const body = await readBody(req);
      const pw = String(body.new_password || "");
      if (pw.length < 8) return json({ detail: "Password must be at least 8 characters." }, 422);
      const upd = await query("UPDATE users SET password_hash = $1 WHERE identifier = $2 RETURNING id", [hashPassword(pw), ident]);
      if (!upd.length) return json({ detail: "Account not found." }, 404);
      await logAudit(admin, "admin_reset_password", ident, "Password reset by administrator");
      return json({ ok: true, identifier: ident });
    }
    if (method === "GET" && path === "/admin/audit-logs") {
      await requireRole(req, "admin");
      const logs = await query(
        "SELECT actor_identifier AS actor, action, target_identifier AS target, details, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100"
      );
      return json({ logs });
    }

    // Phase 2 & EduNexus 3.0 LMS & Admin modules
    const handlers = [handleMaterials, handleAssignments, handleAi, handleQuizzes, handleReflectionsAndComms, handleAdminExtra, handleEduNexus3];
    for (const fn of handlers) {
      const resp = await fn(req, method, path, url);
      if (resp) return resp;
    }

    return json({ detail: "API endpoint not found." }, 404);
  } catch (err) {
    const status = err.status || 500;
    return json({ detail: status === 500 ? (err.message || "Internal server error.") : err.message }, status);
  }
}

import { neon } from "@neondatabase/serverless";
import { hashPassword } from "./auth.mjs";

let _customExecutor = null;
let _schemaInitialized = false;

export function setTestDbExecutor(fn) {
  _customExecutor = fn;
  _schemaInitialized = false;
}

export function getSql() {
  if (_customExecutor) return _customExecutor;
  const url = (process.env.DATABASE_URL || "").trim();
  if (!url) {
    throw new Error("DATABASE_URL is not configured. Add your Neon PostgreSQL connection string in Netlify Environment Variables.");
  }
  const sql = neon(url);
  return async (text, params = []) => sql(text, params);
}

export async function query(text, params = []) {
  const exec = getSql();
  return exec(text, params);
}

export async function ensureSchemaAndSeed() {
  if (_schemaInitialized) return;

  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      identifier VARCHAR(64) UNIQUE NOT NULL,
      role VARCHAR(20) NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      password_hash VARCHAR(256) NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS student_profiles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      registration_number VARCHAR(64) UNIQUE NOT NULL,
      profile_json TEXT NOT NULL,
      learning_json TEXT NOT NULL,
      updated_by_id INTEGER REFERENCES users(id),
      updated_by_name VARCHAR(160) DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS faculty_profiles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      faculty_number VARCHAR(64) UNIQUE NOT NULL,
      profile_json TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id SERIAL PRIMARY KEY,
      token_hash VARCHAR(128) UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS login_attempts (
      id SERIAL PRIMARY KEY,
      identifier VARCHAR(64) NOT NULL,
      ip_address VARCHAR(64) DEFAULT '',
      success BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      actor_id INTEGER REFERENCES users(id),
      actor_identifier VARCHAR(64) NOT NULL,
      action VARCHAR(80) NOT NULL,
      target_identifier VARCHAR(64) DEFAULT '',
      details TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Bootstrap initial demo accounts only if users table is empty and SEED_* passwords exist
  const countRes = await query("SELECT COUNT(*)::int AS cnt FROM users");
  const count = Number(countRes[0]?.cnt || 0);
  if (count === 0) {
    const stuReg = (process.env.SEED_STUDENT_REG || "DEMO_STU_001").trim().toUpperCase();
    const stuPw = (process.env.SEED_STUDENT_PASSWORD || "").trim();
    const facNo = (process.env.SEED_FACULTY_NO || "DEMO_FAC_001").trim().toUpperCase();
    const facPw = (process.env.SEED_FACULTY_PASSWORD || "").trim();
    const admId = (process.env.SEED_ADMIN_ID || "DEMO_ADMIN_001").trim().toUpperCase();
    const admPw = (process.env.SEED_ADMIN_PASSWORD || "").trim();

    if (stuPw) {
      const u = await query(
        "INSERT INTO users (identifier, role, full_name, password_hash, is_active) VALUES ($1, 'student', $2, $3, TRUE) RETURNING id",
        [stuReg, "Demo Student", hashPassword(stuPw)]
      );
      const defaultProfile = JSON.stringify({
        fullName: "Demo Student",
        roleBadge: "B.Tech Student · CSE-CORE",
        tagline: "Aspiring Software Engineer · Academic Prototype Demo Account",
        metrics: [
          { label: "Department", value: "CSE-CORE" },
          { label: "Root / Home", value: "Demo Region" },
          { label: "Current CGPA", value: "8.4" },
          { label: "Target CGPA", value: "9.5" }
        ],
        personalBlocks: [],
        batchmates: [],
        visionBlocks: [],
        achievements: [],
        reflectionBlocks: [],
        assignmentTable: []
      });
      const defaultLearning = JSON.stringify({ activeSessionId: "session-1-2", filterStatus: "all", records: {} });
      await query(
        "INSERT INTO student_profiles (user_id, registration_number, profile_json, learning_json) VALUES ($1, $2, $3, $4)",
        [u[0].id, stuReg, defaultProfile, defaultLearning]
      );
    }

    if (facPw) {
      const u = await query(
        "INSERT INTO users (identifier, role, full_name, password_hash, is_active) VALUES ($1, 'faculty', $2, $3, TRUE) RETURNING id",
        [facNo, "Dr. Demo Faculty", hashPassword(facPw)]
      );
      const defaultFacProfile = JSON.stringify({
        fullName: "Dr. Demo Faculty",
        designation: "Assistant Professor",
        department: "Department of Computer Science and Systems Engineering",
        email: "faculty@example.edu",
        metrics: [{ label: "Highest Degree", value: "Ph.D." }],
        profileBlocks: [],
        researchInterests: [],
        publications: [],
        visionBlocks: [],
        overviewTable: []
      });
      await query(
        "INSERT INTO faculty_profiles (user_id, faculty_number, profile_json) VALUES ($1, $2, $3)",
        [u[0].id, facNo, defaultFacProfile]
      );
    }

    if (admPw) {
      await query(
        "INSERT INTO users (identifier, role, full_name, password_hash, is_active) VALUES ($1, 'admin', 'Portal Administrator', $2, TRUE)",
        [admId, hashPassword(admPw)]
      );
    }
  }

  await ensureEduNexus3Schema();
  _schemaInitialized = true;
}

export async function ensureLmsColumns() {
  await query("ALTER TABLE study_materials ADD COLUMN IF NOT EXISTS file_data_b64 TEXT DEFAULT ''");
  await query("ALTER TABLE submissions ADD COLUMN IF NOT EXISTS file_data_b64 TEXT DEFAULT ''");
  const nowDefaults = [
    ["users", "created_at"],
    ["student_profiles", "updated_at"],
    ["faculty_profiles", "updated_at"],
    ["sessions", "created_at"],
    ["login_attempts", "created_at"],
    ["audit_logs", "created_at"],
    ["courses", "created_at"],
    ["class_sections", "created_at"],
    ["study_materials", "created_at"],
    ["study_materials", "updated_at"],
    ["knowledge_chunks", "created_at"],
    ["chat_conversations", "created_at"],
    ["chat_conversations", "updated_at"],
    ["chat_messages", "created_at"],
    ["assignments", "created_at"],
    ["assignments", "updated_at"],
    ["deadline_extensions", "created_at"],
    ["submissions", "submitted_at"],
    ["submissions", "updated_at"],
    ["grading_audit_logs", "created_at"],
    ["quizzes", "created_at"],
    ["questions", "created_at"],
    ["quiz_attempts", "started_at"],
    ["quiz_attempts", "submitted_at"],
    ["reflection_entries", "created_at"],
    ["reflection_entries", "updated_at"],
    ["announcements", "created_at"],
    ["notifications", "created_at"],
  ];
  for (const [tbl, col] of nowDefaults) {
    await query(`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET DEFAULT NOW()`);
  }
  await query("ALTER TABLE assignments ALTER COLUMN allow_resubmission SET DEFAULT TRUE");
  await query("ALTER TABLE assignments ALTER COLUMN allowed_formats SET DEFAULT '.pdf,.docx,.txt,.md'");
  await query("ALTER TABLE assignments ALTER COLUMN max_file_size_mb SET DEFAULT 25");
  await query("ALTER TABLE assignments ALTER COLUMN late_policy SET DEFAULT 'strict_close'");
  await query("ALTER TABLE assignments ALTER COLUMN rubric_json SET DEFAULT '[]'");
  await query("ALTER TABLE assignments ALTER COLUMN target_student_ids_json SET DEFAULT '[]'");
  await query("ALTER TABLE submissions ALTER COLUMN attempt_number SET DEFAULT 1");
  await query("ALTER TABLE submissions ALTER COLUMN status SET DEFAULT 'submitted'");
  await query("ALTER TABLE submissions ALTER COLUMN ai_criteria_json SET DEFAULT '[]'");
  await query("ALTER TABLE submissions ALTER COLUMN ai_strengths SET DEFAULT ''");
  await query("ALTER TABLE submissions ALTER COLUMN ai_improvements SET DEFAULT ''");
  await query("ALTER TABLE submissions ALTER COLUMN ai_feedback SET DEFAULT ''");
  await query("ALTER TABLE submissions ALTER COLUMN ai_explanation SET DEFAULT ''");
  await query("ALTER TABLE submissions ALTER COLUMN ai_status SET DEFAULT 'pending'");
  await query("ALTER TABLE submissions ALTER COLUMN final_feedback SET DEFAULT ''");
  await query("ALTER TABLE submissions ALTER COLUMN is_published SET DEFAULT FALSE");
  await query("ALTER TABLE submissions ALTER COLUMN graded_by_name SET DEFAULT ''");
  await query("ALTER TABLE grading_audit_logs ALTER COLUMN reason SET DEFAULT ''");
}

export async function notifyUsers(userIds, category, title, message = "") {
  for (const uid of new Set(userIds || [])) {
    await query(
      "INSERT INTO notifications (user_id, category, title, message, is_read) VALUES ($1, $2, $3, $4, FALSE)",
      [uid, category, title, message]
    );
  }
}

export async function ensureEduNexus3Schema() {
  // Fast check: skip DDL if v3 schema & indexes are already applied
  try {
    const ver = await query("SELECT value FROM system_settings WHERE key = 'edunexus_schema_version'");
    if (ver[0]?.value === "3.0") return;
  } catch {
    // system_settings may not exist yet on a brand-new DB
  }

  await ensureLmsColumns();

  await query(`
    CREATE TABLE IF NOT EXISTS attendance_records (
      id SERIAL PRIMARY KEY,
      course_id INTEGER NOT NULL DEFAULT 1,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      faculty_user_id INTEGER REFERENCES users(id),
      attendance_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'present',
      remarks TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (course_id, student_user_id, attendance_date)
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS faculty_messages (
      id SERIAL PRIMARY KEY,
      student_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      faculty_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sender_role VARCHAR(20) NOT NULL,
      sender_name VARCHAR(160) NOT NULL DEFAULT '',
      subject VARCHAR(200) NOT NULL,
      message TEXT NOT NULL,
      is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS academic_events (
      id SERIAL PRIMARY KEY,
      course_id INTEGER NOT NULL DEFAULT 1,
      created_by_id INTEGER REFERENCES users(id),
      created_by_name VARCHAR(160) NOT NULL DEFAULT '',
      title VARCHAR(200) NOT NULL,
      event_type VARCHAR(40) NOT NULL DEFAULT 'academic',
      event_date DATE NOT NULL,
      description TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query("ALTER TABLE reflection_entries ADD COLUMN IF NOT EXISTS status VARCHAR(32) DEFAULT 'Submitted'");
  await query("ALTER TABLE reflection_entries ADD COLUMN IF NOT EXISTS subcategory VARCHAR(80) DEFAULT ''");
  await query("ALTER TABLE reflection_entries ADD COLUMN IF NOT EXISTS assigned_to VARCHAR(160) DEFAULT ''");
  await query("ALTER TABLE reflection_entries ADD COLUMN IF NOT EXISTS status_history_json TEXT DEFAULT '[]'");
  await query("ALTER TABLE reflection_entries ADD COLUMN IF NOT EXISTS faculty_response TEXT DEFAULT ''");

  const indexes = [
    "CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)",
    "CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_login_attempts_ident_time ON login_attempts(identifier, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_submissions_assign_stu ON submissions(assignment_id, student_user_id)",
    "CREATE INDEX IF NOT EXISTS idx_quiz_attempts_qz_stu ON quiz_attempts(quiz_id, student_user_id)",
    "CREATE INDEX IF NOT EXISTS idx_attendance_stu_date ON attendance_records(student_user_id, attendance_date DESC)",
    "CREATE INDEX IF NOT EXISTS idx_messages_stu_fac ON faculty_messages(student_user_id, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_events_date ON academic_events(event_date ASC)",
  ];
  for (const idxSql of indexes) {
    await query(idxSql);
  }

  await query(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ('edunexus_schema_version', '3.0', NOW())
     ON CONFLICT (key) DO UPDATE SET value = '3.0', updated_at = NOW()`
  );
}

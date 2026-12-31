import crypto from "node:crypto";
import { query } from "./db.mjs";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "sf_portal_session";
const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS || "12");
const MAX_LOGIN_ATTEMPTS = Number(process.env.MAX_LOGIN_ATTEMPTS || "5");
const LOCKOUT_MINUTES = Number(process.env.LOCKOUT_MINUTES || "15");

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(password, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${dk.toString("base64")}`;
}

export function verifyPassword(password, storedHash) {
  try {
    const [scheme, nS, rS, pS, saltB64, dkB64] = String(storedHash).split("$");
    if (scheme !== "scrypt") return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(dkB64, "base64");
    const actual = crypto.scryptSync(password, salt, expected.length, {
      N: Number(nS),
      r: Number(rS),
      p: Number(pS),
    });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function parseCookies(req) {
  const header = req.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

export function buildSessionCookie(rawToken, req) {
  const isHttps = req.url.startsWith("https://") || process.env.APP_ENV === "production";
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_HOURS * 3600}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

export async function checkRateLimit(identifier) {
  const since = new Date(Date.now() - LOCKOUT_MINUTES * 60 * 1000).toISOString();
  const rows = await query(
    "SELECT COUNT(*)::int AS cnt FROM login_attempts WHERE identifier = $1 AND success = FALSE AND created_at >= $2",
    [identifier, since]
  );
  if (Number(rows[0]?.cnt || 0) >= MAX_LOGIN_ATTEMPTS) {
    const err = new Error(`Too many failed login attempts. Try again in ${LOCKOUT_MINUTES} minutes.`);
    err.status = 429;
    throw err;
  }
}

export async function recordLoginAttempt(identifier, ip, success) {
  await query(
    "INSERT INTO login_attempts (identifier, ip_address, success) VALUES ($1, $2, $3)",
    [identifier, ip || "unknown", Boolean(success)]
  );
}

export async function createSession(userId, req) {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  await query(
    "INSERT INTO sessions (token_hash, user_id, expires_at, revoked) VALUES ($1, $2, $3, FALSE)",
    [hashToken(rawToken), userId, expiresAt]
  );
  return buildSessionCookie(rawToken, req);
}

export async function revokeSession(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[COOKIE_NAME];
  if (rawToken) {
    await query("UPDATE sessions SET revoked = TRUE WHERE token_hash = $1", [hashToken(rawToken)]);
  }
  return buildClearCookie();
}

export async function getCurrentUser(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[COOKIE_NAME];
  if (!rawToken) {
    const err = new Error("Authentication required.");
    err.status = 401;
    throw err;
  }
  const rows = await query(
    `SELECT s.id AS sess_id, s.expires_at, s.revoked, u.id, u.identifier, u.role, u.full_name, u.password_hash, u.is_active
     FROM sessions s JOIN users u ON s.user_id = u.id
     WHERE s.token_hash = $1`,
    [hashToken(rawToken)]
  );
  const row = rows[0];
  if (!row || row.revoked) {
    const err = new Error("Session expired or revoked.");
    err.status = 401;
    throw err;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await query("UPDATE sessions SET revoked = TRUE WHERE id = $1", [row.sess_id]);
    const err = new Error("Session expired.");
    err.status = 401;
    throw err;
  }
  if (!row.is_active) {
    const err = new Error("Account is disabled.");
    err.status = 403;
    throw err;
  }
  return row;
}

export async function requireRole(req, ...roles) {
  const user = await getCurrentUser(req);
  if (!roles.includes(user.role)) {
    const err = new Error("You do not have permission for this action.");
    err.status = 403;
    throw err;
  }
  return user;
}

export async function logAudit(actor, action, target = "", details = "") {
  await query(
    "INSERT INTO audit_logs (actor_id, actor_identifier, action, target_identifier, details) VALUES ($1, $2, $3, $4, $5)",
    [actor?.id || null, actor?.identifier || "system", action, target, details]
  );
}

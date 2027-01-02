import crypto from "node:crypto";
import { ensureLmsColumns, notifyUsers, query } from "./db.mjs";
import { getCurrentUser, logAudit, requireRole } from "./auth.mjs";
import { ALLOWED_MATERIAL_EXTS, getExt, indexMaterialChunks, json, parseMultipart } from "./multipart.mjs";

function serializeMaterial(m) {
  return {
    id: m.id,
    course_id: m.course_id,
    class_id: m.class_id,
    title: m.title,
    description: m.description,
    module: m.module,
    unit: m.unit,
    topic: m.topic,
    resource_type: m.resource_type,
    original_filename: m.original_filename,
    file_size_bytes: m.file_size_bytes,
    mime_type: m.mime_type,
    is_published: m.is_published,
    kb_indexed: m.kb_indexed,
    kb_chunk_count: m.kb_chunk_count,
    uploaded_by_name: m.uploaded_by_name,
    created_at: m.created_at,
    updated_at: m.updated_at,
  };
}

export async function handleMaterials(req, method, path, url) {
  await ensureLmsColumns();

  if (method === "GET" && path === "/materials") {
    const user = await getCurrentUser(req);
    const mod = url.searchParams.get("module") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    let rows = await query("SELECT * FROM study_materials ORDER BY created_at DESC");
    if (user.role === "student") {
      rows = rows.filter((r) => r.is_published);
    }
    if (mod) rows = rows.filter((r) => r.module === mod);
    if (q) {
      rows = rows.filter((r) =>
        [r.title, r.module, r.topic, r.description].join(" ").toLowerCase().includes(q)
      );
    }
    return json({ materials: rows.map(serializeMaterial) });
  }

  if (method === "POST" && path === "/materials/upload") {
    const user = await requireRole(req, "faculty", "admin");
    const { fields, file } = await parseMultipart(req);
    if (!file) return json({ detail: "File is required." }, 400);
    const ext = getExt(file.filename);
    if (!ALLOWED_MATERIAL_EXTS.has(ext)) {
      return json({ detail: `Unsupported file type '${ext}'.` }, 400);
    }
    const courseId = Number(fields.course_id || 1);
    const title = String(fields.title || file.filename).trim();
    const description = String(fields.description || "").trim();
    const mod = String(fields.module || "Module 1").trim();
    const unit = String(fields.unit || "").trim();
    const topic = String(fields.topic || "").trim();
    const resourceType = String(fields.resource_type || "notes").trim().toUpperCase();
    const isPublished = String(fields.is_published ?? "true").toLowerCase() !== "false";

    const storedFilename = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${file.filename}`;
    const inserted = await query(
      `INSERT INTO study_materials
       (course_id, class_id, uploaded_by_id, uploaded_by_name, title, description, module, unit, topic, resource_type,
        original_filename, stored_filename, file_size_bytes, mime_type, is_published, kb_indexed, kb_chunk_count, file_data_b64)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, FALSE, 0, $15)
       RETURNING *`,
      [
        courseId, user.id, user.full_name, title, description, mod, unit, topic, resourceType,
        file.filename, storedFilename, file.buffer.length, file.mimeType, isPublished, file.buffer.toString("base64"),
      ]
    );
    const mat = inserted[0];
    const chunks = await indexMaterialChunks(query, mat.id, courseId, file.filename, file.buffer);
    const updated = await query(
      "UPDATE study_materials SET kb_indexed = $1, kb_chunk_count = $2 WHERE id = $3 RETURNING *",
      [chunks > 0, chunks, mat.id]
    );

    if (isPublished) {
      const stuRows = await query("SELECT id FROM users WHERE role = 'student' AND is_active = TRUE");
      await notifyUsers(stuRows.map((s) => s.id), "material", `New Study Material: ${title}`, `${mod} · ${file.filename}`);
    }
    await logAudit(user, "material_upload", String(mat.id), title);
    return json({ ok: true, material: serializeMaterial(updated[0]) });
  }

  if (method === "POST" && path.startsWith("/materials/") && path.endsWith("/reindex")) {
    const user = await requireRole(req, "faculty", "admin");
    const mid = Number(path.slice("/materials/".length, -"/reindex".length));
    const rows = await query("SELECT * FROM study_materials WHERE id = $1", [mid]);
    const mat = rows[0];
    if (!mat) return json({ detail: "Material not found." }, 404);
    const buf = Buffer.from(mat.file_data_b64 || "", "base64");
    const chunks = await indexMaterialChunks(query, mat.id, mat.course_id, mat.original_filename, buf);
    const upd = await query(
      "UPDATE study_materials SET kb_indexed = $1, kb_chunk_count = $2, updated_at = NOW() WHERE id = $3 RETURNING *",
      [chunks > 0, chunks, mat.id]
    );
    await logAudit(user, "material_reindex", String(mat.id), `chunks=${chunks}`);
    return json({ ok: true, material: serializeMaterial(upd[0]) });
  }

  if (method === "DELETE" && path.startsWith("/materials/")) {
    const user = await requireRole(req, "faculty", "admin");
    const mid = Number(path.slice("/materials/".length));
    await query("DELETE FROM knowledge_chunks WHERE material_id = $1", [mid]);
    await query("DELETE FROM study_materials WHERE id = $1", [mid]);
    await logAudit(user, "material_delete", String(mid), "Deleted material");
    return json({ ok: true });
  }

  if (method === "GET" && path.startsWith("/materials/") && path.endsWith("/download")) {
    const user = await getCurrentUser(req);
    const mid = Number(path.slice("/materials/".length, -"/download".length));
    const rows = await query("SELECT * FROM study_materials WHERE id = $1", [mid]);
    const mat = rows[0];
    if (!mat) return json({ detail: "Material not found." }, 404);
    if (user.role === "student" && !mat.is_published) {
      return json({ detail: "Material is not published." }, 403);
    }
    const buf = Buffer.from(mat.file_data_b64 || "", "base64");
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": mat.mime_type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${mat.original_filename}"`,
      },
    });
  }

  return null;
}

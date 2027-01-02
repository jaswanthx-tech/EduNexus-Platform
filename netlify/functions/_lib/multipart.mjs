import Busboy from "busboy";
import JSZip from "jszip";
import pdfParse from "pdf-parse/lib/pdf-parse.js";

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB cap for Netlify 6 MB serverless payload limit
export const ALLOWED_MATERIAL_EXTS = new Set([".pdf", ".ppt", ".pptx", ".doc", ".docx", ".txt", ".md"]);
export const ALLOWED_SUBMISSION_EXTS = new Set([".pdf", ".doc", ".docx", ".txt", ".md", ".ppt", ".pptx"]);

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function getExt(filename) {
  const idx = String(filename || "").lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

export function sanitizeFilename(filename) {
  const base = String(filename || "upload.bin").split(/[/\\]/).pop() || "upload.bin";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export async function parseMultipart(req) {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    const err = new Error("Expected multipart/form-data request.");
    err.status = 400;
    throw err;
  }
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > 5 * 1024 * 1024) {
    const err = new Error("Upload exceeds 4 MB Netlify serverless limit.");
    err.status = 413;
    throw err;
  }

  return new Promise((resolve, reject) => {
    const fields = {};
    let file = null;
    const bb = Busboy({ headers: { "content-type": contentType }, limits: { fileSize: MAX_BYTES, files: 1 } });
    bb.on("field", (name, val) => {
      fields[name] = val;
    });
    bb.on("file", (name, stream, info) => {
      const chunks = [];
      let truncated = false;
      stream.on("data", (d) => chunks.push(d));
      stream.on("limit", () => {
        truncated = true;
      });
      stream.on("end", () => {
        if (truncated) {
          const err = new Error("File exceeds maximum 4 MB size.");
          err.status = 413;
          reject(err);
          return;
        }
        const data = Buffer.concat(chunks);
        if (info?.filename || data.length > 0) {
          file = {
            fieldname: name,
            filename: sanitizeFilename(info?.filename || "upload.bin"),
            mimeType: info?.mimeType || "application/octet-stream",
            buffer: data,
          };
        }
      });
    });
    bb.on("error", reject);
    bb.on("finish", () => resolve({ fields, file }));
    bb.end(buf);
  });
}

export async function extractTextSegments(filename, buffer) {
  const ext = getExt(filename);
  if (ext === ".txt" || ext === ".md") {
    const txt = buffer.toString("utf8").trim();
    return txt ? [["Text", txt]] : [];
  }
  if (ext === ".pdf") {
    try {
      const parsed = await pdfParse(buffer);
      const txt = String(parsed?.text || "").replace(/\s+/g, " ").trim();
      return txt ? [["PDF", txt]] : [];
    } catch {
      return [];
    }
  }
  if (ext === ".docx") {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const xml = await zip.file("word/document.xml")?.async("string");
      if (xml) {
        const text = xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        return text ? [["Document", text]] : [];
      }
    } catch {
      return [];
    }
  }
  if (ext === ".pptx") {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const slides = Object.keys(zip.files)
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
      const out = [];
      for (let i = 0; i < slides.length; i++) {
        const xml = await zip.file(slides[i]).async("string");
        const text = xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (text) out.push([`Slide ${i + 1}`, text]);
      }
      return out;
    } catch {
      return [];
    }
  }
  return [];
}

export async function indexMaterialChunks(queryFn, materialId, courseId, filename, buffer) {
  await queryFn("DELETE FROM knowledge_chunks WHERE material_id = $1", [materialId]);
  const segments = await extractTextSegments(filename, buffer);
  let count = 0;
  for (const [label, segText] of segments) {
    for (let i = 0; i < segText.length; i += 1000) {
      const chunk = segText.slice(i, i + 1000).trim();
      if (!chunk) continue;
      await queryFn(
        "INSERT INTO knowledge_chunks (material_id, course_id, page_or_slide, chunk_index, content) VALUES ($1, $2, $3, $4, $5)",
        [materialId, courseId, label, count, chunk]
      );
      count++;
    }
  }
  return count;
}

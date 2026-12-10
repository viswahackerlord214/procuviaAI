import { createHash, randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { OrgContext } from "@/lib/auth/context";
import type { DocType, DocumentRow } from "@/lib/types";

export const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/csv",
  "text/plain",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export function validateUploadedFile(file: { name: string; type: string; size: number }) {
  if (!file.name) throw new Error("Missing file name");
  if (file.size <= 0) throw new Error("Uploaded file is empty");
  if (file.size > MAX_FILE_BYTES) throw new Error("File exceeds the 20 MB limit");
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedExt = new Set(["pdf", "csv", "xlsx", "xls", "png", "jpg", "jpeg", "webp", "txt"]);
  if (!ALLOWED_MIME_TYPES.has(file.type) && !allowedExt.has(ext)) {
    throw new Error(`Unsupported file type (${file.type || ext}). Allowed: PDF, Excel, CSV, PNG, JPEG, WebP.`);
  }
}

export interface ParsedDocumentContent {
  text: string;
  rows?: Record<string, string>[];
  imageDataUrl?: string;
  sourceKind: "pdf" | "excel" | "csv" | "image" | "text";
}

export async function extractRawContent(buffer: Buffer, fileName: string, mimeType: string): Promise<ParsedDocumentContent> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (mimeType === "application/pdf" || ext === "pdf") {
    const { extractText } = await import("unpdf");
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join("\n") : String(result.text ?? "");
    return { text: text.trim(), sourceKind: "pdf" };
  }

  if (ext === "csv" || mimeType === "text/csv") {
    const raw = buffer.toString("utf8");
    const parsed = Papa.parse<Record<string, string>>(raw, { header: true, skipEmptyLines: true });
    const rows = (parsed.data ?? []).filter((r) => Object.values(r).some((v) => String(v ?? "").trim() !== ""));
    return { text: raw, rows, sourceKind: "csv" };
  }

  if (ext === "xlsx" || ext === "xls" || mimeType.includes("spreadsheet") || mimeType.includes("excel")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    const rows: Record<string, string>[] = [];
    const lines: string[] = [];
    if (sheet) {
      let headers: string[] = [];
      sheet.eachRow((row, rowNumber) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => {
          if (v && typeof v === "object" && "result" in v) return String((v as { result: unknown }).result ?? "");
          if (v && typeof v === "object" && "text" in v) return String((v as { text: unknown }).text ?? "");
          return String(v ?? "").trim();
        });
        lines.push(vals.join(" | "));
        if (rowNumber === 1) {
          headers = vals.map((h, i) => h || `col_${i + 1}`);
        } else if (headers.length > 0) {
          const obj: Record<string, string> = {};
          headers.forEach((h, i) => {
            obj[h] = vals[i] ?? "";
          });
          if (Object.values(obj).some((v) => v !== "")) rows.push(obj);
        }
      });
    }
    return { text: lines.join("\n"), rows, sourceKind: "excel" };
  }

  if (mimeType.startsWith("image/") || ["png", "jpg", "jpeg", "webp"].includes(ext)) {
    const safeMime = mimeType.startsWith("image/") ? mimeType : `image/${ext === "jpg" ? "jpeg" : ext}`;
    const b64 = buffer.toString("base64");
    return {
      text: "",
      imageDataUrl: `data:${safeMime};base64,${b64}`,
      sourceKind: "image",
    };
  }

  return { text: buffer.toString("utf8"), sourceKind: "text" };
}

/**
 * Stores a file in the private Supabase Storage bucket under `<org_id>/<docType>/<uuid>-<name>`
 * and inserts a row into `public.documents`.
 */
export async function storeDocument(
  ctx: OrgContext,
  opts: { buffer: Buffer; fileName: string; mimeType: string; docType: DocType; extractedText?: string },
): Promise<DocumentRow> {
  validateUploadedFile({ name: opts.fileName, type: opts.mimeType, size: opts.buffer.length });

  const sha256 = createHash("sha256").update(opts.buffer).digest("hex");
  const safeName = opts.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 100);
  const storagePath = `${ctx.org.id}/${opts.docType}/${randomUUID()}-${safeName}`;

  const { error: uploadErr } = await ctx.supabase.storage.from("documents").upload(storagePath, opts.buffer, {
    contentType: opts.mimeType || "application/octet-stream",
    upsert: false,
  });
  if (uploadErr) throw new Error(`Storage upload failed: ${uploadErr.message}`);

  const { data, error } = await ctx.supabase
    .from("documents")
    .insert({
      organization_id: ctx.org.id,
      storage_path: storagePath,
      file_name: opts.fileName,
      mime_type: opts.mimeType || "application/octet-stream",
      size_bytes: opts.buffer.length,
      sha256,
      doc_type: opts.docType,
      status: opts.extractedText ? "extracted" : "uploaded",
      extracted_text: opts.extractedText?.slice(0, 50000) ?? null,
      uploaded_by: ctx.user.id,
    })
    .select("*")
    .single();

  if (error) throw new Error(`Failed to record document: ${error.message}`);
  return data as DocumentRow;
}

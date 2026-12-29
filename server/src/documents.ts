import { z } from "zod";
import type { Sql } from "./db.ts";
import { AppError } from "./errors.ts";

export const ALLOWED_DOC_MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type DocMime = (typeof ALLOWED_DOC_MIMES)[number];
export const MAX_DOC_BYTES = 5 * 1024 * 1024; // 5 MB decoded

export const DocumentInput = z.object({
  mime: z.enum(ALLOWED_DOC_MIMES),
  data: z.string().min(16).max(Math.ceil((MAX_DOC_BYTES * 4) / 3) + 128), // base64 or data URL
});
export type ParsedDoc = { mime: DocMime; bytes: Buffer };

// Verify file header magic bytes match the declared MIME type so HTML/SVG/scripts cannot disguise as images.
function matchesMagic(mime: DocMime, b: Buffer): boolean {
  if (b.length < 12) return false;
  switch (mime) {
    case "image/jpeg":
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/png":
      return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
        && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
    case "image/webp":
      return b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
    case "application/pdf":
      return b.toString("ascii", 0, 5) === "%PDF-";
  }
}

export function decodeDocument(input: z.infer<typeof DocumentInput>): ParsedDoc {
  const comma = input.data.startsWith("data:") ? input.data.indexOf(",") : -1;
  const raw = comma >= 0 ? input.data.slice(comma + 1) : input.data;
  const cleaned = raw.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) throw new AppError(400, "BAD_DOCUMENT");
  const bytes = Buffer.from(cleaned, "base64");
  if (bytes.length === 0 || bytes.length > MAX_DOC_BYTES) throw new AppError(400, "DOCUMENT_TOO_LARGE");
  if (!matchesMagic(input.mime, bytes)) throw new AppError(400, "BAD_DOCUMENT");
  return { mime: input.mime, bytes };
}

export async function saveDocuments(
  db: Sql,
  person_id: string,
  ward_id: string,
  front: ParsedDoc,
  back?: ParsedDoc | null,
) {
  await db`
    insert into identity_documents (person_id, ward_id, side, mime, size_bytes, data)
    values (${person_id}, ${ward_id}, 'front', ${front.mime}, ${front.bytes.length}, ${front.bytes})
    on conflict (person_id, side) do update
      set ward_id = excluded.ward_id, mime = excluded.mime, size_bytes = excluded.size_bytes,
          data = excluded.data, created_at = now()`;
  if (back) {
    await db`
      insert into identity_documents (person_id, ward_id, side, mime, size_bytes, data)
      values (${person_id}, ${ward_id}, 'back', ${back.mime}, ${back.bytes.length}, ${back.bytes})
      on conflict (person_id, side) do update
        set ward_id = excluded.ward_id, mime = excluded.mime, size_bytes = excluded.size_bytes,
            data = excluded.data, created_at = now()`;
  }
}

export const normalIdNumber = (value: string) => value.trim().replace(/\s+/g, " ").toUpperCase();

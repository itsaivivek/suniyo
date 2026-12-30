export type UploadMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
export interface PreparedDoc {
  mime: UploadMime;
  data: string; // base64 without data: prefix
  previewUrl: string | null;
  name: string;
  sizeBytes: number;
}

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED: UploadMime[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function compressImage(file: File): Promise<{ blob: Blob; mime: UploadMime }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("BAD_DOCUMENT"));
      el.src = url;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, mime: file.type as UploadMime };
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || (blob.size >= file.size && file.size <= MAX_BYTES)) return { blob: file, mime: file.type as UploadMime };
    return { blob, mime: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareDocument(file: File): Promise<PreparedDoc> {
  if (!ALLOWED.includes(file.type as UploadMime)) throw new Error("BAD_DOCUMENT");
  if (file.type === "application/pdf") {
    if (file.size > MAX_BYTES) throw new Error("DOCUMENT_TOO_LARGE");
    const data = toBase64(await file.arrayBuffer());
    return { mime: "application/pdf", data, previewUrl: null, name: file.name, sizeBytes: file.size };
  }
  const { blob, mime } = file.size > 700_000 ? await compressImage(file) : { blob: file, mime: file.type as UploadMime };
  if (blob.size > MAX_BYTES) throw new Error("DOCUMENT_TOO_LARGE");
  const data = toBase64(await blob.arrayBuffer());
  const previewUrl = URL.createObjectURL(blob);
  return { mime, data, previewUrl, name: file.name, sizeBytes: blob.size };
}

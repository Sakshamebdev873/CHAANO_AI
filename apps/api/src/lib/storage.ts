import { randomUUID } from "node:crypto";
import { type UploadApiResponse, v2 as cloudinary } from "cloudinary";
import { env } from "../env.js";

/**
 * File storage. Every file Chhaano keeps goes to Cloudinary.
 * Files are private by default: lead sheets hold phone numbers, so nobody gets a
 * permanent public URL. Read them through `signedUrl`, which expires.
 */

export type ResourceType = "raw" | "image" | "video";
/** Where a file belongs. Becomes a folder: chhaano/<area>/<date>/... */
export type StorageArea = "lead-uploads" | "images" | "documents";

export interface StoredObject {
  key: string; // Cloudinary public_id
  resourceType: ResourceType;
  format?: string;
  bytes: number;
  access: "private" | "public";
  /** Only set for public files. Private ones need signedUrl(). */
  publicUrl?: string;
}

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageError";
  }
}

const UPLOAD_TIMEOUT_MS = 30_000;

let configured = false;
function client() {
  if (!storage.isConfigured()) throw new StorageError("Cloudinary is not configured (CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET)");
  if (!configured) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
}

/** "Leads Dec (final).xlsx" -> "leads-dec-final.xlsx". Keeps the extension, drops anything risky. */
export function safeFileName(name: string): string {
  const bare = name.split(/[\\/]/).pop() ?? "";
  const match = /^(.+)\.([a-z0-9]{1,8})$/i.exec(bare);
  const base = match ? (match[1] as string) : bare;
  const ext = match ? (match[2] as string).toLowerCase() : "";
  const slug =
    base
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "file";
  return ext ? `${slug}.${ext}` : slug;
}

/**
 * Cloudinary public_id for a new file. Raw files keep their extension in the id
 * (Cloudinary needs it to serve them); images and video do not.
 */
export function storageKey(area: StorageArea, fileName: string, resourceType: ResourceType, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  const safe = safeFileName(fileName);
  const name = resourceType === "raw" ? safe : safe.replace(/\.[a-z0-9]+$/, "");
  return `${env.CLOUDINARY_FOLDER}/${area}/${day}/${randomUUID().slice(0, 8)}-${name}`;
}

export const storage = {
  isConfigured: () => Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),

  async put(
    buffer: Buffer,
    opts: { area: StorageArea; fileName: string; resourceType?: ResourceType; access?: "private" | "public" },
  ): Promise<StoredObject> {
    const resourceType = opts.resourceType ?? "raw";
    const access = opts.access ?? "private";
    const cld = client();

    const res = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cld.uploader.upload_stream(
        {
          public_id: storageKey(opts.area, opts.fileName, resourceType),
          resource_type: resourceType,
          type: access === "private" ? "private" : "upload",
          overwrite: false,
          timeout: UPLOAD_TIMEOUT_MS,
        },
        (err, result) => {
          if (err || !result) reject(new StorageError(`Cloudinary upload failed: ${err?.message ?? "no result"}`));
          else resolve(result);
        },
      );
      stream.end(buffer);
    });

    return {
      key: res.public_id,
      resourceType,
      ...(res.format ? { format: res.format } : {}),
      bytes: res.bytes,
      access,
      ...(access === "public" ? { publicUrl: res.secure_url } : {}),
    };
  },

  /** Delete a file. Returns true when Cloudinary removed it. */
  async remove(obj: { key: string; resourceType: ResourceType; access?: "private" | "public" }): Promise<boolean> {
    const res = (await client().uploader.destroy(obj.key, {
      resource_type: obj.resourceType,
      type: (obj.access ?? "private") === "private" ? "private" : "upload",
      invalidate: true,
    })) as { result?: string };
    return res.result === "ok";
  },

  /** Short-lived download link for a private file (default 5 minutes). */
  signedUrl(obj: { key: string; resourceType: ResourceType; format?: string | null }, ttlSeconds = 300): { url: string; expiresAt: Date } {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const url = client().utils.private_download_url(obj.key, obj.format ?? "", {
      resource_type: obj.resourceType,
      type: "private",
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      attachment: true,
    });
    return { url, expiresAt };
  },
};

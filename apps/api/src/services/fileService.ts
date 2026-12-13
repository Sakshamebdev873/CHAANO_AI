import type { Prisma, StoredFile } from "../generated/prisma/client.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { type ResourceType, type StorageArea, storage } from "../lib/storage.js";

export type FilePurpose = "lead_upload" | "image" | "document";

const AREA: Record<FilePurpose, StorageArea> = {
  lead_upload: "lead-uploads",
  image: "images",
  document: "documents",
};

/**
 * Save a file to Cloudinary and record it. Never throws on a storage failure:
 * the row is still written with `storageError`, so the caller's main work
 * (importing leads, say) does not depend on Cloudinary being up.
 */
export async function storeFile(
  buffer: Buffer,
  input: { purpose: FilePurpose; fileName: string; mimeType?: string; resourceType?: ResourceType; meta?: Prisma.InputJsonValue },
): Promise<StoredFile> {
  const base = {
    purpose: input.purpose,
    fileName: input.fileName.slice(0, 255),
    mimeType: input.mimeType ?? null,
    bytes: buffer.length,
    ...(input.meta !== undefined ? { meta: input.meta } : {}),
  };

  if (!storage.isConfigured()) {
    return prisma.storedFile.create({ data: { ...base, storageError: "not_configured" } });
  }

  try {
    const obj = await storage.put(buffer, {
      area: AREA[input.purpose],
      fileName: input.fileName,
      resourceType: input.resourceType ?? (input.purpose === "image" ? "image" : "raw"),
    });
    return prisma.storedFile.create({
      data: { ...base, bytes: obj.bytes, storageKey: obj.key, resourceType: obj.resourceType, format: obj.format ?? null },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ fileName: input.fileName, message }, "file storage failed");
    return prisma.storedFile.create({ data: { ...base, storageError: message.slice(0, 500) } });
  }
}

/** Public view of a stored file. Never includes a URL: use the download endpoint for one. */
export function toFileView(f: StoredFile) {
  return {
    id: f.id,
    purpose: f.purpose,
    fileName: f.fileName,
    bytes: f.bytes,
    stored: Boolean(f.storageKey),
    storageError: f.storageError,
    meta: f.meta,
    createdAt: f.createdAt,
  };
}

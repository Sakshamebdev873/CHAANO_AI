import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { type ResourceType, storage } from "../lib/storage.js";
import { requireServer } from "../middleware/auth.js";
import { toFileView } from "../services/fileService.js";

export const filesRouter = Router();

const listQuery = z.object({
  purpose: z.enum(["lead_upload", "image", "document"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Recent stored files, newest first. */
filesRouter.get("/api/files", requireServer, async (req, res) => {
  const { purpose, limit } = listQuery.parse(req.query);
  const files = await prisma.storedFile.findMany({
    where: purpose ? { purpose } : {},
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  res.json({ files: files.map(toFileView) });
});

/** A 5-minute signed Cloudinary link. Files are private, so this is the only way to read one. */
filesRouter.get("/api/files/:id/download", requireServer, async (req, res) => {
  const file = await prisma.storedFile.findUnique({ where: { id: String(req.params.id) } });
  if (!file) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  if (!file.storageKey || !file.resourceType) {
    res.status(409).json({ error: "not_stored", message: "This file never reached Cloudinary.", storageError: file.storageError });
    return;
  }
  if (!storage.isConfigured()) {
    res.status(503).json({ error: "storage_not_configured" });
    return;
  }
  const { url, expiresAt } = storage.signedUrl({ key: file.storageKey, resourceType: file.resourceType as ResourceType, format: file.format });
  res.json({ url, expiresAt, fileName: file.fileName });
});

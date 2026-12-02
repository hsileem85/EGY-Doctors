import { Router } from "express";
import { Readable } from "stream";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { and } from "drizzle-orm";
import { db, medicalCentersTable, tenantUploadsTable, usersTable } from "@workspace/db";
import { ObjectStorageService } from "../lib/objectStorage.js";

const router = Router();
const storage = new ObjectStorageService();
const secret = process.env.JWT_SECRET ?? (process.env.NODE_ENV === "production" ? (() => { throw new Error("JWT_SECRET is required in production"); })() : "dev-secret-change-in-prod");
const bodySchema = z.object({
  kind: z.enum(["logo", "favicon", "font"]),
  size: z.number().int().positive(),
  contentType: z.string().toLowerCase(),
}).strict();
const mimeByKind = {
  // SVG and generic binary MIME types are intentionally rejected: they can
  // carry active markup or bypass content validation.
  logo: new Set(["image/png", "image/jpeg", "image/webp"]),
  favicon: new Set(["image/png", "image/x-icon", "image/vnd.microsoft.icon"]),
  font: new Set(["font/woff", "font/woff2", "font/ttf", "application/font-woff"]),
} as const;
const maxSize = { logo: 2_000_000, favicon: 512_000, font: 5_000_000 } as const;

function owner(req: any): number | null {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return null;
  try {
    const p = jwt.verify(h.slice(7), secret) as unknown as { sub: number; role: string };
    return p.role === "medical_center" && Number.isSafeInteger(Number(p.sub)) ? Number(p.sub) : null;
  } catch { return null; }
}

router.post("/storage/tenant-uploads/request-url", async (req, res) => {
  const userId = owner(req);
  if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid upload metadata" }); return; }
  const { kind, size, contentType } = parsed.data;
  if (size > maxSize[kind] || !mimeByKind[kind].has(contentType as never)) {
    res.status(400).json({ error: `Unsupported ${kind} file type or size` }); return;
  }
  const [center] = await db.select({ id: medicalCentersTable.id }).from(medicalCentersTable)
    .innerJoin(usersTable, eq(usersTable.id, medicalCentersTable.userId))
    .where(and(eq(medicalCentersTable.userId, userId), eq(medicalCentersTable.isActive, true), eq(usersTable.isActive, true))).limit(1);
  if (!center) { res.status(404).json({ error: "Tenant not found" }); return; }
  try {
    const uploadURL = await storage.getObjectEntityUploadURL();
    const objectPath = storage.normalizeObjectEntityPath(uploadURL);
    const [record] = await db.insert(tenantUploadsTable).values({ medicalCenterId: center.id, objectPath, kind, contentType, size }).returning({ id: tenantUploadsTable.id });
    res.json({ id: record.id, uploadURL, objectPath, kind, maxSize: maxSize[kind] });
  } catch (error) {
    req.log.error({ err: error }, "Tenant upload URL generation failed");
    res.status(503).json({ error: "Object storage unavailable" });
  }
});

router.post("/storage/tenant-uploads/:id/finalize", async (req, res) => {
  const userId = owner(req);
  if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
  const [activeOwner] = await db.select({ centerId: medicalCentersTable.id }).from(usersTable)
    .innerJoin(medicalCentersTable, eq(medicalCentersTable.userId, usersTable.id))
    .where(and(eq(usersTable.id, userId), eq(usersTable.role, "medical_center"),
      eq(usersTable.isActive, true), eq(medicalCentersTable.isActive, true))).limit(1);
  if (!activeOwner) { res.status(403).json({ error: "Inactive tenant" }); return; }
  const id = Number(req.params.id);
  const [row] = await db.select().from(tenantUploadsTable).innerJoin(medicalCentersTable,
    eq(tenantUploadsTable.medicalCenterId, medicalCentersTable.id))
    .where(eq(tenantUploadsTable.id, id)).limit(1);
  if (!row || row.medical_centers.userId !== userId) { res.status(404).json({ error: "Upload not found" }); return; }
  const upload = row.tenant_uploads;
  try {
    const file = await storage.getObjectEntityFile(upload.objectPath);
    const [meta] = await file.getMetadata();
    const actualType = String(meta.contentType ?? "");
    const actualSize = Number(meta.size ?? -1);
    const valid = actualSize === upload.size && actualType === upload.contentType &&
      actualSize <= maxSize[upload.kind] && mimeByKind[upload.kind].has(actualType as never);
    if (!valid) {
      await file.delete({ ignoreNotFound: true });
      await db.update(tenantUploadsTable).set({ status: "REJECTED" }).where(eq(tenantUploadsTable.id, id));
      res.status(400).json({ error: "Uploaded object failed content validation" }); return;
    }
    const [active] = await db.update(tenantUploadsTable).set({ status: "ACTIVE" })
      .where(eq(tenantUploadsTable.id, id)).returning();
    res.json({ uploadId: active.id, objectPath: active.objectPath, publicUrl: `/api/tenant-brand-assets/${active.id}`, status: active.status });
  } catch { res.status(400).json({ error: "Uploaded object not found" }); }
});

router.get("/tenant-brand-assets/:id", async (req, res) => {
  const id = Number(req.params.id);
  const [row] = await db.select().from(tenantUploadsTable).where(eq(tenantUploadsTable.id, id)).limit(1);
  if (!row || row.status !== "ACTIVE" || !["logo", "favicon", "font"].includes(row.kind)) {
    res.status(404).end(); return;
  }
  try {
    const file = await storage.getObjectEntityFile(row.objectPath);
    const response = await storage.downloadObject(file, 86400);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res); else res.end();
  } catch { res.status(404).end(); }
});

export default router;
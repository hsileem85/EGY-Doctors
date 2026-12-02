import { Router, type Request, type Response, type NextFunction } from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { promises as dns } from "node:dns";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, medicalCentersTable, tenantUploadsTable, usersTable } from "@workspace/db";
import { normalizeHost, resolveTenant, safeTenantContext } from "../lib/tenant.js";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET ?? (process.env.NODE_ENV === "production" ? (() => { throw new Error("JWT_SECRET is required in production"); })() : "dev-secret-change-in-prod");
type AuthRequest = Request & { userId?: number };

async function requireCenter(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  try {
    const p = jwt.verify(header.slice(7), JWT_SECRET) as unknown as { sub: number; role?: string };
    if (p.role !== "medical_center") { res.status(403).json({ error: "Forbidden" }); return; }
    const [center] = await db.select({ id: medicalCentersTable.id }).from(medicalCentersTable)
      .innerJoin(usersTable, eq(usersTable.id, medicalCentersTable.userId))
      .where(and(eq(usersTable.id, Number(p.sub)), eq(usersTable.role, "medical_center"), eq(usersTable.isActive, true), eq(medicalCentersTable.isActive, true))).limit(1);
    if (!center) { res.status(403).json({ error: "Inactive tenant" }); return; }
    (req as AuthRequest).userId = Number(p.sub); next();
  } catch { res.status(401).json({ error: "Unauthorized" }); }
}

const settingsSchema = z.object({
  logoPath: z.string().regex(/^\/objects\/[A-Za-z0-9/_\-.]+$/).optional().nullable(),
  faviconPath: z.string().regex(/^\/objects\/[A-Za-z0-9/_\-.]+$/).optional().nullable(),
  fontHeading: z.string().max(100).optional().nullable(), fontBody: z.string().max(100).optional().nullable(),
  fontHeadingPath: z.string().regex(/^\/objects\/[A-Za-z0-9/_\-.]+$/).optional().nullable(),
  fontBodyPath: z.string().regex(/^\/objects\/[A-Za-z0-9/_\-.]+$/).optional().nullable(),
  primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().nullable(),
  secondaryColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().nullable(),
  brandColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().nullable(),
  themePreset: z.enum(["clean", "modern", "premium"]).optional().nullable(),
  headerStyle: z.enum(["light", "brand", "dark"]).optional().nullable(),
  welcomeEn: z.string().max(2000).optional().nullable(), welcomeAr: z.string().max(2000).optional().nullable(),
  showContactPage: z.boolean().optional(),
  hotline: z.string().trim().max(30).refine(value => !value || (
    /^\+?[0-9 ()-]+$/.test(value) && /^\+?\d{3,30}$/.test(value.replace(/[ ()-]/g, ""))),
    "Enter a valid hotline number, including short codes or international numbers").optional().nullable(),
  contact: z.object({ phone: z.string().max(50).optional(), email: z.string().email().optional(),
    address: z.string().max(500).optional(), website: z.string().url().optional() }).optional().nullable(),
  emailDisplayName: z.string().max(120).optional().nullable(), emailFooter: z.string().max(1000).optional().nullable(),
  notificationDisplayName: z.string().max(120).optional().nullable(),
  notificationFooter: z.string().max(1000).optional().nullable(),
}).strict();

router.get("/tenant/context", async (req, res) => {
  res.set("Cache-Control", "no-store").set("Vary", "Host");
  const tenant = await resolveTenant(req);
  const uploads = tenant ? await db.select({ id: tenantUploadsTable.id, kind: tenantUploadsTable.kind, objectPath: tenantUploadsTable.objectPath }).from(tenantUploadsTable)
    .where(and(eq(tenantUploadsTable.medicalCenterId, tenant.id), eq(tenantUploadsTable.status, "ACTIVE"))) : [];
  res.json({ tenant: safeTenantContext(tenant, uploads) });
});

router.get("/medical-centers/branding", requireCenter, async (req, res) => {
  const [center] = await db.select().from(medicalCentersTable).where(eq(medicalCentersTable.userId, (req as AuthRequest).userId!)).limit(1);
  if (!center) { res.status(404).json({ error: "Tenant not found" }); return; }
  const activeUploads = await db.select({ id: tenantUploadsTable.id, kind: tenantUploadsTable.kind, objectPath: tenantUploadsTable.objectPath }).from(tenantUploadsTable)
    .where(and(eq(tenantUploadsTable.medicalCenterId, center.id), eq(tenantUploadsTable.status, "ACTIVE")));
  res.json({ slug: center.slug, customDomain: center.customDomain, customDomainVerified: center.customDomainVerified,
    domainVerification: center.customDomain ? { dnsName: `_egy-doctors.${center.customDomain}`, dnsValue: center.customDomainVerificationToken, pending: !center.customDomainVerified } : null,
    tenantSettings: center.tenantSettings, branding: safeTenantContext(center, activeUploads).branding });
});

router.patch("/medical-centers/branding", requireCenter, async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid branding settings", details: parsed.error.flatten() }); return; }
  const [center] = await db.select().from(medicalCentersTable).where(eq(medicalCentersTable.userId, (req as AuthRequest).userId!)).limit(1);
  if (!center) { res.status(404).json({ error: "Tenant not found" }); return; }
  const paths = [parsed.data.logoPath, parsed.data.faviconPath, parsed.data.fontHeadingPath, parsed.data.fontBodyPath].filter((p): p is string => !!p);
  if (paths.length) {
    const owned = await db.select({ path: tenantUploadsTable.objectPath }).from(tenantUploadsTable)
      .where(and(eq(tenantUploadsTable.medicalCenterId, center.id), eq(tenantUploadsTable.status, "ACTIVE")));
    const allowed = new Set(owned.map((x) => x.path));
    if (paths.some((path) => !allowed.has(path))) { res.status(400).json({ error: "Branding references an inactive or foreign upload" }); return; }
  }
  const [updated] = await db.update(medicalCentersTable).set({
    tenantSettings: { ...center.tenantSettings, ...parsed.data },
  }).where(eq(medicalCentersTable.id, center.id)).returning();
  const activeUploads = await db.select({ id: tenantUploadsTable.id, kind: tenantUploadsTable.kind, objectPath: tenantUploadsTable.objectPath })
    .from(tenantUploadsTable).where(and(eq(tenantUploadsTable.medicalCenterId, center.id), eq(tenantUploadsTable.status, "ACTIVE")));
  res.json({ slug: updated.slug, customDomain: updated.customDomain, customDomainVerified: updated.customDomainVerified,
    domainVerification: updated.customDomain ? { dnsName: `_egy-doctors.${updated.customDomain}`, dnsValue: updated.customDomainVerificationToken, pending: !updated.customDomainVerified } : null,
    tenantSettings: updated.tenantSettings, branding: safeTenantContext(updated, activeUploads).branding });
});

router.post("/medical-centers/domain/verification", requireCenter, async (req, res) => {
  const domain = normalizeHost(typeof req.body?.domain === "string" ? req.body.domain : "");
  if (!domain || domain.includes("localhost") || domain.includes(":")) { res.status(400).json({ error: "Valid domain required" }); return; }
  const [center] = await db.select().from(medicalCentersTable)
    .where(eq(medicalCentersTable.userId, (req as AuthRequest).userId!)).limit(1);
  if (!center) { res.status(404).json({ error: "Tenant not found" }); return; }
  // Reopening an existing request must not invalidate its published DNS proof.
  const sameDomain = center.customDomain === domain;
  const token = sameDomain && (center.customDomainVerificationToken || center.customDomainVerified)
    ? center.customDomainVerificationToken
    : crypto.randomBytes(24).toString("hex");
  if (!sameDomain || (!center.customDomainVerificationToken && !center.customDomainVerified)) {
    await db.update(medicalCentersTable).set({ customDomain: domain, customDomainVerified: false, customDomainVerificationToken: token }).where(eq(medicalCentersTable.id, center.id));
  }
  res.json({ domain, verificationToken: token, dns: { txtName: `_egy-doctors.${domain}`, txtValue: token },
    verified: sameDomain && center.customDomainVerified,
    provisioningStatus: sameDomain && center.customDomainVerified ? "OWNERSHIP_VERIFIED" : "DNS_PENDING",
    instructions: `After ownership verification, the EGY Doctors platform administrator must add this domain in Replit Publishing and provide the exact A and TXT records generated there. Replit activates TLS automatically after those records resolve.` });
});

// Owner-authenticated verification. Retain the DNS proof for setup review;
// it is never included in the public tenant context.
router.post("/medical-centers/domain/verify", requireCenter, async (req, res) => {
  const domain = normalizeHost(req.body?.domain);
  const token = typeof req.body?.token === "string" ? req.body.token : "";
  const [center] = await db.select().from(medicalCentersTable).where(and(
    eq(medicalCentersTable.userId, (req as AuthRequest).userId!), eq(medicalCentersTable.customDomain, domain),
    eq(medicalCentersTable.customDomainVerificationToken, token),
  )).limit(1);
  if (!center) { res.status(400).json({ error: "Domain or verification token is invalid" }); return; }
  if (center.customDomainVerified) { res.json({ verified: true, domain }); return; }
  let records: string[] = [];
  try { records = (await dns.resolveTxt(`_egy-doctors.${domain}`)).flat(); } catch { /* not published */ }
  if (!center.customDomainVerificationToken || !records.includes(center.customDomainVerificationToken)) {
    res.status(400).json({ error: "Required DNS TXT verification record was not found" }); return;
  }
  await db.update(medicalCentersTable).set({ customDomainVerified: true }).where(eq(medicalCentersTable.id, center.id));
  res.json({ verified: true, domain });
});

export default router;
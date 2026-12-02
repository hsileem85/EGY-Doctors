import { and, eq } from "drizzle-orm";
import type { Request, ErrorRequestHandler } from "express";
import { db, doctorsTable, medicalCentersTable, type TenantSettings } from "@workspace/db";

/** Host normalization is intentionally centralized to prevent tenant bypasses. */
export function normalizeHost(value: string | undefined): string {
  const host = (value ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!host) return "";
  try {
    const normalized = new URL(`http://${host}`).hostname.toLowerCase().replace(/\.$/, "");
    return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(normalized) ? normalized : "";
  } catch {
    return "";
  }
}

export class TenantResolutionError extends Error {
  constructor(
    public readonly status: 400 | 404,
    public readonly code: "INVALID_TENANT_SELECTOR" | "TENANT_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "TenantResolutionError";
  }
}

/** Express 5 forwards resolver rejections here; unrelated errors keep their handler. */
export const tenantResolutionErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (!(error instanceof TenantResolutionError) || res.headersSent) {
    next(error);
    return;
  }
  res.status(error.status).json({ error: error.message, code: error.code });
};

export async function resolveTenant(req: Request) {
  const host = normalizeHost(req.headers.host);
  if (host && host !== "localhost" && host !== "127.0.0.1") {
    const [custom] = await db.select().from(medicalCentersTable).where(and(
      eq(medicalCentersTable.customDomain, host),
      eq(medicalCentersTable.customDomainVerified, true),
      eq(medicalCentersTable.isActive, true),
    )).limit(1);
    if (custom) return custom;
  }
  // Path-based portals pass their slug explicitly; verified hosts take priority.
  const selectors = ["tenant", "preview_tenant"] as const;
  // Express's simple parser leaves bracket notation as literal keys instead of
  // objects/arrays. Do not let that malformed selector look like an absent one.
  if (Object.keys(req.query).some(key => selectors.some(selector => key.startsWith(`${selector}[`)))) {
    throw new TenantResolutionError(400, "INVALID_TENANT_SELECTOR", "Tenant selector must be a non-empty string");
  }
  const supplied = selectors.filter(key => Object.prototype.hasOwnProperty.call(req.query, key));
  // Only a truly absent selector is an intentional marketplace request.
  if (supplied.length === 0) return undefined;
  for (const key of supplied) {
    const value = req.query[key];
    if (typeof value !== "string" || !value.trim()) {
      throw new TenantResolutionError(400, "INVALID_TENANT_SELECTOR", "Tenant selector must be a non-empty string");
    }
  }
  const slug = (req.query[supplied[0]] as string).toLowerCase();
  const [tenant] = await db.select().from(medicalCentersTable).where(and(
    eq(medicalCentersTable.slug, slug), eq(medicalCentersTable.isActive, true),
  )).limit(1);
  if (tenant) return tenant;
  // Preserve shared links from before hospital-name slugs were introduced.
  const legacy = /^medical-center-([1-9]\d*)$/.exec(slug);
  if (legacy && Number.isSafeInteger(Number(legacy[1]))) {
    const [oldTenant] = await db.select().from(medicalCentersTable).where(and(
      eq(medicalCentersTable.id, Number(legacy[1])), eq(medicalCentersTable.isActive, true),
    )).limit(1);
    if (oldTenant) return oldTenant;
  }
  throw new TenantResolutionError(404, "TENANT_NOT_FOUND", "Tenant not found");
}

/**
 * Resolves branding from the persisted doctor affiliation, not from request
 * context. This is intentionally restricted to active centers so that a
 * revoked/inactive affiliation immediately falls back to EGY Doctors.
 */
export async function resolveDoctorTenantSettings(doctorId: number): Promise<TenantSettings | null> {
  const [row] = await db.select({ tenantSettings: medicalCentersTable.tenantSettings })
    .from(doctorsTable)
    .innerJoin(medicalCentersTable, eq(doctorsTable.affiliatedCenterId, medicalCentersTable.id))
    .where(and(eq(doctorsTable.id, doctorId), eq(medicalCentersTable.isActive, true)))
    .limit(1);
  return row?.tenantSettings ?? null;
}

export function safeTenantContext(tenant: Awaited<ReturnType<typeof resolveTenant>>, uploads: Array<{ id: number; kind: string; objectPath?: string }> = []) {
  if (!tenant) return { isTenant: false, centerId: null, slug: null, branding: null };
  const settings = tenant.tenantSettings ?? {};
  return {
    isTenant: true, centerId: tenant.id, slug: tenant.slug,
    branding: {
      name: tenant.name, nameAr: tenant.nameAr,
      logoPath: settings.logoPath ?? null, faviconPath: settings.faviconPath ?? null,
      logoUrl: uploads.find((u) => u.kind === "logo" && u.objectPath === settings.logoPath) ? `/api/tenant-brand-assets/${uploads.find((u) => u.kind === "logo" && u.objectPath === settings.logoPath)!.id}` : null,
      faviconUrl: uploads.find((u) => u.kind === "favicon" && u.objectPath === settings.faviconPath) ? `/api/tenant-brand-assets/${uploads.find((u) => u.kind === "favicon" && u.objectPath === settings.faviconPath)!.id}` : null,
      fontHeadingUrl: uploads.find((u) => u.kind === "font" && u.objectPath === settings.fontHeadingPath) ? `/api/tenant-brand-assets/${uploads.find((u) => u.kind === "font" && u.objectPath === settings.fontHeadingPath)!.id}` : null,
      fontBodyUrl: uploads.find((u) => u.kind === "font" && u.objectPath === settings.fontBodyPath) ? `/api/tenant-brand-assets/${uploads.find((u) => u.kind === "font" && u.objectPath === settings.fontBodyPath)!.id}` : null,
      fontUrls: uploads.filter((u) => u.kind === "font" && (u.objectPath === settings.fontHeadingPath || u.objectPath === settings.fontBodyPath)).map((u) => `/api/tenant-brand-assets/${u.id}`),
      primaryColor: settings.primaryColor ?? null, secondaryColor: settings.secondaryColor ?? null,
      brandColor: settings.brandColor ?? settings.primaryColor ?? null,
      themePreset: settings.themePreset ?? "clean",
      headerStyle: settings.headerStyle ?? "light",
      fontHeading: settings.fontHeading ?? null, fontBody: settings.fontBody ?? null,
    },
    content: { welcomeEn: settings.welcomeEn ?? null, welcomeAr: settings.welcomeAr ?? null },
    portal: { showContactPage: settings.showContactPage === true, hotline: settings.hotline || null },
    contact: settings.contact ?? null,
  };
}
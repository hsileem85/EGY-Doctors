import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db, medicalCentersTable } from "@workspace/db";

export function centerNameSlug(name: string, nameAr?: string | null): string {
  return (name || nameAr || "").normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");
}

export async function ensureCenterSlug(centerId: number, executor: any = db) {
  const [center] = await executor.select().from(medicalCentersTable).where(eq(medicalCentersTable.id, centerId)).limit(1);
  if (!center) return undefined;
  // Named links remain stable even if the hospital later renames its profile.
  if (center.slug && center.slug !== `medical-center-${center.id}`) return center;
  const base = centerNameSlug(center.name, center.nameAr) || `hospital-${center.id}`;
  let slug = base;
  let suffix = 0;
  while (true) {
    const [existing] = await executor.select({ id: medicalCentersTable.id }).from(medicalCentersTable)
      .where(and(eq(medicalCentersTable.slug, slug), ne(medicalCentersTable.id, center.id))).limit(1);
    if (!existing) break;
    slug = `${base}-${center.id}${suffix ? `-${suffix}` : ""}`;
    suffix++;
  }
  const [updated] = await executor.update(medicalCentersTable)
    .set({ slug })
    .where(and(eq(medicalCentersTable.id, center.id),
      center.slug ? eq(medicalCentersTable.slug, center.slug) : isNull(medicalCentersTable.slug)))
    .returning();
  if (updated) return updated;
  const [current] = await executor.select().from(medicalCentersTable).where(eq(medicalCentersTable.id, center.id)).limit(1);
  return current;
}

/** Upgrade only machine-generated links; old numeric URLs remain aliases. */
export async function initializeCenterSlugs() {
  const centers = await db.select({ id: medicalCentersTable.id }).from(medicalCentersTable)
    .where(or(isNull(medicalCentersTable.slug),
      sql`${medicalCentersTable.slug} = 'medical-center-' || ${medicalCentersTable.id}::text`))
    .orderBy(asc(medicalCentersTable.id));
  for (const center of centers) await ensureCenterSlug(center.id);
}
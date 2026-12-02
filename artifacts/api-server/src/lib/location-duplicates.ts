import { db, areasTable, citiesTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

type Location = { id: number; name: string; nameAr: string | null; cityId?: number; displayOrder?: number };
export const normalizeLocationName = (name: string | null | undefined) =>
  (name || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

export function sameLocation(a: Pick<Location, "name" | "nameAr" | "cityId">, b: Pick<Location, "name" | "nameAr" | "cityId">) {
  if (a.cityId !== b.cityId) return false;
  return Boolean(normalizeLocationName(a.name) && normalizeLocationName(a.name) === normalizeLocationName(b.name))
    || Boolean(normalizeLocationName(a.nameAr) && normalizeLocationName(a.nameAr) === normalizeLocationName(b.nameAr));
}

/** Preserve every stored ID, choosing the oldest ID as the visible representative. */
export function locationGroups<T extends Location>(rows: T[]): T[][] {
  const groups: T[][] = [];
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const matches = groups.filter(group => group.some(item => sameLocation(item, row)));
    if (!matches.length) groups.push([row]);
    else {
      matches[0]!.push(row);
      for (const group of matches.slice(1)) {
        matches[0]!.push(...group);
        groups.splice(groups.indexOf(group), 1);
      }
    }
  }
  return groups.map(group => group.sort((a, b) => a.id - b.id));
}

export function uniqueLocations<T extends Location>(rows: T[]): Array<T & { equivalentIds: number[] }> {
  return locationGroups(rows).map(group => ({ ...group[0]!, equivalentIds: group.map(row => row.id) }))
    .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.id - b.id);
}

export function equivalentLocationIds<T extends Location>(rows: T[], id: number): number[] {
  return locationGroups(rows).find(group => group.some(row => row.id === id))?.map(row => row.id) || [id];
}

export async function equivalentCityIds(id: number) {
  return equivalentLocationIds(await db.select().from(citiesTable), id);
}

export async function equivalentAreaIds(id: number) {
  return equivalentLocationIds(await db.select().from(areasTable), id);
}

type LocationWrite = { name?: string; nameAr?: string; cityId?: number; displayOrder?: number; isActive?: string };

/** Serialize location saves so double-clicks/concurrent saves cannot create duplicates. */
export async function saveUniqueLocation(kind: "city" | "area", data: LocationWrite, id?: number) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${kind === "city" ? -110001 : -110002})`);
    const rows = kind === "city" ? await tx.select().from(citiesTable) : await tx.select().from(areasTable);
    const existing = id === undefined ? undefined : rows.find(row => row.id === id);
    if (id !== undefined && !existing) return { status: 404, error: "Location not found" };
    const candidate = { ...existing, ...data, name: (data.name ?? existing?.name ?? "").trim(),
      nameAr: (data.nameAr ?? existing?.nameAr ?? "").trim() };
    if (!candidate.name || !candidate.nameAr) return { status: 400, error: "Enter both English and Arabic location names." };
    // Permit metadata changes/deactivation on legacy duplicates, but not a new collision.
    const renamed = !existing || candidate.name !== existing.name || candidate.nameAr !== existing.nameAr
      || ("cityId" in candidate && candidate.cityId !== ("cityId" in existing ? existing.cityId : undefined));
    if (renamed && rows.some(row => row.id !== id && sameLocation(row, candidate))) {
      return { status: 409, error: kind === "area" ? "This area already exists in this city." : "This city already exists." };
    }
    if (candidate.displayOrder === undefined) {
      candidate.displayOrder = Math.max(0, ...rows.filter(row => kind === "city"
        || ("cityId" in row && "cityId" in candidate && row.cityId === candidate.cityId)).map(row => row.displayOrder)) + 1;
    }
    const values = { name: candidate.name, nameAr: candidate.nameAr, displayOrder: candidate.displayOrder,
      ...(candidate.isActive !== undefined ? { isActive: candidate.isActive } : {}) };
    if (kind === "city") {
      const [row] = id === undefined ? await tx.insert(citiesTable).values(values).returning()
        : await tx.update(citiesTable).set(values).where(eq(citiesTable.id, id)).returning();
      return { row };
    }
    const cityId = "cityId" in candidate ? candidate.cityId : undefined;
    if (typeof cityId !== "number") return { status: 400, error: "Choose a city." };
    const [row] = id === undefined ? await tx.insert(areasTable).values({ ...values, cityId }).returning()
      : await tx.update(areasTable).set({ ...values, cityId }).where(eq(areasTable.id, id)).returning();
    return { row };
  });
}
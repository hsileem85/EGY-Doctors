import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: [] as Array<{ id: number; name: string; nameAr: string; cityId?: number; displayOrder: number }>,
  write: vi.fn(),
  lock: vi.fn(),
}));
vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  const write = (values: Record<string, unknown>) => ({
    returning: async () => { state.write(values); return [{ id: 99, ...values }]; },
    where: () => ({ returning: async () => { state.write(values); return [{ id: 1, ...values }]; } }),
  });
  const tx = {
    execute: state.lock,
    select: () => ({ from: async () => state.rows }),
    insert: () => ({ values: write }),
    update: () => ({ set: write }),
  };
  return { ...schema, db: { ...tx, transaction: (callback: (value: typeof tx) => unknown) => callback(tx) } };
});
const { uniqueLocations, equivalentLocationIds, saveUniqueLocation, normalizeLocationName } = await import("./location-duplicates.js");
const area = (id: number, cityId = 1, name = "Maadi", nameAr = "المعادي") => ({ id, cityId, name, nameAr, displayOrder: 0 });
beforeEach(() => { state.rows = [area(1)]; state.write.mockClear(); state.lock.mockClear(); });

describe("location dropdown deduplication without deleting stored IDs", () => {
  it("shows one representative for six copies, independent of response order", () => {
    const rows = [6, 3, 5, 1, 2, 4].map(id => area(id));
    expect(uniqueLocations(rows).map(row => row.id)).toEqual([1]);
    expect(uniqueLocations(rows)[0]?.equivalentIds).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows).toHaveLength(6);
    expect(equivalentLocationIds(rows, 5)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("normalizes case and extra whitespace", () => {
    expect(normalizeLocationName("  NEW   Cairo ")).toBe("new cairo");
    expect(uniqueLocations([area(1), area(2, 1, "  MAADI  ")])).toHaveLength(1);
  });
  it("deduplicates Arabic labels and preserves equivalent IDs through aliases", () => {
    const rows = [area(1), area(2, 1, "Al Maadi"), area(3, 1, "Al Maadi", "معادي")];
    expect(uniqueLocations(rows)).toHaveLength(1);
    expect(equivalentLocationIds(rows, 3)).toEqual([1, 2, 3]);
  });
  it("keeps identically named areas in different cities separate", () => {
    expect(uniqueLocations([area(1), area(2, 2)])).toHaveLength(2);
    expect(equivalentLocationIds([area(1), area(2, 2)], 2)).toEqual([2]);
  });
  it("keeps distinct areas and city display order", () => {
    const rows = [area(3, 1, "Nasr City", "مدينة نصر"), { ...area(2), displayOrder: 2 }, { ...area(1), displayOrder: 2 }];
    expect(uniqueLocations(rows).map(row => row.id)).toEqual([3, 1]);
  });
});

describe("duplicate-safe location saves", () => {
  it("rejects duplicate area creates, including double-click replay, without writes", async () => {
    expect(await saveUniqueLocation("area", { cityId: 1, name: " MAADI ", nameAr: "المعادي" }))
      .toMatchObject({ status: 409 });
    expect(state.write).not.toHaveBeenCalled();
    expect(state.lock).toHaveBeenCalledTimes(1);
  });
  it("rejects duplicate city creates by either language", async () => {
    state.rows = [{ id: 1, name: "Cairo", nameAr: "القاهرة", displayOrder: 0 }];
    expect(await saveUniqueLocation("city", { name: "cairo ", nameAr: "القاهرة" })).toMatchObject({ status: 409 });
  });
  it("permits the same area label in another city", async () => {
    expect(await saveUniqueLocation("area", { cityId: 2, name: "Maadi", nameAr: "المعادي" }))
      .toHaveProperty("row");
    expect(state.write).toHaveBeenCalledWith(expect.objectContaining({ cityId: 2, displayOrder: 1 }));
  });
  it("rejects rename/move collisions but allows editing the record itself", async () => {
    state.rows.push(area(2, 1, "Nasr City", "مدينة نصر"));
    expect(await saveUniqueLocation("area", { name: "Maadi", nameAr: "المعادي" }, 2)).toMatchObject({ status: 409 });
    expect(await saveUniqueLocation("area", { displayOrder: 3 }, 1)).toHaveProperty("row");
  });
  it("allows deactivating historical duplicates without requiring deletion", async () => {
    state.rows.push(area(2));
    expect(await saveUniqueLocation("area", { isActive: "false" }, 1)).toHaveProperty("row");
  });
  it("handles missing records and empty names explicitly", async () => {
    expect(await saveUniqueLocation("area", { name: "New" }, 999)).toMatchObject({ status: 404 });
    expect(await saveUniqueLocation("city", { name: "  ", nameAr: "القاهرة" })).toMatchObject({ status: 400 });
  });
});
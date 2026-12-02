import { describe, expect, it, vi } from "vitest";
import { centerNameSlug, ensureCenterSlug } from "./center-slug.js";

function executor(center: Record<string, unknown>, collisions: Array<{ id: number }[]> = []) {
  let call = 0;
  const update = vi.fn((values) => {
    Object.assign(center, values);
    return { where: () => ({ returning: async () => [center] }) };
  });
  return {
    select: () => ({ from: () => ({ where: () => ({
      limit: async () => call++ === 0 ? [center] : (collisions.shift() ?? []),
    }) }) }),
    update: () => ({ set: update }),
    updateSpy: update,
  };
}

describe("hospital-name slugs", () => {
  it("normalizes hospital names without numeric defaults", () => {
    expect(centerNameSlug("Katameya Clinic")).toBe("katameya-clinic");
    expect(centerNameSlug("  Nile Hospital & Clinics!  ")).toBe("nile-hospital-clinics");
    expect(centerNameSlug("Hôpital")).toBe("hopital");
    expect(centerNameSlug("", "مستشفى القطامية")).toBe("مستشفى-القطامية");
  });
  it("replaces the old machine-generated slug", async () => {
    const db = executor({ id: 13, name: "Katameya Clinic", slug: "medical-center-13" });
    expect((await ensureCenterSlug(13, db))?.slug).toBe("katameya-clinic");
  });
  it("preserves an already named slug after a hospital rename", async () => {
    const db = executor({ id: 13, name: "New Name", slug: "katameya-clinic" });
    expect((await ensureCenterSlug(13, db))?.slug).toBe("katameya-clinic");
    expect(db.updateSpy).not.toHaveBeenCalled();
  });
  it("adds an identity suffix only when another hospital owns the name", async () => {
    const db = executor({ id: 13, name: "Katameya Clinic", slug: null }, [[{ id: 5 }], []]);
    expect((await ensureCenterSlug(13, db))?.slug).toBe("katameya-clinic-13");
  });
});
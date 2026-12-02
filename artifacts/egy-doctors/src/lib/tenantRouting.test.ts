import { describe, expect, it } from "vitest";
import { portalPath, selectedTenant } from "./tenantRouting";

describe("hospital portal paths", () => {
  it("recognizes the portal home and nested routes", () => {
    expect(portalPath("/t/katameya-clinic")).toEqual({ slug: "katameya-clinic", prefix: "/t/katameya-clinic" });
    expect(selectedTenant("/t/katameya-clinic/search", "?cityId=1")).toBe("katameya-clinic");
    expect(selectedTenant("/t/katameya-clinic/doctor/15", "")).toBe("katameya-clinic");
  });
  it("supports artifact base paths and numeric legacy aliases", () => {
    expect(selectedTenant("/app/t/medical-center-13/auth", "", "/app/")).toBe("medical-center-13");
    expect(portalPath("/other/t/hospital", "/app/")).toBeNull();
  });
  it("gives the path priority over a conflicting query parameter", () => {
    expect(selectedTenant("/t/katameya-clinic", "?preview_tenant=another-hospital")).toBe("katameya-clinic");
  });
  it("retains query-based previews and does not select a tenant for the marketplace", () => {
    expect(selectedTenant("/", "?preview_tenant=hospital")).toBe("hospital");
    expect(selectedTenant("/search", "?tenant=hospital")).toBe("hospital");
    expect(selectedTenant("/", "")).toBeUndefined();
  });
  it("supports Arabic slugs but rejects encoded separators and malformed paths", () => {
    expect(portalPath(`/t/${encodeURIComponent("مستشفى-القطامية")}`)?.slug).toBe("مستشفى-القطامية");
    expect(portalPath("/t/hospital%2Fanother")).toBeNull();
    expect(portalPath("/t/%ZZ")).toBeNull();
    expect(portalPath("/t/")).toBeNull();
  });
});
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  rows: [] as Array<Array<Record<string, unknown>>>,
  predicates: [] as unknown[],
}));
vi.mock("@workspace/db", async () => ({
  ...await import("@workspace/db/schema"),
  db: { select: () => ({ from: () => ({
    where: (predicate: unknown) => {
      state.predicates.push(predicate);
      return { limit: async () => state.rows.shift() ?? [] };
    },
  }) }) },
}));
const { normalizeHost, resolveTenant } = await import("./tenant.js");

beforeEach(() => {
  state.rows = [];
  state.predicates = [];
});

describe("tenant host normalization", () => {
  it("normalizes case, trailing dot, and forwarded host ports", () => {
    expect(normalizeHost(" EXAMPLE.COM:443. ")).toBe("example.com");
    expect(normalizeHost("hospital.example.com")).toBe("hospital.example.com");
  });
  it("rejects malformed or empty hosts", () => {
    expect(normalizeHost("")).toBe("");
    expect(normalizeHost("not a host")).toBe("");
  });
});

describe("portal tenant resolution", () => {
  const req = (slug: string, host = "localhost") => ({
    headers: { host }, query: { preview_tenant: slug },
  }) as unknown as Request;

  it("resolves a named portal", async () => {
    state.rows = [[{ id: 13, slug: "katameya-clinic" }]];
    expect((await resolveTenant(req("katameya-clinic")))?.id).toBe(13);
  });
  it("resolves old numeric links by exact hospital identity, still requiring active status", async () => {
    state.rows = [[], [{ id: 13, slug: "katameya-clinic" }]];
    expect((await resolveTenant(req("medical-center-13")))?.slug).toBe("katameya-clinic");
    const compiled = new PgDialect().sqlToQuery(state.predicates[1] as SQL);
    expect(compiled.params).toEqual([13, true]);
  });
  it("does not expose the marketplace as a fallback for an unknown portal", async () => {
    await expect(resolveTenant(req("not-a-hospital"))).rejects.toMatchObject({
      status: 404, code: "TENANT_NOT_FOUND",
    });
    expect(state.predicates).toHaveLength(1);
  });
  it("returns no tenant only when neither selector was supplied", async () => {
    const request = { headers: { host: "localhost" }, query: {} } as Request;
    expect(await resolveTenant(request)).toBeUndefined();
    expect(state.predicates).toHaveLength(0);
  });
  it.each(["tenant", "preview_tenant"])("rejects malformed %s values without querying providers", async key => {
    for (const value of ["", "   ", ["one", "two"], { slug: "hospital" }, undefined]) {
      const request = { headers: { host: "localhost" }, query: { [key]: value } } as unknown as Request;
      await expect(resolveTenant(request)).rejects.toMatchObject({
        status: 400, code: "INVALID_TENANT_SELECTOR",
      });
    }
    expect(state.predicates).toHaveLength(0);
  });
  it("keeps tenant selector precedence and case-insensitive named links", async () => {
    state.rows = [[{ id: 13, slug: "katameya-clinic" }]];
    const request = req("other-hospital");
    request.query.tenant = "KATAMEYA-CLINIC";
    expect((await resolveTenant(request))?.id).toBe(13);
    expect(new PgDialect().sqlToQuery(state.predicates[0] as SQL).params).toEqual(["katameya-clinic", true]);
  });
  it("does not fall back to a valid preview selector after an unknown tenant selector", async () => {
    const request = req("katameya-clinic");
    request.query.tenant = "unknown";
    await expect(resolveTenant(request)).rejects.toMatchObject({ status: 404 });
    expect(state.predicates).toHaveLength(1);
  });
  it("rejects missing legacy aliases rather than returning an unscoped result", async () => {
    await expect(resolveTenant(req("medical-center-13"))).rejects.toMatchObject({ status: 404 });
    expect(state.predicates).toHaveLength(2);
  });
  it("gives a verified custom host priority over another requested tenant", async () => {
    state.rows = [[{ id: 7, slug: "host-hospital" }]];
    expect((await resolveTenant(req("other-hospital", "booking.hospital.com")))?.id).toBe(7);
    expect(state.predicates).toHaveLength(1);
  });
  it("keeps verified host precedence even over malformed selectors", async () => {
    state.rows = [[{ id: 7, slug: "host-hospital" }]];
    expect((await resolveTenant(req("", "booking.hospital.com")))?.id).toBe(7);
    expect(state.predicates).toHaveLength(1);
    expect(new PgDialect().sqlToQuery(state.predicates[0] as SQL).params).toEqual(["booking.hospital.com", true, true]);
  });
});
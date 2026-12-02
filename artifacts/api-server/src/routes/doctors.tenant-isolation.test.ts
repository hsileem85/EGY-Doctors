import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { appointmentsTable, doctorsTable, medicalCentersTable, usersTable } from "@workspace/db/schema";

// Purely in-memory fixtures: this suite never imports a database connection.
const state = vi.hoisted(() => ({
  hospitals: [] as Array<Record<string, unknown>>,
  doctors: [] as Array<Record<string, unknown>>,
  predicates: [] as Array<{ table: unknown; sql: string; params: unknown[] }>,
  select: vi.fn(),
}));
vi.mock("@workspace/db", async () => ({
  ...await import("@workspace/db/schema"),
  db: { select: state.select },
}));
vi.mock("../lib/wallet.service.js", () => ({
  releaseReservedCashbackInTx: vi.fn(), releaseBookingEscrowInTx: vi.fn(),
  escrowBookingInTx: vi.fn(), refundBookingEscrowInTx: vi.fn(),
}));
vi.mock("../lib/email", () => ({
  sendAppointmentConfirmedEmail: vi.fn(), sendAppointmentCancelledEmail: vi.fn(),
}));
vi.mock("../lib/paymob.service.js", () => ({ dispatchPaymobRefund: vi.fn() }));
vi.mock("@replit/connectors-sdk", () => ({ ReplitConnectors: class {} }));

const { default: doctorsRouter } = await import("./doctors");
const { default: appointmentsRouter } = await import("./appointments");
const { default: tenantRouter } = await import("./tenant");
const { tenantResolutionErrorHandler } = await import("../lib/tenant");
const app = express().use(express.json()).use("/api", doctorsRouter, appointmentsRouter, tenantRouter)
  .use(tenantResolutionErrorHandler);
const dialect = new PgDialect();
const hospitals = [
  { id: 91001, slug: "fixture-hospital-alpha", name: "Fixture Alpha", customDomain: "alpha.fixture.test", customDomainVerified: true, isActive: true },
  { id: 91002, slug: "fixture-hospital-beta", name: "Fixture Beta", customDomain: "beta.fixture.test", customDomainVerified: true, isActive: true },
];
const doctors = [
  { id: 92001, affiliatedCenterId: 91001, nameEn: "Fixture Alpha Doctor" },
  { id: 92002, affiliatedCenterId: 91002, nameEn: "Fixture Beta Doctor" },
  { id: 92003, affiliatedCenterId: null, nameEn: "Fixture Marketplace Doctor" },
].map(row => ({
  ...row, accountStatus: "approved", isActive: true, userId: row.id + 100,
  affiliatedCenterName: hospitals.find(hospital => hospital.id === row.affiliatedCenterId)?.name ?? null,
  affiliatedCenterServices: [],
}));

// Evaluate the actual Drizzle WHERE clauses rather than preselecting a response
// from the requested slug. Removing the affiliation filter must leak fixtures
// and fail these assertions. Unknown predicates fail loudly.
function matches(row: Record<string, unknown>, predicate: SQL): boolean {
  const { sql, params } = dialect.sqlToQuery(predicate);
  const terms = [...sql.matchAll(/"[^"]+"\."([^"]+)" = \$(\d+)/g)];
  if (!terms.length || /\bor\b/i.test(sql)) throw new Error(`Unsupported fixture predicate: ${sql}`);
  return terms.every(([, column, index]) => {
    const key = column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return row[key] === params[Number(index) - 1];
  });
}

beforeEach(() => {
  app.set("query parser", "simple");
  state.hospitals = structuredClone(hospitals);
  state.doctors = structuredClone(doctors);
  state.predicates = [];
  state.select.mockReset().mockImplementation(() => {
    let table: unknown;
    let predicate: SQL;
    const results = () => {
      const rows = table === medicalCentersTable ? state.hospitals : table === doctorsTable ? state.doctors :
        table === usersTable ? [{ id: 93001, name: "Fixture Patient", phone: "01000000000", role: "patient", isActive: true }] : [];
      return rows.filter(row => matches(row, predicate));
    };
    const query = {
      from(value: unknown) { table = value; return query; },
      leftJoin() { return query; },
      innerJoin() { return query; },
      where(value: SQL) {
        predicate = value;
        state.predicates.push({ table, ...dialect.sqlToQuery(value) });
        return query;
      },
      limit: async (n: number) => results().slice(0, n),
      orderBy: async () => results(),
      then: (resolve: (rows: Array<Record<string, unknown>>) => unknown) => Promise.resolve(results()).then(resolve),
    };
    return query;
  });
});
afterEach(() => {
  state.hospitals = [];
  state.doctors = [];
  state.predicates = [];
  vi.clearAllMocks();
});

describe("hospital public provider isolation", () => {
  it.each(hospitals)("lists only affiliated doctors for $slug, including name searches", async hospital => {
    for (const q of ["", "Fixture", hospital.id === 91001 ? "Beta" : "Alpha"]) {
      const response = await request(app).get("/api/doctors").query({ preview_tenant: hospital.slug, q });
      expect(response.status).toBe(200);
      const expected = q === "Beta" || q === "Alpha" ? [] : [hospital.id === 91001 ? 92001 : 92002];
      expect(response.body.map((row: { id: number }) => row.id)).toEqual(expected);
      const predicate = state.predicates.filter(p => p.table === doctorsTable).at(-1)!;
      expect(predicate.sql).toContain('"doctors"."affiliated_center_id" =');
      expect(predicate.params).toContain(hospital.id);
    }
  });

  it.each(hospitals)("allows own detail but returns 404 for other providers in $slug", async hospital => {
    for (const doctor of doctors) {
      const response = await request(app).get(`/api/doctors/${doctor.id}`).query({ preview_tenant: hospital.slug });
      if (doctor.affiliatedCenterId === hospital.id) {
        expect(response.status).toBe(200);
        expect(response.body.id).toBe(doctor.id);
        expect(response.body.affiliatedCenter.id).toBe(hospital.id);
      } else {
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Doctor not found" });
      }
    }
  });

  it("keeps verified custom hosts authoritative over conflicting slug selectors", async () => {
    const response = await request(app).get("/api/doctors")
      .set("Host", hospitals[0].customDomain)
      .query({ tenant: hospitals[1].slug, preview_tenant: hospitals[1].slug });
    expect(response.body.map((row: { id: number }) => row.id)).toEqual([92001]);
    const detail = await request(app).get("/api/doctors/92002")
      .set("Host", hospitals[0].customDomain).query({ preview_tenant: hospitals[1].slug });
    expect(detail.status).toBe(404);
  });

  it("preserves legacy hospital selectors and the unscoped marketplace", async () => {
    const legacy = await request(app).get("/api/doctors").query({ preview_tenant: "medical-center-91002" });
    expect(legacy.body.map((row: { id: number }) => row.id)).toEqual([92002]);
    const marketplace = await request(app).get("/api/doctors");
    expect(marketplace.body.map((row: { id: number }) => row.id)).toEqual([92001, 92002, 92003]);
    const detail = await request(app).get("/api/doctors/92003");
    expect(detail.status).toBe(200);
    expect(detail.body.id).toBe(92003);
  });
});

describe("invalid explicit selectors fail closed across public tenant consumers", () => {
  const paths = [
    "/api/doctors", "/api/doctors/92003",
    "/api/appointments/slots?doctorId=92003", "/api/tenant/context",
    "/api/appointments",
  ];
  function call(path: string) {
    return path === "/api/appointments" ? request(app).post(path).send({ doctorId: 92003 }) : request(app).get(path);
  }

  it.each(paths)("rejects unknown, inactive, and missing legacy hospitals at %s before provider access", async path => {
    state.hospitals.push({ id: 91004, slug: "inactive-hospital", isActive: false });
    for (const key of ["tenant", "preview_tenant"]) {
      for (const slug of ["unknown-hospital", "inactive-hospital", "medical-center-91004", "medical-center-99999"]) {
        state.predicates = [];
        const response = await call(path).query({ [key]: slug });
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Tenant not found", code: "TENANT_NOT_FOUND" });
        expect(state.predicates.every(p => p.table === medicalCentersTable)).toBe(true);
      }
    }
  });

  it.each(paths)("rejects empty, repeated, and structured selectors at %s", async path => {
    for (const parser of ["simple", "extended"]) {
      app.set("query parser", parser);
      for (const query of [
        "tenant=", "preview_tenant=", "tenant=%20%20",
        "tenant=one&tenant=two", "preview_tenant=one&preview_tenant=two",
        "tenant[slug]=one", "preview_tenant[slug]=one", "tenant[]=one",
      ]) {
        state.predicates = [];
        const response = await call(path).query(query);
        expect(response.status).toBe(400);
        expect(response.body.code).toBe("INVALID_TENANT_SELECTOR");
        expect(state.predicates.every(p => p.table === medicalCentersTable)).toBe(true);
      }
    }
  });

  it("does not use preview_tenant after an unknown higher-priority tenant", async () => {
    const response = await request(app).get("/api/doctors")
      .query({ tenant: "unknown-hospital", preview_tenant: hospitals[0].slug });
    expect(response.status).toBe(404);
    expect(state.predicates.every(p => p.table === medicalCentersTable)).toBe(true);
  });

  it("keeps a verified host authoritative even when explicit selectors are invalid", async () => {
    for (const query of ["tenant=unknown-hospital", "preview_tenant=", "tenant=one&tenant=two"]) {
      const response = await request(app).get("/api/doctors").set("Host", hospitals[0].customDomain).query(query);
      expect(response.status).toBe(200);
      expect(response.body.map((row: { id: number }) => row.id)).toEqual([92001]);
      const detail = await request(app).get("/api/doctors/92003").set("Host", hospitals[0].customDomain).query(query);
      expect(detail.status).toBe(404);
    }
  });

  it("does not accept an unverified host or a suffix match as a tenant", async () => {
    state.hospitals[0].customDomainVerified = false;
    for (const host of [hospitals[0].customDomain, `evil.${hospitals[1].customDomain}`]) {
      const response = await request(app).get("/api/doctors").set("Host", host).query({ tenant: "unknown-hospital" });
      expect(response.status).toBe(404);
    }
  });
});

describe("appointment and context tenant controls", () => {
  const auth = () => `Bearer ${jwt.sign({ sub: 93001, role: "patient" }, process.env.JWT_SECRET ?? "dev-secret-change-in-prod")}`;

  it("preserves marketplace slots and context when no selector is supplied", async () => {
    expect((await request(app).get("/api/appointments/slots?doctorId=92003")).status).toBe(200);
    const context = await request(app).get("/api/tenant/context");
    expect(context.status).toBe(200);
    expect(context.body.tenant.isTenant).toBe(false);
    expect((await request(app).post("/api/appointments").send({ doctorId: 92003 })).status).toBe(401);
  });

  it.each([hospitals[0].slug, "medical-center-91001"])("preserves scoped slots and context through %s", async slug => {
    const own = await request(app).get("/api/appointments/slots?doctorId=92001").query({ tenant: slug });
    expect(own.status).toBe(200);
    expect(state.predicates.some(p => p.table === appointmentsTable)).toBe(true);
    for (const doctorId of [92002, 92003]) {
      const foreign = await request(app).get("/api/appointments/slots").query({ doctorId, tenant: slug });
      expect(foreign.status).toBe(404);
    }
    const context = await request(app).get("/api/tenant/context").query({ tenant: slug });
    expect(context.status).toBe(200);
    expect(context.body.tenant.centerId).toBe(91001);
  });

  it.each([hospitals[0].slug, "medical-center-91001"])("prevents booking unrelated doctors through %s", async slug => {
    for (const doctorId of [92002, 92003]) {
      const response = await request(app).post("/api/appointments").set("Authorization", auth())
        .query({ preview_tenant: slug }).send({ doctorId, appointmentDate: "2026-10-04", appointmentTime: "9:00 AM" });
      expect(response.status).toBe(422);
      expect(response.body.error).toBe("Doctor is not available for this tenant");
      const predicate = state.predicates.filter(p => p.table === doctorsTable).at(-1)!;
      expect(predicate.sql).toContain('"doctors"."affiliated_center_id" =');
      expect(predicate.params).toEqual([doctorId, 91001]);
    }
  });

  it("keeps verified-host scope for slots, booking, and context despite an invalid selector", async () => {
    const host = hospitals[0].customDomain;
    const ownSlots = await request(app).get("/api/appointments/slots?doctorId=92001")
      .set("Host", host).query({ tenant: "unknown-hospital" });
    expect(ownSlots.status).toBe(200);
    const foreignSlots = await request(app).get("/api/appointments/slots?doctorId=92003")
      .set("Host", host).query({ tenant: "unknown-hospital" });
    expect(foreignSlots.status).toBe(404);
    const booking = await request(app).post("/api/appointments").set("Authorization", auth())
      .set("Host", host).query({ tenant: "unknown-hospital" })
      .send({ doctorId: 92003, appointmentDate: "2026-10-04", appointmentTime: "9:00 AM" });
    expect(booking.status).toBe(422);
    const context = await request(app).get("/api/tenant/context")
      .set("Host", host).query({ tenant: "unknown-hospital" });
    expect(context.status).toBe(200);
    expect(context.body.tenant.centerId).toBe(91001);
  });
});
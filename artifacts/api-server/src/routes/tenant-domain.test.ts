import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  center: {
    id: 19, customDomain: "portal.example.com",
    customDomainVerified: false, customDomainVerificationToken: "existing-dns-proof" as string | null,
    tenantSettings: {} as Record<string, unknown>,
  },
  update: vi.fn(),
  resolveTxt: vi.fn(),
}));

vi.mock("node:dns", () => ({ promises: { resolveTxt: state.resolveTxt } }));
vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: () => {
        const query = {
          from: () => query,
          innerJoin: () => query,
          where: () => query,
          limit: async () => [state.center],
          then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        };
        return query;
      },
      update: () => ({
        set: (data: Partial<typeof state.center>) => ({
          where: () => {
            state.update(data);
            Object.assign(state.center, data);
            return Object.assign(Promise.resolve(), { returning: async () => [state.center] });
          },
        }),
      }),
    },
  };
});

const { default: router } = await import("./tenant.js");
const app = express();
app.use(express.json());
app.use("/api", router);
const auth = `Bearer ${jwt.sign({ sub: 42, role: "medical_center" }, process.env.JWT_SECRET ?? "dev-secret-change-in-prod")}`;

beforeEach(() => {
  state.center.customDomain = "portal.example.com";
  state.center.customDomainVerified = false;
  state.center.customDomainVerificationToken = "existing-dns-proof";
  state.center.tenantSettings = {};
  state.update.mockClear();
  state.resolveTxt.mockReset().mockResolvedValue([["existing-dns-proof"]]);
});

describe("hospital portal configuration", () => {
  it("defaults Contact Us to hidden and does not inherit the marketplace hotline", async () => {
    const res = await request(app).get("/api/tenant/context?preview_tenant=test-hospital");
    expect(res.status).toBe(200);
    expect(res.body.tenant.portal).toEqual({ showContactPage: false, hotline: null });
  });

  it("persists Contact Us visibility and hotline and exposes them to portal visitors", async () => {
    const patch = await request(app).patch("/api/medical-centers/branding")
      .set("Authorization", auth).send({ showContactPage: true, hotline: "+20 2 1234 5678" });
    expect(patch.status).toBe(200);
    expect(patch.body.tenantSettings.showContactPage).toBe(true);
    const publicContext = await request(app).get("/api/tenant/context?preview_tenant=test-hospital");
    expect(publicContext.body.tenant.portal).toEqual({ showContactPage: true, hotline: "+20 2 1234 5678" });
    const clear = await request(app).patch("/api/medical-centers/branding")
      .set("Authorization", auth).send({ showContactPage: false, hotline: null });
    expect(clear.status).toBe(200);
    const restored = await request(app).get("/api/medical-centers/branding").set("Authorization", auth);
    expect(restored.body.tenantSettings).toMatchObject({ showContactPage: false, hotline: null });
  });

  it.each([{ showContactPage: "true" }, { hotline: "javascript:alert(1)" }, { hotline: "1()" }])("rejects invalid configuration %j", async data => {
    const res = await request(app).patch("/api/medical-centers/branding").set("Authorization", auth).send(data);
    expect(res.status).toBe(400);
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("hospital domain setup persistence", () => {
  it("restores ownership DNS instructions through the authenticated branding endpoint", async () => {
    const res = await request(app).get("/api/medical-centers/branding").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body.domainVerification).toEqual({
      dnsName: "_egy-doctors.portal.example.com", dnsValue: "existing-dns-proof", pending: true,
    });
  });

  it("reopening the same request does not rotate the DNS proof", async () => {
    const res = await request(app).post("/api/medical-centers/domain/verification")
      .set("Authorization", auth).send({ domain: "portal.example.com" });
    expect(res.status).toBe(200);
    expect(res.body.verificationToken).toBe("existing-dns-proof");
    expect(state.update).not.toHaveBeenCalled();
  });

  it("retains the TXT details after successful verification", async () => {
    const res = await request(app).post("/api/medical-centers/domain/verify")
      .set("Authorization", auth).send({ domain: "portal.example.com", token: "existing-dns-proof" });
    expect(res.status).toBe(200);
    expect(state.center.customDomainVerified).toBe(true);
    expect(state.center.customDomainVerificationToken).toBe("existing-dns-proof");
    const restored = await request(app).get("/api/medical-centers/branding").set("Authorization", auth);
    expect(restored.body.domainVerification.pending).toBe(false);
    expect(restored.body.domainVerification.dnsValue).toBe("existing-dns-proof");
  });

  it("does not reset an older verified domain whose proof was previously deleted", async () => {
    state.center.customDomainVerified = true;
    state.center.customDomainVerificationToken = null;
    const res = await request(app).post("/api/medical-centers/domain/verification")
      .set("Authorization", auth).send({ domain: "portal.example.com" });
    expect(res.body.verified).toBe(true);
    expect(res.body.verificationToken).toBeNull();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("a changed domain starts a new ownership check", async () => {
    state.center.customDomainVerified = true;
    const res = await request(app).post("/api/medical-centers/domain/verification")
      .set("Authorization", auth).send({ domain: "new.example.com" });
    expect(res.status).toBe(200);
    expect(state.center.customDomainVerified).toBe(false);
    expect(state.center.customDomain).toBe("new.example.com");
    expect(res.body.verificationToken).not.toBe("existing-dns-proof");
  });

  it("never exposes ownership DNS details without authentication", async () => {
    const res = await request(app).get("/api/medical-centers/branding");
    expect(res.status).toBe(401);
    expect(res.body.domainVerification).toBeUndefined();
  });
});
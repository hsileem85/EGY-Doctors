import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { doctorsTable, doctorFollowsTable } from "@workspace/db/schema";

const state = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  sendEmail: vi.fn(),
  notifyFollowers: vi.fn(),
  loggerInfo: vi.fn(),
  loggerError: vi.fn(),
  followerQueryError: null as Error | null,
  followers: [] as Array<{
    name: string;
    email: string | null;
    notifyViaEmail: boolean;
    notificationLanguage: string;
  }>,
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: state.select,
      insert: state.insert,
    },
  };
});

vi.mock("../lib/email", () => ({
  sendNewPostNotificationEmail: state.sendEmail,
}));

vi.mock("./notifications", () => ({
  notifyFollowers: state.notifyFollowers,
}));

vi.mock("../lib/logger", () => ({
  logger: {
    info: state.loggerInfo,
    error: state.loggerError,
  },
}));

const JWT_SECRET = "magazine-email-logging-test-secret";
process.env.JWT_SECRET = JWT_SECRET;

const { default: magazineRouter } = await import("./magazine");
const app = express();
app.use(express.json());
app.use("/api", magazineRouter);

const recipientEmail = "private-follower@example.test";

function doctorToken() {
  return jwt.sign({ sub: 7, role: "doctor" }, JWT_SECRET);
}

async function publishPost() {
  return request(app)
    .post("/api/magazine/posts")
    .set("Authorization", `Bearer ${doctorToken()}`)
    .send({ type: "article", content: "A useful update" });
}

function serializedLogs() {
  return JSON.stringify({
    info: state.loggerInfo.mock.calls,
    error: state.loggerError.mock.calls,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.followerQueryError = null;
  state.followers = [{
    name: "Follower",
    email: recipientEmail,
    notifyViaEmail: true,
    notificationLanguage: "en",
  }];
  let selectCount = 0;
  state.select.mockImplementation(() => {
    selectCount += 1;
    const isDoctorLookup = selectCount === 1;
    const query: Record<string, (...args: unknown[]) => unknown> = {
      from: (table: unknown) => {
        if (isDoctorLookup && table === doctorsTable) return query;
        if (!isDoctorLookup && table === doctorFollowsTable) return query;
        throw new Error("Unexpected table in magazine email logging test");
      },
      where: () => isDoctorLookup
        ? query
        : state.followerQueryError
          ? Promise.reject(state.followerQueryError)
          : Promise.resolve(state.followers),
      limit: () => Promise.resolve([{ id: 12, nameEn: "Doctor" }]),
      innerJoin: () => query,
    };
    return query;
  });
  state.insert.mockReturnValue({
    values: () => ({
      returning: () => Promise.resolve([{ id: 91 }]),
    }),
  });
  state.notifyFollowers.mockResolvedValue(undefined);
  state.sendEmail.mockResolvedValue(undefined);
});

describe("magazine follower email logging", () => {
  it("counts followers without email and with email alerts disabled as skipped", async () => {
    const deliverableEmail = "deliverable-follower@example.test";
    const failingEmail = "failing-follower@example.test";
    state.followers = [
      {
        name: "No email",
        email: null,
        notifyViaEmail: true,
        notificationLanguage: "en",
      },
      {
        name: "Email alerts disabled",
        email: "disabled-follower@example.test",
        notifyViaEmail: false,
        notificationLanguage: "en",
      },
      {
        name: "Deliverable",
        email: deliverableEmail,
        notifyViaEmail: true,
        notificationLanguage: "en",
      },
      {
        name: "Failed delivery",
        email: failingEmail,
        notifyViaEmail: true,
        notificationLanguage: "en",
      },
    ];
    state.sendEmail.mockImplementation(({ to }: { to: string }) =>
      to === failingEmail
        ? Promise.reject(new Error("Provider rejected the email"))
        : Promise.resolve(),
    );

    const response = await publishPost();
    expect(response.status).toBe(201);
    await vi.waitFor(() => expect(state.loggerInfo).toHaveBeenCalledWith(
      {
        postId: 91,
        doctorId: 12,
        notified: 1,
        skipped: 2,
        failed: 1,
      },
      "New-post follower email notification complete",
    ));

    expect(state.sendEmail.mock.calls.map(([email]) => email.to)).toEqual([
      deliverableEmail,
      failingEmail,
    ]);
  });

  it("continues after one follower email fails and records accurate delivery counts", async () => {
    const followerEmails = [
      "first-follower@example.test",
      "second-follower@example.test",
      "third-follower@example.test",
    ];
    state.followers = followerEmails.map((email) => ({
      name: email,
      email,
      notifyViaEmail: true,
      notificationLanguage: "en",
    }));
    state.sendEmail.mockImplementation(({ to }: { to: string }) =>
      to === followerEmails[0]
        ? Promise.reject(new Error("Provider rejected the first email"))
        : Promise.resolve(),
    );

    const response = await publishPost();
    expect(response.status).toBe(201);
    await vi.waitFor(() => expect(state.loggerInfo).toHaveBeenCalledWith(
      {
        postId: 91,
        doctorId: 12,
        notified: 2,
        skipped: 0,
        failed: 1,
      },
      "New-post follower email notification complete",
    ));

    expect(state.sendEmail.mock.calls.map(([email]) => email.to)).toEqual(followerEmails);
  });

  it("does not log recipient addresses or provider error details when sending fails", async () => {
    state.sendEmail.mockRejectedValue(
      new Error(`Provider rejected ${recipientEmail}: private provider response`),
    );

    const response = await publishPost();
    expect(response.status).toBe(201);
    await vi.waitFor(() => expect(state.loggerError).toHaveBeenCalledOnce());

    const logs = serializedLogs();
    expect(logs).not.toContain(recipientEmail);
    expect(logs).not.toContain("private provider response");
    expect(state.loggerError).toHaveBeenCalledWith(
      { postId: 91, doctorId: 12 },
      "Failed to send new-post notification email",
    );
  });

  it("still attempts follower emails when app notifications fail", async () => {
    state.notifyFollowers.mockRejectedValue(
      new Error(`Private notification provider details for ${recipientEmail}`),
    );

    const response = await publishPost();
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: 91 });

    await vi.waitFor(() => expect(state.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: recipientEmail }),
    ));
    expect(state.notifyFollowers).toHaveBeenCalledOnce();
    expect(state.loggerError).toHaveBeenCalledWith(
      { postId: 91, doctorId: 12 },
      "Failed to send follower app notifications",
    );

    const logs = serializedLogs();
    expect(logs).not.toContain(recipientEmail);
    expect(logs).not.toContain("Private notification provider details");
  });

  it("does not log raw database error details when querying followers fails", async () => {
    state.followerQueryError = new Error(
      `Database connection details for ${recipientEmail}: private query failure`,
    );

    const response = await publishPost();
    expect(response.status).toBe(201);
    await vi.waitFor(() => expect(state.loggerError).toHaveBeenCalledOnce());

    const logs = serializedLogs();
    expect(logs).not.toContain(recipientEmail);
    expect(logs).not.toContain("private query failure");
    expect(state.loggerError).toHaveBeenCalledWith(
      { postId: 91, doctorId: 12 },
      "Failed to query followers for email notification",
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import express from "express";
import jwt from "jsonwebtoken";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { PgDialect } from "drizzle-orm/pg-core";
import request from "supertest";
import { pushSubscriptionsTable } from "@workspace/db/schema";

const state = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  loggerWarn: vi.fn(),
  loggerInfo: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: state.select,
      insert: state.insert,
      delete: state.delete,
    },
  };
});

vi.mock("web-push", () => ({
  default: {
    setVapidDetails: state.setVapidDetails,
    sendNotification: state.sendNotification,
  },
}));

vi.mock("../lib/logger", () => ({
  logger: {
    warn: state.loggerWarn,
    info: state.loggerInfo,
    error: state.loggerError,
  },
}));

const subscriptions = [
  { id: 1, userId: 41, endpoint: "https://push.example/private-endpoint-1", p256dh: "key-1", auth: "auth-1" },
  { id: 2, userId: 41, endpoint: "https://push.example/private-endpoint-2", p256dh: "key-2", auth: "auth-2" },
];

async function loadPushHelper(configured: boolean) {
  vi.resetModules();
  vi.stubEnv("VAPID_PUBLIC_KEY", configured ? "test-public-key" : "");
  vi.stubEnv("VAPID_PRIVATE_KEY", configured ? "test-private-key" : "");
  return import("./notifications.js");
}

function mockSubscriptions(rows: typeof subscriptions) {
  state.select.mockImplementation((selection?: Record<string, unknown>) => ({
    from: (table: unknown) => ({
      where: () => selection && Object.keys(selection).length === 1 && "enabled" in selection
        ? { limit: () => Promise.resolve([{ enabled: true }]) }
        : Promise.resolve(rows),
    }),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.insert.mockReturnValue({
    values: vi.fn().mockResolvedValue(undefined),
  });
  state.sendNotification.mockResolvedValue(undefined);
  state.select.mockReset();
  state.delete.mockReturnValue({
    where: vi.fn().mockResolvedValue(undefined),
  });
});

describe("DELETE /push/subscribe", () => {
  const jwtSecret = "push-route-test-secret";
  const endpoint = "https://push.example/private-endpoint";

  async function createApp() {
    vi.resetModules();
    vi.stubEnv("JWT_SECRET", jwtSecret);
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    const { default: notificationsRouter } = await import("./notifications.js");
    const app = express();
    app.use(express.json());
    app.use(notificationsRouter);
    return app;
  }

  function token(sub: unknown) {
    return jwt.sign({ sub, role: "patient" }, jwtSecret);
  }

  it("removes the authenticated patient's endpoint", async () => {
    const app = await createApp();
    const where = vi.fn().mockResolvedValue(undefined);
    state.delete.mockReturnValue({ where });

    const response = await request(app)
      .delete("/push/subscribe")
      .set("Authorization", `Bearer ${token(41)}`)
      .send({ endpoint });

    expect(response.status).toBe(200);
    expect(state.delete).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledTimes(1);
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual([endpoint, 41]);
  });

  it("does not remove another patient's endpoint", async () => {
    const app = await createApp();
    const otherPatientEndpoint = "https://push.example/another-patient-endpoint";
    const where = vi.fn().mockResolvedValue(undefined);
    state.delete.mockReturnValue({ where });

    const response = await request(app)
      .delete("/push/subscribe")
      .set("Authorization", `Bearer ${token(41)}`)
      .send({ endpoint: otherPatientEndpoint });

    expect(response.status).toBe(200);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.params).toEqual([otherPatientEndpoint, 41]);
    expect(query.sql).toContain('"push_subscriptions"."endpoint"');
    expect(query.sql).toContain('"push_subscriptions"."user_id"');
    expect(query.params).not.toContain(42);
  });

  it.each([
    ["missing", undefined],
    ["invalid", "not-a-valid-token"],
    ["missing patient ID", token(undefined)],
  ])("rejects %s authentication without touching subscriptions", async (_label, authorization) => {
    const app = await createApp();
    const headers = authorization ? { Authorization: `Bearer ${authorization}` } : {};

    const response = await request(app)
      .delete("/push/subscribe")
      .set(headers)
      .send({ endpoint });

    expect(response.status).toBe(401);
    expect(state.delete).not.toHaveBeenCalled();
  });
});

describe("sendPushToUserWithStatus", () => {
  it("classifies a missing push configuration as in-app-only", async () => {
    const { sendPushToUserWithStatus } = await loadPushHelper(false);

    await expect(sendPushToUserWithStatus(41, { title: "Reminder", body: "Review" }))
      .resolves.toBe("in_app_only");

    expect(state.select).not.toHaveBeenCalled();
    expect(state.sendNotification).not.toHaveBeenCalled();
  });

  it("classifies an account without subscriptions as in-app-only", async () => {
    mockSubscriptions([]);
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await expect(sendPushToUserWithStatus(41, { title: "Reminder", body: "Review" }))
      .resolves.toBe("in_app_only");

    expect(state.sendNotification).not.toHaveBeenCalled();
  });

  it("sends a stable tag for review reminders and no tag for other notifications", async () => {
    mockSubscriptions([subscriptions[0]]);
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await sendPushToUserWithStatus(41, {
      title: "Review reminder",
      body: "Please review your appointment",
      data: { kind: "review_request", appointmentId: 901 },
    });
    await sendPushToUserWithStatus(41, {
      title: "New post",
      body: "A doctor shared an update",
      data: { kind: "new_post", postId: 12 },
    });

    const reviewPayload = JSON.parse(state.sendNotification.mock.calls[0][1] as string);
    const otherPayload = JSON.parse(state.sendNotification.mock.calls[1][1] as string);
    expect(reviewPayload.tag).toBe("review-request-901");
    expect(otherPayload.tag).toBeUndefined();
  });

  it("keeps the in-app notification when browser delivery is disabled for its category", async () => {
    state.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({ limit: () => Promise.resolve([{ enabled: false }]) }),
      }),
    }));
    const { notifyUser } = await loadPushHelper(true);

    await notifyUser(41, {
      type: "review_request",
      title: "Review reminder",
      body: "Please review your appointment",
      data: { kind: "review_request", appointmentId: 901 },
    });

    expect(state.insert).toHaveBeenCalledTimes(1);
    expect(state.insert.mock.results[0]?.value.values).toHaveBeenCalledWith(expect.objectContaining({
      userId: 41,
      type: "review_request",
    }));
    expect(state.sendNotification).not.toHaveBeenCalled();
  });

  it("treats a partial push success as delivered", async () => {
    mockSubscriptions(subscriptions);
    state.sendNotification
      .mockRejectedValueOnce(Object.assign(new Error("provider unavailable"), { statusCode: 503 }))
      .mockResolvedValueOnce(undefined);
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await expect(sendPushToUserWithStatus(41, { title: "Reminder", body: "Review" }))
      .resolves.toBe("sent");

    expect(state.sendNotification).toHaveBeenCalledTimes(2);
    expect(state.loggerWarn).toHaveBeenCalledTimes(1);
  });

  it("removes only the subscription rejected with HTTP 410", async () => {
    mockSubscriptions(subscriptions);
    state.sendNotification
      .mockRejectedValueOnce(Object.assign(new Error("subscription expired"), { statusCode: 410 }))
      .mockResolvedValueOnce(undefined);
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await expect(sendPushToUserWithStatus(41, { title: "Reminder", body: "Review" }))
      .resolves.toBe("sent");

    expect(state.delete).toHaveBeenCalledTimes(1);
    const cleanupWhere = state.delete.mock.results[0]?.value.where;
    expect(cleanupWhere).toHaveBeenCalledTimes(1);
    expect(new PgDialect().sqlToQuery(cleanupWhere.mock.calls[0][0]).params).toEqual([subscriptions[0].id]);
  });

  it("distinguishes total failure while keeping endpoint and user details out of logs", async () => {
    mockSubscriptions(subscriptions);
    state.sendNotification.mockRejectedValue(
      Object.assign(new Error("provider failure https://push.example/private-endpoint-1 patient 41"), {
        statusCode: 503,
      }),
    );
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await expect(sendPushToUserWithStatus(41, { title: "Reminder", body: "Review" }))
      .resolves.toBe("failed");

    expect(state.sendNotification).toHaveBeenCalledTimes(2);
    expect(state.delete).not.toHaveBeenCalled();
    const loggedDetails = JSON.stringify(state.loggerWarn.mock.calls);
    expect(loggedDetails).not.toContain("private-endpoint");
    expect(loggedDetails).not.toContain("patient 41");
    expect(loggedDetails).not.toContain('"userId":41');
  });

  it("continues delivery after expired-subscription cleanup fails without logging private details", async () => {
    const endpoint = subscriptions[0].endpoint;
    const patientId = 41;
    mockSubscriptions(subscriptions);
    state.sendNotification
      .mockRejectedValueOnce(
        Object.assign(new Error(`expired ${endpoint} patient ${patientId}`), { statusCode: 410 }),
      )
      .mockResolvedValueOnce(undefined);
    state.delete.mockReturnValue({
      where: vi.fn().mockRejectedValue(new Error(`cleanup failed ${endpoint} patient ${patientId}`)),
    });
    const { sendPushToUserWithStatus } = await loadPushHelper(true);

    await expect(sendPushToUserWithStatus(patientId, { title: "Reminder", body: "Review" }))
      .resolves.toBe("sent");

    expect(state.sendNotification).toHaveBeenCalledTimes(2);
    expect(state.sendNotification.mock.calls.map(([subscription]) => subscription.endpoint)).toEqual([
      subscriptions[0].endpoint,
      subscriptions[1].endpoint,
    ]);
    expect(state.loggerWarn).toHaveBeenCalledWith("Expired push subscription cleanup failed");
    const loggedDetails = JSON.stringify(state.loggerWarn.mock.calls);
    expect(loggedDetails).not.toContain("private-endpoint");
    expect(loggedDetails).not.toContain(`patient ${patientId}`);
    expect(loggedDetails).not.toContain('"userId":41');
  });
});

describe("push service worker notification tags", () => {
  it("reuses a review reminder tag across retries without tagging other notifications", async () => {
    const listeners: Record<string, (event: any) => void> = {};
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const source = readFileSync(
      new URL("../../../../artifacts/egy-doctors/public/sw.js", import.meta.url),
      "utf8",
    );
    runInNewContext(source, {
      self: {
        addEventListener: (name: string, listener: (event: any) => void) => {
          listeners[name] = listener;
        },
        skipWaiting: vi.fn(),
        clients: { claim: vi.fn() },
        registration: { showNotification },
        location: { origin: "https://example.test" },
      },
    });

    const deliver = async (payload: Record<string, unknown>) => {
      let pending: Promise<unknown> | undefined;
      listeners.push({
        data: { json: () => payload },
        waitUntil: (promise: Promise<unknown>) => { pending = promise; },
      });
      await pending;
    };

    await deliver({
      title: "Review reminder",
      data: { kind: "review_request", appointmentId: 901 },
      tag: "review-request-901",
    });
    await deliver({
      title: "Review reminder retry",
      data: { kind: "review_request", appointmentId: 901 },
      tag: "review-request-901",
    });
    await deliver({ title: "New post", data: { kind: "new_post" } });

    expect(showNotification.mock.calls.map(([, options]) => options.tag)).toEqual([
      "review-request-901",
      "review-request-901",
      undefined,
    ]);
  });
});

const browserPushTestEnabled = process.env.PUSH_BROWSER_TEST === "1";

describe("real browser push notification replacement", () => {
  it.skipIf(!browserPushTestEnabled)(
    "replaces a repeated review reminder without changing other notification behavior",
    async () => {
      const serviceWorkerSource = await readFile(
        new URL("../../../../artifacts/egy-doctors/public/sw.js", import.meta.url),
        "utf8",
      );
      const server = createServer((request, response) => {
        if (request.url === "/sw.js") {
          response.writeHead(200, {
            "content-type": "text/javascript; charset=utf-8",
            "service-worker-allowed": "/",
          });
          response.end(serviceWorkerSource);
          return;
        }

        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Push browser test</title>");
      });
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });

      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Could not start the browser-test server");
      }
      const origin = `http://127.0.0.1:${address.port}`;
      const profileDir = await mkdtemp(join(tmpdir(), "push-browser-test-"));
      const chromiumPath = process.env.CHROMIUM_PATH || (
        existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : "chromium"
      );
      const browser = spawn(chromiumPath, [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--remote-allow-origins=*",
        "--remote-debugging-port=0",
        `--user-data-dir=${profileDir}`,
        "about:blank",
      ], { stdio: "ignore" });
      const sockets: WebSocket[] = [];

      const connect = async (url: string) => {
        const socket = new WebSocket(url);
        sockets.push(socket);
        await new Promise<void>((resolve, reject) => {
          socket.addEventListener("open", () => resolve(), { once: true });
          socket.addEventListener("error", () => reject(new Error(`Could not connect to browser protocol: ${url}`)), { once: true });
        });

        let nextId = 0;
        const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
        const events: Array<{ method: string; params: any }> = [];
        socket.addEventListener("message", (event) => {
          const message = JSON.parse(String(event.data));
          if (message.id !== undefined) {
            const request = pending.get(message.id);
            if (!request) return;
            pending.delete(message.id);
            if (message.error) request.reject(new Error(message.error.message));
            else request.resolve(message.result);
          } else if (message.method) {
            events.push({ method: message.method, params: message.params });
          }
        });

        return {
          events,
          send(method: string, params: Record<string, unknown> = {}) {
            const id = ++nextId;
            return new Promise<any>((resolve, reject) => {
              pending.set(id, { resolve, reject });
              socket.send(JSON.stringify({ id, method, params }));
            });
          },
        };
      };

      const waitFor = async <T>(
        read: () => T | undefined | Promise<T | undefined>,
        description: string,
      ): Promise<T> => {
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
          const result = await read();
          if (result !== undefined) return result;
          if (browser.exitCode !== null) throw new Error(`Chromium exited before ${description}`);
          await delay(50);
        }
        throw new Error(`Timed out waiting for ${description}`);
      };

      try {
        const devtoolsFile = join(profileDir, "DevToolsActivePort");
        const devtoolsPort = await waitFor(async () => {
          try {
            return (await readFile(devtoolsFile, "utf8")).split("\n")[0];
          } catch {
            return undefined;
          }
        }, "the DevTools endpoint");
        const browserInfo = await fetch(`http://127.0.0.1:${devtoolsPort}/json/version`)
          .then((response) => response.json() as Promise<{ webSocketDebuggerUrl: string }>);
        const browserCdp = await connect(browserInfo.webSocketDebuggerUrl);
        await browserCdp.send("Browser.grantPermissions", {
          origin,
          permissions: ["notifications"],
        });
        const targetResponse = await fetch(
          `http://127.0.0.1:${devtoolsPort}/json/new?${encodeURIComponent(origin)}`,
          { method: "PUT" },
        );
        if (!targetResponse.ok) throw new Error("Could not create a browser tab for the push test");
        const target = await targetResponse.json() as { webSocketDebuggerUrl: string };
        const pageCdp = await connect(target.webSocketDebuggerUrl);
        await pageCdp.send("Page.enable");
        await pageCdp.send("Runtime.enable");
        await pageCdp.send("ServiceWorker.enable");
        await pageCdp.send("Runtime.evaluate", {
          expression: "navigator.serviceWorker.register('/sw.js', { scope: '/' })",
          awaitPromise: true,
        });

        const registration = await waitFor(() => {
          for (const event of pageCdp.events) {
            if (event.method !== "ServiceWorker.workerRegistrationUpdated") continue;
            const matching = event.params.registrations.find(
              (entry: { scopeURL: string; isDeleted: boolean }) =>
                entry.scopeURL === `${origin}/` && !entry.isDeleted,
            );
            if (matching) return matching;
          }
          return undefined;
        }, "the service-worker registration");

        const deliverPush = async (payload: Record<string, unknown>) => {
          await pageCdp.send("ServiceWorker.deliverPushMessage", {
            origin,
            registrationId: registration.registrationId,
            data: JSON.stringify(payload),
          });
        };
        const notifications = async () => {
          const result = await pageCdp.send("Runtime.evaluate", {
            expression: `navigator.serviceWorker.ready.then(async (registration) =>
              (await registration.getNotifications()).map(({ title, body, tag }) => ({ title, body, tag }))
            )`,
            awaitPromise: true,
            returnByValue: true,
          });
          return result.result.value as Array<{ title: string; body: string; tag: string }>;
        };
        const waitForNotifications = async (
          predicate: (current: Array<{ title: string; body: string; tag: string }>) => boolean,
          description: string,
        ) => waitFor(async () => {
          const current = await notifications();
          return predicate(current) ? current : undefined;
        }, description);

        await pageCdp.send("Runtime.evaluate", {
          expression: "navigator.serviceWorker.ready",
          awaitPromise: true,
        });
        await deliverPush({
          title: "Review reminder",
          body: "Please review your appointment",
          data: { kind: "review_request", appointmentId: 901 },
        });
        await waitForNotifications(
          (current) => current.length === 1 && current[0]?.title === "Review reminder",
          "the first review reminder",
        );

        await deliverPush({
          title: "Review reminder retry",
          body: "Please review your appointment",
          data: { kind: "review_request", appointmentId: 901 },
        });
        const afterRetry = await waitForNotifications(
          (current) => current.length === 1 && current[0]?.title === "Review reminder retry",
          "the replacement review reminder",
        );
        expect(afterRetry).toEqual([{
          title: "Review reminder retry",
          body: "Please review your appointment",
          tag: "review-request-901",
        }]);

        await deliverPush({
          title: "New post",
          body: "A doctor shared an update",
          data: { kind: "new_post", postId: 12 },
        });
        const afterOtherType = await waitForNotifications(
          (current) => current.length === 2 && current.some(({ title }) => title === "New post"),
          "the untagged new-post notification",
        );
        expect(afterOtherType).toEqual(expect.arrayContaining([
          expect.objectContaining({ title: "Review reminder retry", tag: "review-request-901" }),
          expect.objectContaining({ title: "New post", tag: "" }),
        ]));
      } finally {
        for (const socket of sockets) socket.close();
        browser.kill("SIGTERM");
        await new Promise<void>((resolve) => {
          if (browser.exitCode !== null) resolve();
          else {
            browser.once("exit", () => resolve());
            setTimeout(() => {
              browser.kill("SIGKILL");
              resolve();
            }, 2_000).unref();
          }
        });
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await rm(profileDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});

describe("notifyFollowers", () => {
  it("inserts in-app alerts for every follower without VAPID keys or provider delivery", async () => {
    const followers = [
      { userId: 41, notificationLanguage: "en", pushNewPosts: true },
      { userId: 42, notificationLanguage: "ar", pushNewPosts: true },
    ];
    state.select.mockReturnValue({
      from: () => ({
        innerJoin: () => ({
          where: () => Promise.resolve(followers),
        }),
      }),
    });
    const { notifyFollowers } = await loadPushHelper(false);

    await notifyFollowers({
      doctorId: 12,
      doctorNameEn: "Doctor",
      postId: 34,
      postTitle: "Clinic update",
      postType: "article",
    });

    expect(state.insert).toHaveBeenCalledTimes(1);
    expect(state.insert.mock.results[0]?.value.values).toHaveBeenCalledWith([
      {
        userId: 41,
        type: "new_post",
        title: "New Article from Dr. Doctor",
        body: "Clinic update",
        data: { postId: 34, doctorId: 12, postType: "article" },
      },
      {
        userId: 42,
        type: "new_post",
        title: "مقال جديد من د. Doctor",
        body: "Clinic update",
        data: { postId: 34, doctorId: 12, postType: "article" },
      },
    ]);
    expect(state.select).toHaveBeenCalledTimes(1);
    expect(state.sendNotification).not.toHaveBeenCalled();
    expect(state.setVapidDetails).not.toHaveBeenCalled();
  });

  it("sends each follower's new-post push in their saved language", async () => {
    const followers = [
      { userId: 41, notificationLanguage: "en", pushNewPosts: true },
      { userId: 42, notificationLanguage: "ar", pushNewPosts: true },
    ];
    const followerSubscriptions = [
      { ...subscriptions[0], userId: 41 },
      { ...subscriptions[1], userId: 42 },
    ];
    state.select
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => Promise.resolve(followers),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => Promise.resolve(followerSubscriptions),
        }),
      });
    const { notifyFollowers } = await loadPushHelper(true);

    await notifyFollowers({
      doctorId: 12,
      doctorNameEn: "Doctor",
      postId: 34,
      postType: "article",
    });

    const payloadsByEndpoint = new Map(
      state.sendNotification.mock.calls.map(([subscription, payload]) => [
        subscription.endpoint,
        JSON.parse(payload as string),
      ]),
    );
    expect(payloadsByEndpoint.get(followerSubscriptions[0].endpoint)).toMatchObject({
      title: "New Article from Dr. Doctor",
      body: "New content",
      data: { kind: "new_post", postId: 34, doctorId: 12, postType: "article" },
    });
    expect(payloadsByEndpoint.get(followerSubscriptions[1].endpoint)).toMatchObject({
      title: "مقال جديد من د. Doctor",
      body: "محتوى جديد",
      data: { kind: "new_post", postId: 34, doctorId: 12, postType: "article" },
    });
    expect(state.sendNotification).toHaveBeenCalledTimes(2);
  });

  it("keeps unexpected failure logs free of raw errors and doctor or post IDs", async () => {
    const doctorId = 987654321;
    const postId = 123456789;
    const errorDetails = `database failure for doctor ${doctorId} and post ${postId}: private query data`;
    state.select.mockReturnValue({
      from: () => ({
        innerJoin: () => ({
          where: () => Promise.reject(new Error(errorDetails)),
        }),
      }),
    });
    const { notifyFollowers } = await loadPushHelper(true);

    await notifyFollowers({
      doctorId,
      doctorNameEn: "Doctor",
      postId,
      postType: "article",
    });

    expect(state.loggerError).toHaveBeenCalledWith(
      { operation: "notifyFollowers" },
      "notifyFollowers error",
    );
    const loggedDetails = JSON.stringify(state.loggerError.mock.calls);
    expect(loggedDetails).not.toContain(errorDetails);
    expect(loggedDetails).not.toContain(String(doctorId));
    expect(loggedDetails).not.toContain(String(postId));
  });

  it("continues after a follower push fails and records accurate delivery counts", async () => {
    const followers = [
      { userId: 41, notificationLanguage: "en", pushNewPosts: true },
      { userId: 42, notificationLanguage: "en", pushNewPosts: true },
    ];
    const followerSubscriptions = [
      { ...subscriptions[0], userId: 41 },
      { ...subscriptions[1], userId: 42 },
    ];
    state.select
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => Promise.resolve(followers),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => Promise.resolve(followerSubscriptions),
        }),
      });
    state.sendNotification
      .mockRejectedValueOnce(Object.assign(new Error("provider unavailable"), { statusCode: 503 }))
      .mockResolvedValueOnce(undefined);
    const { notifyFollowers } = await loadPushHelper(true);

    await notifyFollowers({
      doctorId: 12,
      doctorNameEn: "Doctor",
      postId: 34,
      postType: "article",
    });

    expect(state.sendNotification).toHaveBeenCalledTimes(2);
    expect(state.sendNotification.mock.calls.map(([subscription]) => subscription.endpoint)).toEqual([
      followerSubscriptions[0].endpoint,
      followerSubscriptions[1].endpoint,
    ]);
    expect(state.loggerInfo).toHaveBeenCalledWith(
      { postId: 34, pushSent: 1, pushFailed: 1 },
      "Push notifications complete",
    );
  });

  it("keeps failed push logs free of subscription endpoints and follower IDs", async () => {
    const followerId = 987654321;
    const endpoint = "https://push.example/private-endpoint";
    const subscription = { ...subscriptions[0], userId: followerId, endpoint };
    state.select
      .mockReturnValueOnce({
        from: () => ({
          innerJoin: () => ({
            where: () => Promise.resolve([{ userId: followerId, notificationLanguage: "en", pushNewPosts: true }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => Promise.resolve([subscription]),
        }),
      });
    state.sendNotification.mockRejectedValue(
      Object.assign(new Error(`provider failure ${endpoint} follower ${followerId}`), { statusCode: 503 }),
    );
    const { notifyFollowers } = await loadPushHelper(true);

    await notifyFollowers({
      doctorId: 12,
      doctorNameEn: "Doctor",
      postId: 34,
      postType: "article",
    });

    expect(state.loggerWarn).toHaveBeenCalledWith({ statusCode: 503 }, "Push send failed");
    const loggedDetails = JSON.stringify(state.loggerWarn.mock.calls);
    expect(loggedDetails).not.toContain(endpoint);
    expect(loggedDetails).not.toContain(String(followerId));
  });
});

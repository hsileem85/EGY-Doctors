import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  appointmentsTable,
  adminNotificationsTable,
  appointmentReminderDeliveriesTable,
  notificationsTable,
  reviewsTable,
  walletsTable,
  walletTransactionsTable,
} from "@workspace/db/schema";

const state = vi.hoisted(() => ({
  select: vi.fn(),
  transaction: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  sendPushToUser: vi.fn(),
  sendPushToUserWithStatus: vi.fn(),
  appointmentQueryCount: 0,
  notifications: [] as Array<Record<string, unknown>>,
  adminNotifications: [] as Array<Record<string, unknown>>,
  deliveries: [] as Array<Record<string, any>>,
  reviews: [] as Array<Record<string, unknown>>,
  failNextSentStatusUpdate: false,
  candidate: null as null | {
    id: number;
    doctorId: number;
    patientUserId: number;
    status: string;
    reviewReminderEnabled: boolean;
    appointmentDate: string;
    appointmentTime: string;
    doctorName: string;
  },
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: state.select,
      transaction: state.transaction,
      update: state.update,
      insert: state.insert,
    },
  };
});

vi.mock("../routes/notifications", () => ({
  sendPushToUser: state.sendPushToUser,
  sendPushToUserWithStatus: state.sendPushToUserWithStatus,
}));

vi.mock("./tenant.js", () => ({
  resolveDoctorTenantSettings: vi.fn().mockResolvedValue(null),
}));

const { processAppointmentReminders } = await import("./appointment-reminders.js");

function cairoDateTime(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (name: string) => parts.find((part) => part.type === name)!.value;
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}

beforeEach(() => {
  state.appointmentQueryCount = 0;
  state.notifications = [];
  state.adminNotifications = [];
  state.deliveries = [];
  state.reviews = [];
  state.failNextSentStatusUpdate = false;
  state.sendPushToUser.mockReset().mockResolvedValue(true);
  state.sendPushToUserWithStatus.mockReset().mockResolvedValue("sent");
  state.insert.mockImplementation((table: unknown) => ({
    values(values: Record<string, unknown>) {
      if (table === adminNotificationsTable) {
        return {
          onConflictDoNothing() {
            if (!state.adminNotifications.some((notification) => notification.alertKey === values.alertKey)) {
              state.adminNotifications.push(values);
            }
            return Promise.resolve();
          },
        };
      }
      return Promise.resolve(values);
    },
  }));

  const scheduled = cairoDateTime(new Date(Date.now() - 9 * 60 * 60 * 1000));
  state.candidate = {
    id: 901,
    doctorId: 73,
    patientUserId: 41,
    status: "pending",
    reviewReminderEnabled: true,
    appointmentDate: scheduled.date,
    appointmentTime: scheduled.time,
    doctorName: "Dr. Example",
  };

  state.select.mockImplementation(() => {
    let source: unknown;
    let appointmentQuery = -1;
    const query: any = {
      from(table: unknown) {
        source = table;
        if (table === appointmentsTable) appointmentQuery = state.appointmentQueryCount++;
        return query;
      },
      leftJoin() { return query; },
      where() { return query; },
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
        const rows = source === appointmentsTable
          ? appointmentQuery % 2 === 1 && state.candidate ? [state.candidate] : []
          : source === reviewsTable
            ? state.reviews
            : source === appointmentReminderDeliveriesTable
              ? state.deliveries
              : source === walletsTable || source === walletTransactionsTable
                ? []
                : [];
        return Promise.resolve(rows).then(resolve, reject);
      },
    };
    return query;
  });

  state.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => {
    const tx = {
      insert(table: unknown) {
        return {
          values(values: Record<string, unknown>) {
            if (table === appointmentReminderDeliveriesTable) {
              return {
                onConflictDoNothing() {
                  return {
                    returning: async () => {
                      if (state.deliveries.some((delivery) => delivery.appointmentId === values.appointmentId)) return [];
                      const row = {
                        id: 3001,
                        ...values,
                        status: values.status ?? "sent",
                        attemptCount: values.attemptCount ?? 0,
                        nextAttemptAt: values.nextAttemptAt ?? new Date(),
                      };
                      state.deliveries.push(row);
                      return [row];
                    },
                  };
                },
              };
            }
            if (table === notificationsTable) state.notifications.push(values);
            return Promise.resolve([]);
          },
        };
      },
    };
    return callback(tx);
  });

  state.update.mockImplementation((table: unknown) => {
    let values: Record<string, unknown> = {};
    let updated: Record<string, any>[] = [];
    const query: any = {
      set(nextValues: Record<string, unknown>) {
        values = nextValues;
        return query;
      },
      where() {
        if (table === adminNotificationsTable) {
          const notification = state.adminNotifications.find((item) =>
            item.alertKey === "review-reminder-delivery:3001"
            && item.type === "review_reminder_push_failure"
          );
          if (notification) {
            Object.assign(notification, values);
            updated = [notification];
          }
        } else if (table === appointmentReminderDeliveriesTable) {
          const delivery = state.deliveries[0];
          if (delivery) {
            if (values.status === "processing") {
              const ready = delivery.status === "pending"
                && new Date(delivery.nextAttemptAt).getTime() <= Date.now();
              const expiredLease = delivery.status === "processing"
                && delivery.claimedAt
                && new Date(delivery.claimedAt).getTime() < Date.now() - 10 * 60 * 1000;
              if (ready || expiredLease) {
                delivery.status = "processing";
                delivery.claimedAt = values.claimedAt;
                delivery.attemptCount = Number(delivery.attemptCount) + 1;
                updated = [{ id: delivery.id, attemptCount: delivery.attemptCount }];
              }
            } else if (values.status === "sent" && state.failNextSentStatusUpdate) {
              // Simulate the process dying after the provider accepted the push
              // but before the delivery status could be committed.
            } else {
              Object.assign(delivery, values);
              updated = [{ id: delivery.id, attemptCount: delivery.attemptCount }];
            }
          }
        }
        return query;
      },
      returning() {
        if (
          table === appointmentReminderDeliveriesTable
          && values.status === "sent"
          && state.failNextSentStatusUpdate
        ) {
          state.failNextSentStatusUpdate = false;
          return Promise.reject(new Error("simulated sent-status update failure"));
        }
        return Promise.resolve(updated);
      },
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
        if (
          table === appointmentReminderDeliveriesTable
          && values.status === "sent"
          && state.failNextSentStatusUpdate
        ) {
          state.failNextSentStatusUpdate = false;
          return Promise.reject(new Error("simulated sent-status update failure")).then(resolve, reject);
        }
        return Promise.resolve(updated).then(resolve, reject);
      },
    };
    return query;
  });
});

describe("post-appointment review reminders", () => {
  it("delivers a reminder after long outages once and stores one in-app notification", async () => {
    await processAppointmentReminders();

    expect(state.deliveries).toHaveLength(1);
    expect(state.deliveries[0]).toMatchObject({ kind: "review", status: "sent", attemptCount: 1 });
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      userId: 41,
      type: "review_request",
    });
    expect(state.notifications[0].body).toContain("EGP 25 cashback");
    expect(state.sendPushToUserWithStatus).toHaveBeenCalledWith(41, expect.objectContaining({
      data: expect.objectContaining({
        appointmentId: 901,
        kind: "review_request",
      }),
    }));

    await processAppointmentReminders();
    expect(state.notifications).toHaveLength(1);
    expect(state.sendPushToUserWithStatus).toHaveBeenCalledTimes(1);
  });

  it("retries a failed push without creating a second in-app notification", async () => {
    state.sendPushToUserWithStatus.mockRejectedValueOnce(new Error("push service unavailable"));
    await processAppointmentReminders();

    expect(state.deliveries[0].status).toBe("pending");
    expect(state.deliveries[0].attemptCount).toBe(1);
    expect(state.deliveries[0].lastError).toBe("Push request errored");
    expect(state.notifications).toHaveLength(1);

    state.deliveries[0].nextAttemptAt = new Date(Date.now() - 1);
    state.sendPushToUserWithStatus.mockResolvedValue("sent");
    await processAppointmentReminders();

    expect(state.deliveries[0]).toMatchObject({ status: "sent", attemptCount: 2 });
    expect(state.notifications).toHaveLength(1);
    expect(state.sendPushToUserWithStatus).toHaveBeenCalledTimes(2);
  });

  it("retries after a provider accepts a push but the sent status update fails", async () => {
    state.failNextSentStatusUpdate = true;

    await expect(processAppointmentReminders())
      .rejects.toThrow("simulated sent-status update failure");

    expect(state.sendPushToUserWithStatus).toHaveBeenCalledTimes(1);
    expect(state.deliveries[0]).toMatchObject({ status: "processing", attemptCount: 1 });

    // The first provider acceptance happened before the worker crashed. Recovery
    // waits for the lease to expire, then retries; duplicates are the explicit
    // tradeoff for not losing an accepted reminder.
    state.deliveries[0].claimedAt = new Date(Date.now() - 11 * 60 * 1000);
    await processAppointmentReminders();

    expect(state.sendPushToUserWithStatus).toHaveBeenCalledTimes(2);
    expect(state.deliveries[0]).toMatchObject({ status: "sent", attemptCount: 2 });
    expect(state.notifications).toHaveLength(1);
  });

  it("keeps one privacy-safe alert and marks it recovered after a later successful retry", async () => {
    state.sendPushToUserWithStatus.mockResolvedValue("failed");

    for (let attempt = 1; attempt <= 3; attempt++) {
      if (state.deliveries.length > 0) {
        state.deliveries[0].nextAttemptAt = new Date(Date.now() - 1);
      }
      await processAppointmentReminders();
    }

    state.deliveries[0].nextAttemptAt = new Date(Date.now() - 1);
    await processAppointmentReminders();

    expect(state.adminNotifications).toEqual([expect.objectContaining({
      type: "review_reminder_push_failure",
      title: expect.stringContaining("push delivery failing"),
      body: expect.stringContaining("remains available in-app"),
      alertKey: "review-reminder-delivery:3001",
    })]);
    expect(state.adminNotifications[0]).not.toHaveProperty("userId");
    expect(JSON.stringify(state.adminNotifications)).not.toContain("endpoint");
    expect(JSON.stringify(state.adminNotifications)).not.toContain("41");

    state.deliveries[0].nextAttemptAt = new Date(Date.now() - 1);
    state.sendPushToUserWithStatus.mockResolvedValue("sent");
    await processAppointmentReminders();

    expect(state.adminNotifications).toHaveLength(1);
    expect(state.adminNotifications[0]).toMatchObject({
      type: "review_reminder_push_recovered",
      title: expect.stringContaining("recovered"),
      body: expect.stringContaining("succeeded"),
    });
    expect(state.adminNotifications[0]).not.toHaveProperty("userId");
    expect(JSON.stringify(state.adminNotifications)).not.toContain("endpoint");

    await processAppointmentReminders();
    expect(state.adminNotifications).toHaveLength(1);
  });

  it("records in-app-only completion without raising a push-failure alert", async () => {
    state.sendPushToUserWithStatus.mockResolvedValue("in_app_only");

    await processAppointmentReminders();

    expect(state.deliveries[0]).toMatchObject({ status: "sent", attemptCount: 1 });
    expect(state.adminNotifications).toHaveLength(0);
  });

  it("does not retry a partially delivered push reported as sent", async () => {
    // The push helper reports "sent" when at least one subscription accepted it.
    // Retrying would duplicate the reminder for subscriptions that already received it.
    state.sendPushToUserWithStatus.mockResolvedValue("sent");

    await processAppointmentReminders();
    await processAppointmentReminders();

    expect(state.deliveries[0]).toMatchObject({ status: "sent", attemptCount: 1 });
    expect(state.sendPushToUserWithStatus).toHaveBeenCalledTimes(1);
    expect(state.adminNotifications).toHaveLength(0);
  });

  it("does not send for legacy bookings or cancelled and already-reviewed appointments", async () => {
    state.candidate!.reviewReminderEnabled = false;
    await processAppointmentReminders();
    expect(state.deliveries).toHaveLength(0);

    state.candidate!.reviewReminderEnabled = true;
    state.candidate!.status = "cancelled";
    await processAppointmentReminders();
    expect(state.deliveries).toHaveLength(0);

    state.candidate!.status = "pending";
    state.reviews = [{ appointmentId: 901 }];
    await processAppointmentReminders();
    expect(state.deliveries).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
    expect(state.sendPushToUserWithStatus).not.toHaveBeenCalled();
  });
});

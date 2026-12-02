import { and, eq, exists, gte, inArray, lte, lt, ne, notExists, or, sql } from "drizzle-orm";
import { db, adminNotificationsTable, appointmentReminderDeliveriesTable, appointmentsTable, notificationsTable, usersTable, doctorsTable, reviewsTable, walletsTable, walletTransactionsTable } from "@workspace/db";
import { sendPushToUser, sendPushToUserWithStatus, type PushDeliveryResult } from "../routes/notifications";
import { logger } from "./logger.js";
import { resolveDoctorTenantSettings } from "./tenant.js";
import { appointmentInstant, isReviewReminderDueNow } from "./appointment-time.js";

let reminderProcessing = false;
const REVIEW_DELIVERY_LEASE_MS = 10 * 60 * 1000;
const REVIEW_RETRY_BASE_MS = 5 * 60 * 1000;
const REVIEW_RETRY_MAX_MS = 6 * 60 * 60 * 1000;
const REVIEW_PUSH_FAILURE_ALERT_ATTEMPT_COUNT = 3;

// Delivery is at-least-once: if a provider accepts a push and the sent-state
// update fails, an expired processing lease is retried and may duplicate it.
async function alertOnRepeatedReviewPushFailure(attemptCount: number, deliveryId: number): Promise<void> {
  if (attemptCount < REVIEW_PUSH_FAILURE_ALERT_ATTEMPT_COUNT) return;
  try {
    await db.insert(adminNotificationsTable).values({
      type: "review_reminder_push_failure",
      title: "Review reminder push delivery failing",
      body: "Push-provider delivery failed for a review reminder after 3 attempts. The reminder remains available in-app, and push retries will continue.",
      alertKey: `review-reminder-delivery:${deliveryId}`,
    }).onConflictDoNothing({ target: adminNotificationsTable.alertKey });
  } catch (error) {
    logger.error({ error }, "Failed to create review reminder delivery alert");
  }
}

async function markReviewPushDeliveryRecovered(deliveryId: number): Promise<void> {
  try {
    await db.update(adminNotificationsTable)
      .set({
        type: "review_reminder_push_recovered",
        title: "Review reminder push delivery recovered",
        body: "Push-provider delivery succeeded after earlier failures. The review reminder remains available in-app.",
        isRead: false,
        createdAt: new Date(),
      })
      .where(and(
        eq(adminNotificationsTable.alertKey, `review-reminder-delivery:${deliveryId}`),
        eq(adminNotificationsTable.type, "review_reminder_push_failure"),
      ));
  } catch (error) {
    logger.error({ error }, "Failed to mark review reminder delivery alert as recovered");
  }
}

function reviewRetryDelayMs(attemptCount: number): number {
  return Math.min(REVIEW_RETRY_BASE_MS * 2 ** Math.min(Math.max(attemptCount - 1, 0), 16), REVIEW_RETRY_MAX_MS);
}

export async function processAppointmentReminders(): Promise<void> {
  if (reminderProcessing) return;
  reminderProcessing = true;
  const now = new Date();
  try {
    const candidates = await db.select({
      id: appointmentsTable.id, doctorId: appointmentsTable.doctorId, patientUserId: appointmentsTable.patientUserId,
      appointmentDate: appointmentsTable.appointmentDate, appointmentTime: appointmentsTable.appointmentTime,
      doctorName: usersTable.name,
    }).from(appointmentsTable)
      .leftJoin(doctorsTable, eq(appointmentsTable.doctorId, doctorsTable.id))
      .leftJoin(usersTable, eq(doctorsTable.userId, usersTable.id))
      .where(and(eq(appointmentsTable.status, "confirmed"), gte(appointmentsTable.appointmentDate, sql`CURRENT_DATE`), lte(appointmentsTable.appointmentDate, sql`CURRENT_DATE + 2`)));
    for (const row of candidates) {
      if (!row.patientUserId) continue;
      const at = appointmentInstant(String(row.appointmentDate), row.appointmentTime);
      if (!at) continue;
      const diff = at.getTime() - now.getTime();
      const kind = diff <= 3600000 && diff > 0 ? "1h" : diff <= 24 * 3600000 && diff > 3600000 ? "24h" : null;
      if (!kind) continue;
      const tenantSettings = await resolveDoctorTenantSettings(row.doctorId);
      const displayName = tenantSettings?.notificationDisplayName?.trim() || "EGY Doctors";
      const suffix = tenantSettings?.notificationFooter?.trim();
      const title = `${displayName}: Appointment reminder`;
      const body = `${row.doctorName ?? "Your doctor"} appointment is in ${kind === "24h" ? "24 hours" : "1 hour"}.${suffix ? ` ${suffix}` : ""}`;
      const data = { appointmentId: row.id, kind };
      const claimed = await db.transaction(async (tx) => {
        const [delivery] = await tx.insert(appointmentReminderDeliveriesTable)
          .values({ appointmentId: row.id, kind, status: "sent", deliveredAt: now })
          .onConflictDoNothing({ target: [appointmentReminderDeliveriesTable.appointmentId, appointmentReminderDeliveriesTable.kind] })
          .returning();
        if (!delivery) return false;
        await tx.insert(notificationsTable).values({
          userId: row.patientUserId!,
          type: "appointment_reminder",
          title,
          body,
          data,
        });
        return true;
      });
      if (!claimed) continue;
      await sendPushToUser(row.patientUserId, { title, body, data });
    }

    const leaseExpiredBefore = new Date(now.getTime() - REVIEW_DELIVERY_LEASE_MS);
    const readyDeliveryFor = (status: "pending" | "processing") => and(
      eq(appointmentReminderDeliveriesTable.appointmentId, appointmentsTable.id),
      eq(appointmentReminderDeliveriesTable.kind, "review"),
      eq(appointmentReminderDeliveriesTable.status, status),
      status === "pending"
        ? lte(appointmentReminderDeliveriesTable.nextAttemptAt, now)
        : lt(appointmentReminderDeliveriesTable.claimedAt, leaseExpiredBefore),
    );
    const reviewCandidates = await db.select({
      id: appointmentsTable.id,
      doctorId: appointmentsTable.doctorId,
      patientUserId: appointmentsTable.patientUserId,
      status: appointmentsTable.status,
      reviewReminderEnabled: appointmentsTable.reviewReminderEnabled,
      appointmentDate: appointmentsTable.appointmentDate,
      appointmentTime: appointmentsTable.appointmentTime,
      patientConfirmationRequired: appointmentsTable.patientConfirmationRequired,
      visitCompletionRequestedAt: appointmentsTable.visitCompletionRequestedAt,
      patientConfirmedAt: appointmentsTable.patientConfirmedAt,
      doctorName: usersTable.name,
    }).from(appointmentsTable)
      .leftJoin(doctorsTable, eq(appointmentsTable.doctorId, doctorsTable.id))
      .leftJoin(usersTable, eq(doctorsTable.userId, usersTable.id))
      .where(and(
        eq(appointmentsTable.reviewReminderEnabled, true),
        ne(appointmentsTable.status, "cancelled"),
        lte(appointmentsTable.appointmentDate, sql`CURRENT_DATE`),
        or(
          notExists(db.select({ id: appointmentReminderDeliveriesTable.id })
            .from(appointmentReminderDeliveriesTable)
            .where(and(
              eq(appointmentReminderDeliveriesTable.appointmentId, appointmentsTable.id),
              eq(appointmentReminderDeliveriesTable.kind, "review"),
            ))),
          exists(db.select({ id: appointmentReminderDeliveriesTable.id })
            .from(appointmentReminderDeliveriesTable)
            .where(or(readyDeliveryFor("pending"), readyDeliveryFor("processing")))),
        ),
      ));

    const dueReviews = reviewCandidates.filter((row) => {
      if (
        !row.patientUserId
        || row.status === "cancelled"
        || !row.reviewReminderEnabled
        || ((row.patientConfirmationRequired || row.visitCompletionRequestedAt)
          && !row.patientConfirmedAt)
      ) return false;
      return isReviewReminderDueNow(String(row.appointmentDate), row.appointmentTime, now);
    });

    if (dueReviews.length > 0) {
      const appointmentIds = dueReviews.map((row) => row.id);
      const existingReviews = await db.select({ appointmentId: reviewsTable.appointmentId })
        .from(reviewsTable)
        .where(inArray(reviewsTable.appointmentId, appointmentIds));
      const reviewedIds = new Set(existingReviews.flatMap((review) =>
        review.appointmentId === null ? [] : [review.appointmentId]
      ));
      const patientIds = [...new Set(dueReviews
        .flatMap((row) => row.patientUserId === null ? [] : [String(row.patientUserId)]))];
      const patientWallets = patientIds.length > 0
        ? await db.select({ id: walletsTable.id, ownerId: walletsTable.ownerId })
          .from(walletsTable)
          .where(and(
            eq(walletsTable.ownerType, "PATIENT"),
            inArray(walletsTable.ownerId, patientIds),
          ))
        : [];
      const walletOwnerById = new Map(patientWallets.map((wallet) => [wallet.id, wallet.ownerId]));
      const rewardReferences = [...new Set(dueReviews.flatMap((row) => [
        String(row.id),
        `review:${row.id}`,
      ]))];
      const priorRewards = patientWallets.length > 0
        ? await db.select({
            walletId: walletTransactionsTable.walletId,
            referenceId: walletTransactionsTable.referenceId,
          }).from(walletTransactionsTable)
          .where(and(
            inArray(walletTransactionsTable.walletId, patientWallets.map((wallet) => wallet.id)),
            eq(walletTransactionsTable.type, "CREDIT"),
            eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
            inArray(walletTransactionsTable.referenceId, rewardReferences),
          ))
        : [];
      const rewardedBookings = new Set(priorRewards.flatMap((reward) => {
        if (!reward.referenceId) return [];
        const patientId = walletOwnerById.get(reward.walletId);
        if (!patientId) return [];
        const appointmentId = reward.referenceId.startsWith("review:")
          ? reward.referenceId.slice("review:".length)
          : reward.referenceId;
        return [`${patientId}:${appointmentId}`];
      }));

      const reviewableRows = dueReviews.filter((row) =>
        !reviewedIds.has(row.id) && !rewardedBookings.has(`${row.patientUserId}:${row.id}`)
      );
      const existingDeliveries = reviewableRows.length > 0
        ? await db.select({
            id: appointmentReminderDeliveriesTable.id,
            appointmentId: appointmentReminderDeliveriesTable.appointmentId,
            status: appointmentReminderDeliveriesTable.status,
            attemptCount: appointmentReminderDeliveriesTable.attemptCount,
            nextAttemptAt: appointmentReminderDeliveriesTable.nextAttemptAt,
          }).from(appointmentReminderDeliveriesTable)
          .where(and(
            eq(appointmentReminderDeliveriesTable.kind, "review"),
            inArray(appointmentReminderDeliveriesTable.appointmentId, reviewableRows.map((row) => row.id)),
          ))
        : [];
      const deliveryByAppointment = new Map(existingDeliveries.map((delivery) => [delivery.appointmentId, delivery]));

      for (const row of reviewableRows) {
        const tenantSettings = await resolveDoctorTenantSettings(row.doctorId);
        const displayName = tenantSettings?.notificationDisplayName?.trim() || "EGY Doctors";
        const suffix = tenantSettings?.notificationFooter?.trim();
        const title = `${displayName}: Rate your doctor`;
        const body = `Rate your appointment with ${row.doctorName ?? "your doctor"} and receive EGP 25 cashback.${suffix ? ` ${suffix}` : ""}`;
        const data = { appointmentId: row.id, doctorId: row.doctorId, kind: "review_request" };
        let delivery = deliveryByAppointment.get(row.id);
        if (!delivery) {
          const created = await db.transaction(async (tx) => {
            const [inserted] = await tx.insert(appointmentReminderDeliveriesTable)
              .values({
                appointmentId: row.id,
                kind: "review",
                status: "pending",
                attemptCount: 0,
                nextAttemptAt: now,
              })
              .onConflictDoNothing({ target: [appointmentReminderDeliveriesTable.appointmentId, appointmentReminderDeliveriesTable.kind] })
              .returning({
                id: appointmentReminderDeliveriesTable.id,
                appointmentId: appointmentReminderDeliveriesTable.appointmentId,
                status: appointmentReminderDeliveriesTable.status,
                attemptCount: appointmentReminderDeliveriesTable.attemptCount,
                nextAttemptAt: appointmentReminderDeliveriesTable.nextAttemptAt,
              });
            if (!inserted) return null;
            await tx.insert(notificationsTable).values({
              userId: row.patientUserId!,
              type: "review_request",
              title,
              body,
              data,
            });
            return inserted;
          });
          if (!created) continue;
          delivery = created;
        }

        if (delivery.status !== "pending" && delivery.status !== "processing") continue;
        const leaseExpiredBefore = new Date(now.getTime() - REVIEW_DELIVERY_LEASE_MS);
        const [claimed] = await db.update(appointmentReminderDeliveriesTable)
          .set({
            status: "processing",
            claimedAt: now,
            attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
          })
          .where(and(
            eq(appointmentReminderDeliveriesTable.id, delivery.id),
            or(
              and(
                eq(appointmentReminderDeliveriesTable.status, "pending"),
                lte(appointmentReminderDeliveriesTable.nextAttemptAt, now),
              ),
              and(
                eq(appointmentReminderDeliveriesTable.status, "processing"),
                lt(appointmentReminderDeliveriesTable.claimedAt, leaseExpiredBefore),
              ),
            ),
          ))
          .returning({ id: appointmentReminderDeliveriesTable.id, attemptCount: appointmentReminderDeliveriesTable.attemptCount });
        if (!claimed) continue;

        let pushResult: PushDeliveryResult;
        let pushRequestErrored = false;
        try {
          pushResult = await sendPushToUserWithStatus(row.patientUserId!, { title, body, data });
        } catch {
          pushResult = "failed";
          pushRequestErrored = true;
        }

        if (pushResult !== "failed") {
          const [completed] = await db.update(appointmentReminderDeliveriesTable)
            .set({ status: "sent", deliveredAt: new Date(), claimedAt: null, lastError: null })
            .where(and(
              eq(appointmentReminderDeliveriesTable.id, claimed.id),
              eq(appointmentReminderDeliveriesTable.status, "processing"),
              eq(appointmentReminderDeliveriesTable.attemptCount, claimed.attemptCount),
            ))
            .returning({ id: appointmentReminderDeliveriesTable.id });
          if (!completed) continue;
          if (pushResult === "sent") {
            await markReviewPushDeliveryRecovered(claimed.id);
          }
          if (pushResult === "in_app_only") {
            logger.info(
              { deliveryChannel: "in_app_only", attemptCount: claimed.attemptCount },
              "Review reminder completed through the in-app notification path",
            );
          }
        } else {
          const retryAt = new Date(Date.now() + reviewRetryDelayMs(claimed.attemptCount));
          const [retryScheduled] = await db.update(appointmentReminderDeliveriesTable)
            .set({
              status: "pending",
              nextAttemptAt: retryAt,
              claimedAt: null,
              lastError: pushRequestErrored ? "Push request errored" : "All push subscriptions failed",
            })
            .where(and(
              eq(appointmentReminderDeliveriesTable.id, claimed.id),
              eq(appointmentReminderDeliveriesTable.status, "processing"),
              eq(appointmentReminderDeliveriesTable.attemptCount, claimed.attemptCount),
            ))
            .returning({ id: appointmentReminderDeliveriesTable.id });
          if (!retryScheduled) continue;
          logger.warn(
            { attemptCount: claimed.attemptCount },
            "Review reminder push attempt failed; retry scheduled",
          );
          await alertOnRepeatedReviewPushFailure(claimed.attemptCount, claimed.id);
        }
      }
    }
  } finally {
    reminderProcessing = false;
  }
}
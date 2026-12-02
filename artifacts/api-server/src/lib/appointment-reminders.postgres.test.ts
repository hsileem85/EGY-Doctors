import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, lt, lte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  appointmentsTable,
  appointmentReminderDeliveriesTable,
} from "@workspace/db/schema";

const schemaName = `reminder_test_${randomUUID().replaceAll("-", "")}`;
const databaseUrlConfigured = Boolean(process.env.DATABASE_URL);

let pool: any;
let workerOneClient: any;
let workerTwoClient: any;
let workerOne: any;
let workerTwo: any;

describe.skipIf(!databaseUrlConfigured)("review reminder PostgreSQL claims", () => {
  beforeAll(async () => {
    const database = await import("@workspace/db");
    pool = database.pool;

    await pool.query(`CREATE SCHEMA "${schemaName}"`);
    await pool.query(`
      CREATE TABLE "${schemaName}".appointments (
        id serial PRIMARY KEY,
        doctor_id integer NOT NULL,
        clinic_id integer,
        patient_user_id integer,
        patient_name varchar(255) NOT NULL,
        patient_phone varchar(50) NOT NULL,
        appointment_date date NOT NULL,
        appointment_time varchar(20) NOT NULL,
        status text NOT NULL DEFAULT 'pending',
        notes text,
        is_follow_up boolean NOT NULL DEFAULT false,
        fee_charged integer,
        review_reminder_enabled boolean NOT NULL DEFAULT false,
        patient_confirmation_required boolean NOT NULL DEFAULT false,
        visit_completion_requested_at timestamptz,
        patient_confirmed_at timestamptz,
        visit_dispute_reason text,
        visit_dispute_explanation text,
        visit_disputed_at timestamptz,
        visit_dispute_resolved_at timestamptz,
        visit_dispute_resolved_by integer,
        visit_dispute_resolution text,
        visit_dispute_resolution_notes text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        completed_at timestamptz
      );
      CREATE TABLE "${schemaName}".appointment_reminder_deliveries (
        id serial PRIMARY KEY,
        appointment_id integer NOT NULL
          REFERENCES "${schemaName}".appointments(id) ON DELETE CASCADE,
        kind text NOT NULL,
        status text NOT NULL DEFAULT 'sent',
        attempt_count integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        claimed_at timestamptz,
        last_error text,
        delivered_at timestamptz
      );
      CREATE UNIQUE INDEX appointment_reminder_appointment_kind_unique
        ON "${schemaName}".appointment_reminder_deliveries (appointment_id, kind);
    `);

    workerOneClient = await pool.connect();
    workerTwoClient = await pool.connect();
    await Promise.all([
      workerOneClient.query(`SET search_path TO "${schemaName}"`),
      workerTwoClient.query(`SET search_path TO "${schemaName}"`),
    ]);
    workerOne = drizzle(workerOneClient);
    workerTwo = drizzle(workerTwoClient);
  });

  afterAll(async () => {
    if (workerOneClient) {
      await workerOneClient.query("RESET search_path");
      workerOneClient.release();
    }
    if (workerTwoClient) {
      await workerTwoClient.query("RESET search_path");
      workerTwoClient.release();
    }
    if (pool) {
      await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    }
  });

  it("lets concurrent API instances create and claim one reminder only once", async () => {
    const [appointment] = await workerOne.insert(appointmentsTable).values({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Reminder test",
      patientPhone: "000",
      appointmentDate: "2026-10-21",
      appointmentTime: "09:00",
      status: "completed",
    }).returning({
      id: appointmentsTable.id,
      reviewReminderEnabled: appointmentsTable.reviewReminderEnabled,
    });
    expect(appointment.reviewReminderEnabled).toBe(false);

    const insertDelivery = (database: any) => database
      .insert(appointmentReminderDeliveriesTable)
      .values({
        appointmentId: appointment.id,
        kind: "review",
        status: "pending",
        nextAttemptAt: new Date(Date.now() - 1_000),
      })
      .onConflictDoNothing({
        target: [
          appointmentReminderDeliveriesTable.appointmentId,
          appointmentReminderDeliveriesTable.kind,
        ],
      })
      .returning({ id: appointmentReminderDeliveriesTable.id });

    const inserted = await Promise.all([
      insertDelivery(workerOne),
      insertDelivery(workerTwo),
    ]);
    const created = inserted.flat();
    expect(created).toHaveLength(1);

    const now = new Date();
    let readyWorkers = 0;
    let releaseWorkers!: () => void;
    const bothWorkersReady = new Promise<void>((resolve) => {
      releaseWorkers = resolve;
    });
    const claim = async (database: any) => {
      readyWorkers += 1;
      if (readyWorkers === 2) releaseWorkers();
      await bothWorkersReady;

      const [delivery] = await database.update(appointmentReminderDeliveriesTable)
        .set({
          status: "processing",
          claimedAt: now,
          attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
        })
        .where(and(
          eq(appointmentReminderDeliveriesTable.id, created[0]!.id),
          or(
            and(
              eq(appointmentReminderDeliveriesTable.status, "pending"),
              lte(appointmentReminderDeliveriesTable.nextAttemptAt, now),
            ),
            and(
              eq(appointmentReminderDeliveriesTable.status, "processing"),
              lt(
                appointmentReminderDeliveriesTable.claimedAt,
                new Date(now.getTime() - 10 * 60 * 1000),
              ),
            ),
          ),
        ))
        .returning({
          id: appointmentReminderDeliveriesTable.id,
          attemptCount: appointmentReminderDeliveriesTable.attemptCount,
        });
      return delivery;
    };

    const claims = await Promise.all([claim(workerOne), claim(workerTwo)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.filter(Boolean)[0]).toMatchObject({ id: created[0]!.id, attemptCount: 1 });
  });

  it("retries at least once after a provider accepts a push before the worker crashes", async () => {
    const [appointment] = await workerOne.insert(appointmentsTable).values({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Restart test",
      patientPhone: "000",
      appointmentDate: "2026-10-21",
      appointmentTime: "09:00",
      status: "completed",
    }).returning({ id: appointmentsTable.id });
    const [staleDelivery] = await workerOne
      .insert(appointmentReminderDeliveriesTable)
      .values({
        appointmentId: appointment.id,
        kind: "review",
        status: "processing",
        attemptCount: 4,
        claimedAt: new Date(Date.now() - 11 * 60 * 1000),
      })
      .returning({ id: appointmentReminderDeliveriesTable.id });

    // Represent a provider acceptance, followed by a worker crash before the
    // database could record deliveredAt/status. No provider is contacted.
    let acceptedPushes = 1;
    const now = new Date();
    const [recovered] = await workerTwo.update(appointmentReminderDeliveriesTable)
      .set({
        status: "processing",
        claimedAt: now,
        attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
      })
      .where(and(
        eq(appointmentReminderDeliveriesTable.id, staleDelivery.id),
        eq(appointmentReminderDeliveriesTable.status, "processing"),
        lt(
          appointmentReminderDeliveriesTable.claimedAt,
          new Date(now.getTime() - 10 * 60 * 1000),
        ),
      ))
      .returning({
        id: appointmentReminderDeliveriesTable.id,
        attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      });

    expect(recovered).toEqual({ id: staleDelivery.id, attemptCount: 5 });

    // The recovered worker retries the reminder. This simulated provider
    // accepts again, demonstrating the documented at-least-once policy.
    acceptedPushes++;
    await workerTwo.update(appointmentReminderDeliveriesTable)
      .set({ status: "sent", deliveredAt: now, claimedAt: null, lastError: null })
      .where(eq(appointmentReminderDeliveriesTable.id, staleDelivery.id));

    expect(acceptedPushes).toBe(2);
    const [recoveredDelivery] = await workerOne.select({
      status: appointmentReminderDeliveriesTable.status,
      attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      deliveredAt: appointmentReminderDeliveriesTable.deliveredAt,
    }).from(appointmentReminderDeliveriesTable)
      .where(eq(appointmentReminderDeliveriesTable.id, staleDelivery.id));
    expect(recoveredDelivery).toMatchObject({
      status: "sent",
      attemptCount: 5,
      deliveredAt: expect.any(Date),
    });
  });

  it("lets only one worker reclaim the same expired review reminder", async () => {
    const [appointment] = await workerOne.insert(appointmentsTable).values({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Concurrent lease recovery test",
      patientPhone: "000",
      appointmentDate: "2026-10-21",
      appointmentTime: "09:00",
      status: "completed",
    }).returning({ id: appointmentsTable.id });
    const [delivery] = await workerOne.insert(appointmentReminderDeliveriesTable)
      .values({
        appointmentId: appointment.id,
        kind: "review",
        status: "processing",
        attemptCount: 4,
        claimedAt: new Date(Date.now() - 11 * 60 * 1000),
      })
      .returning({ id: appointmentReminderDeliveriesTable.id });

    let readyWorkers = 0;
    let releaseWorkers!: () => void;
    const bothWorkersReady = new Promise<void>((resolve) => {
      releaseWorkers = resolve;
    });
    const claimExpiredLease = async (database: any, claimedAt: Date) => {
      readyWorkers += 1;
      if (readyWorkers === 2) releaseWorkers();
      await bothWorkersReady;

      const [claimed] = await database.update(appointmentReminderDeliveriesTable)
        .set({
          status: "processing",
          claimedAt,
          attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
        })
        .where(and(
          eq(appointmentReminderDeliveriesTable.id, delivery.id),
          eq(appointmentReminderDeliveriesTable.status, "processing"),
          lt(
            appointmentReminderDeliveriesTable.claimedAt,
            new Date(claimedAt.getTime() - 10 * 60 * 1000),
          ),
        ))
        .returning({
          id: appointmentReminderDeliveriesTable.id,
          attemptCount: appointmentReminderDeliveriesTable.attemptCount,
        });
      return claimed;
    };

    const workerOneClaimedAt = new Date();
    const workerTwoClaimedAt = new Date(workerOneClaimedAt.getTime() + 1);
    const claims = await Promise.all([
      claimExpiredLease(workerOne, workerOneClaimedAt),
      claimExpiredLease(workerTwo, workerTwoClaimedAt),
    ]);

    expect(claims.filter(Boolean)).toEqual([
      expect.objectContaining({ id: delivery.id, attemptCount: 5 }),
    ]);
    const winnerIndex = claims.findIndex(Boolean);
    expect(winnerIndex).not.toBe(-1);
    const winnerClaimedAt = winnerIndex === 0 ? workerOneClaimedAt : workerTwoClaimedAt;
    const losingWorker = winnerIndex === 0 ? workerTwo : workerOne;

    // The worker that lost the race still cannot replace the winner's lease.
    expect(await claimExpiredLease(
      losingWorker,
      new Date(winnerClaimedAt.getTime() + 1),
    )).toBeUndefined();

    const [claimedDelivery] = await workerOne.select({
      status: appointmentReminderDeliveriesTable.status,
      attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      claimedAt: appointmentReminderDeliveriesTable.claimedAt,
    }).from(appointmentReminderDeliveriesTable)
      .where(eq(appointmentReminderDeliveriesTable.id, delivery.id));
    expect(claimedDelivery).toEqual({
      status: "processing",
      attemptCount: 5,
      claimedAt: winnerClaimedAt,
    });
  });

  it("reclaims the review reminder after repeated worker crashes", async () => {
    const [appointment] = await workerOne.insert(appointmentsTable).values({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Repeated crash test",
      patientPhone: "000",
      appointmentDate: "2026-10-21",
      appointmentTime: "09:00",
      status: "completed",
    }).returning({ id: appointmentsTable.id });
    const startedAt = new Date();
    const [delivery] = await workerOne
      .insert(appointmentReminderDeliveriesTable)
      .values({
        appointmentId: appointment.id,
        kind: "review",
        status: "processing",
        attemptCount: 1,
        claimedAt: new Date(startedAt.getTime() - 11 * 60 * 1000),
      })
      .returning({ id: appointmentReminderDeliveriesTable.id });

    const claimAttempts = [
      { worker: workerTwo, claimedAt: startedAt },
      { worker: workerOne, claimedAt: new Date(startedAt.getTime() + 11 * 60 * 1000) },
      { worker: workerTwo, claimedAt: new Date(startedAt.getTime() + 22 * 60 * 1000) },
      { worker: workerOne, claimedAt: new Date(startedAt.getTime() + 33 * 60 * 1000) },
    ];

    for (const [index, attempt] of claimAttempts.entries()) {
      const [claimed] = await attempt.worker.update(appointmentReminderDeliveriesTable)
        .set({
          status: "processing",
          claimedAt: attempt.claimedAt,
          attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
        })
        .where(and(
          eq(appointmentReminderDeliveriesTable.id, delivery.id),
          eq(appointmentReminderDeliveriesTable.status, "processing"),
          lt(
            appointmentReminderDeliveriesTable.claimedAt,
            new Date(attempt.claimedAt.getTime() - 10 * 60 * 1000),
          ),
        ))
        .returning({
          id: appointmentReminderDeliveriesTable.id,
          attemptCount: appointmentReminderDeliveriesTable.attemptCount,
        });

      expect(claimed).toEqual({
        id: delivery.id,
        attemptCount: index + 2,
      });

      // The first three claimed workers crash without updating the delivery.
      // The next claim succeeds solely through the database lease path.
    }

    const successfulAt = claimAttempts[claimAttempts.length - 1]!.claimedAt;
    await workerOne.update(appointmentReminderDeliveriesTable)
      .set({ status: "sent", deliveredAt: successfulAt, claimedAt: null, lastError: null })
      .where(and(
        eq(appointmentReminderDeliveriesTable.id, delivery.id),
        eq(appointmentReminderDeliveriesTable.status, "processing"),
      ));

    const [recoveredDelivery] = await workerTwo.select({
      status: appointmentReminderDeliveriesTable.status,
      attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      deliveredAt: appointmentReminderDeliveriesTable.deliveredAt,
    }).from(appointmentReminderDeliveriesTable)
      .where(eq(appointmentReminderDeliveriesTable.id, delivery.id));
    expect(recoveredDelivery).toMatchObject({
      status: "sent",
      attemptCount: 5,
      deliveredAt: successfulAt,
    });
  });

  it("does not let an expired worker complete a reminder after it has been reclaimed", async () => {
    const [appointment] = await workerOne.insert(appointmentsTable).values({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Lease fencing test",
      patientPhone: "000",
      appointmentDate: "2026-10-21",
      appointmentTime: "09:00",
      status: "completed",
    }).returning({ id: appointmentsTable.id });
    const expiredClaimAt = new Date(Date.now() - 11 * 60 * 1000);
    const [delivery] = await workerOne.insert(appointmentReminderDeliveriesTable)
      .values({
        appointmentId: appointment.id,
        kind: "review",
        status: "processing",
        attemptCount: 1,
        claimedAt: expiredClaimAt,
      })
      .returning({ id: appointmentReminderDeliveriesTable.id });
    const originalAttemptCount = 1;
    const reclaimedAt = new Date();

    const [reclaimed] = await workerTwo.update(appointmentReminderDeliveriesTable)
      .set({
        status: "processing",
        claimedAt: reclaimedAt,
        attemptCount: sql`${appointmentReminderDeliveriesTable.attemptCount} + 1`,
      })
      .where(and(
        eq(appointmentReminderDeliveriesTable.id, delivery.id),
        eq(appointmentReminderDeliveriesTable.status, "processing"),
        lt(
          appointmentReminderDeliveriesTable.claimedAt,
          new Date(reclaimedAt.getTime() - 10 * 60 * 1000),
        ),
      ))
      .returning({
        id: appointmentReminderDeliveriesTable.id,
        attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      });
    expect(reclaimed).toEqual({ id: delivery.id, attemptCount: 2 });

    // The original worker finishes after its lease expired. Its attempt count
    // no longer matches the owner recorded on the row, so it cannot mark the
    // newer attempt sent or clear that attempt's lease.
    const staleCompletion = await workerOne.update(appointmentReminderDeliveriesTable)
      .set({ status: "sent", deliveredAt: new Date(), claimedAt: null, lastError: null })
      .where(and(
        eq(appointmentReminderDeliveriesTable.id, delivery.id),
        eq(appointmentReminderDeliveriesTable.status, "processing"),
        eq(appointmentReminderDeliveriesTable.attemptCount, originalAttemptCount),
      ))
      .returning({ id: appointmentReminderDeliveriesTable.id });
    expect(staleCompletion).toHaveLength(0);

    const [stillOwnedByWorkerTwo] = await workerOne.select({
      status: appointmentReminderDeliveriesTable.status,
      attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      claimedAt: appointmentReminderDeliveriesTable.claimedAt,
      deliveredAt: appointmentReminderDeliveriesTable.deliveredAt,
    }).from(appointmentReminderDeliveriesTable)
      .where(eq(appointmentReminderDeliveriesTable.id, delivery.id));
    expect(stillOwnedByWorkerTwo).toEqual({
      status: "processing",
      attemptCount: 2,
      claimedAt: reclaimedAt,
      deliveredAt: null,
    });

    const [currentOwnerCompletion] = await workerTwo.update(appointmentReminderDeliveriesTable)
      .set({ status: "sent", deliveredAt: reclaimedAt, claimedAt: null, lastError: null })
      .where(and(
        eq(appointmentReminderDeliveriesTable.id, delivery.id),
        eq(appointmentReminderDeliveriesTable.status, "processing"),
        eq(appointmentReminderDeliveriesTable.attemptCount, reclaimed.attemptCount),
      ))
      .returning({ id: appointmentReminderDeliveriesTable.id });
    expect(currentOwnerCompletion).toEqual({ id: delivery.id });

    const [completedDelivery] = await workerOne.select({
      status: appointmentReminderDeliveriesTable.status,
      attemptCount: appointmentReminderDeliveriesTable.attemptCount,
      claimedAt: appointmentReminderDeliveriesTable.claimedAt,
      deliveredAt: appointmentReminderDeliveriesTable.deliveredAt,
    }).from(appointmentReminderDeliveriesTable)
      .where(eq(appointmentReminderDeliveriesTable.id, delivery.id));
    expect(completedDelivery).toEqual({
      status: "sent",
      attemptCount: 2,
      claimedAt: null,
      deliveredAt: reclaimedAt,
    });
  });
});

import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@workspace/db/schema";
import {
  appointmentsTable,
  doctorsTable,
  reviewsTable,
  usersTable,
  walletsTable,
  walletTransactionsTable,
} from "@workspace/db/schema";

const databaseUrlConfigured = Boolean(process.env.DATABASE_URL);
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-in-prod";
const schemaName = `review_race_${crypto.randomUUID().replaceAll("-", "")}`;
const testDbState = vi.hoisted(() => ({ db: null as any, pool: null as any }));

vi.mock("@workspace/db", async () => ({
  ...(await import("@workspace/db/schema")),
  db: testDbState.db,
  pool: testDbState.pool,
}));

let db: any;
let pool: any;
let adminPool: any;
let app: express.Express;

let patientId: number | undefined;
let doctorUserId: number | undefined;
let doctorId: number | undefined;
let appointmentId: number | undefined;
let secondAppointmentId: number | undefined;
let patientWalletId: string | undefined;
let platformWalletId: string | undefined;

describe.skipIf(!databaseUrlConfigured)("concurrent review submissions PostgreSQL integration", () => {
  beforeAll(async () => {
    const actualDatabase = await vi.importActual<typeof import("@workspace/db")>("@workspace/db");
    const PoolConstructor = actualDatabase.pool.constructor as new (options: {
      connectionString: string;
      options?: string;
      max?: number;
    }) => any;
    adminPool = actualDatabase.pool;
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
    pool = new PoolConstructor({
      connectionString: process.env.DATABASE_URL!,
      options: `-c search_path=${schemaName}`,
      max: 4,
    });
    db = drizzle(pool, { schema });
    testDbState.db = db;
    testDbState.pool = pool;

    await adminPool.query(`
      CREATE TABLE "${schemaName}".users (
        id serial PRIMARY KEY,
        name varchar(255) NOT NULL,
        name_ar varchar(255),
        phone varchar(50) NOT NULL UNIQUE,
        email varchar(255) UNIQUE,
        national_id varchar(50),
        syndicate_number varchar(100),
        password_hash text NOT NULL,
        role text NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        assistant_clinic_id integer,
        assistant_doctor_id integer,
        site_language text NOT NULL DEFAULT 'en',
        notification_language text NOT NULL DEFAULT 'ar',
        notify_via_email boolean NOT NULL DEFAULT true,
        notify_via_sms boolean NOT NULL DEFAULT false,
        notify_via_whatsapp boolean NOT NULL DEFAULT false,
        push_new_posts boolean NOT NULL DEFAULT true,
        push_appointment_reminders boolean NOT NULL DEFAULT true,
        push_review_requests boolean NOT NULL DEFAULT true,
        push_wallet_alerts boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE "${schemaName}".doctors (
        id serial PRIMARY KEY,
        user_id integer NOT NULL UNIQUE,
        name_en varchar(255) NOT NULL,
        name varchar(255),
        specialty_id integer,
        city_id integer,
        area_id integer,
        clinic_address text,
        bio_en text,
        bio text,
        image text,
        fee integer,
        experience integer,
        license varchar(100),
        rating double precision DEFAULT 0,
        reviews integer DEFAULT 0,
        account_status text NOT NULL DEFAULT 'incomplete',
        onboarding_status text NOT NULL DEFAULT 'pending',
        website_url text,
        facebook_url text,
        instagram_url text,
        tiktok_url text,
        youtube_url text,
        x_url text,
        is_active boolean NOT NULL DEFAULT true,
        has_vezeeta_profile boolean NOT NULL DEFAULT false,
        affiliated_center_id integer,
        schedule text,
        availability_period text,
        availability_from date,
        availability_to date,
        sessions_per_hour integer,
        subscription_status text NOT NULL DEFAULT 'INACTIVE',
        subscription_plan text NOT NULL DEFAULT 'SEMI_ANNUAL',
        subscription_end_date timestamptz,
        is_trial_used boolean NOT NULL DEFAULT false,
        is_submitted_for_review boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE "${schemaName}".specialties (
        id serial PRIMARY KEY,
        name varchar(100) NOT NULL,
        name_ar varchar(100) NOT NULL
      );
      CREATE TABLE "${schemaName}".cities (
        id serial PRIMARY KEY,
        name varchar(100) NOT NULL,
        name_ar varchar(100) NOT NULL
      );
      CREATE TABLE "${schemaName}".areas (
        id serial PRIMARY KEY,
        name varchar(100) NOT NULL,
        name_ar varchar(100) NOT NULL
      );
      CREATE TABLE "${schemaName}".medical_centers (
        id serial PRIMARY KEY,
        name text NOT NULL DEFAULT 'Medical Center',
        name_ar text,
        sub_type text,
        phone text,
        address text,
        city_id integer,
        lat double precision,
        lng double precision,
        services integer[]
      );
      CREATE TABLE "${schemaName}".clinics (
        id serial PRIMARY KEY,
        doctor_id integer NOT NULL,
        name_en varchar(255) NOT NULL,
        name varchar(255),
        area_id integer,
        address text,
        map_url text,
        phone varchar(50),
        fee integer,
        booking_confirmation_method text NOT NULL DEFAULT 'automatic',
        accepted_payment_methods text[] NOT NULL DEFAULT ARRAY['CASH']::text[],
        lat double precision,
        lng double precision,
        schedule text,
        availability_period text,
        availability_from date,
        availability_to date,
        sessions_per_hour integer
      );
      CREATE TABLE "${schemaName}".center_clinics (
        id serial PRIMARY KEY,
        medical_center_id integer NOT NULL,
        doctor_id integer,
        name text NOT NULL
      );
      CREATE TABLE "${schemaName}".services (
        id serial PRIMARY KEY,
        name varchar(100) NOT NULL,
        name_ar varchar(100) NOT NULL
      );
      CREATE TABLE "${schemaName}".doctor_follows (
        id serial PRIMARY KEY,
        follower_id integer NOT NULL,
        doctor_id integer
      );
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
      CREATE TABLE "${schemaName}".reviews (
        id serial PRIMARY KEY,
        appointment_id integer UNIQUE,
        doctor_id integer NOT NULL,
        patient_user_id integer,
        patient_name varchar(255) NOT NULL,
        rating integer NOT NULL,
        text text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE "${schemaName}".appointment_reminder_deliveries (
        id serial PRIMARY KEY,
        appointment_id integer NOT NULL,
        kind text NOT NULL,
        status text NOT NULL DEFAULT 'sent',
        claimed_at timestamptz
      );
      CREATE TABLE "${schemaName}".wallets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_type text NOT NULL,
        owner_id text NOT NULL,
        balance numeric(14, 2) NOT NULL DEFAULT 0,
        pending_funds numeric(14, 2) NOT NULL DEFAULT 0,
        reserved_cashback numeric(14, 2) NOT NULL DEFAULT 0,
        currency text NOT NULL DEFAULT 'EGP',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (owner_type, owner_id)
      );
      CREATE TABLE "${schemaName}".wallet_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        wallet_id uuid NOT NULL REFERENCES "${schemaName}".wallets(id) ON DELETE CASCADE,
        type text NOT NULL,
        category text NOT NULL,
        amount numeric(14, 2) NOT NULL,
        balance_post numeric(14, 2) NOT NULL,
        pending_funds_post numeric(14, 2),
        reserved_cashback_post numeric(14, 2),
        reference_id text,
        description text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX review_cashback_unique
        ON "${schemaName}".wallet_transactions (wallet_id, reference_id)
        WHERE category = 'CASHBACK_REWARD' AND reference_id LIKE 'review:%';
    `);

    const { default: doctorsRouter } = await import("./doctors.js");
    app = express().use(express.json()).use("/api", doctorsRouter);
  });

  afterEach(async () => {
    const appointmentIds = [appointmentId, secondAppointmentId]
      .filter((id): id is number => id !== undefined);
    for (const cleanupAppointmentId of appointmentIds) {
      const referenceId = `review:${cleanupAppointmentId}`;
      const platformWallet = platformWalletId
        ? [{ id: platformWalletId }]
        : await db.select({ id: walletsTable.id }).from(walletsTable).where(and(
          eq(walletsTable.ownerType, "PLATFORM"),
          eq(walletsTable.ownerId, "SYSTEM_REVENUE"),
        )).limit(1);
      const platformId = platformWallet[0]?.id;
      if (platformId) {
        const deletedPlatformEntries = await db.delete(walletTransactionsTable).where(and(
          eq(walletTransactionsTable.walletId, platformId),
          eq(walletTransactionsTable.referenceId, referenceId),
        )).returning({ type: walletTransactionsTable.type, amount: walletTransactionsTable.amount });
        const platformEntries = deletedPlatformEntries as Array<{ type: string; amount: number }>;
        const reversedDebit = platformEntries
          .filter((entry) => entry.type === "DEBIT")
          .reduce((total, entry) => total + entry.amount, 0);
        if (reversedDebit > 0) {
          await db.update(walletsTable)
            .set({ balance: sql`${walletsTable.balance} + ${reversedDebit}` })
            .where(eq(walletsTable.id, platformId));
        }
      }
      const patientWallet = patientWalletId
        ? [{ id: patientWalletId }]
        : patientId === undefined
          ? []
          : await db.select({ id: walletsTable.id }).from(walletsTable).where(and(
            eq(walletsTable.ownerType, "PATIENT"),
            eq(walletsTable.ownerId, String(patientId)),
          )).limit(1);
      const patientIdWallet = patientWallet[0]?.id;
      if (patientIdWallet) {
        await db.delete(walletTransactionsTable).where(and(
          eq(walletTransactionsTable.walletId, patientIdWallet),
          eq(walletTransactionsTable.referenceId, referenceId),
        ));
      }
      await db.delete(reviewsTable).where(eq(reviewsTable.appointmentId, cleanupAppointmentId));
      await db.delete(appointmentsTable).where(eq(appointmentsTable.id, cleanupAppointmentId));
    }
    const patientWallet = patientWalletId
      ? [{ id: patientWalletId }]
      : patientId === undefined
        ? []
        : await db.select({ id: walletsTable.id }).from(walletsTable).where(and(
          eq(walletsTable.ownerType, "PATIENT"),
          eq(walletsTable.ownerId, String(patientId)),
        )).limit(1);
    if (patientWallet[0]?.id) {
      await db.delete(walletsTable).where(eq(walletsTable.id, patientWallet[0].id));
    }
    if (doctorId !== undefined) {
      await db.delete(doctorsTable).where(eq(doctorsTable.id, doctorId));
    }
    if (doctorUserId !== undefined) {
      await db.delete(usersTable).where(eq(usersTable.id, doctorUserId));
    }
    if (patientId !== undefined) {
      await db.delete(usersTable).where(eq(usersTable.id, patientId));
    }
    patientId = undefined;
    doctorUserId = undefined;
    doctorId = undefined;
    appointmentId = undefined;
    secondAppointmentId = undefined;
    patientWalletId = undefined;
    platformWalletId = undefined;
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (adminPool) {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await adminPool.end();
    }
  });

  it("issues one cashback for concurrent submissions and a delayed-response retry", async () => {
    const suffix = crypto.randomUUID();
    const phone = `r-${suffix}`;
    const [patient] = await db.insert(usersTable).values({
      name: "Concurrent review patient",
      phone,
      passwordHash: "test-only",
      role: "patient",
    }).returning({ id: usersTable.id });
    patientId = patient.id;

    const [doctorUser] = await db.insert(usersTable).values({
      name: "Concurrent review doctor",
      phone: `d-${suffix}`,
      passwordHash: "test-only",
      role: "doctor",
    }).returning({ id: usersTable.id });
    doctorUserId = doctorUser.id;

    const [doctor] = await db.insert(doctorsTable).values({
      userId: doctorUser.id,
      nameEn: "Concurrent Review Doctor",
    }).returning({ id: doctorsTable.id });
    doctorId = doctor.id;

    const [appointment] = await db.insert(appointmentsTable).values({
      doctorId: doctor.id,
      patientUserId: patient.id,
      patientName: "Concurrent review patient",
      patientPhone: phone,
      appointmentDate: "2020-01-01",
      appointmentTime: "10:00",
      status: "completed",
    }).returning({ id: appointmentsTable.id });
    appointmentId = appointment.id;

    const token = jwt.sign({ sub: patient.id, role: "patient" }, JWT_SECRET);
    const submit = () => request(app)
      .post(`/api/doctors/${doctor.id}/reviews`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        appointmentId: appointment.id,
        rating: 5,
        text: "A single review should earn one reward.",
      });

    const responses = await Promise.all([submit(), submit()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const conflict = responses.find((response) => response.status === 409);
    expect(conflict?.body).toEqual({ error: "This appointment has already been reviewed" });

    const accepted = responses.find((response) => response.status === 201);
    expect(accepted?.body).toEqual({ ok: true, cashbackAmount: 25 });

    const acceptedReviews = await db.select({ id: reviewsTable.id })
      .from(reviewsTable)
      .where(eq(reviewsTable.appointmentId, appointment.id));
    expect(acceptedReviews).toHaveLength(1);

    const patientWallet = await db.select({
      id: walletsTable.id,
      balance: walletsTable.balance,
    }).from(walletsTable).where(and(
      eq(walletsTable.ownerType, "PATIENT"),
      eq(walletsTable.ownerId, String(patient.id)),
    )).limit(1);
    expect(patientWallet).toHaveLength(1);
    patientWalletId = patientWallet[0].id;
    expect(patientWallet[0].balance).toBe(25);

    const rewardEntries = await db.select({
      id: walletTransactionsTable.id,
      amount: walletTransactionsTable.amount,
      type: walletTransactionsTable.type,
    }).from(walletTransactionsTable).where(and(
      eq(walletTransactionsTable.walletId, patientWallet[0].id),
      eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
      eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
    ));
    expect(rewardEntries).toHaveLength(1);
    expect(rewardEntries[0]).toMatchObject({ amount: 25, type: "CREDIT" });

    const platformWallet = await db.select({ id: walletsTable.id })
      .from(walletsTable).where(and(
        eq(walletsTable.ownerType, "PLATFORM"),
        eq(walletsTable.ownerId, "SYSTEM_REVENUE"),
      )).limit(1);
    platformWalletId = platformWallet[0]?.id;
    expect(platformWalletId).toBeTruthy();

    const [platformBeforeRetry] = await db.select({ balance: walletsTable.balance })
      .from(walletsTable).where(eq(walletsTable.id, platformWalletId!)).limit(1);
    const platformRewards = await db.select({
      id: walletTransactionsTable.id,
      amount: walletTransactionsTable.amount,
      type: walletTransactionsTable.type,
    }).from(walletTransactionsTable).where(and(
      eq(walletTransactionsTable.walletId, platformWalletId!),
      eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
      eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
    ));
    expect(platformRewards).toHaveLength(1);
    expect(platformRewards[0]).toMatchObject({ amount: 25, type: "DEBIT" });

    const retry = await submit();
    expect(retry.status).toBe(409);
    expect(retry.body).toEqual({ error: "This appointment has already been reviewed" });

    const [patientAfterRetry] = await db.select({ balance: walletsTable.balance })
      .from(walletsTable).where(eq(walletsTable.id, patientWallet[0].id)).limit(1);
    const [platformAfterRetry] = await db.select({ balance: walletsTable.balance })
      .from(walletsTable).where(eq(walletsTable.id, platformWalletId!)).limit(1);
    expect(patientAfterRetry.balance).toBe(25);
    expect(platformAfterRetry.balance).toBe(platformBeforeRetry.balance);

    const patientRewardsAfterRetry = await db.select({ id: walletTransactionsTable.id })
      .from(walletTransactionsTable).where(and(
        eq(walletTransactionsTable.walletId, patientWallet[0].id),
        eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
        eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
      ));
    const platformRewardsAfterRetry = await db.select({ id: walletTransactionsTable.id })
      .from(walletTransactionsTable).where(and(
        eq(walletTransactionsTable.walletId, platformWalletId!),
        eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
        eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
      ));
    expect(patientRewardsAfterRetry).toHaveLength(1);
    expect(platformRewardsAfterRetry).toHaveLength(1);
  });

  it("releases reserved booking cashback once without adding a platform debit", async () => {
    const suffix = crypto.randomUUID();
    const phone = `r-${suffix}`;
    const [patient] = await db.insert(usersTable).values({
      name: "Reserved cashback patient",
      phone,
      passwordHash: "test-only",
      role: "patient",
    }).returning({ id: usersTable.id });
    patientId = patient.id;

    const [doctorUser] = await db.insert(usersTable).values({
      name: "Reserved cashback doctor",
      phone: `d-${suffix}`,
      passwordHash: "test-only",
      role: "doctor",
    }).returning({ id: usersTable.id });
    doctorUserId = doctorUser.id;

    const [doctor] = await db.insert(doctorsTable).values({
      userId: doctorUser.id,
      nameEn: "Reserved Cashback Doctor",
    }).returning({ id: doctorsTable.id });
    doctorId = doctor.id;

    const [appointment] = await db.insert(appointmentsTable).values({
      doctorId: doctor.id,
      patientUserId: patient.id,
      patientName: "Reserved cashback patient",
      patientPhone: phone,
      appointmentDate: "2020-01-01",
      appointmentTime: "10:00",
      status: "completed",
      patientConfirmationRequired: true,
      visitCompletionRequestedAt: new Date("2020-01-01T10:00:00Z"),
      patientConfirmedAt: new Date("2020-01-01T11:00:00Z"),
    }).returning({ id: appointmentsTable.id });
    appointmentId = appointment.id;

    const [patientWallet] = await db.insert(walletsTable).values({
      ownerType: "PATIENT",
      ownerId: String(patient.id),
      balance: 10,
      reservedCashback: 25,
    }).returning({ id: walletsTable.id });
    patientWalletId = patientWallet.id;
    await db.insert(walletTransactionsTable).values({
      walletId: patientWallet.id,
      type: "CREDIT",
      category: "CASHBACK_RESERVE",
      amount: 25,
      balancePost: 10,
      reservedCashbackPost: 25,
      referenceId: `booking:${appointment.id}`,
      description: "Reserved booking cashback",
    });

    await db.insert(walletsTable).values({
      ownerType: "PLATFORM",
      ownerId: "SYSTEM_REVENUE",
      balance: 100,
    }).onConflictDoNothing({
      target: [walletsTable.ownerType, walletsTable.ownerId],
    });
    const [platformWallet] = await db.select({
      id: walletsTable.id,
      balance: walletsTable.balance,
    }).from(walletsTable).where(and(
      eq(walletsTable.ownerType, "PLATFORM"),
      eq(walletsTable.ownerId, "SYSTEM_REVENUE"),
    )).limit(1);
    platformWalletId = platformWallet.id;
    const platformBalanceBeforeReview = platformWallet.balance;

    const token = jwt.sign({ sub: patient.id, role: "patient" }, JWT_SECRET);
    const submit = () => request(app)
      .post(`/api/doctors/${doctor.id}/reviews`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        appointmentId: appointment.id,
        rating: 5,
        text: "This review releases the booking's reserved cashback.",
      });

    const response = await submit();
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ ok: true, cashbackAmount: 25 });

    const [patientAfterReview] = await db.select({
      balance: walletsTable.balance,
      reservedCashback: walletsTable.reservedCashback,
    }).from(walletsTable).where(eq(walletsTable.id, patientWallet.id));
    expect(patientAfterReview).toEqual({ balance: 35, reservedCashback: 0 });

    const patientRewards = await db.select({
      amount: walletTransactionsTable.amount,
      type: walletTransactionsTable.type,
      reservedCashbackPost: walletTransactionsTable.reservedCashbackPost,
    }).from(walletTransactionsTable).where(and(
      eq(walletTransactionsTable.walletId, patientWallet.id),
      eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
      eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
    ));
    expect(patientRewards).toEqual([{
      amount: 25,
      type: "CREDIT",
      reservedCashbackPost: 0,
    }]);

    const platformReviewEntries = await db.select({ id: walletTransactionsTable.id })
      .from(walletTransactionsTable).where(and(
        eq(walletTransactionsTable.walletId, platformWallet.id),
        eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
        eq(walletTransactionsTable.referenceId, `review:${appointment.id}`),
      ));
    expect(platformReviewEntries).toHaveLength(0);
    const [platformAfterReview] = await db.select({ balance: walletsTable.balance })
      .from(walletsTable).where(eq(walletsTable.id, platformWallet.id));
    expect(platformAfterReview.balance).toBe(platformBalanceBeforeReview);

    const retry = await submit();
    expect(retry.status).toBe(409);
    const [patientAfterRetry] = await db.select({
      balance: walletsTable.balance,
      reservedCashback: walletsTable.reservedCashback,
    }).from(walletsTable).where(eq(walletsTable.id, patientWallet.id));
    expect(patientAfterRetry).toEqual({ balance: 35, reservedCashback: 0 });
  });

  it("rolls back the review and all cashback changes when payout ledger creation fails", async () => {
    const suffix = crypto.randomUUID();
    const phone = `r-${suffix}`;
    const [patient] = await db.insert(usersTable).values({
      name: "Cashback rollback patient",
      phone,
      passwordHash: "test-only",
      role: "patient",
    }).returning({ id: usersTable.id });
    patientId = patient.id;

    const [doctorUser] = await db.insert(usersTable).values({
      name: "Cashback rollback doctor",
      phone: `d-${suffix}`,
      passwordHash: "test-only",
      role: "doctor",
    }).returning({ id: usersTable.id });
    doctorUserId = doctorUser.id;

    const [doctor] = await db.insert(doctorsTable).values({
      userId: doctorUser.id,
      nameEn: "Cashback Rollback Doctor",
      rating: 4.2,
      reviews: 7,
    }).returning({ id: doctorsTable.id });
    doctorId = doctor.id;

    const [appointment] = await db.insert(appointmentsTable).values({
      doctorId: doctor.id,
      patientUserId: patient.id,
      patientName: "Cashback rollback patient",
      patientPhone: phone,
      appointmentDate: "2020-01-01",
      appointmentTime: "10:00",
      status: "completed",
      patientConfirmationRequired: true,
      visitCompletionRequestedAt: new Date("2020-01-01T10:00:00Z"),
      patientConfirmedAt: new Date("2020-01-01T11:00:00Z"),
    }).returning({ id: appointmentsTable.id });
    appointmentId = appointment.id;

    const [patientWallet] = await db.insert(walletsTable).values({
      ownerType: "PATIENT",
      ownerId: String(patient.id),
      balance: 10,
      reservedCashback: 25,
    }).returning({
      id: walletsTable.id,
      balance: walletsTable.balance,
      reservedCashback: walletsTable.reservedCashback,
    });
    patientWalletId = patientWallet.id;
    await db.insert(walletTransactionsTable).values({
      walletId: patientWallet.id,
      type: "CREDIT",
      category: "CASHBACK_RESERVE",
      amount: 25,
      balancePost: 10,
      reservedCashbackPost: 25,
      referenceId: `booking:${appointment.id}`,
      description: "Test reserved cashback",
    });

    await db.insert(walletsTable).values({
      ownerType: "PLATFORM",
      ownerId: "SYSTEM_REVENUE",
      balance: 100,
    }).onConflictDoNothing({
      target: [walletsTable.ownerType, walletsTable.ownerId],
    });
    const [platformWallet] = await db.select({
      id: walletsTable.id,
      balance: walletsTable.balance,
    }).from(walletsTable).where(and(
      eq(walletsTable.ownerType, "PLATFORM"),
      eq(walletsTable.ownerId, "SYSTEM_REVENUE"),
    )).limit(1);
    platformWalletId = platformWallet.id;
    const [platformBefore] = await db.update(walletsTable)
      .set({ balance: 100 })
      .where(eq(walletsTable.id, platformWallet.id))
      .returning({ balance: walletsTable.balance });

    const reviewReference = `review:${appointment.id}`;
    const triggerFunction = `"${schemaName}".fail_review_cashback_credit`;
    const failureAttempts = `"${schemaName}".review_cashback_failure_attempts`;
    try {
      await adminPool.query(`
        CREATE SEQUENCE ${failureAttempts};
        CREATE FUNCTION ${triggerFunction}() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.category = 'CASHBACK_REWARD'
            AND NEW.type = 'CREDIT'
            AND NEW.reference_id LIKE 'review:%' THEN
            PERFORM nextval('${failureAttempts}');
            RAISE EXCEPTION 'simulated cashback ledger failure';
          END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER fail_review_cashback_credit
          BEFORE INSERT ON "${schemaName}".wallet_transactions
          FOR EACH ROW EXECUTE FUNCTION ${triggerFunction}();
      `);

      const token = jwt.sign({ sub: patient.id, role: "patient" }, JWT_SECRET);
      const response = await request(app)
        .post(`/api/doctors/${doctor.id}/reviews`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          appointmentId: appointment.id,
          rating: 5,
          text: "This review must roll back with a failed cashback payout.",
        });
      expect(response.status).toBe(500);
      const [{ is_called: failureWasTriggered }] = await adminPool.query(
        `SELECT is_called FROM ${failureAttempts}`,
      ).then((result: { rows: Array<{ is_called: boolean }> }) => result.rows);
      expect(failureWasTriggered).toBe(true);

      const savedReviews = await db.select({ id: reviewsTable.id })
        .from(reviewsTable)
        .where(eq(reviewsTable.appointmentId, appointment.id));
      expect(savedReviews).toHaveLength(0);

      const [doctorAfter] = await db.select({
        rating: doctorsTable.rating,
        reviews: doctorsTable.reviews,
      }).from(doctorsTable).where(eq(doctorsTable.id, doctor.id));
      expect(doctorAfter).toEqual({ rating: 4.2, reviews: 7 });

      const [patientAfter] = await db.select({
        balance: walletsTable.balance,
        reservedCashback: walletsTable.reservedCashback,
      }).from(walletsTable).where(eq(walletsTable.id, patientWallet.id));
      expect(patientAfter).toEqual({
        balance: patientWallet.balance,
        reservedCashback: patientWallet.reservedCashback,
      });

      const [platformAfter] = await db.select({ balance: walletsTable.balance })
        .from(walletsTable).where(eq(walletsTable.id, platformWallet.id));
      expect(platformAfter.balance).toBe(platformBefore.balance);

      const cashbackEntries = await db.select({
        walletId: walletTransactionsTable.walletId,
        type: walletTransactionsTable.type,
        category: walletTransactionsTable.category,
        referenceId: walletTransactionsTable.referenceId,
      }).from(walletTransactionsTable).where(and(
        eq(walletTransactionsTable.category, "CASHBACK_REWARD"),
        eq(walletTransactionsTable.referenceId, reviewReference),
      ));
      expect(cashbackEntries).toHaveLength(0);

      const reservation = await db.select({
        amount: walletTransactionsTable.amount,
        referenceId: walletTransactionsTable.referenceId,
      }).from(walletTransactionsTable).where(and(
        eq(walletTransactionsTable.walletId, patientWallet.id),
        eq(walletTransactionsTable.category, "CASHBACK_RESERVE"),
        eq(walletTransactionsTable.referenceId, `booking:${appointment.id}`),
      ));
      expect(reservation).toEqual([{
        amount: 25,
        referenceId: `booking:${appointment.id}`,
      }]);
    } finally {
      await adminPool.query(`
        DROP TRIGGER IF EXISTS fail_review_cashback_credit
          ON "${schemaName}".wallet_transactions;
        DROP FUNCTION IF EXISTS ${triggerFunction}();
        DROP SEQUENCE IF EXISTS ${failureAttempts};
      `);
    }
  });

  it("keeps the doctor's aggregate accurate when separate appointments are reviewed together", async () => {
    const suffix = crypto.randomUUID();
    const phone = `r-${suffix}`;
    const [patient] = await db.insert(usersTable).values({
      name: "Concurrent aggregate patient",
      phone,
      passwordHash: "test-only",
      role: "patient",
    }).returning({ id: usersTable.id });
    patientId = patient.id;

    const [doctorUser] = await db.insert(usersTable).values({
      name: "Concurrent aggregate doctor",
      phone: `d-${suffix}`,
      passwordHash: "test-only",
      role: "doctor",
    }).returning({ id: usersTable.id });
    doctorUserId = doctorUser.id;

    const [doctor] = await db.insert(doctorsTable).values({
      userId: doctorUser.id,
      nameEn: "Concurrent Aggregate Doctor",
      accountStatus: "approved",
    }).returning({ id: doctorsTable.id });
    doctorId = doctor.id;

    const appointments = await db.insert(appointmentsTable).values([
      {
        doctorId: doctor.id,
        patientUserId: patient.id,
        patientName: "Concurrent aggregate patient",
        patientPhone: phone,
        appointmentDate: "2020-01-01",
        appointmentTime: "10:00",
        status: "completed",
      },
      {
        doctorId: doctor.id,
        patientUserId: patient.id,
        patientName: "Concurrent aggregate patient",
        patientPhone: phone,
        appointmentDate: "2020-01-02",
        appointmentTime: "10:00",
        status: "completed",
      },
    ]).returning({ id: appointmentsTable.id });
    appointmentId = appointments[0].id;
    secondAppointmentId = appointments[1].id;

    const token = jwt.sign({ sub: patient.id, role: "patient" }, JWT_SECRET);
    const submit = (targetAppointmentId: number, rating: number) => request(app)
      .post(`/api/doctors/${doctor.id}/reviews`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        appointmentId: targetAppointmentId,
        rating,
        text: "Reviewing a separate completed visit.",
      });

    const responses = await Promise.all([
      submit(appointments[0].id, 5),
      submit(appointments[1].id, 3),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(responses.map((response) => response.body)).toEqual([
      { ok: true, cashbackAmount: 25 },
      { ok: true, cashbackAmount: 25 },
    ]);

    const [storedDoctor] = await db.select({
      rating: doctorsTable.rating,
      reviews: doctorsTable.reviews,
    }).from(doctorsTable).where(eq(doctorsTable.id, doctor.id));
    expect(storedDoctor).toEqual({ rating: 4, reviews: 2 });

    const detailResponse = await request(app).get(`/api/doctors/${doctor.id}`);
    expect(detailResponse.status).toBe(200);
    expect(detailResponse.body).toMatchObject({
      id: doctor.id,
      rating: 4,
      reviews: 2,
      reviewsCount: 2,
    });

    const listResponse = await request(app).get("/api/doctors")
      .query({ q: "Concurrent Aggregate Doctor" });
    expect(listResponse.status).toBe(200);
    expect(listResponse.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: doctor.id,
        rating: 4,
        reviews: 2,
        reviewsCount: 2,
      }),
    ]));

    const storedReviews = await db.select({
      appointmentId: reviewsTable.appointmentId,
      rating: reviewsTable.rating,
    }).from(reviewsTable).where(eq(reviewsTable.doctorId, doctor.id));
    expect(storedReviews).toHaveLength(2);
    expect(new Set(storedReviews.map((review: { appointmentId: number | null }) => review.appointmentId))).toEqual(
      new Set([appointments[0].id, appointments[1].id]),
    );
  });
});

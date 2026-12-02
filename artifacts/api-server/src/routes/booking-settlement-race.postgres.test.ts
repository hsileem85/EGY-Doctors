import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@workspace/db/schema";
import {
  appointmentsTable,
  doctorsTable,
  paymentsTable,
  usersTable,
  walletsTable,
  walletTransactionsTable,
} from "@workspace/db/schema";

const databaseUrlConfigured = Boolean(process.env.DATABASE_URL);
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-in-prod";
const HMAC_SECRET = "postgres-settlement-race-test-secret";
const schemaName = `booking_settlement_race_${crypto.randomUUID().replaceAll("-", "")}`;
const testDbState = vi.hoisted(() => ({ db: null as any, pool: null as any }));

process.env.PAYMOB_HMAC_SECRET = HMAC_SECRET;

vi.mock("@workspace/db", async () => ({
  ...(await import("@workspace/db/schema")),
  db: testDbState.db,
  pool: testDbState.pool,
}));

let db: any;
let pool: any;
let adminPool: any;
let app: express.Express;

describe.skipIf(!databaseUrlConfigured)("card callback and patient confirmation settlement race PostgreSQL integration", () => {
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
      max: 6,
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
      CREATE TABLE "${schemaName}".payments (
        id serial PRIMARY KEY,
        appointment_id integer,
        doctor_id integer,
        medical_center_id integer,
        escrow_owner_type text,
        escrow_owner_id text,
        paymob_order_id text,
        paymob_transaction_id text,
        plan_type text NOT NULL,
        amount double precision NOT NULL,
        cashback_amount double precision NOT NULL DEFAULT 0,
        currency text NOT NULL DEFAULT 'EGP',
        voucher_code text,
        status text NOT NULL DEFAULT 'PENDING',
        created_at timestamptz NOT NULL DEFAULT now(),
        paid_at timestamptz,
        escrowed_at timestamptz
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
      CREATE TABLE "${schemaName}".site_settings (
        key text PRIMARY KEY,
        value text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE "${schemaName}".system_settings (
        id integer PRIMARY KEY DEFAULT 1,
        deduction_type text NOT NULL DEFAULT 'FIXED',
        deduction_value numeric(14, 2) NOT NULL DEFAULT 50,
        platform_share_percentage numeric(5, 2) NOT NULL DEFAULT 50,
        cashback_share_percentage numeric(5, 2) NOT NULL DEFAULT 50,
        min_doctor_wallet_balance numeric(14, 2) NOT NULL DEFAULT 50,
        subscription_model_enabled boolean NOT NULL DEFAULT false,
        review_prompt_delay_hours integer NOT NULL DEFAULT 6,
        review_cashback_amount numeric(14, 2) NOT NULL DEFAULT 25,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const [{ default: appointmentsRouter }, { default: billingRouter }] = await Promise.all([
      import("./appointments.js"),
      import("./billing.js"),
    ]);
    app = express().use(express.json()).use("/api", appointmentsRouter).use("/api", billingRouter);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (adminPool) {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await adminPool.end();
    }
  });

  it("settles one card booking when its callback races patient confirmation, including retries", async () => {
    const suffix = crypto.randomUUID();
    const phone = `settle-${suffix}`;
    const [patient] = await db.insert(usersTable).values({
      name: "Settlement race patient",
      phone,
      passwordHash: "test-only",
      role: "patient",
    }).returning({ id: usersTable.id });
    const [doctorUser] = await db.insert(usersTable).values({
      name: "Settlement race doctor",
      phone: `doctor-${suffix}`,
      passwordHash: "test-only",
      role: "doctor",
    }).returning({ id: usersTable.id });
    const [doctor] = await db.insert(doctorsTable).values({
      userId: doctorUser.id,
      nameEn: "Settlement Race Doctor",
    }).returning({ id: doctorsTable.id });
    const [appointment] = await db.insert(appointmentsTable).values({
      doctorId: doctor.id,
      patientUserId: patient.id,
      patientName: "Settlement race patient",
      patientPhone: phone,
      appointmentDate: "2020-01-01",
      appointmentTime: "10:00",
      status: "pending_patient_confirmation",
      feeCharged: 500,
      patientConfirmationRequired: true,
      visitCompletionRequestedAt: new Date("2020-01-01T10:00:00Z"),
    }).returning({ id: appointmentsTable.id });
    const orderId = `settlement-${suffix}`;
    const [payment] = await db.insert(paymentsTable).values({
      appointmentId: appointment.id,
      escrowOwnerType: "DOCTOR",
      escrowOwnerId: String(doctorUser.id),
      paymobOrderId: orderId,
      planType: "BOOKING",
      amount: 500,
      status: "PENDING",
    }).returning({ id: paymentsTable.id });

    const patientToken = jwt.sign({ sub: patient.id, role: "patient" }, JWT_SECRET);
    const webhookBody = {
      type: "TRANSACTION",
      obj: {
        amount_cents: 50000,
        created_at: "2026-10-22T10:00:00.000Z",
        currency: "EGP",
        error_occured: false,
        has_parent_transaction: false,
        id: 987654,
        integration_id: 7777,
        is_3d_secure: true,
        is_auth: false,
        is_capture: false,
        is_refunded: false,
        is_standalone_payment: true,
        is_voided: false,
        owner: 1,
        pending: false,
        success: true,
        order: { id: orderId },
        source_data: { pan: "1234", sub_type: "MASTERCARD", type: "card" },
      },
    };
    const obj = webhookBody.obj;
    const hmac = crypto.createHmac("sha512", HMAC_SECRET).update([
      obj.amount_cents,
      obj.created_at,
      obj.currency,
      obj.error_occured,
      obj.has_parent_transaction,
      obj.id,
      obj.integration_id,
      obj.is_3d_secure,
      obj.is_auth,
      obj.is_capture,
      obj.is_refunded,
      obj.is_standalone_payment,
      obj.is_voided,
      obj.order.id,
      obj.owner,
      obj.pending,
      obj.source_data.pan,
      obj.source_data.sub_type,
      obj.source_data.type,
      obj.success,
    ].join("")).digest("hex");

    const sendWebhook = () => request(app)
      .post(`/api/billing/paymob/webhook?hmac=${hmac}`)
      .send(webhookBody);
    const confirmVisit = () => request(app)
      .post(`/api/appointments/${appointment.id}/confirm-visit`)
      .set("Authorization", `Bearer ${patientToken}`);

    const [callbackResponse, confirmationResponse] = await Promise.all([
      sendWebhook(),
      confirmVisit(),
    ]);
    expect(callbackResponse.status).toBe(200);
    expect([200, 409]).toContain(confirmationResponse.status);

    // Retry both successful operations after the race settles. The first
    // patient confirmation may have correctly asked the patient to wait for
    // the callback, so retry it until the payment has been reconciled.
    const [callbackRetry, confirmationRetry] = await Promise.all([
      sendWebhook(),
      confirmVisit(),
    ]);
    expect(callbackRetry.status).toBe(200);
    expect(confirmationRetry.status).toBe(200);
    expect((await confirmVisit()).status).toBe(200);

    const [savedAppointment] = await db.select({
      status: appointmentsTable.status,
      patientConfirmedAt: appointmentsTable.patientConfirmedAt,
    }).from(appointmentsTable).where(eq(appointmentsTable.id, appointment.id));
    expect(savedAppointment.status).toBe("completed");
    expect(savedAppointment.patientConfirmedAt).toBeInstanceOf(Date);

    const [savedPayment] = await db.select({
      status: paymentsTable.status,
      escrowedAt: paymentsTable.escrowedAt,
    }).from(paymentsTable).where(eq(paymentsTable.id, payment.id));
    expect(savedPayment.status).toBe("SETTLED");
    expect(savedPayment.escrowedAt).toBeInstanceOf(Date);

    const [providerWallet] = await db.select().from(walletsTable).where(and(
      eq(walletsTable.ownerType, "DOCTOR"),
      eq(walletsTable.ownerId, String(doctorUser.id)),
    ));
    const [platformWallet] = await db.select().from(walletsTable).where(and(
      eq(walletsTable.ownerType, "PLATFORM"),
      eq(walletsTable.ownerId, "SYSTEM_REVENUE"),
    ));
    const [patientWallet] = await db.select().from(walletsTable).where(and(
      eq(walletsTable.ownerType, "PATIENT"),
      eq(walletsTable.ownerId, String(patient.id)),
    ));
    expect(providerWallet).toMatchObject({ balance: 450, pendingFunds: 0 });
    expect(platformWallet.balance).toBe(50);
    expect(patientWallet).toMatchObject({ balance: 0, reservedCashback: 25 });

    const entries = await db.select().from(walletTransactionsTable);
    const bookingEntries = entries.filter((entry: typeof walletTransactionsTable.$inferSelect) =>
      entry.referenceId === String(appointment.id));
    const providerEntries = bookingEntries.filter((entry: typeof walletTransactionsTable.$inferSelect) =>
      entry.walletId === providerWallet.id);
    expect(providerEntries).toHaveLength(3);
    expect(providerEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "CREDIT", category: "BOOKING_PAYMENT", amount: 500, pendingFundsPost: 500,
      }),
      expect.objectContaining({
        type: "CREDIT", category: "BOOKING_PAYMENT", amount: 500, pendingFundsPost: null,
      }),
      expect.objectContaining({
        type: "DEBIT", category: "FEE_DEDUCTION", amount: 50,
      }),
    ]));
    expect(entries.filter((entry: typeof walletTransactionsTable.$inferSelect) =>
      entry.walletId === platformWallet.id
      && entry.category === "PLATFORM_COMMISSION"
      && entry.referenceId === `visit-confirmation:${appointment.id}`)).toHaveLength(1);
    expect(entries.filter((entry: typeof walletTransactionsTable.$inferSelect) =>
      entry.walletId === patientWallet.id
      && entry.category === "CASHBACK_RESERVE"
      && entry.referenceId === `booking:${appointment.id}`)).toHaveLength(1);
    expect(entries.filter((entry: typeof walletTransactionsTable.$inferSelect) =>
      entry.walletId === providerWallet.id
      && entry.category === "BOOKING_PAYMENT"
      && entry.referenceId === String(appointment.id)
      && entry.pendingFundsPost === null)).toHaveLength(1);
  });
});

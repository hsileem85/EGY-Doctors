import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usersTable, reviewsTable, appointmentsTable, doctorsTable } from "@workspace/db/schema";

const state = vi.hoisted(() => ({
  patient: { id: 41, name: "Account Name", role: "patient", isActive: true } as {
    id: number;
    name: string;
    role: string;
    isActive: boolean;
  } | null,
  appointment: {} as {
    id: number;
    patientUserId: number;
    doctorId: number;
    status: string;
    appointmentDate: string;
    appointmentTime: string;
    doctorName?: string;
  },
  reviewableAppointments: [] as Array<{
    appointmentId: number;
    doctorId: number;
    patientUserId: number | null;
    status: string;
    appointmentDate: string;
    appointmentTime: string;
    doctorName?: string;
  }>,
  existingReviewLinks: [] as Array<{ appointmentId: number | null }>,
  insertedReview: null as Record<string, unknown> | null,
  select: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: state.select,
      transaction: state.transaction,
    },
  };
});

vi.mock("../lib/wallet.service.js", () => ({
  releaseReservedCashbackInTx: vi.fn().mockResolvedValue({ amount: 0 }),
}));

const { default: doctorsRouter } = await import("./doctors");
const app = express();
app.use(express.json());
app.use("/api", doctorsRouter);

const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-in-prod";
const patientToken = jwt.sign({ sub: 41, role: "patient" }, JWT_SECRET);

beforeEach(() => {
  state.patient = { id: 41, name: "Account Name", role: "patient", isActive: true };
  state.appointment = {
    id: 812,
    patientUserId: 41,
    doctorId: 73,
    status: "pending",
    appointmentDate: "2020-01-01",
    appointmentTime: "10:00",
  };
  state.reviewableAppointments = [];
  state.existingReviewLinks = [];
  state.insertedReview = null;
  state.select.mockReset();
  state.select.mockImplementation(() => {
    let source: unknown;
    const rowsForSource = () => source === appointmentsTable
      ? state.reviewableAppointments
      : source === reviewsTable
        ? state.existingReviewLinks
        : [];
    const query: any = {
      from(table: unknown) {
        source = table;
        return query;
      },
      leftJoin() {
        return query;
      },
      where() {
        return query;
      },
      limit() {
        return Promise.resolve(source === usersTable && state.patient ? [state.patient] : []);
      },
      orderBy() {
        return Promise.resolve(rowsForSource());
      },
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
        return Promise.resolve(rowsForSource()).then(resolve, reject);
      },
    };
    return query;
  });

  state.transaction.mockReset();
  state.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => {
    const tx = {
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          returning: async () => {
            state.insertedReview = values;
            return [{ id: 9, ...values }];
          },
        }),
      }),
      select: () => ({
        from: (table: unknown) => {
          let source = table;
          const query: any = {
            from(nextTable: unknown) {
              source = nextTable;
              return query;
            },
            where() {
              const rows = source === appointmentsTable
                ? [state.appointment]
                : source === reviewsTable
                  ? [{ avgRating: "5", total: 1 }]
                  : source === doctorsTable
                    ? [{ id: 73 }]
                  : [];
              const result: any = Promise.resolve(rows);
              result.limit = () => Promise.resolve(rows.slice(0, 1));
              result.for = () => result;
              return result;
            },
          };
          return query;
        },
      }),
      update: () => ({
        set: () => ({
          where: async () => [],
        }),
      }),
    };
    return callback(tx);
  });
});

describe("POST /api/doctors/:id/reviews patient identity", () => {
  it("requires a signed-in patient", async () => {
    const response = await request(app)
      .post("/api/doctors/73/reviews")
      .send({ rating: 5, patientName: "Someone Else" });

    expect(response.status).toBe(401);
    expect(state.select).not.toHaveBeenCalled();
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it("uses the authenticated account name and accepts a booking that is not marked completed", async () => {
    const response = await request(app)
      .post("/api/doctors/73/reviews")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ patientName: "Someone Else", appointmentId: 812, rating: 5, text: "Clear and reassuring care." });

    expect(response.status).toBe(201);
    expect(state.insertedReview).toMatchObject({
      doctorId: 73,
      patientUserId: 41,
      patientName: "Account Name",
      rating: 5,
      text: "Clear and reassuring care.",
    });
    expect(state.insertedReview).toHaveProperty("appointmentId", 812);
  });

  it("requires an appointment id", async () => {
    const response = await request(app)
      .post("/api/doctors/73/reviews")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ rating: 5 });

    expect(response.status).toBe(422);
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["belongs to another patient", { patientUserId: 42 }],
    ["belongs to another doctor", { doctorId: 74 }],
    ["is cancelled", { status: "cancelled" }],
  ])("rejects an appointment that %s", async (_reason, changes) => {
    state.appointment = { ...state.appointment, ...changes };

    const response = await request(app)
      .post("/api/doctors/73/reviews")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ appointmentId: 812, rating: 5 });

    expect(response.status).toBe(409);
    expect(state.insertedReview).toBeNull();
  });

  it("rejects an account that no longer has the patient role", async () => {
    state.patient = { id: 41, name: "Account Name", role: "doctor", isActive: true };

    const response = await request(app)
      .post("/api/doctors/73/reviews")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ appointmentId: 812, rating: 5 });

    expect(response.status).toBe(403);
    expect(state.transaction).not.toHaveBeenCalled();
  });
});

describe("GET /api/doctors/:id/review-appointments", () => {
  it("requires an authenticated patient", async () => {
    const response = await request(app).get("/api/doctors/73/review-appointments");

    expect(response.status).toBe(401);
    expect(state.select).not.toHaveBeenCalled();
  });

  it("returns the patient's due, unreviewed appointments regardless of completion status", async () => {
    state.reviewableAppointments = [
      { appointmentId: 812, doctorId: 73, patientUserId: 41, status: "confirmed", appointmentDate: "2020-01-01", appointmentTime: "10:00" },
      { appointmentId: 813, doctorId: 73, patientUserId: 42, status: "pending", appointmentDate: "2020-01-01", appointmentTime: "11:00" },
      { appointmentId: 814, doctorId: 74, patientUserId: 41, status: "pending", appointmentDate: "2020-01-01", appointmentTime: "12:00" },
      { appointmentId: 815, doctorId: 73, patientUserId: 41, status: "pending", appointmentDate: "2020-01-01", appointmentTime: "13:00" },
      { appointmentId: 816, doctorId: 73, patientUserId: 41, status: "cancelled", appointmentDate: "2020-01-01", appointmentTime: "14:00" },
      { appointmentId: 817, doctorId: 73, patientUserId: 41, status: "pending", appointmentDate: "2099-01-01", appointmentTime: "15:00" },
      { appointmentId: 818, doctorId: 73, patientUserId: 41, status: "completed", appointmentDate: "2020-01-01", appointmentTime: "16:00" },
    ];
    state.existingReviewLinks = [{ appointmentId: 818 }];

    const response = await request(app)
      .get("/api/doctors/73/review-appointments")
      .set("Authorization", `Bearer ${patientToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      { appointmentId: 812, appointmentDate: "2020-01-01", appointmentTime: "10:00" },
      { appointmentId: 815, appointmentDate: "2020-01-01", appointmentTime: "13:00" },
    ]);
  });
});

describe("GET /api/patient/review-eligibility", () => {
  it("offers EGP 25 one hour after the scheduled time even when the booking is pending", async () => {
    state.reviewableAppointments = [{
      appointmentId: 812,
      doctorId: 73,
      patientUserId: 41,
      status: "pending",
      appointmentDate: "2020-01-01",
      appointmentTime: "10:00",
      doctorName: "Dr. Example",
    }];

    const response = await request(app)
      .get("/api/patient/review-eligibility?appointmentId=812")
      .set("Authorization", `Bearer ${patientToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      appointmentId: 812,
      doctorId: 73,
      doctorName: "Dr. Example",
      cashbackAmount: 25,
    });
  });
});

import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@workspace/db/schema";
import { doctorsTable, reviewsTable } from "@workspace/db/schema";
import { reconcileDoctorRatings } from "./reconcile-doctor-ratings";

const databaseUrlConfigured = Boolean(process.env.DATABASE_URL);
const schemaName = `doctor_rating_reconcile_${crypto.randomUUID().replaceAll("-", "")}`;

let db: any;
let pool: any;
let adminPool: any;

describe.skipIf(!databaseUrlConfigured)("doctor rating reconciliation PostgreSQL integration", () => {
  beforeAll(async () => {
    const actualDatabase = await import("@workspace/db");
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
      max: 2,
    });
    db = drizzle(pool, { schema });

    await adminPool.query(`
      CREATE TABLE "${schemaName}".doctors (
        id serial PRIMARY KEY,
        rating double precision,
        reviews integer
      );
      CREATE TABLE "${schemaName}".reviews (
        id serial PRIMARY KEY,
        doctor_id integer NOT NULL,
        rating integer NOT NULL
      );
    `);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (adminPool) {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await adminPool.end();
    }
  });

  it("repairs stale totals, preserves correct rows, and is a no-op on its second run", async () => {
    const staleDoctor = (await pool.query(
      "INSERT INTO doctors (rating, reviews) VALUES (4.8, 4) RETURNING id",
    )).rows[0];
    const correctDoctor = (await pool.query(
      "INSERT INTO doctors (rating, reviews) VALUES (4.5, 2) RETURNING id",
    )).rows[0];
    const emptyDoctor = (await pool.query(
      "INSERT INTO doctors (rating, reviews) VALUES (3.5, 1) RETURNING id",
    )).rows[0];

    await pool.query(
      `INSERT INTO reviews (doctor_id, rating)
       VALUES ($1, 5), ($1, 3), ($2, 5), ($2, 4)`,
      [staleDoctor.id, correctDoctor.id],
    );

    const firstReport: unknown[] = [];
    const firstRun = await reconcileDoctorRatings(db, (mismatches) => {
      firstReport.push(mismatches);
    });

    expect(firstRun.mismatches).toEqual([
      {
        doctorId: staleDoctor.id,
        storedRating: 4.8,
        storedReviews: 4,
        expectedRating: 4,
        expectedReviews: 2,
      },
      {
        doctorId: emptyDoctor.id,
        storedRating: 3.5,
        storedReviews: 1,
        expectedRating: 0,
        expectedReviews: 0,
      },
    ]);
    expect(firstReport).toEqual([firstRun.mismatches]);
    expect(new Set(firstRun.updatedDoctorIds)).toEqual(
      new Set([staleDoctor.id, emptyDoctor.id]),
    );

    const storedAfterFirstRun = await db
      .select({
        id: doctorsTable.id,
        rating: doctorsTable.rating,
        reviews: doctorsTable.reviews,
      })
      .from(doctorsTable)
      .orderBy(doctorsTable.id);
    expect(storedAfterFirstRun).toEqual([
      { id: staleDoctor.id, rating: 4, reviews: 2 },
      { id: correctDoctor.id, rating: 4.5, reviews: 2 },
      { id: emptyDoctor.id, rating: 0, reviews: 0 },
    ]);

    const secondReport: unknown[] = [];
    const secondRun = await reconcileDoctorRatings(db, (mismatches) => {
      secondReport.push(mismatches);
    });

    expect(secondRun).toEqual({ mismatches: [], updatedDoctorIds: [] });
    expect(secondReport).toEqual([[]]);
    expect(await db.select({
      id: doctorsTable.id,
      rating: doctorsTable.rating,
      reviews: doctorsTable.reviews,
    }).from(doctorsTable).orderBy(doctorsTable.id))
      .toEqual(storedAfterFirstRun);
  });
});

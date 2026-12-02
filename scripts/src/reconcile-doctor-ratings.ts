import { sql } from "drizzle-orm";
import type { db as applicationDb } from "@workspace/db";
import { doctorsTable, reviewsTable } from "@workspace/db/schema";

type Database = typeof applicationDb;

export type DoctorRatingMismatch = {
  doctorId: number;
  storedRating: number | null;
  storedReviews: number | null;
  expectedRating: number;
  expectedReviews: number;
};

export type DoctorRatingReconciliationResult = {
  mismatches: DoctorRatingMismatch[];
  updatedDoctorIds: number[];
};

/**
 * Rebuilds stored doctor rating totals from their reviews.
 * The report callback runs inside the transaction before any rows are updated.
 */
export async function reconcileDoctorRatings(
  database: Database,
  reportMismatches: (mismatches: DoctorRatingMismatch[]) => void,
): Promise<DoctorRatingReconciliationResult> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);

    const totals = await tx
      .select({
        doctorId: doctorsTable.id,
        storedRating: doctorsTable.rating,
        storedReviews: doctorsTable.reviews,
        expectedRating: sql<number>`
          COALESCE(ROUND(AVG(${reviewsTable.rating})::numeric, 1), 0)::double precision
        `,
        expectedReviews: sql<number>`COUNT(${reviewsTable.id})::integer`,
      })
      .from(doctorsTable)
      .leftJoin(reviewsTable, sql`${reviewsTable.doctorId} = ${doctorsTable.id}`)
      .groupBy(doctorsTable.id)
      .orderBy(doctorsTable.id);

    const mismatches = totals
      .filter((row) =>
        row.storedRating !== row.expectedRating ||
        row.storedReviews !== row.expectedReviews
      )
      .map((row) => ({
        doctorId: row.doctorId,
        storedRating: row.storedRating,
        storedReviews: row.storedReviews,
        expectedRating: row.expectedRating,
        expectedReviews: row.expectedReviews,
      }));

    reportMismatches(mismatches);

    if (mismatches.length === 0) {
      return { mismatches, updatedDoctorIds: [] };
    }

    const correctionRows = sql.join(
      mismatches.map((mismatch) => sql`(
        ${mismatch.doctorId}::integer,
        ${mismatch.expectedRating}::double precision,
        ${mismatch.expectedReviews}::integer
      )`),
      sql`, `,
    );
    const updateResult = await tx.execute(sql`
      WITH corrections (doctor_id, rating, reviews) AS (
        VALUES ${correctionRows}
      )
      UPDATE ${doctorsTable} AS doctor
      SET rating = corrections.rating,
          reviews = corrections.reviews
      FROM corrections
      WHERE doctor.id = corrections.doctor_id
        AND (
          doctor.rating IS DISTINCT FROM corrections.rating
          OR doctor.reviews IS DISTINCT FROM corrections.reviews
        )
      RETURNING doctor.id AS "doctorId"
    `);

    return {
      mismatches,
      updatedDoctorIds: updateResult.rows.map((row) => Number(row.doctorId)),
    };
  });
}

import { db, pool } from "@workspace/db";
import { reconcileDoctorRatings } from "./reconcile-doctor-ratings";

try {
  const result = await reconcileDoctorRatings(db, (mismatches) => {
    if (mismatches.length === 0) {
      console.log("No doctor rating totals need reconciliation.");
      return;
    }

    console.log("Doctor rating mismatches found (stored → expected):");
    console.table(mismatches.map((mismatch) => ({
      doctorId: mismatch.doctorId,
      rating: `${mismatch.storedRating ?? "null"} → ${mismatch.expectedRating}`,
      reviews: `${mismatch.storedReviews ?? "null"} → ${mismatch.expectedReviews}`,
    })));
    console.log("Applying the listed corrections...");
  });

  console.log(`Updated ${result.updatedDoctorIds.length} doctor rating total(s).`);
} catch (error) {
  console.error("Doctor rating reconciliation failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}

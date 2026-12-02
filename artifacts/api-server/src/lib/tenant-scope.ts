import { and, eq } from "drizzle-orm";
import { db, appointmentsTable, doctorsTable } from "@workspace/db";

/** Resolve only doctors currently affiliated with the requested center. */
export async function centerDoctorIds(centerId: number, database = db): Promise<number[]> {
  const rows = await database.select({ id: doctorsTable.id }).from(doctorsTable)
    .where(eq(doctorsTable.affiliatedCenterId, centerId));
  return rows.map((row) => row.id);
}

/**
 * Patient identities are globally shared, but a center can access one only
 * when an appointment joins that identity to one of its affiliated doctors.
 */
export async function canCenterAccessPatient(centerId: number, patientUserId: number, database = db): Promise<boolean> {
  const [row] = await database.select({ id: appointmentsTable.id })
    .from(appointmentsTable)
    .innerJoin(doctorsTable, eq(appointmentsTable.doctorId, doctorsTable.id))
    .where(and(
      eq(appointmentsTable.patientUserId, patientUserId),
      eq(doctorsTable.affiliatedCenterId, centerId),
    )).limit(1);
  return !!row;
}
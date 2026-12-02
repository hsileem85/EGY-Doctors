import { and, eq, inArray } from "drizzle-orm";
import { db, doctorsTable, clinicsTable } from "@workspace/db";
import { BulkUpdateDoctorSchedulesBody, type HospitalDoctorSchedule } from "@workspace/api-zod";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const validDate = (value: string | null) => value !== null
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number(value.slice(0, 4)) >= 1
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function parseHospitalScheduleBatch(input: unknown): HospitalDoctorSchedule[] {
  const parsed = BulkUpdateDoctorSchedulesBody.safeParse(input);
  if (!parsed.success) throw new Error("Invalid schedule batch. Check times, dates and sessions per hour.");
  const ids = new Set<number>();
  return parsed.data.doctors.map(doctor => {
    if (!Number.isSafeInteger(doctor.id) || (doctor.sessionsPerHour !== null && !Number.isInteger(doctor.sessionsPerHour))) {
      throw new Error("Doctor IDs and sessions per hour must be whole numbers.");
    }
    if (ids.has(doctor.id)) throw new Error(`Doctor ${doctor.id} appears more than once.`);
    ids.add(doctor.id);
    const schedule: Record<string, { from: string; to: string }> = {};
    for (const [key, window] of Object.entries(doctor.schedule || {})) {
      const day = DAYS.find(d => d.toLowerCase() === key.trim().slice(0, 3).toLowerCase());
      if (!day || schedule[day]) throw new Error(`Doctor ${doctor.id}: invalid or duplicate schedule day.`);
      if (window.from >= window.to) throw new Error(`Doctor ${doctor.id}: end time must be after start time.`);
      schedule[day] = window;
    }
    if (doctor.availabilityPeriod === "custom" && (
      !validDate(doctor.availabilityFrom) || !validDate(doctor.availabilityTo)
      || doctor.availabilityFrom! > doctor.availabilityTo!
    )) throw new Error(`Doctor ${doctor.id}: choose a valid custom date range.`);
    return {
      ...doctor,
      schedule: Object.keys(schedule).length ? schedule : null,
      availabilityFrom: doctor.availabilityPeriod === "custom" ? doctor.availabilityFrom : null,
      availabilityTo: doctor.availabilityPeriod === "custom" ? doctor.availabilityTo : null,
    };
  });
}

export class HospitalScheduleScopeError extends Error {}

/** Validate ownership and mirror availability to both booking sources in one transaction. */
export async function saveHospitalSchedules(centerId: number, doctors: HospitalDoctorSchedule[]) {
  return db.transaction(async tx => {
    const ids = doctors.map(d => d.id);
    const owned = await tx.select({ id: doctorsTable.id }).from(doctorsTable)
      .where(and(eq(doctorsTable.affiliatedCenterId, centerId), inArray(doctorsTable.id, ids)))
      .orderBy(doctorsTable.id).for("update");
    if (owned.length !== ids.length) {
      throw new HospitalScheduleScopeError("One or more doctors are no longer affiliated with your center. No changes saved.");
    }
    for (const { id, schedule, ...availability } of doctors) {
      const values = {
        ...availability,
        schedule: schedule ? JSON.stringify(schedule) : null,
        updatedAt: new Date(),
      };
      await tx.update(doctorsTable).set(values)
        .where(and(eq(doctorsTable.id, id), eq(doctorsTable.affiliatedCenterId, centerId)));
      await tx.update(clinicsTable).set(values).where(eq(clinicsTable.doctorId, id));
    }
    return { updatedIds: ids };
  });
}
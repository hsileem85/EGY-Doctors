import { pgTable, serial, integer, varchar, date, timestamp, text, boolean, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const appointmentStatusEnum = [
  "pending",
  "confirmed",
  "cancelled",
  "completed",
  "pending_confirmation",
  "pending_patient_confirmation",
  "disputed",
] as const;
export const visitDisputeReasonEnum = ["did_not_attend", "did_not_pay"] as const;
export const visitDisputeResolutionEnum = ["patient_report_accepted", "visit_and_payment_confirmed"] as const;

export const appointmentsTable = pgTable("appointments", {
  id: serial("id").primaryKey(),
  doctorId: integer("doctor_id").notNull(),
  clinicId: integer("clinic_id"),
  patientUserId: integer("patient_user_id"),
  patientName: varchar("patient_name", { length: 255 }).notNull(),
  patientPhone: varchar("patient_phone", { length: 50 }).notNull(),
  appointmentDate: date("appointment_date", { mode: "string" }).notNull(),
  appointmentTime: varchar("appointment_time", { length: 20 }).notNull(),
  status: text("status", { enum: appointmentStatusEnum }).notNull().default("pending"),
  notes: text("notes"),
  isFollowUp: boolean("is_follow_up").notNull().default(false),
  feeCharged: integer("fee_charged"),
  // Explicitly enabled by the current booking flow; legacy rows stay disabled
  // after schema rollout so an outage does not trigger a historical backlog.
  reviewReminderEnabled: boolean("review_reminder_enabled").notNull().default(false),
  patientConfirmationRequired: boolean("patient_confirmation_required").notNull().default(false),
  visitCompletionRequestedAt: timestamp("visit_completion_requested_at", { withTimezone: true }),
  patientConfirmedAt: timestamp("patient_confirmed_at", { withTimezone: true }),
  visitDisputeReason: text("visit_dispute_reason", { enum: visitDisputeReasonEnum }),
  visitDisputeExplanation: text("visit_dispute_explanation"),
  visitDisputedAt: timestamp("visit_disputed_at", { withTimezone: true }),
  visitDisputeResolvedAt: timestamp("visit_dispute_resolved_at", { withTimezone: true }),
  visitDisputeResolvedBy: integer("visit_dispute_resolved_by"),
  visitDisputeResolution: text("visit_dispute_resolution", { enum: visitDisputeResolutionEnum }),
  visitDisputeResolutionNotes: text("visit_dispute_resolution_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  index("appointments_patient_status_idx").on(table.patientUserId, table.status),
  index("appointments_completed_at_idx").on(table.completedAt),
  index("appointments_review_reminder_idx").on(table.reviewReminderEnabled, table.appointmentDate),
]);

export const reminderKindEnum = ["24h", "1h", "review"] as const;
export const reminderDeliveryStatusEnum = ["pending", "processing", "sent", "suppressed"] as const;
export const appointmentReminderDeliveriesTable = pgTable("appointment_reminder_deliveries", {
  id: serial("id").primaryKey(),
  appointmentId: integer("appointment_id").notNull().references(() => appointmentsTable.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: reminderKindEnum }).notNull(),
  // Existing rows default to sent during rollout, preserving the old
  // one-delivery behavior and avoiding a replay of historical reminders.
  status: text("status", { enum: reminderDeliveryStatusEnum }).notNull().default("sent"),
  attemptCount: integer("attempt_count").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  lastError: text("last_error"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("appointment_reminder_appointment_kind_unique").on(table.appointmentId, table.kind),
  index("appointment_reminder_retry_idx").on(table.kind, table.status, table.nextAttemptAt),
]);

export const insertAppointmentSchema = createInsertSchema(appointmentsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAppointment = typeof insertAppointmentSchema.type;
export type Appointment = typeof appointmentsTable.$inferSelect;

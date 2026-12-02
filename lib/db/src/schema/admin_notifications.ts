import { pgTable, serial, text, boolean, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const adminNotificationsTable = pgTable("admin_notifications", {
  id: serial("id").primaryKey(),
  type: text("type", { enum: ["new_patient", "new_doctor", "new_medical_center", "review_reminder_push_failure", "review_reminder_push_recovered"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  alertKey: text("alert_key"),
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("admin_notifications_alert_key_unique").on(table.alertKey),
]);

export type AdminNotification = typeof adminNotificationsTable.$inferSelect;

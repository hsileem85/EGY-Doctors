import { pgTable, serial, integer, text, boolean, timestamp, doublePrecision, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";
import { subscriptionStatusEnum } from "./doctors";

export const centerSubTypeEnum = ["POLY_CLINIC", "HOSPITAL", "LAB", "SCAN_CENTER", "VETERINARY_CLINIC"] as const;

export const medicalCentersTable = pgTable("medical_centers", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().unique(),
  name: text("name").notNull().default("Medical Center"),
  nameAr: text("name_ar"),
  type: text("type").notNull().default("clinic"),
  subType: text("sub_type", { enum: centerSubTypeEnum }),
  phone: text("phone"),
  address: text("address"),
  cityId: integer("city_id"),
  commercialRegistrationNumber: text("commercial_registration_number"),
  image: text("image"),
  bio: text("bio"),
  bioAr: text("bio_ar"),
  isActive: boolean("is_active").notNull().default(true),
  website: text("website"),
  facebook: text("facebook"),
  instagram: text("instagram"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  services: integer("services").array(),
  isApproved: boolean("is_approved").notNull().default(false),
  hasVezeetaProfile: boolean("has_vezeeta_profile").notNull().default(false),
  subscriptionStatus: text("subscription_status", { enum: subscriptionStatusEnum }).notNull().default("INACTIVE"),
  subscriptionPlan: text("subscription_plan").notNull().default("SEMI_ANNUAL"),
  subscriptionEndDate: timestamp("subscription_end_date", { withTimezone: true }),
  isTrialUsed: boolean("is_trial_used").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  /** Stable tenant identifier used by host resolution and public links. */
  slug: text("slug"),
  customDomain: text("custom_domain"),
  customDomainVerified: boolean("custom_domain_verified").notNull().default(false),
  customDomainVerificationToken: text("custom_domain_verification_token"),
  tenantSettings: jsonb("tenant_settings").$type<TenantSettings>().notNull().default({}),
}, (table) => [
  uniqueIndex("medical_centers_slug_unique").on(table.slug),
  uniqueIndex("medical_centers_custom_domain_unique").on(table.customDomain),
  index("medical_centers_custom_domain_lookup_idx").on(table.customDomain, table.customDomainVerified),
]);

/** Deliberately structured JSON; object paths are stored, never file contents or markup. */
export type TenantSettings = {
  logoPath?: string | null; faviconPath?: string | null;
  fontHeading?: string | null; fontBody?: string | null;
  fontHeadingPath?: string | null; fontBodyPath?: string | null;
  primaryColor?: string | null; secondaryColor?: string | null;
  brandColor?: string | null;
  themePreset?: "clean" | "modern" | "premium" | null;
  headerStyle?: "light" | "brand" | "dark" | null;
  welcomeEn?: string | null; welcomeAr?: string | null;
  showContactPage?: boolean;
  hotline?: string | null;
  contact?: { phone?: string; email?: string; address?: string; website?: string } | null;
  emailDisplayName?: string | null; emailFooter?: string | null;
  notificationDisplayName?: string | null; notificationFooter?: string | null;
};

export const centerClinicsTable = pgTable("center_clinics", {
  id: serial("id").primaryKey(),
  medicalCenterId: integer("medical_center_id").notNull().references(() => medicalCentersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  specialty: text("specialty"),
  doctorId: integer("doctor_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tenantUploadsTable = pgTable("tenant_uploads", {
  id: serial("id").primaryKey(),
  medicalCenterId: integer("medical_center_id").notNull().references(() => medicalCentersTable.id, { onDelete: "cascade" }),
  objectPath: text("object_path").notNull().unique(),
  kind: text("kind", { enum: ["logo", "favicon", "font"] }).notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  status: text("status", { enum: ["PENDING", "ACTIVE", "REJECTED"] }).notNull().default("PENDING"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MedicalCenter = typeof medicalCentersTable.$inferSelect;
export type CenterClinic = typeof centerClinicsTable.$inferSelect;

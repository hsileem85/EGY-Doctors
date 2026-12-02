import { Router, type IRouter } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { and, count, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import crypto from "crypto";
import { z } from "zod";
import {
  db,
  usersTable,
  doctorsTable,
  passwordResetTokensTable,
  adminNotificationsTable,
  walletsTable,
} from "@workspace/db";
import { sendDoctorPendingEmail, sendPasswordResetEmail } from "../lib/email.js";
import { allowPasswordResetRequest, hashPasswordResetToken } from "../lib/password-reset-security.js";

const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-in-prod";

function signToken(userId: number, role: string): string {
  return jwt.sign({ sub: userId, role }, JWT_SECRET, { expiresIn: "7d" } as jwt.SignOptions);
}

/** Generate all common phone format variants so lookups work regardless of
 *  how the number was stored (with/without country code, with/without leading 0).
 *  e.g. "+201070200998" → ["01070200998","1070200998","201070200998","+201070200998"]
 */
function phoneVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, ""); // strip everything non-numeric
  // Strip Egypt country code (20) if present
  const local = digits.startsWith("20") && digits.length > 10
    ? digits.slice(2)
    : digits;
  // Egyptian local numbers always start with 0 (e.g. 01070200998)
  const withZero    = local.startsWith("0") ? local : "0" + local;
  const withoutZero = local.startsWith("0") ? local.slice(1) : local;
  return Array.from(new Set([
    phone,                  // raw input as-is (e.g. "admin")
    withZero,               // 01070200998
    withoutZero,            // 1070200998
    "20" + withoutZero,     // 201070200998
    "+20" + withoutZero,    // +201070200998
    digits,                 // raw digits as entered
    "+" + digits,           // +digits
  ]));
}

const router: IRouter = Router();

/* ─── POST /auth/signup ─── */
router.post("/auth/signup", async (req, res): Promise<void> => {
  const Schema = z.object({
    name: z.string().min(1, "Name is required"),
    nameAr: z.string().optional().nullable(),
    phone: z.string().min(7, "Valid phone required"),
    email: z.string().email().optional().nullable(),
    nationalId: z.string().optional().nullable(),
    syndicateNumber: z.string().optional().nullable(),
    password: z.string().min(6, "Password must be at least 6 characters"),
    role: z.enum(["patient", "doctor", "medical_center"]),
    specialtyId: z.coerce.number().optional().nullable(),
    cityId: z.coerce.number().optional().nullable(),
    experience: z.coerce.number().optional().nullable(),
    license: z.string().optional().nullable(),
  });

  const parsed = Schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Invalid request" });
    return;
  }

  const d = parsed.data;

  const conditions = [eq(usersTable.phone, d.phone)];
  if (d.email) conditions.push(eq(usersTable.email, d.email));
  const existing = await db.select({ id: usersTable.id, phone: usersTable.phone, email: usersTable.email })
    .from(usersTable).where(or(...conditions)).limit(1);
  if (existing.length > 0) {
    const match = existing[0];
    if (match.phone === d.phone) {
      res.status(409).json({ error: "Mobile number already registered" });
    } else {
      res.status(409).json({ error: "Email address already registered" });
    }
    return;
  }

  const passwordHash = await bcrypt.hash(d.password, 10);

  const created = await db.transaction(async (tx) => {
    const [user] = await tx.insert(usersTable).values({
      name: d.name,
      nameAr: d.nameAr ?? null,
      phone: d.phone,
      email: d.email ?? null,
      nationalId: d.nationalId ?? null,
      syndicateNumber: d.syndicateNumber ?? null,
      passwordHash,
      role: d.role,
    }).returning();

    const ownerType = d.role === "doctor"
      ? "DOCTOR" as const
      : d.role === "medical_center"
        ? "MEDICAL_CENTER" as const
        : "PATIENT" as const;

    await tx.insert(walletsTable).values({
      ownerType,
      ownerId: String(user.id),
    });

    if (d.role !== "doctor") {
      return { user, doctor: null };
    }

    const [doctor] = await tx.insert(doctorsTable).values({
      userId: user.id,
      nameEn: d.name,
      name: d.nameAr ?? null,
      specialtyId: d.specialtyId ?? null,
      cityId: d.cityId ?? null,
      license: d.license ?? null,
      experience: d.experience ?? null,
    }).returning();

    return { user, doctor };
  });

  const user = created.user;
  const doctorId = created.doctor?.id ?? null;
  const accountStatus = created.doctor?.accountStatus ?? null;
  const isSubmittedForReview = created.doctor?.isSubmittedForReview ?? false;

  // Doctor starts as incomplete — no email/notification until they submit for review

  const roleLabels: Record<string, { type: "new_patient" | "new_medical_center"; titleEn: string; bodyEn: string }> = {
    patient: { type: "new_patient", titleEn: "New Patient Registered", bodyEn: `${d.name} joined as a patient.` },
    medical_center: { type: "new_medical_center", titleEn: "New Medical Center Registered", bodyEn: `${d.name} registered as a medical center.` },
  };
  const label = roleLabels[d.role];
  if (label) {
    db.insert(adminNotificationsTable).values({
      type: label.type,
      title: label.titleEn,
      body: label.bodyEn,
      userId: user.id,
    }).catch(() => {});
  }

  const token = signToken(user.id, user.role);
  res.status(201).json({
    token,
    user: {
      id: user.id,
      name: user.name,
      nameAr: user.nameAr ?? null,
      phone: user.phone,
      email: user.email ?? null,
      role: user.role,
      doctorId,
      accountStatus,
      isSubmittedForReview,
      siteLanguage: user.siteLanguage,
      notificationLanguage: user.notificationLanguage,
      notifyViaEmail: user.notifyViaEmail,
      notifyViaSms: user.notifyViaSms,
      notifyViaWhatsApp: user.notifyViaWhatsApp,
    },
  });
});

/* ─── POST /auth/signin ─── */
router.post("/auth/signin", async (req, res): Promise<void> => {
  const Schema = z.object({
    phone: z.string().min(1),
    password: z.string().min(1),
  });

  const parsed = Schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Phone and password are required" });
    return;
  }

  const [user] = await db.select().from(usersTable)
    .where(inArray(usersTable.phone, phoneVariants(parsed.data.phone))).limit(1);
  if (!user) {
    res.status(401).json({ error: "Invalid phone number or password" });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Invalid phone number or password" });
    return;
  }

  if (user.isActive === false) {
    res.status(403).json({ error: "Account is inactive. Contact your doctor." });
    return;
  }

  let doctorId: number | null = null;
  let accountStatus: string | null = null;
  let isSubmittedForReview = false;
  if (user.role === "doctor") {
    const [doc] = await db.select({ id: doctorsTable.id, accountStatus: doctorsTable.accountStatus, isSubmittedForReview: doctorsTable.isSubmittedForReview })
      .from(doctorsTable)
      .where(eq(doctorsTable.userId, user.id)).limit(1);
    if (doc) {
      doctorId = doc.id;
      accountStatus = doc.accountStatus;
      isSubmittedForReview = doc.isSubmittedForReview ?? false;
    }
  }

  const token = signToken(user.id, user.role);
  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      nameAr: user.nameAr ?? null,
      phone: user.phone,
      email: user.email,
      role: user.role,
      doctorId,
      accountStatus,
      isSubmittedForReview,
      assistantClinicId: user.assistantClinicId ?? null,
      assistantDoctorId: user.assistantDoctorId ?? null,
      siteLanguage: user.siteLanguage,
      notificationLanguage: user.notificationLanguage,
      notifyViaEmail: user.notifyViaEmail,
      notifyViaSms: user.notifyViaSms,
      notifyViaWhatsApp: user.notifyViaWhatsApp,
    },
  });
});

/* ─── GET /auth/preferences ─── */
router.get("/auth/preferences", async (req, res): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  let payload: { sub: number };
  try { payload = jwt.verify(authHeader.slice(7), JWT_SECRET) as unknown as { sub: number }; }
  catch { res.status(401).json({ error: "Invalid or expired token" }); return; }
  const [user] = await db.select({
    siteLanguage: usersTable.siteLanguage,
    notificationLanguage: usersTable.notificationLanguage,
    notifyViaEmail: usersTable.notifyViaEmail,
    notifyViaSms: usersTable.notifyViaSms,
    notifyViaWhatsApp: usersTable.notifyViaWhatsApp,
    pushNewPosts: usersTable.pushNewPosts,
    pushAppointmentReminders: usersTable.pushAppointmentReminders,
    pushReviewRequests: usersTable.pushReviewRequests,
    pushWalletAlerts: usersTable.pushWalletAlerts,
  }).from(usersTable).where(eq(usersTable.id, payload.sub)).limit(1);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }
  res.json(user);
});

/* ─── PATCH /auth/preferences ─── */
router.patch("/auth/preferences", async (req, res): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) { res.status(401).json({ error: "Unauthorized" }); return; }
  let payload: { sub: number };
  try { payload = jwt.verify(authHeader.slice(7), JWT_SECRET) as unknown as { sub: number }; }
  catch { res.status(401).json({ error: "Invalid or expired token" }); return; }

  const Schema = z.object({
    siteLanguage: z.enum(["en", "ar"]).optional(),
    notificationLanguage: z.enum(["en", "ar"]).optional(),
    notifyViaEmail: z.boolean().optional(),
    notifyViaSms: z.boolean().optional(),
    notifyViaWhatsApp: z.boolean().optional(),
    pushNewPosts: z.boolean().optional(),
    pushAppointmentReminders: z.boolean().optional(),
    pushReviewRequests: z.boolean().optional(),
    pushWalletAlerts: z.boolean().optional(),
  });
  const parsed = Schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Invalid request" }); return; }

  const updates = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  if (Object.keys(updates).length === 0) { res.status(400).json({ error: "No fields to update" }); return; }

  const [updated] = await db.update(usersTable).set(updates).where(eq(usersTable.id, payload.sub)).returning({
    siteLanguage: usersTable.siteLanguage,
    notificationLanguage: usersTable.notificationLanguage,
    notifyViaEmail: usersTable.notifyViaEmail,
    notifyViaSms: usersTable.notifyViaSms,
    notifyViaWhatsApp: usersTable.notifyViaWhatsApp,
    pushNewPosts: usersTable.pushNewPosts,
    pushAppointmentReminders: usersTable.pushAppointmentReminders,
    pushReviewRequests: usersTable.pushReviewRequests,
    pushWalletAlerts: usersTable.pushWalletAlerts,
  });
  if (!updated) { res.status(404).json({ error: "User not found" }); return; }
  res.json(updated);
});

/* ─── GET /auth/me ─── */
router.get("/auth/me", async (req, res): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  let payload: { sub: number; role: string };
  try {
    payload = jwt.verify(authHeader.slice(7), JWT_SECRET) as unknown as { sub: number; role: string };
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, payload.sub)).limit(1);
  if (!user) {
    res.status(401).json({ error: "User not found" });
    return;
  }

  let doctorId: number | null = null;
  let accountStatus: string | null = null;
  let image: string | null = null;
  let isSubmittedForReview = false;
  if (user.role === "doctor") {
    const [doc] = await db.select({ id: doctorsTable.id, accountStatus: doctorsTable.accountStatus, isSubmittedForReview: doctorsTable.isSubmittedForReview, image: doctorsTable.image })
      .from(doctorsTable)
      .where(eq(doctorsTable.userId, user.id)).limit(1);
    if (doc) {
      doctorId = doc.id;
      accountStatus = doc.accountStatus;
      isSubmittedForReview = doc.isSubmittedForReview ?? false;
      image = doc.image ?? null;
    }
  }

  res.json({
    id: user.id,
    name: user.name,
    nameAr: user.nameAr ?? null,
    phone: user.phone,
    email: user.email,
    role: user.role,
    doctorId,
    accountStatus,
    isSubmittedForReview,
    image,
    assistantClinicId: user.assistantClinicId ?? null,
    assistantDoctorId: user.assistantDoctorId ?? null,
    siteLanguage: user.siteLanguage,
    notificationLanguage: user.notificationLanguage,
    notifyViaEmail: user.notifyViaEmail,
    notifyViaSms: user.notifyViaSms,
    notifyViaWhatsApp: user.notifyViaWhatsApp,
  });
});

/* ─── POST /auth/forgot-password ─── */
router.post("/auth/forgot-password", async (req, res): Promise<void> => {
  const Schema = z.object({
    phone: z.string().min(1),
    adminOnly: z.boolean().optional().default(false),
  });
  const parsed = Schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Phone number is required" });
    return;
  }

  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const genericResponse = { message: "If an account matches, a reset code will be sent to its registered email address." };
  if (!allowPasswordResetRequest(ip)) {
    res.json(genericResponse);
    return;
  }

  const conditions = [inArray(usersTable.phone, phoneVariants(parsed.data.phone))];
  if (parsed.data.adminOnly) conditions.push(eq(usersTable.role, "admin"));
  const [user] = await db.select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(and(...conditions)).limit(1);

  if (!user?.email) {
    res.json(genericResponse);
    return;
  }

  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashPasswordResetToken(token);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const [reset] = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(116, ${user.id})`);
    const [recentRequests] = await tx.select({ count: count() })
      .from(passwordResetTokensTable)
      .where(and(
        eq(passwordResetTokensTable.userId, user.id),
        gt(passwordResetTokensTable.createdAt, oneHourAgo),
      ));
    if (Number(recentRequests?.count ?? 0) >= 3) return [];

    await tx.update(passwordResetTokensTable)
      .set({ usedAt: new Date() })
      .where(and(
        eq(passwordResetTokensTable.userId, user.id),
        isNull(passwordResetTokensTable.usedAt),
      ));
    return tx.insert(passwordResetTokensTable)
      .values({ userId: user.id, token: tokenHash, expiresAt })
      .returning({ id: passwordResetTokensTable.id });
  });

  if (!reset) {
    res.json(genericResponse);
    return;
  }

  try {
    await sendPasswordResetEmail(user.email, token);
  } catch {
    await db.update(passwordResetTokensTable)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokensTable.id, reset.id));
    req.log.warn({ userId: user.id }, "Password reset email delivery failed");
  }

  res.json(genericResponse);
});

/* ─── POST /auth/reset-password ─── */
router.post("/auth/reset-password", async (req, res): Promise<void> => {
  const Schema = z.object({
    token: z.string().min(1),
    newPassword: z.string().min(8, "Password must be at least 8 characters"),
  });

  const parsed = Schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Invalid request" });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  const tokenHash = hashPasswordResetToken(parsed.data.token);
  const now = new Date();
  const reset = await db.transaction(async (tx) => {
    const [record] = await tx.update(passwordResetTokensTable)
      .set({ usedAt: now })
      .where(and(
        eq(passwordResetTokensTable.token, tokenHash),
        isNull(passwordResetTokensTable.usedAt),
        gt(passwordResetTokensTable.expiresAt, now),
      ))
      .returning({ id: passwordResetTokensTable.id, userId: passwordResetTokensTable.userId });

    if (!record) return null;

    await tx.update(usersTable)
      .set({ passwordHash })
      .where(eq(usersTable.id, record.userId));
    await tx.update(passwordResetTokensTable)
      .set({ usedAt: now })
      .where(and(
        eq(passwordResetTokensTable.userId, record.userId),
        isNull(passwordResetTokensTable.usedAt),
      ));
    return record;
  });

  if (!reset) {
    res.status(400).json({ error: "Invalid or expired reset code" });
    return;
  }

  res.json({ message: "Password reset successfully" });
});

export default router;

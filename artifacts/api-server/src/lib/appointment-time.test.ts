import { describe, expect, it } from "vitest";
import {
  appointmentInstant,
  isReviewReminderDueNow,
  REVIEW_CASHBACK_DELAY_MS,
} from "./appointment-time.js";

describe("appointment time and review timing", () => {
  it("converts scheduled Cairo time to the correct UTC instant", () => {
    expect(appointmentInstant("2026-01-15", "10:30")?.toISOString())
      .toBe("2026-01-15T08:30:00.000Z");
    expect(appointmentInstant("2026-06-15", "10:30")?.toISOString())
      .toBe("2026-06-15T07:30:00.000Z");
  });

  it("makes review requests due one hour after the schedule, not before it", () => {
    const scheduledAt = appointmentInstant("2026-01-15", "10:00")!;
    const dueAt = new Date(scheduledAt.getTime() + REVIEW_CASHBACK_DELAY_MS);

    expect(isReviewReminderDueNow("2026-01-15", "10:00", new Date(dueAt.getTime() - 1))).toBe(false);
    expect(isReviewReminderDueNow("2026-01-15", "10:00", dueAt)).toBe(true);
    expect(isReviewReminderDueNow("2026-01-15", "10:00", new Date(dueAt.getTime() + 8 * 60 * 60 * 1000))).toBe(true);
    expect(isReviewReminderDueNow("not-a-date", "10:00", dueAt)).toBe(false);
  });
});

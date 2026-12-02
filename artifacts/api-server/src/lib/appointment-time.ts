export const REVIEW_CASHBACK_DELAY_MS = 60 * 60 * 1000;

export function appointmentInstant(date: string, value: string): Date | null {
  const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return null;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (match[3]) {
    if (hour === 12) hour = 0;
    if (match[3].toUpperCase() === "PM") hour += 12;
  }
  if (hour > 23 || minute > 59) return null;

  const [, yearPart, monthPart, dayPart] = dateMatch;
  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  const localMidnightUtc = Date.UTC(year, month - 1, day);
  const dateCheck = new Date(localMidnightUtc);
  if (
    dateCheck.getUTCFullYear() !== year
    || dateCheck.getUTCMonth() + 1 !== month
    || dateCheck.getUTCDate() !== day
  ) return null;
  const target = localMidnightUtc + (hour * 60 + minute) * 60_000;
  const rough = new Date(target);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(rough);
  const partValue = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const displayedAsUtc = Date.UTC(
    partValue("year"),
    partValue("month") - 1,
    partValue("day"),
    partValue("hour"),
    partValue("minute"),
  );

  return new Date(target + (target - displayedAsUtc));
}

export function isReviewReminderDueNow(date: string, time: string, now: Date): boolean {
  const scheduledAt = appointmentInstant(date, time);
  if (!scheduledAt) return false;
  const dueAt = scheduledAt.getTime() + REVIEW_CASHBACK_DELAY_MS;
  return dueAt <= now.getTime();
}

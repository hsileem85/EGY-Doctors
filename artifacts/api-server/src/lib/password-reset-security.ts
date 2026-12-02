import crypto from "crypto";

const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_REQUEST_LIMIT = 5;

type RequestWindow = { count: number; expiresAt: number };
const requestsByIp = new Map<string, RequestWindow>();
let requestsSinceCleanup = 0;

export function hashPasswordResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function allowPasswordResetRequest(ip: string, now = Date.now()): boolean {
  requestsSinceCleanup += 1;
  if (requestsSinceCleanup >= 100) {
    for (const [key, window] of requestsByIp) {
      if (window.expiresAt <= now) requestsByIp.delete(key);
    }
    requestsSinceCleanup = 0;
  }

  const current = requestsByIp.get(ip);
  if (!current || current.expiresAt <= now) {
    requestsByIp.set(ip, { count: 1, expiresAt: now + IP_WINDOW_MS });
    return true;
  }

  if (current.count >= IP_REQUEST_LIMIT) return false;
  current.count += 1;
  return true;
}

export function clearPasswordResetRequestLimitsForTests(): void {
  requestsByIp.clear();
  requestsSinceCleanup = 0;
}

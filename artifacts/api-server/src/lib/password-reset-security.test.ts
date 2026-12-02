import { afterEach, describe, expect, it } from "vitest";
import {
  allowPasswordResetRequest,
  clearPasswordResetRequestLimitsForTests,
  hashPasswordResetToken,
} from "./password-reset-security.js";

describe("password reset security helpers", () => {
  afterEach(() => clearPasswordResetRequestLimitsForTests());

  it("stores only a fixed-length digest of reset tokens", () => {
    const token = "a".repeat(64);
    const digest = hashPasswordResetToken(token);

    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(token);
    expect(hashPasswordResetToken(token)).toBe(digest);
  });

  it("limits requests per IP and starts a new window after 15 minutes", () => {
    const startedAt = 1_000_000;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(allowPasswordResetRequest("192.0.2.10", startedAt + attempt)).toBe(true);
    }

    expect(allowPasswordResetRequest("192.0.2.10", startedAt + 10)).toBe(false);
    expect(allowPasswordResetRequest("192.0.2.11", startedAt + 10)).toBe(true);
    expect(allowPasswordResetRequest("192.0.2.10", startedAt + 15 * 60 * 1000)).toBe(true);
  });
});

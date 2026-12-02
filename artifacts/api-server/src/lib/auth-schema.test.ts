import { describe, expect, it } from "vitest";
import {
  getAuthUserColumnNames,
  getMissingAuthUserColumns,
} from "@workspace/db/schema";

describe("authentication users schema check", () => {
  it("includes notification preference columns selected during sign-in", () => {
    const requiredColumns = getAuthUserColumnNames();

    expect(requiredColumns).toEqual(expect.arrayContaining([
      "push_new_posts",
      "push_appointment_reminders",
      "push_review_requests",
      "push_wallet_alerts",
    ]));
  });

  it("reports any users columns missing from the database schema", () => {
    const actualColumns = getAuthUserColumnNames().filter(
      (column) => !column.startsWith("push_"),
    );

    expect(getMissingAuthUserColumns(actualColumns)).toEqual([
      "push_new_posts",
      "push_appointment_reminders",
      "push_review_requests",
      "push_wallet_alerts",
    ]);
  });

  it("accepts a schema containing every Drizzle users column", () => {
    expect(getMissingAuthUserColumns(getAuthUserColumnNames())).toEqual([]);
  });
});

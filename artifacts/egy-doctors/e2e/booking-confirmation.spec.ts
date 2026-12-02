import { expect, test } from "@playwright/test";
import { doctors, mockPublicApi } from "./fixtures";

test("booking failure is visible and a successful retry confirms the cash booking", async ({ page }) => {
  await mockPublicApi(page);
  await page.addInitScript(() => localStorage.setItem("egy_token", "fixture-token"));
  const schedule = Object.fromEntries(
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
      (day) => [day, { active: true, from: "12:00", to: "13:00" }],
    ),
  );
  const doctor = {
    ...doctors[0],
    id: 41,
    fee: 346,
    affiliatedCenter: null,
    clinics: [{
      id: 44, name: "Test Clinic", address: "", phone: "", mapUrl: "",
      fee: 346, location: "Cairo", areaName: "", schedule,
      bookingConfirmationMethod: "automatic",
    }],
  };
  let bookingAttempts = 0;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    let body: unknown;
    let status = 200;
    if (pathname === "/api/doctors/41") {
      body = doctor;
    } else if (pathname === "/api/auth/me") {
      body = { id: 99001, role: "patient", name: "Test Patient", phone: "+201000000000" };
    } else if (pathname === "/api/wallet") {
      body = { balance: 0, pendingFunds: 0 };
    } else if (pathname === "/api/appointments/slots") {
      body = [];
    } else if (pathname === "/api/appointments" && request.method() === "POST") {
      bookingAttempts++;
      expect(request.postDataJSON()).toMatchObject({
        doctorId: 41, clinicId: 44, appointmentTime: "12:30 PM",
      });
      status = bookingAttempts === 1 ? 500 : 201;
      body = bookingAttempts === 1
        ? { error: "Unable to save booking. Please retry." }
        : { ...request.postDataJSON(), id: 99002, feeCharged: 346, status: "confirmed" };
    } else {
      await route.fallback();
      return;
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });

  await page.goto("/doctor/41");
  await page.getByRole("button", { name: /Tomorrow/ }).click();
  await page.getByRole("button", { name: "12:30 PM", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm Booking", exact: true });
  await confirm.click();
  await expect(page.getByRole("alert")).toHaveText("Unable to save booking. Please retry.");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole("heading", { name: /Booking Confirmed/i })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bookingAttempts).toBe(2);
});

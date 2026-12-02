import { expect, test } from "@playwright/test";
import { mockPublicApi } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await mockPublicApi(page);
});

test("home search carries the entered filters into doctor results", async ({ page }) => {
  await page.goto("/");

  await page
    .getByPlaceholder("Search doctors, specialties, or clinics...")
    .fill("Dr. Salma");

  await page.getByPlaceholder("Specialty").click();
  await page.getByRole("button", { name: "Cardiology", exact: true }).click();

  await page.getByPlaceholder("City").click();
  await page.getByRole("button", { name: "Cairo", exact: true }).click();

  await page.getByPlaceholder("Area").click();
  await page.getByRole("button", { name: "Maadi", exact: true }).click();

  await page.getByPlaceholder("Medical Center").click();
  await page.getByRole("button", { name: "Demo Medical Center", exact: true }).click();

  await page.getByRole("button", { name: "Find Doctors" }).click();

  await expect(page).toHaveURL(/\/search\?/);
  const searchUrl = new URL(page.url());
  expect(searchUrl.searchParams.get("q")).toBe("Dr. Salma");
  expect(searchUrl.searchParams.get("specialty")).toBe("Cardiology");
  expect(searchUrl.searchParams.get("cityId")).toBe("1");
  expect(searchUrl.searchParams.get("areaId")).toBe("10");
  expect(searchUrl.searchParams.get("medicalCenterId")).toBe("77");
  await expect(page.getByText("Dr. Salma Hassan")).toBeVisible();
});

test("specialty filter narrows results and clearing it restores the list", async ({ page }) => {
  await page.goto("/search");

  await expect(page.getByText("Dr. Salma Hassan")).toBeVisible();
  await expect(page.getByText("Dr. Karim Nabil")).toBeVisible();

  await page.getByTestId("checkbox-specialty-Cardiology").click();
  await expect(page.getByText("Dr. Salma Hassan")).toBeVisible();
  await expect(page.getByText("Dr. Karim Nabil")).toHaveCount(0);

  await page.getByRole("button", { name: /clear filters/i }).first().click();
  await expect(page.getByText("Dr. Salma Hassan")).toBeVisible();
  await expect(page.getByText("Dr. Karim Nabil")).toBeVisible();
});

test("city and area filters update the search URL", async ({ page }) => {
  await page.goto("/search");

  await page.getByTestId("select-city").selectOption("1");
  await expect(page).toHaveURL(/cityId=1/);

  await page.getByTestId("select-area").selectOption("10");
  await expect(page).toHaveURL(/areaId=10/);
});

test("mobile search filters open and show specialty controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/search");

  await page.getByRole("button", { name: /filters/i }).click();
  await expect(page.locator('[data-testid="checkbox-specialty-Cardiology"]:visible')).toBeVisible();
  await expect(page.getByRole("button", { name: "Show 3 results" })).toBeVisible();
});

test("protected patient dashboard redirects signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/patient/dashboard");

  await expect(page).toHaveURL(/\/auth\?redirect=/);
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
});

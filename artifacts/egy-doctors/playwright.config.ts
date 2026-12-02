import { defineConfig, devices } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

// Replit's Nix Mesa package keeps GBM in a separate library output.
// Discover that output instead of hardcoding a machine-specific Nix store hash.
if (process.platform === "linux" && existsSync("/nix/store")) {
  const gbmOutput = readdirSync("/nix/store").find(
    (entry) => entry.includes("-mesa-libgbm-") &&
      existsSync(`/nix/store/${entry}/lib/libgbm.so.1`),
  );
  if (gbmOutput) {
    process.env.LD_LIBRARY_PATH = [
      `/nix/store/${gbmOutput}/lib`,
      process.env.LD_LIBRARY_PATH,
    ].filter(Boolean).join(":");
  }
}

const externalBaseUrl = process.env.E2E_BASE_URL;
const localPort = Number(process.env.E2E_PORT ?? 4179);
const resultsDir = path.resolve(import.meta.dirname, "../../generated-artifacts/e2e");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: `${resultsDir}/report` }]],
  outputDir: `${resultsDir}/test-results`,
  use: {
    baseURL: externalBaseUrl ?? `http://127.0.0.1:${localPort}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    serviceWorkers: "block",
    ...devices["Desktop Chrome"],
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: "pnpm --filter @workspace/egy-doctors run dev",
          url: `http://127.0.0.1:${localPort}`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: {
            PORT: String(localPort),
            BASE_PATH: "/",
            NODE_ENV: "test",
          },
        },
      }),
});

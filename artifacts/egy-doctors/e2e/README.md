# EGY Doctors Playwright scenarios

Run from the workspace root:

```sh
pnpm --filter @workspace/egy-doctors run test:e2e
```

The first run may need the Chromium browser installed:

```sh
pnpm --filter @workspace/egy-doctors exec playwright install chromium
```

Playwright starts a separate Vite server on port `4179`, so it does not take over
the regular preview workflow. To target an already running or deployed test
environment, set `E2E_BASE_URL`; the tests still replace the public API with
fixtures and block API write requests.

```sh
E2E_BASE_URL=https://your-test-host.example pnpm --filter @workspace/egy-doctors run test:e2e
```

## Included scenarios

1. Submit doctor name, specialty, city, area, and medical-center filters from Home.
2. Filter the search results by specialty, then clear filters.
3. Change city and area on the search page and confirm the URL stays in sync.
4. Open the mobile search filter drawer and verify filter controls render.
5. Confirm a signed-out visitor is redirected from the patient dashboard to sign-in.
6. Show a booking failure clearly, then confirm a cash booking after a successful retry.

Tests use local fixtures and intentionally disable geolocation and write requests.
They do not book appointments, submit reviews, send messages, or change shared
development data.

The HTML report and failed-test traces/screenshots are written under the
workspace's ignored `generated-artifacts/e2e/` directory.

```sh
pnpm --filter @workspace/egy-doctors run test:e2e:report
```

The configuration detects Replit's Nix GBM library automatically. Other Linux
machines may need `playwright install --with-deps chromium` during setup.

This suite checks browser behavior with API fixtures, not live backend/database
integration. Booking, visit confirmation, payments, and wallet settlement need
separate isolated integration scenarios before being treated as covered.

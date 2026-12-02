# EGY Doctors

Bilingual Arabic/English medical directory, appointment booking and provider portals.

## Source layout and technology

- `artifacts/egy-doctors/`: React, TypeScript and Vite frontend.
- `artifacts/api-server/`: Node.js / Express API.
- `lib/db/`: PostgreSQL / Drizzle schema and incremental SQL migrations.
- `lib/api-spec/`: OpenAPI contract and code generation.
- `lib/`: shared API client, validation and supporting packages.
- `scripts/`: utilities and seed script.
- `artifacts/mockup-sandbox/`: component preview source.
- `database/schema.sql`: actual development schema, without any records.

## This is a source-only snapshot

This version intentionally excludes patient/contact/financial records, password
hashes, reset tokens, push subscriptions, runtime secrets, Git history and
private agent context. It also excludes cloud-uploaded file bytes and chat
attachments. Database schema and SQL migrations are included; database data is not.

Do NOT add the separate development-data ZIP to this repository.
Keep the repository private unless you have independently reviewed the code and
licensing for public distribution.

## Local setup

Requirements: Node.js 24, pnpm 10, PostgreSQL with the pgcrypto extension available.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
```

Fill in your own DATABASE_URL and a strong NEW JWT_SECRET in `.env`.
For optional integrations, configure your own credentials and service endpoints.
No existing credentials are supplied.

Load the environment in each terminal:

```sh
set -a
. ./.env
set +a
```

The project does not automatically load `.env`. Never commit `.env`.

Initialize a NEW EMPTY local/external development database only:

```sh
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file database/schema.sql
```

This creates the actual development table structure without records. It is not
an incremental migration and must not be run against an existing or production
database. The source Drizzle schema may differ from historical development
columns; review schema differences before applying a schema push.

Start the backend:

```sh
PORT=8080 pnpm --filter @workspace/api-server run dev
```

In a second terminal, load the environment and start the frontend:

```sh
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/egy-doctors exec vite --config vite.local.config.ts --host 0.0.0.0
```

Open http://localhost:5173 . The export-only Vite config forwards `/api` to
http://127.0.0.1:8080 (override with API_PROXY_TARGET).

The database starts empty; use normal account-registration flows and configure
reference data/admin access securely. The existing seed utility is optional,
creates demonstration accounts with documented default passwords, and should
only be used in disposable local development.

Replit-managed file storage and email connections need their own setup or
adapters when hosting outside Replit. Uploaded media URLs may require separate
access arrangements. A standalone deployment has not been verified.

## Before uploading

- Extract and upload the contents of `egy-doctors-source/`, not the ZIP itself.
- Review `.gitignore`; do not add secrets, database exports or private records.
- This snapshot contains no Git history. Adding it to an existing branch does
  NOT remove sensitive files from that branch's earlier commits.
- Rotate any keys previously committed to the connected repository. Use secure
  environment variables, not source-controlled configuration.
- A normal Git push sends existing commit history too. Do not push unreviewed
  local history just to upload this sanitized snapshot.

`SHA256SUMS.txt` lists checksums of the packaged files. Archive integrity and
schema-only checks were performed; no application files in Replit were changed
and no GitHub push was performed while creating this package.

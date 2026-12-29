# API Pilot AI

A local-first desktop API client prototype. Requests are sent directly from the Electron main process to the selected API. The app stores its workspace in Electron's per-user application data directory.

## Included in this first slice

- Electron + React + TypeScript desktop shell with a restricted preload bridge.
- HTTP request builder with methods, query parameters, headers, JSON/text bodies, timeout and response size limits.
- cURL import from the request builder or by pasting a cURL command directly into the URL field; parsing is local and never executes the command.
- OpenAPI 3.0/3.1 JSON or YAML import with local component references, plus OpenAPI export for saved requests.
- Environment variables using `{{variable}}` syntax.
- Response body and headers inspection, request timing, and local request history.
- Deterministic status and JSON path assertions.
- Per-request assertions and a persistent history of the latest 30 redacted response previews.
- Bearer and Basic authentication stored in the OS encrypted credential store, separate from request JSON.
- Local workspace persistence.
- Opt-in AI diagnosis through an OpenAI-compatible chat completions endpoint.
- Redacted diagnostic snapshot review and explicit approval before sending data to the configured provider.
- Provider API key encrypted with Electron `safeStorage`; AI output is schema-validated and proposed tests require user acceptance.

## Run locally

Requires Node.js 20 or newer and npm.

```sh
npm install
npm run dev
```

Create a production renderer and compile the Electron process with:

```sh
npm run build
npm start
```

## SaaS API foundation

The NestJS API runs separately from the desktop client. Set `DATABASE_URL` in the repository `.env` to match your PostgreSQL installation. Development uses a local-only JWT key if one is not supplied; production must set a randomly generated `JWT_SECRET` of at least 32 characters.

```sh
npm run db:up
npm run db:migrate
npm run api:dev
```

`npm run db:up` requires Docker Desktop. If you already have PostgreSQL installed on Windows, connect as a PostgreSQL administrator and create/reset the app role and database instead:

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -U postgres -h 127.0.0.1 -d postgres
```

At the `psql` prompt, choose a URL-safe local password and run these in order. The first command creates the role if needed or resets its password if it already exists:

```sql
SELECT format('CREATE ROLE api_pilot LOGIN PASSWORD %L', 'choose-a-local-password') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'api_pilot') \gexec
ALTER ROLE api_pilot WITH LOGIN PASSWORD 'choose-a-local-password';
SELECT 'CREATE DATABASE api_pilot OWNER api_pilot' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'api_pilot') \gexec
```

Then set `DATABASE_URL=postgresql://api_pilot:choose-a-local-password@127.0.0.1:5432/api_pilot` in `.env`. If your PostgreSQL version is installed in a different folder, adjust the `psql.exe` path. `db:migrate` now requires an explicit `DATABASE_URL` instead of guessing credentials.

The API listens on `127.0.0.1:3001` by default. Set `API_HOST=0.0.0.0` only when you intentionally want it reachable outside the local machine.

Available endpoints:

- `POST /v1/auth/register`, `POST /v1/auth/login`, `GET /v1/me`
- `GET/POST /v1/workspaces`
- `GET/POST /v1/workspaces/:workspaceId/projects`
- `GET/POST /v1/projects/:projectId/collections`
- `GET/POST /v1/collections/:collectionId/requests`, `PATCH /v1/requests/:requestId`

Use the returned bearer token for authenticated endpoints. Every workspace, project, collection, and request lookup is scoped to membership. Request sync strips credential-like config fields and headers, redacts secret query parameters, and rejects URLs with embedded credentials. The desktop app supports manual sign-in and per-request sync; it does not sync automatically.

## Current limits

This prototype does not yet include installers, request credential-vault integration, OAuth flows, multipart/form-data, binary response decoding, redirect following, OpenAPI import/export, team invitations, billing, or automatic desktop cloud sync. Redirects are disabled for safety. Workspace JSON currently contains request and environment configuration; avoid placing secrets there until request-level OS credential storage is implemented. AI requests are sent directly to the provider you configure after you review and approve each diagnostic snapshot.

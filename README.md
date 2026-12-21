# Clinic Booking API

A production-style REST API for a clinic booking system. Patients (customers) book consultations and screenings with doctors (providers), providers publish their weekly availability and manage the bookings assigned to them, and administrators oversee the catalogue, provider accounts and every booking.

Built for the **Capstone Project Brief – Booking System API** with **Node.js, Express 5, PostgreSQL, Sequelize 6 and Umzug migrations**, validated end to end with **Zod**, secured with **JWT + role-based authorization**, and covered by **Jest + Supertest** tests that include true simultaneous double-booking races.

---

## Live deployment status

> **No public URL is included with this submission.** Deploying requires hosting and database credentials that were not available in the build environment, so deployment is the one remaining manual step.
>
> The repository is deployment-ready: a [`Dockerfile`](Dockerfile) and a Render Blueprint ([`render.yaml`](render.yaml)) are included, and the [Deployment](#deployment) section walks through Render, Railway and Docker step by step. Once deployed, add the URL here and as the Postman `baseUrl`.

---

## Table of contents

- [Highlights](#highlights)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Database: migrations, seed and model](#database-migrations-seed-and-model)
- [Time and scheduling conventions](#time-and-scheduling-conventions)
- [Roles and permissions](#roles-and-permissions)
- [Business rules and how they are enforced](#business-rules-and-how-they-are-enforced)
- [API reference](#api-reference)
- [Concurrency and transactions](#concurrency-and-transactions)
- [Testing](#testing)
- [Postman collection](#postman-collection)
- [Deployment](#deployment)
- [Assumptions and design decisions](#assumptions-and-design-decisions)
- [Optional extras](#optional-extras)
- [Submission checklist](#submission-checklist)

---

## Highlights

- **All required endpoints** from the brief, mounted at the root (`/auth/register`, `/services`, `/providers/:id/slots`, `/bookings/:id/status`, …).
- **Every one of the 8 business rules** enforced server-side and mapped to stable error codes ([mapping table](#business-rules-and-how-they-are-enforced)).
- **Race-safe booking**: overlap check and insert run in one transaction while holding a row lock on the provider, so two simultaneous requests for the same time produce exactly one `201` and one `409 BOOKING_CONFLICT`. Proven by a real concurrency test using `Promise.all`.
- **Zod validation on every endpoint** (body, path params and query string), with unknown fields rejected. Booking creation strictly accepts only `serviceId` and `startAt`.
- **Consistent error envelope** for `400 / 401 / 403 / 404 / 409 / 413 / 500 / 503`, including malformed JSON and unknown routes.
- **Migrations only** (four Umzug/Sequelize migrations with enums, foreign keys, check constraints and indexes). No `sequelize.sync()`, no manual DDL.
- **67 automated tests in 6 suites** on a separate test database.
- **Postman collection** (6 folders, 43 requests, 59 assertions) that was executed end to end with Newman against the running API with zero failures.
- **Security basics**: bcrypt password hashing, JWT with explicit HS256 algorithm, no password hashes in responses, Helmet headers, CORS allowlist support, 100 kB JSON body limit, generic login errors.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Runtime | Node.js 20+ (developed on Node 24) |
| Web framework | Express 5 |
| Database | PostgreSQL (developed on PostgreSQL 18; 14+ works) |
| ORM | Sequelize 6 + `pg` |
| Migrations | Umzug (programmatic runner) with a Sequelize CLI-compatible config and the same `SequelizeMeta` table |
| Validation | Zod 3 |
| Auth | `jsonwebtoken` (HS256) + `bcryptjs` |
| Tests | Jest 30 + Supertest |
| Hardening | Helmet, CORS, `express.json({ limit: '100kb' })` |

---

## Project structure

```text
.
├── postman/
│   └── Booking-System-API.postman_collection.json
├── src/
│   ├── app.js                     # Express app (middleware, routes, error handling)
│   ├── server.js                  # HTTP listener, DB check, graceful shutdown
│   ├── config/
│   │   ├── env.js                 # Zod-validated environment configuration
│   │   ├── database.js            # Sequelize connection (UTC, SSL, pool)
│   │   └── config.js              # Config for sequelize-cli (optional tooling)
│   ├── controllers/               # Thin HTTP layer (auth, services, providers, availability, bookings)
│   ├── middleware/                # authenticate, authorize, validate, notFound, errorHandler
│   ├── migrations/                # 4 versioned migrations (up + down)
│   ├── models/                    # Sequelize models and associations
│   ├── routes/                    # Express routers with role guards + Zod validation
│   ├── scripts/                   # migrate.js, migrator.js, seed.js
│   ├── services/                  # Business logic (auth, services, providers, availability, bookings, notifications)
│   ├── utils/                     # AppError, asyncHandler, password hashing, serializers, UTC time helpers
│   └── validators/                # Zod schemas for every endpoint
├── tests/
│   ├── setupEnv.js                # Forces tests onto TEST_DATABASE_URL
│   ├── globalSetup.js             # Applies migrations to the test database
│   ├── helpers.js                 # Fixtures and request helpers
│   ├── auth.test.js
│   ├── providers.test.js
│   ├── services.test.js
│   ├── availability.test.js
│   ├── bookings.test.js
│   └── concurrency.test.js
├── .dockerignore
├── .env.example                   # Committed template (no real secrets)
├── .gitignore                     # Ignores .env and other local files
├── .sequelizerc
├── Dockerfile
├── jest.config.js
├── package.json
├── package-lock.json
├── README.md
└── render.yaml                    # Optional Render Blueprint
```

Routes stay thin: they authenticate, authorize, validate and delegate to controllers, which call service functions. Only validated values on `req.validated` reach the service layer.

---

## Getting started

### Prerequisites

- Node.js **20 or newer** and npm
- PostgreSQL **14 or newer**, running locally or reachable over the network
- Two empty databases: one for the API and one reserved for tests (the test suite truncates its tables)

### 1. Clone and install

```bash
git clone <your-repository-url>
cd <repository-folder>
npm install
```

### 2. Create the databases

With `psql` (or any PostgreSQL client):

```sql
CREATE DATABASE booking_api;
CREATE DATABASE booking_api_test;
```

### 3. Configure the environment

```bash
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Edit `.env` and set at least:

- `DATABASE_URL` – your development database
- `TEST_DATABASE_URL` – your test database (**never** the same as the development database)
- `JWT_SECRET` – a long random string:

  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```

- `ADMIN_PASSWORD` – the password for the seeded administrator account

`.env` is gitignored. Only `.env.example` (with placeholders) is committed.

### 4. Migrate and seed

```bash
npm run db:migrate
npm run db:seed
```

The seed is idempotent. It always creates the admin account described by `ADMIN_*` if it does not exist yet. With `SEED_DEMO_DATA=true` it also creates demo data:

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Admin | `ADMIN_EMAIL` (default `admin@clinic.test`) | `ADMIN_PASSWORD` from `.env` | Created by the seed script |
| Provider | `dr.ada@clinic.test` | `ProviderPass123!` | 2 services, Mon–Fri 09:00–12:00 & 13:00–17:00, Sat 09:00–13:00 (UTC) |
| Customer | `patient@clinic.test` | `CustomerPass123!` | — |

Demo credentials exist for local evaluation only. Set `SEED_DEMO_DATA=false` outside local development.

### 5. Start the API

```bash
npm start          # applies pending migrations, runs the idempotent seed, then starts the API
# or
npm run start:server   # starts the API only (migrations/seed already applied)
npm run dev            # nodemon, reloads on file changes
```

`npm start` is deploy-safe on a single instance: migrations only apply what is pending and the seed only creates accounts that are missing. This lets a default Node host such as Render start the service with no custom start command.

Check it is up:

```bash
curl http://localhost:3000/health
# {"status":"ok","database":"connected","timestamp":"..."}
```

---

## Environment variables

All variables are validated at startup by `src/config/env.js`; the process exits with a readable message if configuration is invalid.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development`, `test` or `production`. In production `JWT_SECRET` must be at least 32 characters and 500 responses omit the debug `hint`. |
| `PORT` | No | `3000` | HTTP port. Hosting platforms usually inject this. |
| `CORS_ORIGIN` | No | `*` | `*` for any origin, or a comma-separated allowlist (e.g. `https://app.example.com,https://admin.example.com`). |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URL (`postgres://user:pass@host:port/db`). |
| `TEST_DATABASE_URL` | Tests only | — | Dedicated database for Jest. The suite truncates tables in it. |
| `DB_SSL` | No | `false` | Enable SSL for the database connection (managed providers, external URLs). |
| `DB_SSL_REJECT_UNAUTHORIZED` | No | `true` | Set `false` only if your provider uses a certificate that Node does not trust. |
| `DB_POOL_MAX` | No | `10` | Sequelize connection pool size. |
| `DB_LOGGING` | No | `false` | Log SQL in development. |
| `JWT_SECRET` | **Yes** | — | Signing secret, minimum 16 characters (32+ in production). |
| `JWT_EXPIRES_IN` | No | `1d` | Token lifetime, e.g. `15m`, `12h`, `7d`. |
| `BCRYPT_ROUNDS` | No | `10` | bcrypt cost factor (4–15). |
| `ADMIN_NAME` | No | `Clinic Admin` | Name of the seeded admin. |
| `ADMIN_EMAIL` | No | `admin@clinic.test` | Email of the seeded admin. |
| `ADMIN_PASSWORD` | Seed only | `change-me-now-123` | Password for the seeded admin. Set a strong value before the first seed. |
| `SEED_DEMO_DATA` | No | `false` | `true` also seeds the demo provider, customer, services and availability. `.env.example` ships with `true` for convenience. |

---

## Database: migrations, seed and model

### Commands

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Apply all pending migrations (Umzug). |
| `npm run db:migrate:undo` | Revert the most recent migration. |
| `npm run db:migrate:undo:all` | Revert every migration. |
| `npm run db:seed` | Idempotently create the admin (and demo data if `SEED_DEMO_DATA=true`). |
| `npm run db:reset` | `undo:all` → `migrate` → `seed`. **Development only** — it deletes all data. |

Migrations live in `src/migrations/` and are plain Sequelize migration modules with both `up` and `down`:

1. `20261215000001-create-users.js` – `users` table, `role` enum (`admin`, `provider`, `customer`), unique email index, role index, name-length check.
2. `20261215000002-create-services.js` – `services` table, FK to `users` (`ON DELETE RESTRICT`), duration and price checks.
3. `20261215000003-create-availabilities.js` – `availabilities` table, FK to `users` (`ON DELETE CASCADE`), day-of-week and time-range checks.
4. `20261215000004-create-bookings.js` – `bookings` table, `status` enum, FKs (`ON DELETE RESTRICT`), time-range check, indexes for overlap queries, customer listings, service deletion checks and status filters.

Both runners use the same migration files and the same `"SequelizeMeta"` table, so you can use either:

```bash
npm run db:migrate                    # project runner (Umzug)
npx sequelize-cli db:migrate          # Sequelize CLI (config in src/config/config.js)
npx sequelize-cli db:migrate:status   # inspect applied migrations
```

The application itself **never** calls `sequelize.sync()`. The schema exists only through migrations, including in tests (Jest's global setup runs the migrations against `TEST_DATABASE_URL`).

### Entity-relationship diagram

```mermaid
erDiagram
    USERS ||--o{ SERVICES : "provides"
    USERS ||--o{ AVAILABILITIES : "publishes"
    USERS ||--o{ BOOKINGS : "books (customer)"
    USERS ||--o{ BOOKINGS : "is assigned (provider)"
    SERVICES ||--o{ BOOKINGS : "is reserved in"

    USERS {
        int id PK
        varchar name "2..100 chars"
        varchar email UK "lower-case"
        varchar passwordHash "bcrypt"
        enum role "admin | provider | customer"
        timestamptz createdAt
        timestamptz updatedAt
    }

    SERVICES {
        int id PK
        varchar name
        int durationMinutes "1..1440"
        decimal price "10,2 >= 0"
        int providerId FK "users.id, RESTRICT"
        timestamptz createdAt
        timestamptz updatedAt
    }

    AVAILABILITIES {
        int id PK
        int providerId FK "users.id, CASCADE"
        int dayOfWeek "0=Sun .. 6=Sat (UTC)"
        time startTime "HH:mm UTC"
        time endTime "HH:mm or 24:00 UTC"
        timestamptz createdAt
        timestamptz updatedAt
    }

    BOOKINGS {
        int id PK
        int customerId FK "users.id, RESTRICT"
        int providerId FK "users.id, RESTRICT"
        int serviceId FK "services.id, RESTRICT"
        timestamptz startAt
        timestamptz endAt "startAt + duration"
        enum status "pending | confirmed | cancelled | completed"
        timestamptz createdAt
        timestamptz updatedAt
    }
```

A provider's weekly schedule is stored as one row per window in `availabilities` (for example Monday 09:00–12:00 and Monday 13:00–17:00 are two rows). `bookings` keeps `providerId` alongside `serviceId` so overlap checks, slot queries and role scoping are direct and indexed.

---

## Time and scheduling conventions

- **Everything is UTC.** Timestamps are stored as `timestamptz` and returned as ISO 8601 with `Z`. Every PostgreSQL session runs with `timezone=UTC`, and Sequelize uses `timezone: '+00:00'`.
- **Availability is a repeating UTC weekly schedule.** `dayOfWeek` follows JavaScript numbering: `0` = Sunday … `6` = Saturday. Times are 24-hour `HH:mm`.
- **`endTime: "24:00"` is allowed** for a window that runs to the end of the UTC day (stored as PostgreSQL `TIME` `24:00:00`, returned as `"24:00"`). It lets a provider publish a full-day window such as `00:00–24:00`.
- **`startAt` on booking creation** must be ISO 8601 with an explicit offset or `Z` (for example `2026-12-28T10:00:00.000Z` or `2026-12-28T12:00:00+02:00`). Offsets are normalised, so `12:00+02:00` is stored and returned as `10:00Z`.
- **A booking must fit inside a single window on the UTC day of `startAt`.** A booking cannot span midnight or cross a gap between windows.
- **Intervals are half-open `[start, end)`.** A booking ending at 10:00 does not conflict with one starting at 10:00.
- **`GET /providers/:id/slots?date=YYYY-MM-DD`** interprets `date` as a UTC calendar date.
- **Server clock.** "In the past" and the 2-hour cancellation window are evaluated against the server's clock (`Date.now()`).

---

## Roles and permissions

Three roles: `customer`, `provider`, `admin`. Public registration allows only `customer` and `provider`; asking for `admin` is a `400 VALIDATION_ERROR`. Admin accounts are created by the seed script.

| Endpoint | Public | Customer | Provider | Admin |
| --- | :---: | --- | --- | --- |
| `GET /health` | ✅ | ✅ | ✅ | ✅ |
| `POST /auth/register` | ✅ | — | — | — |
| `POST /auth/login` | ✅ | — | — | — |
| `GET /services` | — | ✅ | ✅ | ✅ |
| `POST /services` | — | ❌ | ✅ own only | ✅ any, `providerId` required |
| `PATCH /services/:id` | — | ❌ | ✅ own only | ✅ any |
| `DELETE /services/:id` | — | ❌ | ✅ own only | ✅ any |
| `GET /providers` | — | ✅ | ✅ | ✅ |
| `POST /providers` | — | ❌ | ❌ | ✅ |
| `PATCH /providers/:id` | — | ❌ | ❌ | ✅ |
| `DELETE /providers/:id` | — | ❌ | ❌ | ✅ |
| `PUT /providers/:id/availability` | — | ❌ | ✅ own only | ✅ any |
| `GET /providers/:id/slots` | — | ✅ | ✅ | ✅ |
| `POST /bookings` | — | ✅ | ❌ | ❌ |
| `GET /bookings` | — | own only | assigned only | all |
| `GET /bookings/:id` | — | own only | assigned only | any |
| `PATCH /bookings/:id/status` | — | ❌ | assigned only | any |
| `DELETE /bookings/:id` | — | own, ≥ 2 h before start | ❌ | any pending/confirmed (no 2 h limit) |

Legend: ✅ allowed · ❌ `403 FORBIDDEN` · — not applicable.

Authentication is `Authorization: Bearer <token>`. The JWT carries the user id as `sub` and the role, but `authenticate` re-reads the user from the database on every request so deleted accounts and role changes take effect immediately. Protected routes return `401 UNAUTHORIZED` when the header is missing, `401 INVALID_TOKEN` when it is malformed or the account no longer exists, and `401 TOKEN_EXPIRED` when it has expired.

---

## Business rules and how they are enforced

| # | Rule from the brief | Where and how it is enforced | Failure response |
| --- | --- | --- | --- |
| 1 | **No double booking** for the same provider | `createBooking` runs every check and the `INSERT` in one transaction. It first locks the provider's `users` row with `SELECT … FOR UPDATE`, then checks for an existing booking of that provider whose `[startAt, endAt)` overlaps the requested `[startAt, endAt)` and whose status is `pending`, `confirmed` or `completed`. Half-open intervals allow back-to-back bookings. Cancelled bookings do not block. Free-slot listing also excludes busy time. | `409 BOOKING_CONFLICT` |
| 2 | **Inside the provider's availability** | The booking must satisfy `windowStart <= startAt` and `endAt <= windowEnd` for one of the provider's windows on the UTC day of `startAt`. `endAt` is derived from the service duration, so a 60-minute service cannot start at 16:30 in a window ending 17:00. | `400 OUTSIDE_AVAILABILITY` |
| 3 | **Not in the past** | `startAt` is compared with `new Date()` inside the transaction, so a request that waited on a lock is still judged at insert time. `startAt` must be strictly later than now. | `400 START_TIME_IN_PAST` |
| 4 | **Server calculates `endAt`** | The Zod schema for `POST /bookings` is strict and accepts only `serviceId` and `startAt`; sending `endAt`, `status`, `customerId`, `providerId`, `durationMinutes` or any other field is rejected before the service layer runs. The server computes `endAt = startAt + service.durationMinutes` (from the database, re-read under a `SHARE` lock), takes `customerId` from the token, derives `providerId` from the service and always creates the booking as `pending`. Unknown fields are rejected on every endpoint, not just this one. | `400 VALIDATION_ERROR` |
| 5 | **Customers may cancel only up to 2 hours before start** | `DELETE /bookings/:id` is soft cancellation (status becomes `cancelled`, the row stays for history). A customer may cancel only their own booking (ownership checked first → `403`), only while it is `pending` or `confirmed` (otherwise `409 INVALID_STATUS_TRANSITION`), and only when at least 120 minutes remain before `startAt`. Admins may cancel any `pending`/`confirmed` booking without the 2-hour restriction; the window protects customers, not administrators. | `400 CANCELLATION_WINDOW_PASSED` |
| 6 | **Providers manage only their own bookings** | Only the provider assigned to the booking (`booking.providerId === actor.id`) or an admin may call `PATCH /bookings/:id/status`. Another provider gets `403 FORBIDDEN` and the booking is unchanged. The same ownership principle protects services and availability schedules. | `403 FORBIDDEN` |
| 7 | **Only valid status transitions** | State machine: `pending → confirmed → completed`; `pending → cancelled`; `confirmed → cancelled`. `completed` and `cancelled` are terminal: no re-opening, no cancelling a completed booking, no re-confirming. Any other request (including setting the same status twice) is refused with details of the allowed transitions. Status changes lock the booking row `FOR UPDATE` so concurrent transitions cannot both pass validation. | `409 INVALID_STATUS_TRANSITION` |
| 8 | **Free slots only** | `GET /providers/:id/slots` generates candidate start times every 30 minutes from the start of each window. A candidate is returned only if the whole `[startAt, startAt + duration)` fits inside that window, starts in the future, and does not overlap any `pending`, `confirmed` or `completed` booking for the provider. `cancelled` bookings release their time. The duration is the `serviceId` service's `durationMinutes`, or 30 minutes when `serviceId` is omitted. | Busy, past or too-late candidates are simply omitted from `slots` |

Additional integrity rules:

- Deleting a service that has any booking (even a cancelled one) returns `409 SERVICE_HAS_BOOKINGS`; the service can still be updated. This keeps historical bookings readable.
- Deleting a provider that owns services or bookings returns `409 PROVIDER_HAS_DEPENDENCIES`. A provider with no services or bookings is deleted, and their availability rows are removed by `ON DELETE CASCADE`.
- A service's `providerId` cannot be changed after creation (`PATCH /services/:id` rejects it).
- Availability windows for the same provider and day may not overlap (`400 OVERLAPPING_AVAILABILITY`); touching windows such as `09:00–12:00` and `12:00–17:00` are allowed.

---

## API reference

### Conventions

- **Base URL:** `http://localhost:3000` locally (no `/api` prefix, so paths match the brief exactly).
- **Content type:** `application/json` for requests with bodies.
- **Authentication:** `Authorization: Bearer <JWT>` on every endpoint except `POST /auth/register`, `POST /auth/login` and `GET /health`.
- **IDs:** positive integers in the URL; anything else is `400 VALIDATION_ERROR`.
- **Unknown fields** in bodies or query strings are rejected with `400 VALIDATION_ERROR`.
- **Pagination** (list endpoints): `page` ≥ 1 (default `1`), `limit` 1–100 (default `20`). Response metadata: `{ "page", "limit", "total", "totalPages" }`, with `totalPages: 0` when there are no results.
- **Timestamps** in responses are ISO 8601 UTC strings.

### Error format

Every error, including 404s, malformed JSON and unexpected failures, uses the same envelope:

```json
{
  "error": {
    "code": "BOOKING_CONFLICT",
    "message": "The requested time overlaps with an existing booking for this provider.",
    "details": { }
  }
}
```

`details` is optional. For validation errors it is an array of `{ "path", "message" }`:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      { "path": "providerId", "message": "providerId is required when an admin creates a service." }
    ]
  }
}
```

In non-production environments a `500` also includes a short `error.hint` with the underlying message (never a stack trace).

### Error codes

| HTTP | `error.code` | Typical cause |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Zod validation failed, unknown field, wrong type, invalid date/enum, `admin` role requested on public registration, admin omitted `providerId` when creating a service |
| 400 | `INVALID_JSON` | Malformed JSON body |
| 400 | `START_TIME_IN_PAST` | `startAt` is now or earlier |
| 400 | `OUTSIDE_AVAILABILITY` | Booking does not fit inside one UTC availability window |
| 400 | `OVERLAPPING_AVAILABILITY` | Two availability windows overlap on the same day |
| 400 | `INVALID_PROVIDER` | Admin targeted a user who is not a provider when creating a service |
| 400 | `CANCELLATION_WINDOW_PASSED` | Customer tried to cancel with less than 2 hours before `startAt` |
| 401 | `UNAUTHORIZED` | Missing or malformed `Authorization` header |
| 401 | `INVALID_TOKEN` | Token signature invalid or account no longer exists |
| 401 | `TOKEN_EXPIRED` | JWT has expired |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password on login |
| 403 | `FORBIDDEN` | Role not allowed, or acting on another provider's/customer's resource |
| 404 | `ROUTE_NOT_FOUND` | Unknown route |
| 404 | `SERVICE_NOT_FOUND` | Unknown service, or service does not belong to the provider in a slot query |
| 404 | `PROVIDER_NOT_FOUND` | Unknown id, or the user is not a provider |
| 404 | `BOOKING_NOT_FOUND` | Unknown booking id |
| 409 | `EMAIL_TAKEN` | Email already registered |
| 409 | `BOOKING_CONFLICT` | Overlaps an existing active booking for the provider |
| 409 | `INVALID_STATUS_TRANSITION` | Transition not allowed by the state machine |
| 409 | `SERVICE_HAS_BOOKINGS` | Tried to delete a service that has bookings |
| 409 | `PROVIDER_HAS_DEPENDENCIES` | Tried to delete a provider that has services or bookings |
| 409 | `CONFLICT` / `RESOURCE_IN_USE` | Database uniqueness / foreign-key safety nets |
| 413 | `PAYLOAD_TOO_LARGE` | Request body above 100 kB |
| 500 | `INTERNAL_SERVER_ERROR` | Unexpected server error (details are logged, not returned) |
| 503 | `DATABASE_UNAVAILABLE` | `GET /health` could not reach the database |

401/403/404 precedence: protected routes authenticate first (401), then check the role (403), then validate input (400), then load the resource (404) and check ownership (403). For `DELETE /bookings/:id`, ownership is checked before status and the cancellation window.

---

### `GET /health`

Public liveness/readiness probe.

**200 OK**

```json
{
  "status": "ok",
  "database": "connected",
  "timestamp": "2026-12-21T10:42:10.189Z"
}
```

Returns `503` with `{ "error": { "code": "DATABASE_UNAVAILABLE", "message": "Database connection failed." } }` when the database is unreachable.

---

### `POST /auth/register`

Public. Creates a `customer` (default) or `provider` account and returns a token.

**Body**

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | required, trimmed, 2–100 characters |
| `email` | string | required, valid email, lower-cased, unique |
| `password` | string | required, 8–72 characters |
| `role` | string | optional, `customer` (default) or `provider`; `admin` is rejected |

```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Amaka Obi","email":"amaka@example.com","password":"StrongPass123!","role":"customer"}'
```

**201 Created**

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": 3,
    "name": "Amaka Obi",
    "email": "amaka@example.com",
    "role": "customer",
    "createdAt": "2026-12-21T10:45:00.000Z"
  }
}
```

Errors: `400 VALIDATION_ERROR` (including `role: "admin"`), `409 EMAIL_TAKEN`.

---

### `POST /auth/login`

Public. Exchanges credentials for a JWT.

**Body:** `{ "email": "...", "password": "..." }`

**200 OK** – same shape as registration (`token` + `user`).

Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (identical response for unknown email and wrong password).

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"patient@clinic.test","password":"CustomerPass123!"}'
```

---

### `GET /services`

Any authenticated user. Lists services with their provider summary, ordered by `id`.

**Query:** `page`, `limit`, `providerId` (optional positive integer).

**200 OK**

```json
{
  "services": [
    {
      "id": 1,
      "name": "General Consultation",
      "durationMinutes": 30,
      "price": 50,
      "providerId": 2,
      "createdAt": "2026-12-21T10:45:00.000Z",
      "updatedAt": "2026-12-21T10:45:00.000Z",
      "provider": { "id": 2, "name": "Dr. Ada Okafor" }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

`price` is returned as a JSON number rounded to 2 decimals.

---

### `POST /services`

Provider or admin.

**Body**

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | required, trimmed, 1–120 characters |
| `durationMinutes` | integer | required, 1–1440 |
| `price` | number | required, ≥ 0, at most 2 decimal places, ≤ 9999999.99 (JSON number, not a string) |
| `providerId` | integer | **provider:** omit it or send your own id; sending another provider's id is `403`. **admin:** required. |

```bash
curl -X POST http://localhost:3000/services \
  -H "Authorization: Bearer $PROVIDER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Dental Check-up","durationMinutes":45,"price":49.5}'
```

**201 Created** – `{ "service": { id, name, durationMinutes, price, providerId, createdAt, updatedAt, provider: { id, name } } }`

Errors: `400 VALIDATION_ERROR`, `400 INVALID_PROVIDER` (admin chose a non-provider user), `403 FORBIDDEN`, `404 PROVIDER_NOT_FOUND`.

---

### `PATCH /services/:id`

Owning provider or admin. Send at least one of `name`, `durationMinutes`, `price`. `providerId` is not accepted.

**200 OK** – `{ "service": { ... } }` with the same shape as creation.

Errors: `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 SERVICE_NOT_FOUND`.

---

### `DELETE /services/:id`

Owning provider or admin.

**204 No Content** on success. Errors: `403 FORBIDDEN`, `404 SERVICE_NOT_FOUND`, `409 SERVICE_HAS_BOOKINGS`.

---

### `GET /providers`

Any authenticated user. Directory of provider accounts (no emails or hashes), ordered by name.

**200 OK**

```json
{
  "providers": [
    { "id": 2, "name": "Dr. Ada Okafor", "createdAt": "2026-12-21T10:45:00.000Z" }
  ]
}
```

---

### `POST /providers` *(admin)*

Creates a provider account directly. Body: `name` (2–100), `email`, `password` (8–72). No `role` field is accepted.

**201 Created** – `{ "provider": { id, name, email, role: "provider", createdAt } }`

Errors: `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `409 EMAIL_TAKEN`.

---

### `PATCH /providers/:id` *(admin)*

Updates a provider's `name`, `email` and/or `password` (at least one). The target must be a provider.

**200 OK** – `{ "provider": { ... } }`. Errors: `400`, `403`, `404 PROVIDER_NOT_FOUND`, `409 EMAIL_TAKEN`.

---

### `DELETE /providers/:id` *(admin)*

Deletes a provider who has no services and no bookings; their availability rows cascade-delete.

**204 No Content.** Errors: `400`, `403`, `404 PROVIDER_NOT_FOUND`, `409 PROVIDER_HAS_DEPENDENCIES`.

---

### `PUT /providers/:id/availability`

Owning provider or admin. **Replaces the provider's entire weekly schedule atomically** — windows not included in the request are removed, and `availability: []` clears the schedule.

**Body**

```json
{
  "availability": [
    { "dayOfWeek": 1, "startTime": "09:00", "endTime": "12:00" },
    { "dayOfWeek": 1, "startTime": "13:00", "endTime": "17:00" },
    { "dayOfWeek": 6, "startTime": "00:00", "endTime": "24:00" }
  ]
}
```

| Field | Type | Rules |
| --- | --- | --- |
| `dayOfWeek` | integer | required, 0 (Sunday) – 6 (Saturday), UTC |
| `startTime` | string | required, `HH:mm` from `00:00` to `23:59` |
| `endTime` | string | required, `HH:mm` or `24:00`, strictly later than `startTime` |

At most 50 windows per request. Windows for the same day may touch but not overlap (`OVERLAPPING_AVAILABILITY`). Validation of overlap happens before the transaction, so a rejected request never alters the saved schedule.

**200 OK** (sorted by `dayOfWeek`, `startTime`)

```json
{
  "providerId": 2,
  "availability": [
    {
      "id": 15,
      "providerId": 2,
      "dayOfWeek": 1,
      "startTime": "09:00",
      "endTime": "12:00",
      "createdAt": "2026-12-21T11:00:00.000Z",
      "updatedAt": "2026-12-21T11:00:00.000Z"
    }
  ]
}
```

Errors: `400 VALIDATION_ERROR`, `400 OVERLAPPING_AVAILABILITY`, `403 FORBIDDEN`, `404 PROVIDER_NOT_FOUND`.

---

### `GET /providers/:id/slots?date=YYYY-MM-DD[&serviceId=<id>]`

Any authenticated user. Returns bookable start times for one UTC date.

**Query**

| Param | Required | Description |
| --- | --- | --- |
| `date` | yes | Real calendar date `YYYY-MM-DD`, interpreted in UTC |
| `serviceId` | no | A service belonging to this provider. Sets slot duration and length. Without it, slots default to 30 minutes. |

**Algorithm:** for each availability window on that UTC weekday, candidate starts are generated every 30 minutes from `window.start` while `candidate + duration <= window.end`. A candidate is kept when it starts strictly in the future and does not overlap any booking of this provider with status `pending`, `confirmed` or `completed`. Duplicate starts across touching windows are de-duplicated; results are sorted ascending.

**200 OK**

```json
{
  "providerId": 2,
  "date": "2026-12-23",
  "timezone": "UTC",
  "serviceId": 2,
  "durationMinutes": 60,
  "slots": [
    { "startAt": "2026-12-23T09:00:00.000Z", "endAt": "2026-12-23T10:00:00.000Z" },
    { "startAt": "2026-12-23T09:30:00.000Z", "endAt": "2026-12-23T10:30:00.000Z" }
  ]
}
```

Without `serviceId`, `serviceId` is `null` and `durationMinutes` is `30`. When no schedule exists for that weekday (or all slots are taken/past), `slots` is `[]`.

Errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `404 PROVIDER_NOT_FOUND`, `404 SERVICE_NOT_FOUND` (unknown service, or service belongs to another provider).

---

### `POST /bookings`

Customers only. Creates a `pending` booking.

**Body (strict — no other fields allowed)**

```json
{
  "serviceId": 2,
  "startAt": "2026-12-23T09:00:00.000Z"
}
```

- `serviceId`: positive integer.
- `startAt`: ISO 8601 date-time with an offset or `Z`. Offsets are converted to UTC.
- Any extra field (`endAt`, `status`, `customerId`, `providerId`, …) → `400 VALIDATION_ERROR`.
- `customerId` is taken from the token; `providerId` is the service's provider; `status` is always `pending`; `endAt` is computed as `startAt + service.durationMinutes`.

**201 Created**

```json
{
  "booking": {
    "id": 10,
    "customerId": 3,
    "providerId": 2,
    "serviceId": 2,
    "startAt": "2026-12-23T09:00:00.000Z",
    "endAt": "2026-12-23T10:00:00.000Z",
    "status": "pending",
    "createdAt": "2026-12-21T11:05:00.000Z",
    "updatedAt": "2026-12-21T11:05:00.000Z",
    "customer": { "id": 3, "name": "Amaka Obi", "email": "amaka@example.com" },
    "provider": { "id": 2, "name": "Dr. Ada Okafor", "email": "dr.ada@clinic.test" },
    "service": { "id": 2, "name": "Extended Health Screening", "durationMinutes": 60, "price": 90, "providerId": 2 }
  }
}
```

**Errors**

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Missing/invalid fields, extra fields, `startAt` without offset/Z, wrong types |
| 400 | `START_TIME_IN_PAST` | `startAt` is not in the future |
| 400 | `OUTSIDE_AVAILABILITY` | `[startAt, endAt)` does not fit inside one availability window for that UTC day |
| 401 | `UNAUTHORIZED` / `INVALID_TOKEN` / `TOKEN_EXPIRED` | Not logged in |
| 403 | `FORBIDDEN` | Caller is a provider or admin |
| 404 | `SERVICE_NOT_FOUND` | Unknown `serviceId` |
| 409 | `BOOKING_CONFLICT` | Overlaps a `pending`, `confirmed` or `completed` booking for the same provider |

Check order inside the transaction: provider exists → service re-read → start in future → `endAt` computed → inside availability → no overlap → insert.

---

### `GET /bookings`

Any authenticated user; results are scoped by role.

**Query:** `status` (`pending`, `confirmed`, `cancelled`, `completed`), `from` and `to` (ISO 8601 with offset/Z, inclusive `startAt` range; `from <= to` required), `page`, `limit`.

Ordered by `startAt` ascending, then `id` ascending. Each booking has the nested `customer`, `provider` and `service` shape shown above.

- **Customer:** only bookings where `customerId` is their own id, regardless of query parameters.
- **Provider:** only bookings where `providerId` is their own id.
- **Admin:** all bookings.

**200 OK**

```json
{
  "bookings": [ { "id": 10, "...": "..." } ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Errors: `400 VALIDATION_ERROR` (unknown status, bad date, `from > to`, `page`/`limit` out of range, unknown query field), `401`.

---

### `GET /bookings/:id`

Owning customer, assigned provider or admin. Anyone else gets `403 FORBIDDEN`.

**200 OK** – `{ "booking": { ...with customer, provider and service } }`

Errors: `400 VALIDATION_ERROR` (non-numeric id), `401`, `403 FORBIDDEN`, `404 BOOKING_NOT_FOUND`.

---

### `PATCH /bookings/:id/status`

Assigned provider or admin.

**Body:** `{ "status": "confirmed" }` (one of `pending`, `confirmed`, `cancelled`, `completed`; no other fields).

Allowed transitions:

| Current | Allowed next |
| --- | --- |
| `pending` | `confirmed`, `cancelled` |
| `confirmed` | `completed`, `cancelled` |
| `completed` | none (terminal) |
| `cancelled` | none (terminal) |

**200 OK** – `{ "booking": { ... } }` with the new status. When a booking becomes `confirmed`, the mock notification service logs a confirmation "email" (silent in tests).

**Errors**

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Missing/invalid `status`, extra fields, invalid id |
| 401 | `UNAUTHORIZED` / … | Not logged in |
| 403 | `FORBIDDEN` | Customer, or a provider who is not assigned to this booking |
| 404 | `BOOKING_NOT_FOUND` | Unknown id |
| 409 | `INVALID_STATUS_TRANSITION` | Any transition not in the table, including a no-op. `details` gives `{ from, to, allowedTransitions }`. |

```json
{
  "error": {
    "code": "INVALID_STATUS_TRANSITION",
    "message": "Cannot change booking status from 'pending' to 'completed'.",
    "details": { "from": "pending", "to": "completed", "allowedTransitions": ["confirmed", "cancelled"] }
  }
}
```

---

### `DELETE /bookings/:id`

Customer (own booking only) or admin. **Soft cancellation:** sets `status` to `cancelled` and keeps the row.

- Customer: ownership is checked first (`403`), then the booking must be `pending` or `confirmed` (`409`), then at least **2 hours** must remain before `startAt` (`400 CANCELLATION_WINDOW_PASSED`).
- Admin: may cancel any `pending` or `confirmed` booking at any time before or even after the 2-hour threshold; a `completed` or already `cancelled` booking is still `409 INVALID_STATUS_TRANSITION`.
- Cancelled time is immediately bookable again and reappears in free slots.

**200 OK**

```json
{ "booking": { "id": 10, "status": "cancelled", "...": "..." } }
```

**Errors:** `400 VALIDATION_ERROR`, `400 CANCELLATION_WINDOW_PASSED`, `401`, `403 FORBIDDEN`, `404 BOOKING_NOT_FOUND`, `409 INVALID_STATUS_TRANSITION`.

---

## Concurrency and transactions

Booking creation must be correct when several customers click "Book" at the same instant. The implementation relies on PostgreSQL row locking rather than an in-memory check:

1. Before the transaction, the service is looked up only to find the provider id (fast `404` for unknown services).
2. Inside a single transaction, the first statement locks the provider's row in `users` with `SELECT … FOR UPDATE`. Every booking attempt for that provider now queues behind the lock holder.
3. The service row is re-read with `FOR SHARE`, keeping its `durationMinutes` and `providerId` stable while the transaction runs and preventing a concurrent service update or delete from interleaving.
4. Rules 3, 2 and 1 are evaluated (future, inside availability, overlap query using half-open intervals) and the booking is inserted.
5. The transaction commits and releases the provider lock. The next waiter now runs its overlap query under PostgreSQL's default `READ COMMITTED` isolation, **sees the committed booking**, finds a conflict and returns `409 BOOKING_CONFLICT`. Nothing is inserted.

Because the lock is on the provider's row and is always taken before the service row, attempts for the same provider serialize cleanly, attempts for different providers run in parallel, and no deadlock cycle can form with service updates/deletes (which only lock the service row).

The same pattern protects the other write paths:

- `PUT /providers/:id/availability` locks the provider row before deleting and re-inserting windows, so two concurrent schedule replacements cannot interleave into a mixed schedule.
- `PATCH /bookings/:id/status` and `DELETE /bookings/:id` lock the booking row `FOR UPDATE`, so two simultaneous status changes validate against the same current status and only one can win.
- `PATCH`/`DELETE /services/:id` lock the service row and count bookings; a foreign-key violation is also translated to `409 SERVICE_HAS_BOOKINGS` as a safety net.
- Registration and provider creation handle the unique-email race by translating the database unique violation to `409 EMAIL_TAKEN`.

**Test proof:** `tests/concurrency.test.js` sends two identical booking requests with `Promise.all` (neither awaited first) and asserts that the statuses sort to `[201, 409]`, the loser receives `BOOKING_CONFLICT`, exactly one row exists for that provider/time, and the slot is no longer offered. A second test races requests with different services and overlapping (not identical) intervals three times and asserts one winner per race with no overlapping rows in the database.

---

## Testing

### Running the suite

1. Make sure `.env` contains `TEST_DATABASE_URL` pointing at a dedicated test database.
2. Run:

```bash
npm test               # jest --runInBand
npm run test:watch     # watch mode
```

Jest runs suites sequentially (`maxWorkers: 1`, `--runInBand`) because they share one test database. How the test environment is isolated:

- `tests/setupEnv.js` loads `.env`, then forces `NODE_ENV=test`, replaces `DATABASE_URL` with `TEST_DATABASE_URL`, and sets a test-only `JWT_SECRET`, `BCRYPT_ROUNDS=4` and `SEED_DEMO_DATA=false`. The application can never reach the development or production database from tests.
- `tests/globalSetup.js` applies all migrations to the test database (so tests run against the real migrated schema).
- `beforeEach` truncates `bookings`, `availabilities`, `services` and `users` with `RESTART IDENTITY CASCADE`.
- Tests call the real Express app through Supertest — no mocking of controllers, services or the database.

### Coverage (6 suites, 67 tests)

| Suite | What it covers |
| --- | --- |
| `auth.test.js` | Health check, registration defaults/roles, password hashing and JWT payload, admin self-registration rejection, validation, case-insensitive duplicate email, login success/failure with identical error messages, missing/malformed/invalid/expired token handling, role guard `403`, unknown route `404` shape, malformed JSON `400` |
| `providers.test.js` | Provider directory privacy and auth, admin create/update/delete, login with new credentials, duplicate emails, role restrictions, cascade-clear of availability, blocking deletion when services exist |
| `services.test.js` | Listing with provider summary, pagination and `providerId` filter, provider-owns-service creation, admin creation with required `providerId`, all validation rules, PATCH ownership and admin override, no reassignment, delete ownership, `409 SERVICE_HAS_BOOKINGS` including cancelled history |
| `availability.test.js` | Atomic replacement, sorting, clearing, roles, 13 validation cases, overlap vs touching windows, `24:00`, slot generation cadence and window boundaries, default vs service durations, foreign-service 404, busy-slot exclusion and release on cancellation, past slots omitted, query validation |
| `bookings.test.js` | Server-calculated `endAt`, rejection of every server-controlled field, offset normalisation, all overlap shapes and touching edges, cancelled vs completed occupancy, availability boundaries and lunch gaps, past rejection, customer-only creation and validation, role-scoped listing, filters and pagination, get-by-id permissions, status machine (all valid and invalid transitions), provider ownership, 2-hour cancellation window, ownership precedence, admin override and terminal-state conflicts |
| `concurrency.test.js` | Two simultaneous identical booking requests → one `201`, one `409 BOOKING_CONFLICT`, one row, slot gone; simultaneous overlapping bookings with different services → one winner per race |

Tests use relative dates (for example "three days from now at 10:00 UTC") and a full-week `00:00–24:00` availability fixture, so they are not tied to a particular calendar date or time of day. The "past slots" and "within two hours" tests compute their times relative to `Date.now()`.

---

## Postman collection

Import [`postman/Booking-System-API.postman_collection.json`](postman/Booking-System-API.postman_collection.json) into Postman (or run it with Newman).

**Collection variables**

| Variable | Initial value | Notes |
| --- | --- | --- |
| `baseUrl` | `http://localhost:3000` | Change to your deployed URL |
| `adminEmail` | `admin@clinic.test` | Must match the seeded admin |
| `adminPassword` | `change-me-now-123` | **Set this to the `ADMIN_PASSWORD` from your `.env`** (or your deployed admin password) before running |
| `customerPassword`, `secondCustomerPassword` | `CustomerPass123!` | Passwords used when registering fresh test customers |
| `providerPassword` | `ProviderPass123!` | Password used when registering a fresh test provider |
| `customerEmail`, `providerEmail`, `managedProviderEmail`, IDs, tokens, `slotDate`, `slotStartAt`, booking IDs | empty | Filled automatically by pre-request and test scripts |

**How the flow works**

The collection is designed to be run top to bottom (Collection Runner or Newman) against a freshly migrated and seeded database. Each run registers brand-new customer and provider accounts using `Date.now()` in the email, so the collection can be re-run against the same database without duplicate-email errors. Tokens and ids are captured into collection variables by test scripts. The admin login uses `adminEmail`/`adminPassword`.

Folders and requests (43 requests, 59 assertions):

1. **Health** – `GET /health`.
2. **Auth** – register customer, second customer and provider; verify public admin registration is rejected (`400`); log in as admin, customer and provider; verify a wrong password returns `401 INVALID_CREDENTIALS`.
3. **Providers** – list providers as a customer, admin creates/updates/deletes a disposable provider, customer forbidden (`403`).
4. **Services** – provider creates a service (becomes `serviceId`), admin creates a disposable service for that provider, list services, provider updates own service, admin updates any service, customer forbidden (`403`), admin deletes the disposable service.
5. **Availability and slots** – provider publishes 09:00–17:00 UTC for all seven weekdays (computes `slotDate` two UTC days ahead), customer forbidden from editing (`403`), fetch free slots for the service (captures `slotStartAt`).
6. **Bookings** – create booking (`201`, pending, checks `endAt - startAt`); second customer booking the same slot (`409 BOOKING_CONFLICT`); client-supplied `endAt` rejected (`400`); list bookings as customer, provider and admin (with `status`, `page`, `limit` filters); get booking as owner; another customer forbidden (`403`); customer cannot change status (`403`); provider confirms then completes; completed booking cannot be cancelled (`409 INVALID_STATUS_TRANSITION`); fetch next free slot; create and cancel a second booking as the customer; confirm the cancelled slot is offered again; create and decline a third booking as the provider; admin views the completed booking.

**Run from the command line with Newman**

```bash
npm install --no-save newman
npx newman run postman/Booking-System-API.postman_collection.json \
  --env-var "baseUrl=http://localhost:3000" \
  --env-var "adminEmail=admin@clinic.test" \
  --env-var "adminPassword=<your ADMIN_PASSWORD>"
```

The collection was verified this way against the local API: 43 requests, 59 assertions, 0 failures.

---

## Deployment

Deployment has **not** been performed for this submission because no hosting/database credentials were available. Choose one of the options below; each takes only a few minutes.

### Option A — Render Blueprint (recommended, infrastructure as code)

The included [`render.yaml`](render.yaml) defines a free PostgreSQL database and a Node web service.

1. Push this repository to GitHub or GitLab (make sure `.env` is **not** committed — it is gitignored).
2. In the Render dashboard choose **New + → Blueprint** and select the repository.
3. Render reads `render.yaml`. When prompted, supply:
   - `ADMIN_PASSWORD` – a strong password for the seeded admin (`sync: false` marks it as a secret you enter in the dashboard);
   - optionally change `ADMIN_EMAIL` from `admin@example.com` to your preferred admin address.
4. Render generates `JWT_SECRET`, injects `DATABASE_URL` from the created database, runs `npm ci`, then starts the service with `npm start`. `npm start` applies pending migrations, runs the idempotent seed (creating the admin if missing) and starts the API, so every deploy is safe to repeat.
5. Wait for the health check at `/health` to pass. The service URL (`https://<service-name>.onrender.com`) is shown in the dashboard.
6. Verify:

   ```bash
   curl https://<service-name>.onrender.com/health
   curl -X POST https://<service-name>.onrender.com/auth/login \
     -H "Content-Type: application/json" \
     -d '{"email":"<ADMIN_EMAIL>","password":"<ADMIN_PASSWORD>"}'
   ```

Notes:

- `render.yaml` sets `DB_SSL=false` because Render's internal same-region database URL does not require SSL. If you point `DATABASE_URL` at an external database that requires SSL, set `DB_SSL=true` (and `DB_SSL_REJECT_UNAUTHORIZED=false` only if its certificate is not trusted by Node).
- `SEED_DEMO_DATA=false` in the blueprint so the demo provider/customer passwords are not created in production.
- Free instance plans may spin down when idle; the first request after idling is slower. Adjust `plan` in `render.yaml` if you need always-on instances.
- If you prefer manual setup instead of a Blueprint: create a PostgreSQL instance, create a Web Service from the repository with build command `npm ci` and start command `npm start`, set the environment variables from [Environment variables](#environment-variables) (`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `DB_SSL=true` only if your database URL requires SSL), and set the health check path to `/health`.

### Option B — Railway (or any Node host)

1. Create a project, add a PostgreSQL database and a service from this repository.
2. Set the service variables: `NODE_ENV=production`, `DATABASE_URL` (from the Railway database), `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Railway usually injects `PORT`; the app reads it automatically.
3. Use the start command `npm start` (it applies migrations and the idempotent seed automatically).
4. Expose the service (Railway can generate a public domain) and check `GET /health`.

### Option C — Docker (any container host)

The included [`Dockerfile`](Dockerfile) builds a production image running as the non-root `node` user with production dependencies only (Umzug is a runtime dependency so migrations work without dev dependencies). Its default command runs migrations, the idempotent seed and then `exec node src/server.js` so platform shutdown signals reach the graceful shutdown handler.

```bash
docker build -t clinic-booking-api .
docker run --rm -p 3000:3000 --env-file .env clinic-booking-api
```

The database in `DATABASE_URL` must be reachable from inside the container. On Docker Desktop, `host.docker.internal` resolves to the host, so a local database URL would look like `postgres://postgres:postgres@host.docker.internal:5432/booking_api` (remember `DB_SSL=false`). In production, pass a hosted `DATABASE_URL` and the other variables with `-e` or your platform's secret manager. Assuming a single instance, the container migrates on start; for multiple replicas, run `npm run db:migrate` and `npm run db:seed` once as a separate release/pre-deploy step and change the service command to `npm run start:server`.

### After deploying

- Update the **Postman** `baseUrl` variable to the deployed URL and run the collection against it (or at least `GET /health` and `POST /auth/login`).
- Put the live URL in the [Live deployment status](#live-deployment-status) section of this README.
- Use a strong `ADMIN_PASSWORD` before the first seed, and keep `JWT_SECRET` and `DATABASE_URL` in the platform's secret store — never in the repository.
- Set `CORS_ORIGIN` to your front-end origin(s) if browsers will call the API directly.
- Optional: run the Jest suite in CI against a PostgreSQL service container with `TEST_DATABASE_URL` set.

---

## Assumptions and design decisions

- **Clinic domain skin.** Providers are doctors/clinicians, services are consultations or screenings, bookings are appointments. The API itself is generic enough for any appointment domain.
- **Root-mounted routes.** Paths match the brief exactly, with no `/api` prefix. `/health` and the admin provider-management endpoints are additive.
- **All times are UTC.** No per-provider or per-customer timezone conversion is attempted; availability is a repeating UTC weekly schedule. A client converts local times to UTC before calling the API. This is the simplest consistent interpretation of the brief's `dayOfWeek`/`HH:mm` availability model and `date=YYYY-MM-DD` slot query.
- **Availability is replaced, never patched.** `PUT /providers/:id/availability` sends the complete weekly schedule, which makes bulk edits atomic and avoids partial-schedule ambiguity. Empty windows are allowed and mean "not bookable".
- **Slot cadence.** Candidates start every 30 minutes from each window's start, even when the service is longer than 30 minutes (e.g. a 90-minute service in 09:00–11:00 yields starts at 09:00 and 09:30). This gives clients more flexibility than stepping by the service duration. A slot must finish within the same window.
- **Half-open intervals.** `[start, end)` semantics allow back-to-back bookings and touching availability windows; all overlap checks use `existing.startAt < new.endAt AND existing.endAt > new.startAt`.
- **Soft cancellation.** `DELETE /bookings/:id` cancels rather than deletes, preserving history and keeping `GET /bookings/:id` meaningful. Only `cancelled` bookings release time; `completed` bookings still occupy their interval.
- **Admin override on cancellation.** The 2-hour window is a customer rule. Admins can cancel any `pending`/`confirmed` booking without it, which is useful for clinic staff handling exceptions. Admin actions still obey the state machine (`completed`/`cancelled` cannot be cancelled).
- **Price is stored as `DECIMAL(10,2)`** and returned as a number rounded to two decimals. API input must be a JSON number with at most two decimal places (strings are rejected rather than coerced, to keep validation strict).
- **No hard deletes for referenced records.** Services with bookings and providers with services/bookings are protected with `409` responses so historical data never breaks. A service's owner cannot be reassigned.
- **Admins are never self-registered.** They come from the idempotent seed script (`ADMIN_*`) or from an existing admin. Public registration allows only `customer` and `provider`.
- **JWT payload** carries only the user id (`sub`) and role plus standard claims. The database is the source of truth for the current role and account existence on every request.
- **No refresh tokens, password reset or email verification** — not required by the brief; confirmation emails are mocked in `notifications.service.js`.
- **No `sequelize.sync()` anywhere.** Schema creation and teardown happen exclusively through migrations, in development, tests and deployment.
- **Optional admin provider endpoints** (`GET/POST/PATCH/DELETE /providers`) were added because public registration lets anyone create a provider, so admins need a way to correct or remove provider accounts. They are additive and do not change any required route.

---

## Optional extras

Implemented beyond the minimum brief:

- **Admin provider management** (`GET /providers`, `POST /providers`, `PATCH /providers/:id`, `DELETE /providers/:id`).
- **Booking list filters and pagination** (`status`, `from`, `to`, `page`, `limit`) on `GET /bookings` and pagination/`providerId` filter on `GET /services`.
- **Mock confirmation email** logged by `src/services/notifications.service.js` when a booking is confirmed (disabled under `NODE_ENV=test`).
- **Health endpoint** (`GET /health`) that checks the database, used as the deployment health check.
- **Operational hardening**: graceful shutdown on `SIGTERM`/`SIGINT`, Helmet, CORS allowlist, JSON size limit, validated environment configuration, consistent 404 and error envelopes.
- **Deployment assets**: `Dockerfile`, `.dockerignore`, `render.yaml`.
- **Re-runnable Postman flow** with automatic token/id/slot capture and test assertions in every request.

---

## Submission checklist

| Deliverable | Status |
| --- | --- |
| Working REST API with all required endpoints | ✅ In repository |
| PostgreSQL + Sequelize models + migrations (no manual table creation) | ✅ 4 migrations, verified `up` and `down` via `db:reset` |
| JWT auth + role-based authorization (`admin`, `provider`, `customer`) | ✅ |
| Zod validation on every endpoint | ✅ Body, params and query |
| Consistent error format `400/401/403/404/409` | ✅ Central error handler with stable codes |
| 8 business rules enforced | ✅ See [mapping table](#business-rules-and-how-they-are-enforced) |
| Concurrency-safe booking (transaction + row lock, `409` to the loser) | ✅ `SELECT … FOR UPDATE` on the provider row |
| Jest + Supertest tests, at least 3 including simultaneous double booking | ✅ 6 suites, 67 tests |
| `README.md` | ✅ This file |
| `.env.example` committed, `.env` gitignored | ✅ `.gitignore` excludes `.env` and `.env.*` except `.env.example` |
| Postman collection | ✅ `postman/Booking-System-API.postman_collection.json` (43 requests, 59 assertions) |
| Clear Git history | ✅ See `git log` in the repository |
| **Deployed URL** | ⏳ **Manual step** — see [Deployment](#deployment); no hosting credentials were available in the build environment |

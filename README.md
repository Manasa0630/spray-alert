# Spray Alert

**Spray Alert** is a backend agricultural decision-support system and admin dashboard that helps arecanut farmers in coastal Karnataka identify potentially suitable dry-weather windows for applying **Koleroga (fruit rot)** preventive sprays.

Farmers register through a Telegram bot, share their plantation GPS location, record their last confirmed spray date (or mark **"Not sprayed yet this season"**), and receive timely alerts in **English** or **Kannada**.

> **Disclaimer:** Weather forecasts are inherently uncertain and all spray interval / rain thresholds in `backend/src/config/sprayRules.js` are provisional software assumptions—not validated agricultural recommendations. Confirm local conditions and consult your agricultural officer or Krishi Vigyan Kendra (KVK) before spraying.

---

## 1. Main Features

- **Pure, decoupled rules engine** (`backend/src/rules/sprayRulesEngine.js`) separating spray-due calculation from dry-window detection.
- **7-day lookahead & "Due, no dry window yet" alerts:** Starts looking for dry windows 7 days before the due date. If due/near-due with no suitable window forecast, sends a reminder at most once every 3 days.
- **"Not sprayed yet this season" support:** First spray becomes due from a configurable monsoon preparation date (`MONSOON.PREP_MONTH` / `PREP_DAY`, default May 25).
- **Open-Meteo weather integration:** Fetches hourly precipitation probability and rainfall amount in `Asia/Kolkata`, caches forecasts by ~0.05° grid cell, never treats missing values as zero, and rejects forecasts fetched more than 3 hours ago (`MAX_FORECAST_AGE_HOURS`).
- **Provider-independent notifications:** Telegram implemented as the first provider (`TelegramProvider`), with separate English (`templates/en.js`) and Kannada (`templates/kn.js`) templates.
- **BullMQ Job Schedulers & Worker:** Periodic weather checks run via BullMQ `upsertJobScheduler` (not `node-cron`). Separate delivery worker uses exponential backoff, stops retrying permanently invalid Telegram recipients, and never sends/retries alerts past their `expiresAt`.
- **Database-level deduplication:** Unique MongoDB index on `idempotencyKey` plus a partial unique index on `{ farmerId, sprayCycle, windowDate }` for `DRY_WINDOW` alerts.
- **Admin Dashboard:** React + Vite + Tailwind CSS app protected with JWT + bcrypt authentication.

---

## 2. Technology Stack

| Layer | Technologies |
| --- | --- |
| Backend Runtime & API | Node.js (CommonJS), Express.js, Helmet, CORS, Rate Limiting, Joi |
| Database & Cache | MongoDB, Mongoose, Redis, ioredis |
| Queues & Scheduling | BullMQ (Job Schedulers + Delivery Workers) |
| Weather API | Open-Meteo (`https://api.open-meteo.com/v1/forecast`) |
| Messaging | `node-telegram-bot-api` (abstracted behind `NotificationProvider`) |
| Auth & Security | JWT (`jsonwebtoken`), `bcrypt`, `.env` validation |
| Testing | Jest, Supertest |
| Admin Dashboard | React 18, Vite, Tailwind CSS, React Router, Axios |

---

## 3. Project Structure

```text
spray alert/
├── backend/
│   ├── src/
│   │   ├── config/          # db.js, redis.js, env.js, sprayRules.js
│   │   ├── models/          # Farmer.js, Alert.js, Admin.js
│   │   ├── routes/          # farmerRoutes, alertRoutes, adminRoutes, dashboardRoutes
│   │   ├── controllers/     # REST API handlers
│   │   ├── services/        # weatherService, farmerService, notificationService
│   │   ├── rules/           # sprayRulesEngine.js (pure domain logic)
│   │   ├── bot/             # telegramBot.js + handlers/
│   │   ├── notifications/   # notificationProvider.js, telegramProvider.js
│   │   ├── templates/       # en.js, kn.js
│   │   ├── queues/          # alertQueue.js, alertWorker.js
│   │   ├── jobs/            # weatherCheckJob.js, scheduler.js (BullMQ Job Scheduler)
│   │   ├── middleware/      # authMiddleware, errorMiddleware, validationMiddleware
│   │   ├── scripts/         # seedAdmin.js
│   │   ├── utils/           # dateUtils.js, logger.js, idempotency.js
│   │   ├── app.js
│   │   ├── server.js
│   │   └── worker.js
│   ├── tests/
│   │   ├── fixtures/weatherForecasts.js
│   │   ├── sprayRulesEngine.test.js
│   │   ├── weatherService.test.js
│   │   ├── notificationService.test.js
│   │   └── integration.test.js
│   ├── .env.example
│   └── package.json
├── admin/
│   ├── src/
│   │   ├── components/      # Navbar, Sidebar, StatCard, FarmerTable, AlertTable
│   │   ├── pages/           # Login, Dashboard, Farmers, AlertHistory, FailedAlerts
│   │   ├── services/api.js
│   │   ├── context/AuthContext.jsx
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   └── package.json
├── README.md
└── .gitignore
```

---

## 4. System Workflow

1. Farmer sends `/start` in Telegram -> enters name -> shares GPS location -> enters last spray date (`YYYY-MM-DD`) or taps **Not sprayed yet this season** -> chooses **English** or **Kannada**.
2. BullMQ Job Scheduler triggers `weather-check` every `WEATHER_CHECK_INTERVAL_MINUTES` minutes.
3. `weatherCheckJob` fetches fresh forecasts via Open-Meteo (with Redis/in-memory grid cache) for each active registered farmer.
4. `sprayRulesEngine` evaluates:
   - Monsoon season eligibility & due/lookahead status (40-day cycle or monsoon prep date, 7-day lookahead).
   - Forecast validity & freshness (<= 3 hours old; missing values never treated as zero).
   - 6 consecutive dry daylight hours (06:00–18:00 IST, same local date, probability <= 20%, rainfall <= 0.2 mm/h).
5. If a dry window is found -> creates a `DRY_WINDOW` alert with `expiresAt = windowStart` (never sent or retried at or after `windowStart`), protected by:
   - a DB-level rolling interval guard (`DryWindowRateLimit`, default `DRY_WINDOW_NOTIFICATION_INTERVAL_DAYS=3` days per farmer per spray cycle),
   - the unique `idempotencyKey`, and
   - the partial unique `{ farmerId, sprayCycle, windowDate }` index for `DRY_WINDOW` alerts.
   If a previously `SENT` upcoming dry window is later forecast to no longer be dry, a single corrective `DRY_WINDOW_INVALIDATED` alert is sent (unique per invalidated window date) without resetting the 3-day `DRY_WINDOW` limit for unrelated windows.
6. If due/near-due and no dry window is forecast -> creates a `NO_DRY_WINDOW` alert (at most once every 3 days) with a 24-hour expiry.
7. BullMQ `alertWorker` sends the message via `TelegramProvider`, tracks `PENDING -> PROCESSING -> SENT | FAILED`, skips expired alerts, retries transient errors with exponential backoff, and stops retrying permanent recipient errors (e.g., blocked bot).

### Telegram Bot Commands

- `/start` – Register or restart
- `/status` – View registered details and next target due date
- `/update` – Update last confirmed spray date (or reset to "Not sprayed yet this season")
- `/sprayed` – Confirm spraying completed today
- `/language` – Switch between English and Kannada
- `/unsubscribe` – Stop receiving alerts
- `/help` – Show instructions

---

## 5. Database Models & Indexes

- **Farmer:** `name`, `telegramChatId` (unique index), `latitude`, `longitude`, `preferredLanguage` (`en` | `kn`), `lastConfirmedSprayDate`, `notSprayedThisSeason`, `registrationDate`, `subscriptionStatus` (`ACTIVE` | `UNSUBSCRIBED`), `registrationState`, `lastWeatherCheckAt`, `lastNoWindowAlertAt`.
- **Alert:** `farmerId`, `alertType` (`DRY_WINDOW` | `NO_DRY_WINDOW`), `sprayCycle`, `windowDate`, `forecastWindow`, `idempotencyKey` (unique), `language`, `messageContent`, `deliveryStatus` (`PENDING` | `PROCESSING` | `SENT` | `FAILED`), `attempts`, `maxAttempts`, `isRetryableFailure`, `expiresAt`, `sentAt`, `failureReason`, `providerMessageId`.
  - Partial unique index: `{ farmerId: 1, sprayCycle: 1, windowDate: 1 }` where `{ alertType: 'DRY_WINDOW' }`.
- **Admin:** `name`, `email` (unique), `passwordHash` (bcrypt), `role`, `lastLoginAt`.

---

## 6. Setup & Running Locally

### Prerequisites

- Node.js >= 18
- MongoDB (local, MongoDB Atlas, or Docker Compose)
- Redis >= 6 (required for BullMQ queues, job scheduler, and shared cache)
- A Telegram bot token from `@BotFather`

### Step 0 (Optional): Start MongoDB and Redis with Docker Compose

From the repository root:
```bash
docker compose up -d
```
This starts MongoDB on `127.0.0.1:27017` and Redis on `127.0.0.1:6379` with persistent volumes.

### Step 1: Configure environment variables

Windows (PowerShell):
```powershell
cd backend
Copy-Item .env.example .env
cd ..\admin
Copy-Item .env.example .env
```

Linux/macOS:
```bash
cd backend && cp .env.example .env
cd ../admin && cp .env.example .env
```

Fill in at least:
- `MONGODB_URI`
- `REDIS_HOST`, `REDIS_PORT` (and `REDIS_PASSWORD` if needed)
- `TELEGRAM_BOT_TOKEN`
- `JWT_SECRET`
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (min 8 chars)

### Step 2: Install dependencies

```bash
cd backend && npm install
cd ../admin && npm install
```

### Step 3: Seed the first Admin account

```bash
cd backend
npm run seed:admin
```

### Step 4: Start the three processes (in separate terminals)

1. **API server & Telegram bot:**
   ```bash
   cd backend
   npm run dev
   ```
   Health check: `http://localhost:5000/api/health`

2. **BullMQ scheduler & delivery worker:**
   ```bash
   cd backend
   npm run dev:worker
   ```
   Worker health check: `http://localhost:5001/health`

3. **Admin Dashboard:**
   ```bash
   cd admin
   npm run dev
   ```
   Open `http://localhost:5173` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

### Step 5: Run tests

Run all mocked unit & API integration tests:
```bash
cd backend
npm run test:unit
```

Run only rules engine tests:
```bash
cd backend
npm run test:rules
```

Run the **real MongoDB** concurrency & expiry integration test (requires a running MongoDB instance; it does **not** mock or silently skip if MongoDB is unavailable):

Windows (PowerShell):
```powershell
cd backend
$env:TEST_MONGODB_URI="mongodb://127.0.0.1:27017/spray_alert_test"
npm run test:mongo
```

Linux/macOS:
```bash
cd backend
TEST_MONGODB_URI="mongodb://127.0.0.1:27017/spray_alert_test" npm run test:mongo
```

Run the entire suite (mocked tests + real MongoDB integration test):
```bash
cd backend
npm test
```

> Requires an explicitly configured `TEST_MONGODB_URI` whose database name ends with `_test` (no fallback to `MONGODB_URI` or any default database). The test refuses to connect or delete data if that check fails, and clears `Alert`, `DryWindowRateLimit`, and `Farmer` collections before and after running.

---

## 7. REST API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Backend + MongoDB health status |
| `POST` | `/api/admin/login` | Public | Authenticate admin and receive JWT |
| `GET` | `/api/admin/me` | Bearer JWT | Current admin profile |
| `GET` | `/api/dashboard/overview` | Bearer JWT | Farmer & alert overview counts |
| `GET` | `/api/farmers` | Bearer JWT | Paginated farmers list (`search`, `status`, `language`) |
| `GET` | `/api/farmers/stats` | Bearer JWT | Farmer status counts |
| `GET` | `/api/farmers/:id` | Bearer JWT | Single farmer details |
| `PATCH` | `/api/farmers/:id` | Bearer JWT | Update farmer fields |
| `GET` | `/api/alerts` | Bearer JWT | Paginated alert history (`status`, `alertType`, `farmerId`) |
| `GET` | `/api/alerts/failed` | Bearer JWT | Failed alerts with `isExpired` and `canRetry` flags |
| `GET` | `/api/alerts/stats` | Bearer JWT | Alert delivery counts |
| `POST` | `/api/alerts/:id/retry` | Bearer JWT | Queue retry for a non-expired, retryable failed alert |

---

## 8. Limitations & Provisional Assumptions

- **Spray interval (40 days)**, **monsoon period (May 18 – Sep 30)**, **monsoon prep date (May 25)**, **rain probability (<= 20%)**, **rainfall (<= 0.2 mm/h)**, **consecutive dry hours (6)**, and **daylight window (06:00–18:00 IST)** are provisional defaults in `backend/src/config/sprayRules.js`.
- Open-Meteo provides model forecasts (~1–11 km resolution) that may differ from microclimate rainfall in coastal valleys/hills.
- Telegram polling runs inside `server.js` when `TELEGRAM_BOT_ENABLED=true`. For horizontally scaled production deployments, switch to webhook mode or isolate the bot process.

---

## 9. Troubleshooting & Future Improvements

### Troubleshooting
- **Missing environment variable on startup:** Verify `backend/.env` has `MONGODB_URI`, `JWT_SECRET`, and (for `worker.js`) `TELEGRAM_BOT_TOKEN`.
- **BullMQ / Redis connection refused:** Ensure Redis is running on `REDIS_HOST:REDIS_PORT` (or run `docker compose up -d`).
- **MongoDB concurrency test fails immediately:** Ensure `TEST_MONGODB_URI` is explicitly set and its database name ends with `_test`.
- **Telegram polling conflict (`409 Conflict`):** Ensure only one process is running with `TELEGRAM_BOT_ENABLED=true` for a given bot token.

### Future Improvements

- Add WhatsApp / SMS providers implementing `NotificationProvider`.
- Add Telegram webhook support and Redis-backed admin rate limiting.
- Add taluk/village-level weather calibration and agronomy review workflows with KVK experts.
- Add full containerization for `backend`, `worker`, and `admin` alongside `docker-compose.yml`.

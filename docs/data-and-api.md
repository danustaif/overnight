# Data model and API

## Database

Postgres, schema in `db/schema.sql` (idempotent, applied with `npm run db:migrate`). The web app
writes intent, the worker writes results.

### `users`

| Column | Type | Written by | Notes |
|---|---|---|---|
| `address` | text, PK | web | Lowercase, `CHECK` against `^0x[0-9a-f]{40}$` |
| `enabled` | boolean | web | The user's pause/resume. Paused users drop out of the CDP Policy. |
| `safety_threshold` | numeric(6,4) | web | Default 1.08, `CHECK` 1.01–3 |
| `simulate_freeze` | boolean | admin | Demo override for one wallet |
| `last_health_factor` | numeric | worker | `NULL` when there is no debt |
| `last_checked_at` | timestamptz | worker | |
| `last_status` | text | worker | Human-readable result of the latest check, or the agent's summary |
| `created_at`, `updated_at` | timestamptz | | |

### `events`

Only things worth reading later. Routine "checked, fine" results live in `users.last_*`, so this
table stays small. Indexed on `(address, created_at DESC)`.

| Column | Notes |
|---|---|
| `address` | `NULL` for global events |
| `type` | See below |
| `payload` | JSONB |

| Type | From | Meaning |
|---|---|---|
| `REGISTERED`, `RESUMED` | web | User turned protection on (with their budget) |
| `SETTINGS_CHANGED` | web | Pause/resume or threshold change |
| `DEMO_OVERRIDE` | admin | Simulate freeze toggled for a wallet |
| `KILL_SWITCH_ON`, `KILL_SWITCH_OFF` | admin | Global stop |
| `WORKER_START`, `WORKER_STOP`, `WORKER_ERROR` | worker | Lifecycle, including the model in use |
| `POLICY_SYNCED` | worker | CDP Policy updated with the active user list |
| `AGENT_ASSESSMENT` | worker | Watch zone: the agent's risk assessment, no funds moved |
| `REPAY_DRY_RUN` | worker | Would have repaid (dry-run mode) |
| `REPAY_REPAID` | worker | Repaid, with tx hashes |
| `REPAY_REFUNDED` | worker | A step failed, pulled USDC returned |
| `REPAY_FAILED` | worker | Needs attention (includes `MANUAL CHECK` cases) |
| `REPAY_SKIPPED` | worker | Repay needed but nothing to pull |
| `CHECK_ERROR` | worker | Reading one user failed; other users continue |

`REPAY_*` payloads hold the full decision trail: `agent` (model, action, target, reasoning),
`sizing` (amount, source, guardrail note), `observation`, `healthFactor`, `threshold`,
`amountUsdc`, `simulatedFreeze`, `txHashes`, `error`. See [agent.md](agent.md#what-the-user-sees).

### `control`

| Key | Value |
|---|---|
| `kill_switch` | `{ "killed": bool, "by": address }` |
| `worker_heartbeat` | `{ agent, dryRun, killed, intervalSeconds, at }` |

## HTTP API (`dashboard/app/api`)

All responses are JSON. Errors are `{ "error": "<message>" }`. Routes marked **write** require a
matching `Origin` header (CSRF guard). "Session" means the signed `og_session` cookie from SIWE.

### Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/auth/nonce` | none | New SIWE nonce, also set as a signed 10-minute cookie |
| POST | `/api/auth/verify` | write | Body `{ message, signature }`. Verifies the SIWE message (Base chain, this domain, the cookie's nonce) and sets a 24 h session. Nonce is single-use. |
| POST | `/api/auth/logout` | write | Clears the session |

### User

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/me` | optional | `{ signedIn: false }`, or `{ signedIn, address, isAdmin, user, events }` with the last 25 events |
| POST | `/api/me/register` | session, write | Turns protection on. Re-checks both on-chain grants; `409` if either is missing. |
| POST | `/api/me/settings` | session, write | Body `{ enabled?, safetyThreshold? }`. Threshold must be within 1.01–3. |

### Public

| Method | Path | Description |
|---|---|---|
| GET | `/api/status` | `{ agent, agentMismatch, workerOnline, workerLastSeen, dryRun, killed, oracleFrozen, activeUsers }`. Worker counts as online if its heartbeat is newer than two intervals plus a minute. |

### Admin (`ADMIN_ADDRESSES`)

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin` | All users and the last 50 events |
| POST | `/api/admin` | `{ action: "kill" \| "resume" }`, or `{ action: "simulate", address, simulateFreeze, safetyThreshold? }` |

### Status codes

| Code | When |
|---|---|
| 400 | Bad body, wrong chain, out-of-range threshold |
| 401 | No session, expired nonce, bad signature |
| 403 | Missing or foreign `Origin`, not an admin |
| 404 | Unknown user |
| 409 | Registration before the on-chain grants |
| 451 | Request from the US |

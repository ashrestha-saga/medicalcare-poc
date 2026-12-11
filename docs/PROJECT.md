# DeviceCare — Project Documentation

Mobile-first web application for clinical technicians and nursing staff: scan or enter a medical device identifier, resolve it through a four-stage chain, receive a classification **suggestion**, and raise a service request or spare-parts order — online or offline.

This document describes how the system works, the domain model, and the technical features available in the codebase.

For a deeper Prisma/MySQL schema map and layer architecture, see [`SCHEMA_AND_ARCHITECTURE.md`](./SCHEMA_AND_ARCHITECTURE.md) (incl. **§4.8 Prüfpartner** — visits, signatures, follow-ups; **§5.3–5.4** assignee-strict my-sites → session queue → inspect / Nachbesuche; ModelDocument IFU, ExecutorOrg↔contract sync, soft transmit / dispatch channel settings, transmit/withdraw handoff, RoleGrant / UserPermission / SMTP / password reset).

---

## Table of contents

1. [Overview](#1-overview)
2. [Tech stack](#2-tech-stack)
3. [Repository layout](#3-repository-layout)
4. [Domain model](#4-domain-model)
5. [Application screens](#5-application-screens)
6. [API surface](#6-api-surface)
7. [Device resolution pipeline](#7-device-resolution-pipeline)
8. [Erstanlage & classification](#8-erstanlage--classification)
9. [Service requests & spare-parts orders](#9-service-requests--spare-parts-orders) (incl. shop-led `/shop` checkout)
10. [Dispatch (mail / OXID / webhook)](#10-dispatch-mail--oxid--webhook)
11. [Post-request inventarize](#11-post-request-inventarize)
12. [Inventory & catalog](#12-inventory--catalog)
13. [Authentication & session](#13-authentication--session)
14. [TOTP two-factor authentication](#14-totp-two-factor-authentication)
15. [Roles & permissions (RBAC)](#15-roles--permissions-rbac)
16. [Offline queue](#16-offline-queue)
17. [External adapters](#17-external-adapters)
18. [Security practices](#18-security-practices)
19. [Configuration (env)](#19-configuration-env)
20. [Local development](#20-local-development)
21. [Testing](#21-testing)
22. [Seed data & demo identifiers](#22-seed-data--demo-identifiers)

---

## 1. Overview

**DeviceCare** helps hospital staff identify medical devices quickly and open the right follow-up workflow:

| Goal | How |
|---|---|
| Identify a device | Camera barcode scan or manual entry (inventory number, GTIN, GS1 with serial, etc.) |
| Resolve identity | Four-stage chain: inventory → catalog → BEUDAMED → manual capture |
| Classify for service | Rule-based **suggestion** (verified / derived / guess) — never silent auto-commit for unverified rules |
| Act | Create a **service request** or **spare-parts order** |
| Work offline | Failed or offline submits land in IndexedDB and replay later |
| Grow inventory | After a catalog/BEUDAMED service request, optionally **inventarize** the unit (auto `INV-#####` + mandatory serial) |

Tenancy is strict: every inventory row, request, and dispatch target belongs to a **Tenant**. The tenant is always taken from the signed session cookie — never from a client-supplied body field.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Framework | **Next.js 16** (App Router, Route Handlers as BFF) |
| UI | **React 19**, TypeScript, **Tailwind v4**, Radix primitives |
| State | **Zustand** (`scanStore`, `requestStore`, `sessionStore`, `offlineQueueStore`, …) |
| Validation | **zod** |
| Persistence | **Prisma 6** → **MySQL** (`DATABASE_URL`); Vitest can use `TEST_DATABASE_URL` |
| Offline | IndexedDB via **`idb`** |
| Scanning | **`@zxing/browser`** |
| 2FA | **`otplib`** + **`qrcode`** |
| Mail | **nodemailer** |
| Catalog import | **xlsx** |

> **Note on Next.js:** This repo’s `AGENTS.md` warns that Next.js 16 conventions may differ from older training data. Prefer guides under `node_modules/next/dist/docs/` when changing framework-level behavior.

---

## 3. Repository layout

```
src/
  app/                 # (app) clinic · (partner) console · (inspect) field protocol · (auth) · api/*
  components/          # ui/ · features/{registration,requests,inspect,partner,…}
  services/            # Domain services (resolve, registration, requests, pruefpartner, …)
  interfaces/          # Shared DTOs (client + server)
  lib/                 # GS1 parser, session, crypto, env, offline queue, http client, errors
  store/               # Zustand stores (incl. inspectQueueStore)
  constants/           # Permissions, session TTL, auth routes
  schemas/             # Zod request schemas
prisma/                # schema.prisma, migrations, seed.ts, fixtures/seed-pruefpartner.json
tests/                 # Vitest unit + integration
e2e/                   # Playwright
docs/                  # This documentation
```

Server logic lives in `services/` and `app/api/*`. The UI talks to the BFF via `lib/http/apiClient` (never directly to Prisma from the browser).

---

## 4. Domain model

Primary entities (see `prisma/schema.prisma`):

### Tenant & org structure

- **Tenant** — isolation boundary for users, sites, instances, captures, requests, dispatch targets, OXID connection.
- **Site** / **Area** — location hierarchy used when filing requests and inventarizing devices.
- **User** — email/password account, role string, optional TOTP fields (`totpEnabled`, encrypted secret, backup codes, verified-at).

### Device identity (model vs unit)

| Concept | Meaning |
|---|---|
| **DeviceModel** | Article master (GTIN / UDI-DI, manufacturer, trade/model name, EMDN/GMDN). Source: `manual` \| `catalog` \| `beudamed`. State: `draft` \| `review` \| `released`. |
| **DeviceInstance** | One physical unit in a tenant’s inventory. Unique `(tenantId, inventoryNumber)`. Optional serial. Links to a model and optionally an area/room. |
| **CapturedArticle** | Stage-4 unknown device (nameplate photo required). Forced `serviceOnly: true` — no spare-parts path. |

**Important (FA-102):** Catalog and BEUDAMED resolution return a **model only**. They never create a `DeviceInstance`. Units enter inventory as **`state=draft`** via inventarize (`POST /api/devices` → `registrationPath`), or on Erstanlage **release** (`POST /api/registration/release`). The Erstanlage wizard does not persist a draft between steps.

**Uniqueness rules (practical):**

- UDI-DI / GTIN identify the **model**, not a single unit.
- **Inventarnummer** (`INV-#####`) identifies the unit within the tenant.
- **Serial number** (GS1 AI 21 when present) distinguishes units of the same model; inventarize requires serial and rejects duplicates for the same `(tenant, modelId, serial)`.

### Requests & dispatch

- **ServiceRequest** — idempotent create (`idempotencyKey` + `fingerprint`); subject is `instance` \| `model` \| `captured`; status events + attachments + dispatch records. Clinic **allocate → transmit** sets `transmittedAt` (partner visibility gate). Transmit is **soft** on outbound channels: if the allocated executor has no **enabled** `DispatchTarget`s, handoff still succeeds in-app and the API may return a `warning`. Clinic may **withdraw** only before transmit.
- **ExecutorOrg** — clinic-local allocate list (`O-INT`, `O-MSR`, …). Synced from live `ServiceContract`s via `executorSyncService` (onboard / lifecycle / disposition); each executor gets a default mail `DispatchTarget` when missing.
- **OrderRequest** — spare-parts order (separate lifecycle; approval defaults to `pending_approval`).
- **DispatchTarget** / **DispatchRecord** — per-tenant (and per-executor) targets (`mail`, `oxid`, `webhook`) with `enabled` flag; per-send outcomes. Clinics toggle channels under Settings.
- **ModelDocument** — tenant-scoped IFU (and related kinds) on a **shared** `DeviceModel`. Same current IFU is used by catalog detail, Erstanlage prerequisites, device book, and scan “open IFU”.
- **DeviceModelClassification** — historised model-level Einstufung (open row = `validTo` null). Anlage 2 via wizard; `appliedPartCode` / `deviceFamilyCode` exist on the schema for Prüfpartner but are not set by the registration UI yet.
- **Erstanlage** — wizard holds identity/characteristics in the client; release (`POST /api/registration/release`) creates the instance and freezes duties (`DeviceReleaseSnapshot` / `DeviceDuty`). Inventarize still creates a draft and deep-links to `/registration/[id]`. Scan uses **manual** service-type select (no proposal engine).
- **Prüfpartner** — catalogues / steps; `InspectionRun` / step results / signatures; `ServiceVisit`; `BaselineMeasurement`; partner `TestEquipment`; D3 follow-up SRs (`parentRequestId`). See [`SCHEMA_AND_ARCHITECTURE.md`](./SCHEMA_AND_ARCHITECTURE.md) §4.8 / §5.3–5.4.
- **ExternalSourceRecord** — BEUDAMED (and similar) cache entries.
- **TenantShopConnection** — Per-tenant shop OAuth (OXID or mock): URL, client credentials, tokens, `hasSubUsers`, submit lease. Replaces `TenantOxidConnection`.
- **ShopOAuthState** — PKCE state for shop connect (DB-backed; callback has no tenant ALS yet).
- **TotpChallenge** — short-lived login challenge between password success and session issue.

---

## 5. Application screens

| Route | Purpose |
|---|---|
| `/` | Scanner / resolve / request workflow (home) |
| `/login` | Email + password (+ TOTP step when enabled) |
| `/devices` | Inventory list & detail |
| `/shop` | Device shop catalog + cart (`parts:request`); query: `device`, optional `tab` (`device` \| `accessories` \| `suggestions`), `returnTo` |
| `/shop-orders`, `/shop-orders/[reference]` | Shop order list & detail (`shop-orders:view`); list summary cards sync `?filter=` |
| `/due-dates` | Frozen duty due dates and assignments (`duties:view`); create assignment → `/requests/[reference]` |
| `/registration`, `/registration/[id]` | Erstanlage wizard (create / resume draft) |
| `/registration/reclassify/[modelId]` | Admin model-wide reclassification (incl. third-party evidence) |
| `/catalog`, `/catalog/[id]` | Device model catalog |
| `/requests`, `/requests/[reference]` | Assignments: allocate, **transmit**, **withdraw** (pre-transmit) |
| `/inspect/heute`, `/inspect/woche` | Day/week plan from My institutions session queue (time → site groups; Start visit) |
| `/inspect/[reference]` | Field protocol (catalogue, visit, device confirm, steps, fail evidence, signatures, seal) |
| `/inspect/nachbesuche` | Own follow-up proposals (status only; scheduling in disposition) |
| `/inspect/zugang`, `/inspect/kataloge`, `/inspect/erledigt` | Access evidence, catalogues, completed jobs |
| `/partner/*` | Partner console: disposition, my-sites, due-dates, inspection orders, staff, settings (test equipment) |
| `/users` | User administration |
| `/locations` | Sites and areas |
| `/roles` | Role catalog (DB grants; editable with `roles:update`) |
| `/security` | Enroll / disable TOTP (QR + backup codes) |
| `/settings` | Tenant settings (appearance, **dispatch channels** per executor, shop OAuth config/connect, SMTP) |
| `/auth/callback` | Shop OAuth2 callback (route handler; DB `ShopOAuthState`) |

Layouts: root, `(app)` (clinic shell), `(partner)`, `(inspect)`, `(auth)`.

Capturers with role `user` have no sidebar (`shell:nav`) but can use home (`/`), `/shop` (with `parts:request`), and `/security`.

---

## 6. API surface

Route handlers under `src/app/api/`:

### Auth & session

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/auth/login` | Email/password; may return TOTP challenge instead of session |
| `POST` | `/api/auth/logout` | Clears session |
| `GET` | `/api/auth/session` | Current session |
| `POST` | `/api/auth/2fa/setup` | Start TOTP enrollment (secret + QR) |
| `POST` | `/api/auth/2fa/verify` | Confirm enrollment **or** complete login challenge |
| `GET` | `/api/auth/2fa/status` | Whether 2FA is enabled |
| `POST` | `/api/auth/2fa/disable` | Disable with password (+ code/backup) |

### Resolve & capture

| Method | Path |
|---|---|
| `POST` | `/api/resolve` |
| `POST` | `/api/captures` |
| `GET` | `/api/beudamed/[udiDi]` |

### Inventory & catalog

| Method | Path |
|---|---|
| `GET`/`POST` | `/api/devices` |
| `GET`/`PATCH` | `/api/devices/[id]` |
| `POST` | `/api/devices/[id]/maintenance-complete` |
| `GET` | `/api/devices/[id]/duties` |
| `GET` | `/api/duties` |
| `POST` | `/api/duties/[id]/complete` |
| `GET` | `/api/due-dates` |
| `POST` | `/api/due-dates/[dutyId]/assign` |
| `GET`/`POST` | `/api/catalog/models` | List has **no row cap** (returns all matching models) |
| `GET`/`PATCH` | `/api/catalog/models/[id]` |
| `GET`/`POST` | `/api/catalog/models/[id]/documents` | Model IFU / docs (`ModelDocument`) |
| `POST` | `/api/catalog/models/import` |

### Requests

| Method | Path |
|---|---|
| `GET`/`POST` | `/api/service-requests` |
| `GET` | `/api/service-requests/[reference]` |
| `POST` | `/api/service-requests/[reference]/status` |
| `POST` | `/api/service-requests/[reference]/transition` |
| `POST` | `/api/service-requests/[reference]/allocate` |
| `POST` | `/api/service-requests/[reference]/transmit` |
| `POST` | `/api/service-requests/[reference]/withdraw` | Pre-transmit only |
| `GET`/`POST` | `/api/order-requests` | Create shop-led intent (cart); submit is under Admin / shop |
| `GET` | `/api/attachments/[id]` |

### Prüfpartner / partner inspect

| Method | Path |
|---|---|
| `GET`/`POST` | `/api/partner/inspection-runs` (+ `[id]`, steps, confirm-device, complete, signatures, partner-hint, visit/start, resolve) |
| `POST` | `/api/partner/inspect/visits/start` | Site-card visit (links request refs) |
| `GET` | `/api/partner/inspect/follow-ups` | Own Nachbesuch proposals for `/inspect/nachbesuche` |
| `GET` | `/api/partner/inspect/access`, `/api/partner/inspect/catalogues` |
| `POST` | `/api/partner/disposition/[reference]/follow-up` | Propose repair follow-up from a failed step |
| `GET`/`POST`/`PATCH` | `/api/partner/test-equipment` (+ `[id]`) |
| `GET` | `/api/partner/due-dates`, disposition / my-sites assignment APIs (my-sites **assignee-strict**) |

### Admin / settings / ops

| Method | Path |
|---|---|
| `GET` | `/api/me/capabilities` |
| `GET`/`POST` | `/api/users` (+ `[id]`, reset-password) |
| `GET` | `/api/roles` | Catalog + all permission slugs (`roles:view`) |
| `PATCH` | `/api/roles/[role]` | Replace grants (`roles:update`) |
| `GET`/`POST`/`PATCH`/`DELETE` | `/api/sites` |
| `GET`/`PUT`/`DELETE` | `/api/settings/shop` | Shop credentials + status (`settings:oxid`) |
| `POST` | `/api/settings/shop/connect` | Start PKCE shop OAuth |
| `GET`/`POST`/`DELETE` | `/api/settings/oxid` | Thin shim → shop connection |
| `GET` | `/api/devices/[id]/shop-catalog` | Device shop shell; optional `?section=accessories\|suggestions` (lazy tabs) |
| `GET` | `/api/devices/[id]/shop-articles` | Legacy/compat device + accessories bundle |
| `GET` | `/api/shop/articles/[oxid]` | Article detail + variants (lazy on Add when parent has variants) |
| `GET` | `/api/shop/account` | Shop account / delivery addresses |
| `GET` | `/api/shop-orders` | Management list + summary; optional `?filter=ordered\|shipped\|failed` |
| `GET` | `/api/shop-orders/[reference]` | Order detail + status events |
| `POST` | `/api/order-requests/[reference]/submit` | PIN-gated shop checkout |
| `POST` | `/api/jobs/orders/poll`, `/api/jobs/orders/expire` | CRON status poll / intent expiry |
| `POST` | `/api/jobs/due-date-assign` | Chunked auto-assign due/overdue duties → soft hand-off + outbox queue; re-call while `hasMore` (`CRON_SECRET`) |
| `GET`/`PATCH` | `/api/settings/dispatch-targets` | List executor channels (`settings:view`); enable/disable (`settings:smtp`) |
| `GET`/`PATCH` | `/api/settings/due-date-auto-assign` | Enable flag, horizon days, default partner (`settings:view` / `settings:smtp`) |
| `GET`/`POST` | `/api/oxid/token`, `GET` `/api/oxid/categories` |
| `GET` | `/api/health` |

---

## 7. Device resolution pipeline

Entry: **`POST /api/resolve`** → `src/services/resolve/resolveService.ts`.

Identifiers are normalized by the GS1 / inventory parser (`src/lib/gs1`). Examples: plain inventarnummer, numeric GTIN, or GS1 AI string `(01)…(21)…`.

```
Scan / manual entry
        │
        ▼
┌───────────────────┐
│ 1. Inventory      │  Tenant DeviceInstance by inventory # / serial / GTIN
└─────────┬─────────┘
          │ miss
          ▼
┌───────────────────┐
│ 2. Catalog        │  Local DeviceModel, then OXID CatalogSearchAdapter
└─────────┬─────────┘
          │ miss
          ▼
┌───────────────────┐
│ 3. BEUDAMED       │  Cached ExternalSourceRecord; timeout + rate limits
└─────────┬─────────┘  Hit → persist DeviceModel (typically review)
          │ miss / soft-fail
          ▼
┌───────────────────┐
│ 4. Manual capture │  Client POST /api/captures (nameplate mandatory)
└───────────────────┘  serviceOnly forced server-side
```

### Stage behaviors

1. **Inventory** — unit found → instance + model; strongest path for service with inventarnummer/serial.
2. **Catalog** — model only (FA-102). No inventarnummer yet.
3. **BEUDAMED** — ~90-day cache; per-identifier and per-tenant rate limits; network/timeout failures are **swallowed** so the chain falls through to capture. Successful lookups can create/update a `DeviceModel` in `review`.
4. **Capture** — unknown device; UI state machine forbids `manual-capture → parts`.

Client UI state is driven by `scanStore` (resolving → classified → service-request / parts → success | queued).

---

## 8. Erstanlage & classification

Initial registration (**Erstanlage**) is a four-step wizard: identity → characteristics → duties → prerequisites.

- Greenfield `/registration` stays in the client until **Release**. `POST /api/registration/preview` derives duties from the characteristics payload (no draft row). `POST /api/registration/release` then creates the `DeviceInstance` and freezes duties in one step.
- Inventarize still creates a `state=draft` instance and opens `/registration/[id]`; that path hydrates the wizard and passes `draftId` on release (update + freeze).
- Einstufung lives on the **model** (`DeviceModelClassification`), historised (`validTo` close + insert).
- Erstanlage release defaults `confidence = responsible` with `confirmedBy` / `confirmedAt`. Reclassify apply defaults `verified`. Callers can still pass a lower `classificationConfidence` explicitly.
- Duty derivation runs in application TypeScript (`deriveDuties`); on release, duties freeze into `DeviceReleaseSnapshot` / `DeviceDuty` and are never silently rewritten. Fixture check: `npm run test:pflichten` (222 cases / 1,197 duties).
  - **P1:** non-applicable duties get `deadlineAnchor=none`, no interval, `confidence=n/a`.
  - **P2 / AED:** one STK duty; Anlage 1 or MedGV Altgerät grounds; `aedAusnahme` (shown only for `aktiv-therapie` / `sonstiges`) overrides both. Classification `stk` is taken from that duty on release/reclassify.
  - **P3:** implants skip Wartung calendar duty; IFU interval is operator `determination` when Wartung applies.
  - **AUF-01:** validation calendar duties on reprocessing equipment only; products link via historised `ReprocessingOnDevice` (`validFrom` / `validTo`, unique open `openLinkKey`).
- Each frozen duty stores its own cycle (`intervalValue` / `intervalUnit` / `deadlineAnchor`) and a computed `dueAt` (`dueDate()`): Wartung is day-exact, STK/IT-Sicherheit month-end, MTK and Sachverständigenprüfung year-end. **Equipment validation is `year_end` (product decision).** Event / process / permanent / free-text interval anchors stay `dueAt = null`.
- Completing a duty (`POST /api/duties/[id]/complete`) sets `lastCompletedAt`, rolls `dueAt` from the completion date, and for Wartung also updates `DeviceInstance.nextMaintenanceDueAt`. `nextObligationDueAt` on inventory detail is `min(dueAt)` across applicable open duties.
- Inventory detail lists open duties. Instance “mark maintenance done” keeps the Wartung duty in sync.
- **Reclassify (admin):** `/registration/reclassify/[modelId]` reopens Characteristics → Duties → Prerequisites, then applies to **all** tenant copies of the model (suspend prior duties + new snapshot). Requires `catalog:update` and explicit impact acknowledgement.
- Prerequisites (FA-501–521) and site § 6 (headcount & MPSB) gate release.
- Scan / service request: operators **manually** choose the service type from `INSPECTION_TYPES` — there is no classification proposal engine.

Released instances reject identity/classification-changing PATCHes (`state === 'released'`).

---

## 9. Service requests & spare-parts orders

### Service request create & handoff

`POST /api/service-requests` (or due-date assign → same entity):

1. Validate payload (zod) and permissions.
2. **Idempotency:** same `(idempotencyKey, fingerprint)` → 200 with same reference; same key + different payload → 409; unique-constraint races handled.
3. One transaction: create request + `captured` status event + attachments; due-date flow navigates to `/requests/[reference]`.
4. Clinic **allocate** executor → **transmit** sets `transmittedAt` (partner portals only list transmitted assignments).
5. Outbound dispatch runs only the allocated executor’s **enabled** targets (isolated per target). If none are enabled, transmit still locks handoff and may return `warning` (in-app only).
6. **Withdraw** (pre-transmit only) deletes a wrong assignment so the duty is free again.
7. Partner **disposition** assigns a handler and optional appointment.
8. **My institutions** (only jobs assigned to the signed-in user) → **Start inspection** fills a session queue → `/inspect/heute` → protocol at `/inspect/[reference]`.
9. Protocol: start/link visit → confirm device → rate steps (fail needs photo or reason) → optional Nachbesuch proposal → signatures → seal (`sealGates`: visit, signatures, fail evidence).
10. Follow-up children wait on disposition (Proposal chip) and appear on `/inspect/nachbesuche` for the proposer; they enter Heute only after assign + my-sites hand-off.

Downstream systems can push status via `POST .../status`. Staff can transition open requests when permitted (`requests:transition`). Clinic `/requests` scopes remain **mine** / **open** (and **all** with `requests:view-all`); open excludes completed.

### Spare-parts orders

`POST /api/order-requests` — separate entity from service requests. Manual-capture subjects cannot order parts (`serviceOnly`).

### Shop-led checkout (`/shop`)

Feature flag `Tenant.featureFlags.ordering` + a connected `TenantShopConnection` enable the device shop UI.

**Entry**

- Scan device card / Parts / inventory spare-parts CTA → `shopPathForDevice(deviceId, scanResumePath(deviceId), { tab: "accessories" })` (`src/lib/scan/shopNavigation.ts`).
- Query: `?device=` (required), optional `tab`, `returnTo` (same-origin app path only; resume scan card via `/?device=`).

**Catalog UI (`ShopScreen`)**

| Tab | Load |
|---|---|
| Device | Shell from `GET …/shop-catalog` (device article) |
| Accessories / Suggestions | Lazy `?section=` on first open; cached thereafter |
| Parent with variants | On Add → `GET /api/shop/articles/[oxid]` → variant picker (parent not orderable alone) |

Sticky cart (right on wide layouts), delivery address from `GET /api/shop/account`, note, confirm → optional PIN when `hasSubUsers`.

**Checkout (`useShopOrderFlow`)**

1. Create intent `POST /api/order-requests` (idempotency key; may queue offline).
2. Optional PIN modal → `POST /api/order-requests/[reference]/submit` (online-only; PIN never stored).
3. Success → full-page `ShopOrderSuccess` snapshot (DeviceCare reference, shop order ref, ordered-by, delivery, lines with ticks, total). No success toast.
4. OK CTA: capturer (`!shell:nav` + `inventory:view`) → `/`; backoffice → `/devices`. `dismissSuccess` clears snapshot.

**OXID add-to-cart rules**

- Prefer shop `az_catalog_nr` as `articleNumber` (not `oxartnum` like `VA-305880`).
- Checkout body sends orderable artnum only (`orderableArtnum` strips a leading `VA-`); do not send OXID object id as artnum.
- Verify lines landed in the remote basket; map `BELOW_MIN_ORDER_VALUE` to a 422 `ShopError` (UI must meet shop minimum, typically ≥ 100 €).
- Cart or note change rotates `orderIdempotencyKey` (and clears any pending OR) so a new intent is not blocked by 409; unchanged cart retries submit on the same OR.

**Management list (`/shop-orders`)**

- Summary cards (total / ordered / shipped / failed) drive `GET /api/shop-orders?filter=` (`ordered` \| `shipped` \| `failed`; toggle again → all). Server applies the state filter (failed = `failed` \| `cancelled` \| `expired`); list page size remains capped (default 500).
- Summary counts are **tenant-wide** (`groupBy externalState`), not scoped to the filtered page.

### Client submit path

`useSubmitServiceRequest` (service requests):

- Online success → success UI (and optionally inventarize offer).
- Offline / network failure → enqueue with the **same** idempotency key.
- Business validation (422) → surface errors; do **not** queue.

Shop intents use the same offline queue for **create**; **submit** is online-only (`useShopOrderFlow`).

---

## 10. Dispatch (mail / OXID / webhook)

`dispatchService` loads **enabled** `DispatchTarget`s for the **allocated `ExecutorOrg`** and runs adapters by type:

| Type | Role |
|---|---|
| `mail` | Email via nodemailer / configured SMTP |
| `oxid` | Shop / ERP adapter (`mock` or `http`) |
| `webhook` | HTTP callback |

Failures on one target do not roll back others. Export content for mail is built in `serviceDispatchExport.ts`.

**Settings → Dispatch channels:** `GET`/`PATCH` `/api/settings/dispatch-targets` (`DispatchChannelsPanel`). Ensures `O-INT` and a default mail target per active executor; clinic admins with `settings:smtp` can toggle `enabled` without editing endpoints.

**Settings → Due-date auto-assign:** `GET`/`PATCH` `/api/settings/due-date-auto-assign` (`DueDateAutoAssignPanel`). Writes `Tenant.featureFlags.autoAssignDuties` / `autoAssignHorizonDays` and `Tenant.defaultExecutorOrgId`. Flag is off until enabled here; cron `POST /api/jobs/due-date-assign` only acts when on.

**Partner → Customer → Contract:** `GET`/`PATCH` `/api/partner/clinics/[contractId]/auto-assign` (`console:contracts:update`). Partners can enable/disable auto-assign and set horizon for a managed clinic; enabling claims `defaultExecutorOrgId` as their synced executor. Disabling is blocked while another partner owns the default. Snapshot also on clinic detail as `autoAssign`.

**Due-date assign job (backlog-safe):** Pages of ~100 duties per clinic with a ~30s time budget. Each duty: create request → allocate default partner → soft `handed_off` → enqueue enabled `DispatchTarget`s to `DispatchOutbox` (no sync mail/API). Response includes `hasMore` / `timedOut` / `queuedOutbound`. Scheduler should re-POST until `hasMore` is false (same-day catch-up after enable), and run `POST /api/jobs/dispatch-outbox` frequently so channels deliver and promote to `transmitted`.

**Soft transmit:** Missing or disabled channels do **not** block `POST …/transmit` — the assignment is still handed off (`transmittedAt` set). The response may include `warning` for the UI toast. Hard failure only when an enabled channel is attempted and fails.

**SMTP resolution (owner-generic):** `SmtpSettings` stores outbound credentials per clinic `tenantId` or partner `organisationId` (password encrypted). Clinics configure under Settings → SMTP (`settings:smtp`). For mail dispatch: optional `DispatchTarget.auth` override → owner `SmtpSettings` → platform `SMTP_*` env → simulate. Invite mail uses owner settings (no target auth). `DispatchTarget.endpoint` remains the **recipient** address, not the SMTP identity.

**Inventory subjects** include **Inventarnummer** and **Seriennummer** in plain-text and HTML email bodies when present. Catalog / capture subjects omit inventarnummer (none exists yet).

---

## 11. Post-request inventarize

After a **successful** service request whose resolve stage was **`catalog`** or **`beudamed`**, the success UI can offer inventarize (`buildInventarizeOffer` in `useSubmitServiceRequest`).

Not offered when:

- Subject was already an inventory instance, or
- Stage was manual capture (`captured`).

### Flow

1. User confirms serial (required), location/area/room, responsible person, commissioned year, etc. (`InventarizeForm` + Zod).
2. Client may pre-check duplicates via devices API.
3. `POST /api/devices` → `deviceInventoryService.create`.
4. Server allocates next tenant inventarnummer: **`INV-00001`**, **`INV-00002`**, … (`allocateInventoryNumber`).
5. Conflict if the same tenant already has that **serial for the same model**.

**Permissions:** `inventory:update` **or** `requests:create` (so capturers can inventarize after filing a request).

Inventarnummer is **not** entered by the user and must not be confused with UDI-DI.

---

## 12. Inventory & catalog

### Inventory (`/devices`, `/api/devices`)

- List / filter tenant `DeviceInstance`s.
- Create (inventarize or admin create) and patch metadata (location, responsible person, etc.).
- Lookup used by resolve stage 1 and by inventarize duplicate checks.
- Released devices show frozen duties with per-classification due dates; completing a duty rolls its next `dueAt`. `nextMaintenanceDueAt` stays Wartung-only; `nextObligationDueAt` is the earliest applicable duty date.
- `/due-dates` lists those duties tenant-wide (`duties:view`) and can open a service request from a row (`requests:create`).

### Catalog (`/catalog`, `/api/catalog/models`)

- Browse / edit `DeviceModel` rows (permission `catalog:update` for writes — typically `superadmin` / `device_admin`).
- List API returns **all** matching models (no hard `take` limit); large demo packs (~5 000) load in one response — use search (`q`) when possible.
- Import via XLSX (`POST .../import`).
- **Model documents / IFU:** catalog detail lists and publishes `ModelDocument` (`GET`/`POST …/models/[id]/documents`). Upload accept includes PDF, Markdown, plain text, Office docs, and images (service-request **photos** remain `image/*` only).
- Same current IFU is opened from scan, optional on Erstanlage release (`publishFromEvidence`), and editable in the device book.
- Stage 2 resolve also consults the OXID catalog adapter when local miss.

---

## 13. Authentication & session

### Staff login

Interactive staff auth is **email + password** (`SignIn.tsx` → `POST /api/auth/login`).

If the user has TOTP enabled, login returns a challenge and the UI asks for a 6-digit code (or backup code) before a session is issued (`POST /api/auth/2fa/verify`).

### Session cookie

- Name: `devicecare_session` (see `SESSION_COOKIE` / `src/lib/auth/session.ts`)
- Signed httpOnly cookie (HMAC with `SESSION_SECRET`)
- TTL: **12 hours**
- Tenant and user identity always derived from the cookie on the server

### Shop OAuth (OXID)

OAuth2 + PKCE links a **tenant shop** (`/api/settings/shop` → `/auth/callback`). Credentials and tokens live in `TenantShopConnection` (per tenant). Provider port: `ShopProvider` via `shopRegistry` (`oxid` | `mock`). Feature flag `Tenant.featureFlags.ordering` enables shop-led intents + PIN submit (`POST /api/order-requests/[reference]/submit`). PIN is never stored. Catalog GTIN lookup, `/shop` catalog APIs, checkout, and `/shop-orders` use the same registry.

---

## 14. TOTP two-factor authentication

Implemented with `otplib` + `qrcode` and encrypted secrets at rest.

### Enrollment (`/security`)

1. Authenticated user starts setup → server generates secret, returns **otpauth URI** / QR.
2. User adds the account in an authenticator app (Google Authenticator, 1Password, Authy, etc.).
3. User confirms with a current 6-digit code → `totpEnabled` set; **backup codes** shown once.
4. Disable requires password + current code or backup code.

### Login challenge

1. Password OK + TOTP enabled → create `TotpChallenge` row + short-lived challenge cookie (no full session yet).
2. User submits code → verify TOTP window / backup code → delete challenge → issue session cookie.
3. Attempt limits and expiry prevent brute force.

### Crypto / config

- Secrets encrypted (AES-GCM) with `TOTP_ENCRYPTION_KEY` (falls back to `SESSION_SECRET` if unset).
- Issuer label: `TOTP_ISSUER` (default `DeviceCare`).

Permission slug: **`account:security`**. Path `/security` is reachable **without** `shell:nav` so capturers can manage their own 2FA.

---

## 15. Roles & permissions (RBAC)

**Phase B:** grants live in `RoleGrant` (global). `ROLE_PERMISSIONS` in `src/constants/permissions.ts` is the seed/fallback default. Runtime resolution uses `roleGrantsService` (warmed in `requireTenantContext`); capabilities via `GET /api/me/capabilities`. Superadmins edit grants on `/roles` (`roles:update`). Some superadmin slugs are locked (`SUPERADMIN_LOCKED_PERMISSIONS`).

### Roles

| Role | Summary |
|---|---|
| `superadmin` | All permission slugs (by default) |
| `device_admin` | Service staff + `inventory:update` + `catalog:update` |
| `security_officer` | Service staff + `requests:view-all` |
| `user` | Inventory home + create request/parts + own requests + `/security`; **no** `shell:nav` |

### Permission slugs (catalog)

`shell:nav`, `inventory:view` / `update`, `catalog:view` / `update`, `clarifications:view`, `duties:view`, `requests:create`, `parts:request`, `shop-orders:view`, `requests:view-mine` / `view-open` / `view-all` / `transition`, `account:security`, `settings:view` / `oxid`, `users:*`, `locations:*`, `roles:view` / `update`.

### Path guard

`canAccessPath`:

- Always-allow paths (e.g. `/login`) pass.
- `/` needs `inventory:view` (works without sidebar).
- `/security` needs only `account:security`.
- `/shop` needs only `parts:request` (capturers can order without `shell:nav`).
- `/shop-orders` needs `shop-orders:view` (plus `shell:nav` for sidebar).
- Other app paths need `shell:nav` **plus** the path’s resource slug.

Capabilities are also exposed to the client via `GET /api/me/capabilities`.

---

## 16. Offline queue

`src/lib/offlineQueue.ts` + IndexedDB (`idb`) + `offlineQueueStore`.

- Queues **service-request** and **order-request** operations with downscaled photo attachments (≤ ~1600 px).
- Replay under a module-level mutex, preserving the original **idempotencyKey**.

| Response | Behavior |
|---|---|
| 2xx | Remove from queue |
| 409 | Mark synced (idempotent conflict treated as done) |
| 400 / 404 / 422 | Keep with error (needs user fix) |
| 5xx / network / 429 | Retry later |
| 401 / 403 | Stop replay; re-authenticate |

---

## 17. External adapters

OXID and BEUDAMED HTTP contracts were incomplete at build time; integrations sit behind interfaces and mode switches.

| Env | Modes |
|---|---|
| `OXID_ADAPTER_MODE` | `mock` — fixtures, dispatch succeeds; `http` — real adapter (fails closed until endpoints filled) |
| `BEUDAMED_ADAPTER_MODE` | `stub` — never calls out; `mock` — fixture GTIN; `http` — live API |

Wiring real systems should only require filling HTTP adapters + `.env` OAuth/API values; routes, UI, and most tests stay unchanged.

---

## 18. Security practices

- Tenant always from session — strip/ignore client `tenantId` on sensitive schemas.
- httpOnly signed session cookie; OXID tokens never sent to the browser.
- TOTP secrets encrypted at rest; backup codes hashed.
- Error responses omit stack traces in production paths.
- External calls log hashed identifiers + correlation ids where applicable.
- RBAC enforced in RouteGuard (UI) and API handlers (server).

---

## 19. Configuration (env)

See `.env.example`. Important variables:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Prisma MySQL connection string |
| `TEST_DATABASE_URL` | Optional isolated MySQL DB for Vitest |
| `SESSION_SECRET` | Sign session cookie (`openssl rand -hex 32`) |
| `CRON_SECRET` | Bearer token for `POST /api/jobs/*` (required in production) |
| `AUTH_MAX_FAILED_LOGINS` | Password lockout threshold (default 5) |
| `AUTH_LOCKOUT_MINUTES` | Lockout duration (default 15) |
| `TOTP_ENCRYPTION_KEY` | Encrypt TOTP / OXID secrets (optional; defaults to session secret) |
| `TOTP_ISSUER` | Authenticator account label (default `DeviceCare`) |
| `DEMO_SHARED_TOTP_*` | **Demo showcase** — shared authenticator bridge (opt-in; see [`DEMO_SHARED_TOTP.md`](./DEMO_SHARED_TOTP.md)) |
| `OXID_*` | OAuth client, authorize/token URLs, API base, redirect, scope, adapter mode |
| `BEUDAMED_*` | API base/key, cache TTL, timeout, rate limits, adapter mode |
| `SMTP_*` | Optional platform mail fallback when owner `SmtpSettings` (and target auth) are unset |
| `PLAYWRIGHT_BASE_URL` | Point e2e at a running server |

---

## 20. Local development

```bash
npm install
cp .env.example .env          # set DATABASE_URL to your MySQL instance
npx prisma migrate deploy
npm run db:seed
npm run dev                   # http://localhost:3000
```

| Script | Purpose |
|---|---|
| `npm run build` / `start` | Production build / serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest (MySQL via `DATABASE_URL` or `TEST_DATABASE_URL`) |
| `npm run test:e2e` | Playwright (install Chromium once) |
| `npm run db:studio` | Prisma Studio |

---

## 21. Testing

- **Unit / integration:** Vitest under `tests/` and colocated `*.test.ts` — services, schemas, permissions, dispatch export, GS1, etc.
- **E2E:** Playwright phone + tablet profiles; e2e injects a signed session cookie (`e2e/auth.ts`) rather than driving OXID OAuth.

---

## 22. Seed data & demo identifiers

`prisma/seed.ts` is idempotent and exports `SEED` ids used by tests:

- Tenant `demo-tenant`
- Sites Bonn / Cologne with areas
- Device models + inventory instances (`INV-10001`, `INV-10002`)
- Erstanlage Ref* seeds (product kinds, Anlage 2, inspection types, …)
- Prüfpartner catalogues / steps / families (`prisma/fixtures/seed-pruefpartner.json`); demo test equipment for MSR/RTS (Sicherheitstester + Röntgen-Prüfkörper)
- Dispatch targets (mail + OXID)

Try these identifiers after seed:

| Input | Expected stage |
|---|---|
| `INV-10001` | Inventory |
| `(01)04012345678918(21)SN-777` | Catalog (model + serial in identifier) |
| `04012345678949` | BEUDAMED when `BEUDAMED_ADAPTER_MODE=mock` |
| `04012345678956` | Unknown → manual capture |

---

## Related reading

- Root [`README.md`](../README.md) — quick start and high-level architecture
- [`clinic-accounts.docx`](./clinic-accounts.docx) — clinic (and partner) demo logins by tenant: email, password, role, site, qualification
- [`SCHEMA_AND_ARCHITECTURE.md`](./SCHEMA_AND_ARCHITECTURE.md) — schema map (§4.8 Prüfpartner, §5.3–5.4 handoff / inspect)
- `prisma/schema.prisma` — authoritative data model
- `src/constants/permissions.ts` — RBAC defaults + path/menu helpers
- `src/services/roles/roleGrantsService.ts` — DB-backed RoleGrant cache + catalog CRUD
- `src/services/resolve/resolveService.ts` — resolution chain
- `src/services/pruefpartner/*` — catalogue resolution, inspection runs, seal gates, follow-ups list, access evidence, baselines, test equipment
- `src/services/auth/totpService.ts` — 2FA lifecycle
- `src/services/inventory/deviceInventoryService.ts` — inventarnummer allocation & inventarize create

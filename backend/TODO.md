# GRAVIX HEALTH Backend � Phase 3 + Phase 4 TODO

Strict modular-monolith Phase 3 with a clean UUID migration reset, zero-login DRF header authentication, service-layer boundaries, DPDP consent enforcement, and immutable audit logs. Phase 4 adds the Secure File Vault and Local AI Educational Summarizer. Local Windows uses SQLite; `DATABASE_URL` enables PostgreSQL.

## Phase 3 � Backend Core Contracts (B1-B8)

- [x] **B1 � DevHeaderAuthentication, CORS & Settings (`GravixHealth/`):** Build `GravixHealth/auth.py` (`DevHeaderAuthentication`) + helper `get_actor_context(request)`; set it as DRF's default authentication class, allow the two demo headers from `http://localhost:5173`, and keep SQLite local with `DATABASE_URL` PostgreSQL support.
- [x] **B2 � Modular Domain Models with UUID Primary Keys (Anti-IDOR):** Reset stale migrations/DB, then add `PatientProfile`, `ConsentGrant`, `DoctorProfile`, append-only `AuditLog`, and two-way `GrievanceTicket` with UUID PKs and string cross-module references.
- [x] **B3 � Service Contracts & Double-Locked RBAC Permissions:** Add patient consent and Super Admin audit service contracts plus `IsPatientActor`, `IsDoctorActor`, `IsSuperAdminActor`, and `HasActivePatientConsent` requiring active + platform-reviewed doctor + active consent.
- [x] **B4 � Modular REST APIs:** Wire patient profile/emergency/consents, doctor discovery and consent-protected timeline, credentialing, grievance, and metadata-only audit endpoints with audit logging.
- [x] **B5 � Idempotent Synthetic Demo Seeder:** Add `python manage.py seed_synthetic_data` with the three specified doctors, two patients, active Patil consent only, two-way grievances, and initial audit entries.
- [x] **B6 � Fresh Migrations & Database Seeding:** Run `makemigrations`, `migrate`, and `seed_synthetic_data` against a fresh local SQLite database.
- [x] **B7 � Automated Security, Consent & Anti-Tamper Tests:** Prove missing/revoked consent 403, unverified-doctor 403, patient admin access 403, immutable audit logs, and scoped two-way grievance flows.
- [x] **B8 � Final System Check:** Run `python manage.py check` and print the exact PowerShell command to start Django on `http://127.0.0.1:8000`.

## Phase 3 � Production-Grade Backend Hardening (H1-H3)

- [x] **H1 � `DEBUG=True` Kill-Switch on `DevHeaderAuthentication` (`GravixHealth/auth.py`):** The dev header bypass raises `AuthenticationFailed("Dev header authentication is strictly disabled in production mode.")` when `settings.DEBUG` is false, and the authenticator exposes `authenticate_header` so the failure surfaces as `401 Unauthorized`.
- [x] **H2 � Atomic Database Transactions (`@transaction.atomic`):** Consent grant/revoke, emergency profile updates, credentialing review, grievance resolution, and the reports_ai AI regeneration/upload/review/audit writes are wrapped in atomic transactions so mutations and audit logs commit or roll back together.
- [x] **H3 � Default API Pagination (`GravixHealth/settings.py`):** `DEFAULT_PAGINATION_CLASS: "rest_framework.pagination.PageNumberPagination"` and `PAGE_SIZE: 20` configured; doctor, grievance, and audit-log list endpoints return paginated `{count, results}` payloads.

## Phase 4 � Secure File Vault & Local AI Educational Summarizer (R1-R7)

- [x] **R1 � `reports_ai` Domain Models (`reports_ai/models.py`):** Add UUID `MedicalReport` and `AdvisedLabTest` models with private file storage, educational AI fields, regeneration counter, doctor review state, and cross-module string FKs.
- [x] **R2 � File Security & Local AI Service Layer (`reports_ai/services.py` & `ai_engine.py`):** Implement magic-byte validation, 10 MB cap, Pillow EXIF stripping with safe fallbacks, prompt-injection stripping, clinical safety output filtering, local deterministic summarization, and the two-regeneration cap.
- [x] **R3 � Protected REST APIs (`reports_ai/urls.py` & Views):** Wire patient uploads, consent-gated doctor listing, protected file streaming, AI regeneration, doctor review, and advised lab-test endpoints.
- [x] **R4 � Seed Synthetic Reports & Advised Tests (`seed_synthetic_data`):** Add Aarav's synthetic lab PDF, X-Ray PNG, unreadable Vitamin D flag, and Patil's pending advised lab test.
- [x] **R5 � Migrations & Seeding:** Run `python manage.py makemigrations reports_ai`, `python manage.py migrate`, and `python manage.py seed_synthetic_data`.
- [x] **R6 � Security, Magic-Byte & AI Limit Test Suite (`reports_ai/tests.py`):** Prove fake-file rejection, consent and Admin download isolation, two allowed AI regenerations plus 429, doctor review/audit, and advised-test completion.
- [x] **R7 � Final System Check:** Run `python manage.py check` and `python manage.py test` across all apps until 100% pass.

## Phase 5 — Clinic QR Queue, Digital Prescriptions & Emergency Gate (C1-C7)

- [x] **C1 — Emergency Token & `consultations` UUID Models:** Added unique `PatientProfile.emergency_token`; created and registered `consultations` with UUID `ConsultationSlot`, immutable `DigitalPrescription` (instance + queryset save/update/delete locks), and `EmergencyAccessSession`.
- [x] **C2 — Cryptographic Signer, State Machine & Emergency Services (`consultations/services.py`):** Canonical HMAC-SHA256 signer/verifier, zero-crash PDF generator with `reportlab` fallback, atomic terminal-state-safe payment transitions, and 15-minute emergency unlock service with audit logging.
- [x] **C3 — Protected REST APIs (`consultations/views.py`, `urls.py`, `GravixHealth/urls.py`):** Queue/book, owning-doctor status updates, consent-gated multi-specialty prescription issue/list, protected PDF streaming, public QR verification, and emergency unlock/session endpoints returning emergency-safe fields only.
- [x] **C4 — Synthetic Data Seeder:** Aarav deterministic emergency token `GRX-EMG-AARAV-2026`, two Patil consultation slots, and locked signed prescription `GRX-RX-2026-0142`.
- [x] **C5 — Migrations & Seeding:** Ran `makemigrations patients consultations`, `migrate` (with a unique-token data backfill migration), and `seed_synthetic_data`.
- [x] **C6 — Security, Tamper-Proof & Expiry Tests (`consultations/tests.py`):** Prove immutability, QR tamper detection, consent 403, emergency expiry/scope/audit, and NO_SHOW refund with terminal-state rejection.
- [x] **C7 — Final Full-Suite System Check:** Run `python manage.py check` and `python manage.py test` across all apps until 100% pass.

## Final Status

- `python manage.py check` -> no issues.
- `python manage.py test` -> 37 tests passing with 0 errors (patients, doctors, super_admin, reports_ai, consultations).
- Start Django with: `python manage.py runserver 127.0.0.1:8000`

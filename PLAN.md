# GRAVIX HEALTH — Master Architecture & Execution Plan

## 1. Non-Negotiable Constraints & Governance
- **Budget:** Strict ₹0 local MVP target. No paid APIs, paid OCR, paid TURN servers, paid hosting, or real payment gateways.
- **Data Rule:** 100% synthetic/demo data only during development. Zero real patient health records (PHI).
- **Legal & Medical Boundary:** India-first DPDP Act 2023 / Rules 2025 privacy-by-design (no premature compliance claims). AI is strictly educational/assistive only—never diagnoses, prescribes, or alters dosage. Online consultation is never emergency care.
- **UI/UX Design System (Option A):** Modern Premium Healthcare (`#142D4E` Deep Navy, `#16A6A1` Teal, `#FFFFFF` White, `#F3F6FA` Light Grey, `#26364A` Dark Slate Text). Mobile-First Responsive Progressive Web App (PWA) so small clinics without laptops can run everything on a smartphone.

## 2. Approved Tech Stack
- **Frontend:** React + TypeScript + Tailwind CSS (PWA-ready, role-guarded routes).
- **Backend:** Python + Django + Django REST Framework (DRF).
- **Database:** PostgreSQL (via environment variables; `.env` excluded via `.gitignore`).
- **Local AI:** Lightweight local NLP/summarizer with a deterministic Rule-Based Educational Template fallback; max 2 regenerations per report; mandatory "Educational Only — Not Medical Advice" disclaimer and "Doctor-Reviewed" distinction badge.
- **Audio Consultation:** Audio-only WebRTC (`aiortc` + free public STUN) with graceful fallback to Async Voice Notes + Role-Filtered Chat when NAT blocks P2P audio.

## 3. Three Independent Portals & Core Workflows (21+ Features)
1. **Patient Portal (Patient-Owned Health Vault):**
   - Registration/Login (OTP direction / synthetic dev auth + console password reset).
   - Health Vault: Upload PDF, JPG, PNG (max 10 MB) or add optional diagnostic lab link.
   - AI Report Viewer: Side-by-side original report + plain-language AI summary + unreadable scan flags.
   - Doctor Discovery & Simulated Booking: Filter by Medical System (Allopathy, Homeopathy, Ayurveda) & Specialty (Ortho, Surgeon, General, etc.); 15/30/45/60-min slots; simulated payment state.
   - Consent Handover (Dr. 1 -> Dr. 2): Granular per-doctor consent toggles; when switching doctors, previous prescriptions/reports stay owned by the patient and appear read-only on Dr. 2's timeline with clear attribution (`Issued by Dr. 1 • Read-Only`).
   - Controlled Emergency Profile: Patient-selected blood group, critical allergies, emergency contacts; free forever (never paywalled); time-limited dynamic QR/token access with reason logging.
2. **Doctor Portal (Mobile-First Clinic PWA):**
   - Registration & Credential Submission (System of Medicine + Council Reg No.).
   - Zero-Doctor-Upload & Clinic QR Queue: Doctors never upload reports. Patients upload from home or scan the Clinic Table QR code to join Today's Queue (`New Patient - No Report` vs. `Report Uploaded + AI Ready`).
   - Smart X-Ray / Image Viewer: Built-in lightbox with Pinch-to-Zoom, Pan, Brightness/Contrast, and Negative/Invert controls for JPG/PNG X-rays.
   - 30-Second Multi-Specialty Smart Rx Builder: Specialty-adaptive UI (Allopathy `1-0-1`, Homeopathy `Potency 30/200/1M + Globules + Diet restrictions`, Ortho `X-Ray/Physio chips`, Surgeon `Pre/Post-Op & Suture removal date`), autocomplete medicines, 1-tap dosage/days, saved Favorite Combos, and ReportLab PDF generation (`GRX-RX-YYYY-NNNN` + verification QR).
   - AI Summary Review: Approve/edit patient AI summaries with distinct `Doctor-Reviewed` tag.
3. **Super Admin Portal:**
   - Single Platform Owner account.
   - Doctor Credentialing Queue: Review uploaded license documents and set status (`Documents Reviewed by Platform Admin` — never implying external government registry verification).
   - Privacy-Safe Audit Logs: View metadata audit trails without blanket access to confidential patient medical records.

## 4. Security-by-Design (Anti-Hacking Guardrails)
- **Anti-IDOR:** Use UUIDs instead of sequential integer IDs for all medical resources; enforce server-side DRF object-level permissions + active consent verification on every endpoint.
- **Safe File Uploads:** Validate file Magic Bytes (MIME type), enforce 10 MB cap, strip EXIF metadata from images, and serve files via authenticated permission-checked views.
- **Tamper-Proof QR Tokens:** Sign Emergency QR and Prescription (`GRX-RX-...`) tokens using HMAC-SHA256 with auto-expiry (15–30 mins for emergency access) and IP rate-limiting.
- **AI Prompt Injection Defense:** Pass only sanitized extracted text to local AI and filter outputs to block diagnosis/prescription terms.
- **Session & Audit Security:** Store JWTs in `HttpOnly`, `Secure`, `SameSite=Strict` cookies (never `localStorage`); maintain append-only, non-deletable security audit logs.

## 5. Phased Execution Roadmap
- **Stage A:** Read-Only directory/environment inspection & PostgreSQL verification.
- **Phase 1:** Clean `frontend/` & `backend/` separation, `.env.example`, `.gitignore`, Django health-check endpoint, and React/Tailwind shell.
- **Phase 2:** UI/UX design system & three independent portal shells with synthetic demo states.
- **Phase 3:** Custom User model, JWT `HttpOnly` cookie auth, RBAC permissions, granular DPDP consent model, and append-only Audit Logs.
- **Phase 4:** Secure report upload (PDF/JPG/PNG), Smart X-Ray Zoom/Invert viewer, local AI educational summary pipeline, and doctor review workflow.
- **Phase 5:** Clinic QR queue, simulated booking, WebRTC audio-only room + chat, and Multi-Specialty 30-Sec Smart Rx Builder (`GRX-RX-YYYY-NNNN` PDF).
- **Phase 6:** Controlled time-limited Emergency QR access, negative RBAC/security test suite (`bandit` + unit tests), and GitHub backup prep.
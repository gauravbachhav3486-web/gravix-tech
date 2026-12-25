# GRAVIX TECH

GRAVIX TECH is a white-label digital clinic and hospital operating system for Indian healthcare providers. It gives doctors, clinics, and hospitals an owned web presence, a rapid Smart Rx workflow with public QR verification, direct clinic UPI payments with a 48-hour refund shield, and all-India patient discovery without marketplace commission.

- Website: https://gravixtech.in
- Repository: https://github.com/gauravbachhav3486-web/gravix-tech
- License: MIT

## Core Capabilities

### White-Label Clinic and Hospital OS
- Branded public clinic pages at `/c/:slug` and hospital pages at `/h/:slug`.
- Dedicated Patient, Doctor, Receptionist, and Super Admin workspaces.
- Clinic profiles, OPD timings, consultation fees, staff access, and direct booking paths.
- Hospital organization management, associate doctors, and public hospital discovery.

### 10-Second Smart Rx Pad with QR Verification
- Rapid specialty-aware prescription pad with dosage shortcuts, saved combinations, digital signature, and clinic stamp support.
- Issued prescriptions are locked, tamper-evident, and available as PDF documents.
- Public verification route `/verify-rx/:rxCode` validates prescription integrity and status through a QR code or Rx code.

### ₹0-Commission Direct Clinic UPI + 48-Hr Refund Shield
- Direct clinic UPI payments with UTR capture and daily clinic ledger views.
- Zero marketplace commission on consultation payments.
- Patient refund requests with automatic escalation to Super Admin when a clinic does not act within 48 hours.
- Controlled appointment status transitions for booking, completion, no-show, payment, and refund settlement.

### All-India PIN Code and Location Discovery
- Search clinics and doctors by PIN code, city, village, district, state, specialty, or name.
- Catalog, imported clinic, OpenStreetMap, and optional Google Places results merged into one directory.
- Exact Google Maps search link for any typed clinic or doctor query with the selected location.
- Public clinic suggestion flow that saves a clinic from a pasted Google Maps link via `POST /api/doctors/india-directory/suggest/`.

### Tele-Consult and Nearest Chemist QR Flow
- Tele-consult and in-clinic consultation modes with clinic QR walk-in queues.
- Patient-owned health vault, educational report summaries, and doctor-reviewed report workflows.
- Shared prescription QR verification for chemists and a nearest medical shop lookup.
- Controlled emergency QR profile access with time-limited unlock, minimum necessary data exposure, and audit logging.

## Application Routes

| Route | Purpose |
| --- | --- |
| `/` | Public landing page for patients, clinics, and hospitals |
| `/login`, `/doctor-signup` | Sign in, registration, OTP login, and clinic claim onboarding |
| `/patient` | Patient portal for records, bookings, prescriptions, and emergency card |
| `/doctor` | Doctor clinic workspace for queue, consultations, Smart Rx, and settings |
| `/receptionist` | Clinic front desk for bookings, payments, and refunds |
| `/admin` | Super Admin governance, credentialing, and audit workspace |
| `/c/:slug` | White-label public clinic page |
| `/h/:slug` | Public hospital page |
| `/verify-rx/:rxCode` | Public prescription QR verification |
| `/emergency`, `/emergency-scan` | Emergency QR profile unlock flow |
| `/api/health/` | Backend health check endpoint |

## Local Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, Lucide React, qrcode.react, and Oxlint.
- **Backend:** Python 3.13, Django 6.1, Django REST Framework, SimpleJWT, django-cors-headers, WhiteNoise, Gunicorn, ReportLab, Pillow, and PyMuPDF.
- **Database:** PostgreSQL in production; SQLite for local development.
- **Deployment:** Render Blueprint with Render Postgres, a Django web service, and a Vite/React static site.

## Getting Started

### Prerequisites

- Python 3.13
- Node.js 20.19+ or 22.12+ with npm
- Git

### Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_synthetic_data
python manage.py runserver 127.0.0.1:8000
```

The API health check is available at `http://127.0.0.1:8000/api/health/`.

### Frontend Setup

```powershell
cd frontend
npm ci
npm run dev
```

The frontend runs at `http://localhost:5173` and defaults to the local API at `http://127.0.0.1:8000/api`. Create `frontend/.env.local` and set `VITE_API_BASE_URL` if your API runs elsewhere; Vite loads that file automatically.

## Environment Variables

`.env.example` is the reference template for backend environment variables. Django reads them from the process environment and does not auto-load a `.env` file, so export them in your shell locally or configure them in Render (where they are injected automatically). Never commit real credentials.

| Variable | Used By | Purpose |
| --- | --- | --- |
| `SECRET_KEY` | Backend | Django signing key; generate a unique secret in production |
| `DEBUG` | Backend | Set to `False` in production |
| `ALLOWED_HOSTS` | Backend | Comma-separated hostnames, including `.onrender.com` and custom domains |
| `DATABASE_URL` | Backend | PostgreSQL connection string; local development can use SQLite |
| `CORS_ORIGINS` | Backend | Comma-separated frontend origins allowed to call the API |
| `CSRF_TRUSTED_ORIGINS` | Backend | Comma-separated trusted HTTPS origins for Django forms and admin |
| `FRONTEND_URL` | Backend | Public frontend origin embedded in QR codes and verification links |
| `GOOGLE_PLACES_API_KEY` | Backend | Optional key enabling live Google Places clinic results |
| `VITE_API_BASE_URL` | Frontend | Public API base URL, for example `https://gravix-tech-api.onrender.com/api` |

## Security and Privacy

- Secrets, SQLite databases, environment files, build output, virtual environments, and local recordings are excluded by `.gitignore`.
- Patient uploads are stored privately and streamed through permission-checked API endpoints.
- Uploads are validated by magic bytes and size limits; images are stripped of EXIF metadata.
- Role and consent checks enforce patient, doctor, receptionist, and Super Admin boundaries.
- Prescription and emergency flows use signed tokens, expiry controls, and metadata-only audit trails.
- Rate limiting covers login, OTP, emergency unlock, and public prescription verification.
- Production settings support HTTPS proxy headers, secure cookies, WhiteNoise static serving, and explicit CORS/CSRF trusted origins.

GRAVIX TECH is intended for use with properly authorized data. Report summaries are educational and assistive only, not medical advice or diagnosis. Complete applicable legal, privacy, and clinical safety reviews before handling real patient data.

## Google Search Indexing and SEO

- `frontend/public/robots.txt` allows crawlers and points to https://gravixtech.in/sitemap.xml.
- `frontend/public/sitemap.xml` lists the homepage, login, emergency, sample clinic/hospital, and prescription verification routes.
- `frontend/index.html` provides the canonical URL, description, keywords, OpenGraph/Twitter metadata, and JSON-LD structured data for `SoftwareApplication`, `MedicalBusiness`, and `Organization`.

## Render Blueprint Deployment

The root `render.yaml` defines the production topology:

- `gravix-tech-db`: Render PostgreSQL database.
- `gravix-tech-api`: Django backend web service with `rootDir: backend`, `autoDeploy: true`, build-time migrations and static collection, Gunicorn start command, and health check at `/api/health/`.
- `gravix-tech-web`: Vite/React static site with `rootDir: frontend`, `autoDeploy: true`, `npm ci && npm run build`, publish path `./dist`, and SPA rewrite `/*` to `/index.html`.
- Environment variables configure `.onrender.com` and custom-domain support for `ALLOWED_HOSTS`, `CORS_ORIGINS`, and `CSRF_TRUSTED_ORIGINS`.
- `SECRET_KEY` is generated by Render and `DATABASE_URL` is injected from `gravix-tech-db`.

### Deploy Steps

1. Push the `main` branch to GitHub.
2. In the Render Dashboard, create a new Blueprint and select this repository.
3. Apply `render.yaml`; provide a value for `GOOGLE_PLACES_API_KEY` if live Google Places discovery is required.
4. Wait for `gravix-tech-api` and `gravix-tech-web` to deploy, then verify `https://gravix-tech-api.onrender.com/api/health/`.
5. When adding the custom domain `gravixtech.in`, update `FRONTEND_URL`, `VITE_API_BASE_URL`, `ALLOWED_HOSTS`, `CORS_ORIGINS`, and `CSRF_TRUSTED_ORIGINS` in Render if service URLs change.

## Testing and Build Verification

```powershell
cd backend
python manage.py test

cd ..\frontend
npx tsc --noEmit
npm run build
```

## License

Released under the MIT License. Copyright (c) 2026-2027 Gaurav Bachhav / GRAVIX TECH. See [LICENSE](LICENSE) for the full license text.

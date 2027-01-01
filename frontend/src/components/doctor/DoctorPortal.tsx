import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  ClipboardList,
  Clock3,
  FlaskConical,
  IndianRupee,
  PenLine,
  Phone,
  QrCode,
  Search,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import PortalLayout from '../PortalLayout'
import DosageTiming from '../DosageTiming'
import CouncilVerifiedBadge from '../CouncilVerifiedBadge'
import EmptyState from '../EmptyState'
import HospitalWorkspace from './HospitalWorkspace'
import DoctorProfileDrawer from './DoctorProfileDrawer'
import TableQrStandee from '../TableQrStandee'
import {
  addDoctorIssue,
  formatIssueTimestamp,
  GRIEVANCE_EVENT,
  GRIEVANCE_STATUS_STYLES,
  ISSUE_CATEGORIES,
  ISSUE_PATIENTS,
  loadDoctorIssues,
  nextTicketId,
} from '../../lib/grievances'
import type { DoctorIssue } from '../../lib/grievances'
import {
  addAdvisedTest,
  addSharedRx,
  appendRxAudit,
  formatMedicineDetails,
  formatRxAuditTimestamp,
  formatSharedRxDate,
  hashDoctorId,
  loadAdvisedTests,
  loadSharedRx,
  nextSharedRxId,
  SHARED_TESTS_EVENT,
} from '../../lib/prescriptions'
import type { AdvisedTest, SharedRx, SharedRxMedicine } from '../../lib/prescriptions'
import {
  AI_REVIEWS_EVENT,
  formatAiReviewDate,
  getAiReview,
  upsertAiReview,
} from '../../lib/aiReviews'
import type { AiReview } from '../../lib/aiReviews'
import {
  ApiError,
  DEMO_PERSONA_EVENT,
  PERSONAS,
  apiRequest,
  downloadProtectedFile,
  fetchProtectedBlob,
  getActivePersona,
  logoutUser,
  setActivePersona,
  unwrapList,
} from '../../lib/apiClient'
import type { DemoPersona } from '../../lib/apiClient'
import {
  buildAllPatientInstructions,
  buildPatientInstructions,
  formatCatalogMedicine,
  isPediatricAge,
  medicineAllergyMatch,
} from '../../lib/smartRx'
import type {
  ApiPrescription,
  MedicineCatalogItem,
  MedicineSearchResult,
  PrescriptionStatus,
} from '../../lib/smartRx'
import { useLanguage } from '../../i18n/LanguageContext'
import type { TranslationKey } from '../../i18n/translations'

const unpackLocalizedInstruction = (value: unknown, language: string): string => {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record[language] === 'string') return record[language]
    if (typeof record.en === 'string') return record.en
  }
  return ''
}

type QueueStatus = 'WAITING' | 'IN_CONSULT' | 'COMPLETED'

type QueuePatient = {
  id: string
  tokenNumber: string
  name: string
  age: number
  reason: string
  status: QueueStatus
  waitMin: number
  consultationMode?: string
}

type DirectoryPatient = {
  id: string
  name: string
  phone: string
  age: number | null
  gender: string
  blood_group: string
  allergies: string
  total_visits: number
  last_visit: string | null
}

type DirectoryMedicine = {
  medicine: string
  dosage: string
  duration: string
  timing: string
  instructions: string
  generic_salt: string
}

type DirectoryPrescription = {
  id: string
  rx_code: string
  issued_at: string | null
  medical_system: string
  symptoms: string[]
  diagnosis_notes: string
  advised_tests: string[]
  medicines: DirectoryMedicine[]
  dosage: string
  duration: string
  instructions: string
}

type DirectoryReport = {
  id: string
  title: string
  file_name: string
  report_type: string
  report_type_display: string
  uploaded_at: string | null
  file_url: string
  preview_url: string
  plain_language_summary: string
  ai_summary_translations: Record<string, string>
  is_doctor_reviewed: boolean
  doctor_clinical_note: string
}

type DirectoryRecords = {
  patient: DirectoryPatient
  prescriptions: DirectoryPrescription[]
  reports: DirectoryReport[]
}

type Specialty = 'Allopathy' | 'Homeopathy' | 'Ortho' | 'Surgeon'

type ConsultationMode = 'IN_CLINIC' | 'ONLINE'

type BillingCycleKey = 'MONTHLY' | 'HALF_YEARLY' | 'ANNUAL'

type SubscriptionTierKey = 'STARTER' | 'PRO' | 'HOSPITAL'

type DoctorSubscription = {
  subscription_tier: 'TRIAL' | SubscriptionTierKey
  subscription_tier_display: string
  billing_cycle: 'TRIAL' | BillingCycleKey
  billing_cycle_display: string
  trial_ends_at: string | null
  trial_days_remaining: number
  subscription_expires_at: string | null
  subscription_status: 'ACTIVE' | 'EXPIRED'
  subscription_status_display: string
  subscription_active: boolean
}

type RazorpayOrder = {
  key_id: string
  order_id: string
  amount: number
  currency: string
  tier: SubscriptionTierKey
  cycle: BillingCycleKey
  plan_name: string
  amount_inr: number
  days: number
}

const SUBSCRIPTION_CYCLES: {
  key: BillingCycleKey
  label: TranslationKey
  suffix: TranslationKey
  short: TranslationKey
}[] = [
  { key: 'MONTHLY', label: 'Monthly', suffix: '/mo', short: '/mo' },
  { key: 'HALF_YEARLY', label: '6 Months', suffix: '/ 6 mo', short: '/ 6 mo' },
  { key: 'ANNUAL', label: '1 Year', suffix: '/ yr', short: '/ yr' },
]

const SUBSCRIPTION_PLANS: {
  tier: SubscriptionTierKey
  name: TranslationKey
  description: TranslationKey
  features: TranslationKey[]
  prices: Record<BillingCycleKey, number>
  popular?: boolean
}[] = [
  {
    tier: 'STARTER',
    name: 'Clinic Starter',
    description: 'Clinic Starter for independent doctors',
    features: [
      'Branded /c/:slug clinic page',
      '10-Second Smart Rx Pad',
      'Digital signature and round stamp',
      'Direct Clinic UPI (0% Commission)',
    ],
    prices: { MONTHLY: 199, HALF_YEARLY: 499, ANNUAL: 799 },
  },
  {
    tier: 'PRO',
    name: 'Clinic Pro',
    description: 'Clinic Pro for growing practices',
    features: [
      'Everything in Clinic Starter',
      'Privacy-safe audit logs and DPDP controls',
      'Refund escalation and grievance resolution',
      'Priority support and custom domain setup',
    ],
    prices: { MONTHLY: 299, HALF_YEARLY: 699, ANNUAL: 999 },
    popular: true,
  },
  {
    tier: 'HOSPITAL',
    name: 'Hospital Hub',
    description: 'Hospital Hub for multi-doctor hospitals',
    features: [
      'Everything in Clinic Pro',
      'Dedicated RECEPTIONIST desk accounts',
      'Multi-doctor OPD queue',
      'Hospital-grade role and privacy controls',
    ],
    prices: { MONTHLY: 499, HALF_YEARLY: 799, ANNUAL: 999 },
  },
]

const formatSubscriptionDate = (value: string | null): string => {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleDateString()
}

type RxLine = {
  id: number
  medicine: string
  instruction: string
  timing: string
  days: string
  catalogId?: string
  genericSalt?: string
  brandName?: string
  dosageForm?: string
  strength?: string
  isScheduleX?: boolean
  isPediatricFriendly?: boolean
  pediatricDose?: string
}

type IssuedRx = {
  id: string
  patient: string
  specialty: Specialty
  medicines: string[]
  advisedTest?: string
  issuedAt: string
  serverId?: string
  patientId?: string
  hmac?: string
  status?: PrescriptionStatus
  snapshot?: {
    lines: RxLine[]
    symptoms: string
    postOpNotes: string
    advisedTest: string
    specialty: Specialty
    patientWeightKg: string
    pediatricDose: string
  }
}

type DoctorLog = {
  time: string
  action: string
}

type TimelineEntry = {
  id: string
  title: string
  date: string
  attribution: string
  consentApproved: boolean
}

type Notice = {
  text: string
  error: boolean
}

type ApiSlot = {
  id: string
  token_number: string
  patient_id: string
  patient_name: string
  patient_age: number | null
  slot_time: string
  duration_mins: number
  queue_status: string
  queue_status_label: string
  has_uploaded_report: boolean
  booking_mode_label: string
  consultation_mode: string
  consultation_mode_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  utr_number: string | null
  amount_inr: string
  refund_status: string
  refund_status_label: string
  refund_reason: string
  patient_refund_upi: string
  refund_utr: string | null
  refund_requested_at: string | null
  refund_elapsed_hours: number | null
}

type DailyLedger = {
  date: string
  total_appointments: number
  cash_collected: number
  upi_collected: number
  refunded_amount: number
  net_collection: number
  pending_amount: number
  upi_pending_count: number
}

type CredentialAuditEvent = {
  id: string
  timestamp: string
  actor_role: string
  action_type: string
  metadata: Record<string, unknown>
}

type CredentialAudit = {
  doctor_id: string
  verification_status: string
  certificate_available: boolean
  certificate_sha256: string
  certificate_uploaded_at: string | null
  certificate_purged_at: string | null
  anti_quackery_declared: boolean
  audit_trail: CredentialAuditEvent[]
}

type ApiReport = {
  id: string
  patient_id: string
  patient_name: string
  title: string
  report_type_display: string
  ai_summary: string
  is_doctor_reviewed: boolean
  reviewed_by_name: string | null
  doctor_clinical_note: string
  verified_by_doctor: string | null
  verified_by_doctor_name: string | null
  verified_at: string | null
  doctor_verification_note: string
  created_at: string
}

type ApiTimeline = {
  patient: {
    id: string
    full_name: string
    blood_group: string
    critical_allergies: string
    age: number | null
    gender: string
    emergency_contact_phone: string
  }
}

type ApiGrievance = {
  id: string
  ticket_code: string
  patient_name: string
  doctor_name: string
  category: string
  description: string
  status: string
  created_at: string
}

type ClinicStaffMember = {
  id: string
  staff_name: string
  email: string
  staff_phone: string
  invite_code: string
  clinic_closing_time: string
  clinic_closing_time_display: string
  desk_takeover_by_doctor: boolean
  is_active: boolean
}

type ClinicWorkspace = {
  clinic_name: string
  slug: string
  tagline: string
  address: string
  state: string
  district: string
  taluka: string
  city: string
  opd_timings: string
  consultation_fee: number
  theme_color: string
  google_maps_url: string
  clinic_upi_id: string
  is_active: boolean
  clinic_closing_time: string
  clinic_closing_time_display: string
  active_staff_count: number
  desk_takeover_by_doctor: boolean
  print_mode: 'FULL_DIGITAL_LETTERHEAD' | 'PRE_PRINTED_A4_MARGIN'
  print_mode_label: string
  signature_available: boolean
  stamp_available: boolean
  signature_url: string | null
  stamp_url: string | null
  doctor: {
    id: string
    full_name: string
    medical_system: string
    specialty: string
    qualification: string
    council_reg_no: string
    verification_status: string
    is_verified: boolean
    live_opd_status: string
  }
  staff: ClinicStaffMember[]
}

type ClinicDraft = {
  clinic_name: string
  tagline: string
  address: string
  state: string
  district: string
  taluka: string
  city: string
  opd_timings: string
  consultation_fee: string
  theme_color: string
  google_maps_url: string
  clinic_upi_id: string
  clinic_closing_time: string
  is_active: boolean
  print_mode: 'FULL_DIGITAL_LETTERHEAD' | 'PRE_PRINTED_A4_MARGIN'
}

type StaffInvitePayload = {
  id: string
  invite_code: string
  staff_name: string
  staff_phone: string
  clinic_name: string
  clinic_slug: string
  clinic_closing_time: string
  clinic_closing_time_display: string
  join_path: string
  join_url: string
  is_active: boolean
  created_at: string
}

type StaffRevokeResponse = {
  detail: string
  staff_id: string
  is_active: boolean
  active_staff_count: number
  desk_takeover_by_doctor: boolean
  workspace: ClinicWorkspace
}

type DeskTakeoverResponse = {
  desk_takeover_by_doctor: boolean
  active_staff_count: number
  staff_name: string
  invite_code: string
  workspace: ClinicWorkspace
}

const formatClinicClock = (value: string) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(value || '')
  if (!match) return value || ''
  const hours = Number(match[1])
  const minutes = match[2]
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const displayHour = hours % 12 || 12
  return `${displayHour}:${minutes} ${suffix}`
}

const formatLiveDate = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

const patientInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase() || 'P'

const focusSmartRxMedicineInput = () => {
  window.setTimeout(() => {
    const input = document.getElementById('smart-rx-medicine-input') as HTMLInputElement | null
    if (!input) return
    input.scrollIntoView({ behavior: 'smooth', block: 'center' })
    input.focus({ preventScroll: true })
  }, 180)
}

const grievanceStatus = (status: string): DoctorIssue['status'] => {
  if (status === 'RESOLVED') return 'Resolved'
  if (status === 'ACCOUNT_RESTRICTED') return 'Booking Restricted'
  if (status === 'WARNING_ISSUED') return 'Notice Sent to Patient'
  return 'Open'
}

const TABS = [
  { key: 'opd', label: "Today's OPD" },
  { key: 'patients', label: 'Patients & Records' },
  { key: 'clinic', label: 'Clinic & Hospital' },
  { key: 'accounts', label: 'Accounts & Vault' },
  { key: 'subscription', label: 'Subscription & Plans' },
]

const STATUS_META: Record<QueueStatus, { label: string; classes: string }> = {
  WAITING: {
    label: 'Waiting',
    classes: 'bg-slate-100 text-slate-600',
  },
  IN_CONSULT: {
    label: 'In Consult',
    classes: 'bg-[#16A6A1]/10 text-[#0F766E]',
  },
  COMPLETED: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-700',
  },
}

const SPECIALTY_ORDER: Specialty[] = ['Allopathy', 'Homeopathy', 'Ortho', 'Surgeon']

const SPECIALTY_CONFIG: Record<
  Specialty,
  { chips: string[]; favorite: Array<{ medicine: string; instruction: string }> }
> = {
  Allopathy: {
    chips: ['1-0-1', 'After Food', '5 Days'],
    favorite: [
      { medicine: 'Tab. Diclofenac 50mg', instruction: '1-0-1' },
      { medicine: 'Tab. Calcium + D3', instruction: 'After Food' },
    ],
  },
  Homeopathy: {
    chips: ['Potency 30/200', 'Globules', 'Diet Restrictions'],
    favorite: [
      { medicine: 'Arnica Montana 30', instruction: 'Potency 30/200' },
      { medicine: 'Nux Vomica 200', instruction: 'Globules' },
    ],
  },
  Ortho: {
    chips: ['1-0-1', 'After Food', 'Suture Removal Date'],
    favorite: [
      { medicine: 'Tab. Etoricoxib 60mg', instruction: '1-0-1' },
      { medicine: 'Tab. Shelcal 500', instruction: 'After Food' },
    ],
  },
  Surgeon: {
    chips: ['Suture Removal Date', 'After Food', '7 Days'],
    favorite: [
      { medicine: 'Tab. Amoxicillin 500mg', instruction: 'After Food' },
      { medicine: 'Tab. Pantoprazole 40mg', instruction: '7 Days' },
    ],
  },
}

const SPECIALTY_BY_SYSTEM: Record<string, Specialty> = {
  ALLOPATHY: 'Allopathy',
  GENERAL: 'Allopathy',
  HOMEOPATHY: 'Homeopathy',
  ORTHO: 'Ortho',
  ORTHOPEDICS: 'Ortho',
  SURGEON: 'Surgeon',
  SURGERY: 'Surgeon',
  DENTAL: 'Allopathy',
}

const PEDIATRIC_DOSE_OPTIONS = ['2.5 ml', '5 ml', '10 drops']

const DOSAGE_PRESETS = ['1-0-1', '1-1-1', '1-0-0', '0-0-1', 'SOS'] as const
const SLOT_OPTIONS = [
  { label: 'Morning', index: 0 },
  { label: 'Afternoon', index: 1 },
  { label: 'Night', index: 2 },
] as const
const MEAL_TIMING_OPTIONS = ['Before Food', 'After Food', 'Empty Stomach', 'With Water'] as const
const DURATION_OPTIONS = ['3 Days', '5 Days', '7 Days', '15 Days'] as const

const ADVISED_TEST_OPTIONS = [
  'None',
  'CBC Blood Test',
  'Fasting Blood Sugar',
  'Knee X-Ray AP/Lateral',
  'MRI Lumbar Spine',
  'Custom Test',
] as const

const TIMELINE: TimelineEntry[] = [
  {
    id: 't1',
    title: 'Left Knee Digital X-Ray',
    date: '12 Feb 2026',
    attribution: 'Issued by Dr. 1 • Read-Only',
    consentApproved: true,
  },
  {
    id: 't2',
    title: 'CBC + ESR Lab Report',
    date: '08 Feb 2026',
    attribution: 'Uploaded by Patient • Consent Granted',
    consentApproved: true,
  },
  {
    id: 't3',
    title: 'AI Plain-Language Summary',
    date: '08 Feb 2026',
    attribution: 'Generated • Educational Only',
    consentApproved: true,
  },
  {
    id: 't4',
    title: 'Consultation Note — Shoulder',
    date: '22 Jan 2026',
    attribution: 'Issued by Dr. 1 • Read-Only',
    consentApproved: false,
  },
  {
    id: 't5',
    title: 'Prescription GRX-RX-2026-0142',
    date: 'Today, 09:42 AM',
    attribution: 'Issued by Dr. R. Patil',
    consentApproved: true,
  },
]

const QR_SIZE = 21
const QR_MODULES: boolean[][] = Array.from({ length: QR_SIZE }, (_, row) =>
  Array.from({ length: QR_SIZE }, (_, col) => {
    const inFinder =
      (row < 7 && col < 7) || (row < 7 && col >= QR_SIZE - 7) || (row >= QR_SIZE - 7 && col < 7)
    if (inFinder) return false
    return (row * 31 + col * 17 + row * col) % 7 < 3
  })
)

const QR_FINDERS: Array<[number, number]> = [
  [0, 0],
  [0, QR_SIZE - 7],
  [QR_SIZE - 7, 0],
]

const formatNow = () =>
  new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })

const formatDuration = (totalSeconds: number) => {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

const QrPattern = ({ size = 168, dark = '#142D4E' }: { size?: number; dark?: string }) => {
  const { t } = useLanguage()
  return (
  <svg
    width={size}
    height={size}
    viewBox="0 0 210 210"
    role="img"
    aria-label={t("Clinic walk-in check-in QR code")}
  >
    <rect width="210" height="210" fill="#FFFFFF" />
    {QR_MODULES.map((rowCells, row) =>
      rowCells.map((filled, col) =>
        filled ? (
          <rect
            key={`module-${row}-${col}`}
            x={col * 10}
            y={row * 10}
            width="10"
            height="10"
            fill={dark}
          />
        ) : null
      )
    )}
    {QR_FINDERS.map(([row, col]) => (
      <g key={`finder-${row}-${col}`}>
        <rect x={col * 10} y={row * 10} width="70" height="70" fill={dark} />
        <rect x={col * 10 + 10} y={row * 10 + 10} width="50" height="50" fill="#FFFFFF" />
        <rect x={col * 10 + 20} y={row * 10 + 20} width="30" height="30" fill={dark} />
      </g>
    ))}
  </svg>
  )
}

const KneeXRay = () => {
  const { t } = useLanguage()
  return (
  <svg
    viewBox="0 0 400 520"
    className="h-[380px] w-auto"
    role="img"
    aria-label={t("Synthetic knee joint X-ray illustration")}
  >
    <defs>
      <linearGradient id="boneGradient" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#f8fafc" />
        <stop offset="45%" stopColor="#cbd5e1" />
        <stop offset="100%" stopColor="#64748b" />
      </linearGradient>
      <linearGradient id="boneGradientSoft" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#94a3b8" />
        <stop offset="50%" stopColor="#e2e8f0" />
        <stop offset="100%" stopColor="#94a3b8" />
      </linearGradient>
      <radialGradient id="xrayGlow" cx="50%" cy="45%" r="65%">
        <stop offset="0%" stopColor="#16324f" />
        <stop offset="100%" stopColor="#0B1523" />
      </radialGradient>
    </defs>
    <rect width="400" height="520" fill="url(#xrayGlow)" />
    {Array.from({ length: 9 }, (_, index) => (
      <line
        key={`grid-v-${index}`}
        x1={index * 50}
        y1={0}
        x2={index * 50}
        y2={520}
        stroke="#1e3a5f"
        strokeWidth="0.5"
        opacity="0.5"
      />
    ))}
    {Array.from({ length: 11 }, (_, index) => (
      <line
        key={`grid-h-${index}`}
        x1={0}
        y1={index * 52}
        x2={400}
        y2={index * 52}
        stroke="#1e3a5f"
        strokeWidth="0.5"
        opacity="0.5"
      />
    ))}
    <path
      d="M176 26 L224 26 L229 182 C252 193 264 219 254 244 C246 263 225 272 200 272 C175 272 154 263 146 244 C136 219 148 193 171 182 Z"
      fill="url(#boneGradient)"
      stroke="#e2e8f0"
      strokeWidth="1.5"
      opacity="0.95"
    />
    <path
      d="M190 40 C192 100 194 140 196 176 M210 40 C208 100 206 140 204 176"
      stroke="#0B1523"
      strokeWidth="1"
      opacity="0.25"
      fill="none"
    />
    <ellipse
      cx="200"
      cy="228"
      rx="30"
      ry="40"
      fill="url(#boneGradientSoft)"
      stroke="#f1f5f9"
      strokeWidth="1.5"
      opacity="0.9"
    />
    <ellipse cx="200" cy="286" rx="66" ry="9" fill="#0B1523" opacity="0.85" />
    <path
      d="M166 292 L234 292 C240 330 240 360 236 396 C232 436 226 474 220 500 L180 500 C174 474 168 436 164 396 C160 360 160 330 166 292 Z"
      fill="url(#boneGradient)"
      stroke="#e2e8f0"
      strokeWidth="1.5"
      opacity="0.95"
    />
    <path d="M166 292 L234 292" stroke="#f8fafc" strokeWidth="3" opacity="0.8" />
    <path
      d="M250 312 L262 316 C270 360 272 420 268 480 L254 480 C250 428 246 360 250 312 Z"
      fill="url(#boneGradientSoft)"
      stroke="#cbd5e1"
      strokeWidth="1.2"
      opacity="0.85"
    />
    <path
      d="M184 310 C190 360 192 420 190 470 M216 310 C212 360 210 420 212 470"
      stroke="#0B1523"
      strokeWidth="1"
      opacity="0.2"
      fill="none"
    />
    <text x="28" y="40" fill="#7dd3fc" fontSize="14" fontFamily="monospace" opacity="0.8">
      L
    </text>
    <text x="324" y="496" fill="#7dd3fc" fontSize="10" fontFamily="monospace" opacity="0.6">
      AP VIEW
    </text>
    <rect x="0" y="250" width="400" height="1.5" fill="#22d3ee" opacity="0.35" />
  </svg>
  )
}

const DoctorPortal = () => {
  const { lang, setLang, t, tStatus } = useLanguage()
  const [workspaceTab, setWorkspaceTab] = useState<
    'opd' | 'patients' | 'clinic' | 'accounts' | 'subscription'
  >('opd')
  const [clinicalDrawerOpen, setClinicalDrawerOpen] = useState(false)
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false)

  useEffect(() => {
    if (!clinicalDrawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setClinicalDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clinicalDrawerOpen])
  const [tab, setTabState] = useState('queue')
  const setTab = (next: string) => {
    setTabState(next)
    if (next === 'clinic') setWorkspaceTab('clinic')
    else if (next === 'plans') setWorkspaceTab('subscription')
    else if (next === 'audit-logs' || next === 'report-issue') setWorkspaceTab('clinic')
    else setWorkspaceTab('opd')
    if (next === 'consult-room' || next === 'timeline' || next === 'rx-builder') setClinicalDrawerOpen(true)
    if (next === 'queue' || next === 'overview') setClinicalDrawerOpen(false)
  }
  const selectWorkspaceTab = (next: string) => {
    if (next === 'clinic') {
      setWorkspaceTab('clinic')
      setTabState('clinic')
      setClinicalDrawerOpen(false)
      return
    }
    if (next === 'patients') {
      setWorkspaceTab('patients')
      setTabState('patients')
      setClinicalDrawerOpen(false)
      return
    }
    if (next === 'accounts') {
      setWorkspaceTab('accounts')
      setTabState('overview')
      setClinicalDrawerOpen(false)
      return
    }
    if (next === 'subscription') {
      setWorkspaceTab('subscription')
      setTabState('plans')
      setClinicalDrawerOpen(false)
      return
    }
    setWorkspaceTab('opd')
    setTabState('queue')
    setClinicalDrawerOpen(false)
  }

  useEffect(() => {
    const handleQuickRx = () => {
      setWorkspaceTab('opd')
      setTabState('rx-builder')
      setClinicalDrawerOpen(true)
      focusSmartRxMedicineInput()
    }
    window.addEventListener('gravix:quick-rx', handleQuickRx)
    return () => window.removeEventListener('gravix:quick-rx', handleQuickRx)
  }, [])

  const signOutDoctor = async () => {
    try {
      await logoutUser()
    } catch {
      // Continue to login even if the backend session is already gone.
    }
    window.location.assign('/login')
  }

  const openQuickRx = () => {
    setWorkspaceTab('opd')
    setTabState('rx-builder')
    setClinicalDrawerOpen(true)
    focusSmartRxMedicineInput()
  }

  const [showClinicQr, setShowClinicQr] = useState(false)
  const [directoryPatients, setDirectoryPatients] = useState<DirectoryPatient[]>([])
  const [directoryQuery, setDirectoryQuery] = useState('')
  const [selectedDirectoryId, setSelectedDirectoryId] = useState('')
  const [mobilePatientExpandedId, setMobilePatientExpandedId] = useState('')
  const [directoryRecords, setDirectoryRecords] = useState<DirectoryRecords | null>(null)
  const [directoryLoading, setDirectoryLoading] = useState(false)
  const [directoryError, setDirectoryError] = useState('')

  const [queue, setQueue] = useState<QueuePatient[]>([
    {
      id: 'q1',
      tokenNumber: 'P-01',
      name: 'Aisha R.',
      age: 34,
      reason: 'Knee pain follow-up',
      status: 'WAITING',
      waitMin: 6,
    },
    {
      id: 'q2',
      tokenNumber: 'P-02',
      name: 'Rahul T.',
      age: 41,
      reason: 'Post-op suture review',
      status: 'WAITING',
      waitMin: 11,
    },
    {
      id: 'q3',
      tokenNumber: 'P-03',
      name: 'Meera K.',
      age: 28,
      reason: 'Fracture cast review',
      status: 'WAITING',
      waitMin: 18,
    },
    {
      id: 'q4',
      tokenNumber: 'P-04',
      name: 'Vikram S.',
      age: 52,
      reason: 'Shoulder stiffness',
      status: 'WAITING',
      waitMin: 24,
    },
  ])
  const [showCompleted, setShowCompleted] = useState(true)
  const [activePatient, setActivePatient] = useState<QueuePatient | null>(null)
  const [completedToday, setCompletedToday] = useState(9)
  const [qrWalkIns, setQrWalkIns] = useState(5)
  const [audioConsults, setAudioConsults] = useState(7)

  const [callLive, setCallLive] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [muted, setMuted] = useState(false)
  const [speakerOn, setSpeakerOn] = useState(true)
  const [messages, setMessages] = useState<string[]>([])
  const [messageDraft, setMessageDraft] = useState('')

  const [consentOnly, setConsentOnly] = useState(true)
  const [xrayZoom, setXrayZoom] = useState(100)
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [inverted, setInverted] = useState(false)
  const [aiReview, setAiReview] = useState<AiReview>(() => getAiReview())

  const [specialty, setSpecialty] = useState<Specialty>('Allopathy')
  const [rxPatient, setRxPatient] = useState('')
  const [rxLines, setRxLines] = useState<RxLine[]>([
    { id: 1, medicine: '', instruction: '1-0-1', timing: '', days: '' },
  ])
  const [nextLineId, setNextLineId] = useState(2)
  const [symptomsDraft, setSymptomsDraft] = useState('')
  const [advisedTest, setAdvisedTest] = useState<string>('None')
  const [customTest, setCustomTest] = useState('')
  const [postOpNotes, setPostOpNotes] = useState('')
  const [advisedTests, setAdvisedTests] = useState<AdvisedTest[]>(loadAdvisedTests)
  const [toast, setToast] = useState<string | null>(null)
  const [rxNotice, setRxNotice] = useState<Notice | null>(null)
  const [rxPreview, setRxPreview] = useState<IssuedRx | null>(null)
  const [issued, setIssued] = useState<IssuedRx[]>([
    {
      id: 'GRX-RX-2026-0142',
      patient: 'Aisha R.',
      specialty: 'Allopathy',
      medicines: ['Tab. Atorvastatin 20mg — 1-0-1'],
      issuedAt: '09:42 AM',
    },
  ])

  const [selectedSlot, setSelectedSlot] = useState(15)
  const [fees, setFees] = useState<Record<number, number>>({ 15: 300, 30: 500, 45: 700, 60: 900 })
  const [feeDraft, setFeeDraft] = useState('300')
  const [planNotice, setPlanNotice] = useState<Notice | null>(null)

  const [logs, setLogs] = useState<DoctorLog[]>([
    { time: '09:42 AM', action: 'Prescription GRX-RX-2026-0142 issued (metadata only)' },
    { time: '09:20 AM', action: 'Audio consult completed with patient q2 (metadata only)' },
    { time: '09:05 AM', action: 'Reviewed AI summary for patient q1 and marked as reviewed' },
    { time: '08:58 AM', action: 'Clinic table QR printed for walk-in check-in' },
  ])
  const [auditSearch, setAuditSearch] = useState('')

  const [issues, setIssues] = useState<DoctorIssue[]>(loadDoctorIssues)
  const [issuePatient, setIssuePatient] = useState<string>(ISSUE_PATIENTS[0])
  const [issueCategory, setIssueCategory] = useState<string>(ISSUE_CATEGORIES[0])
  const [issueDescription, setIssueDescription] = useState('')
  const [issueNotice, setIssueNotice] = useState<Notice | null>(null)

  const [persona, setPersonaState] = useState<DemoPersona>(() => getActivePersona('DOCTOR'))
  const [liveSlots, setLiveSlots] = useState<ApiSlot[]>([])
  const [livePatientId, setLivePatientId] = useState('')
  const [livePatientName, setLivePatientName] = useState('')
  const [livePatientAge, setLivePatientAge] = useState(0)
  const [liveAllergies, setLiveAllergies] = useState('')
  const [liveReports, setLiveReports] = useState<ApiReport[]>([])
  const [liveConsentLocked, setLiveConsentLocked] = useState(false)
  const [liveNotice, setLiveNotice] = useState('')
  const [verificationSubmitting, setVerificationSubmitting] = useState(false)
  const [subscription, setSubscription] = useState<DoctorSubscription | null>(null)
  const [mobilePlanCycle, setMobilePlanCycle] = useState<BillingCycleKey>('MONTHLY')
  const [subscriptionCardCycles, setSubscriptionCardCycles] = useState<
    Record<SubscriptionTierKey, BillingCycleKey>
  >({
    STARTER: 'ANNUAL',
    PRO: 'ANNUAL',
    HOSPITAL: 'ANNUAL',
  })
  const [subscriptionModal, setSubscriptionModal] = useState<{
    tier: SubscriptionTierKey
    cycle: BillingCycleKey
  } | null>(null)
  const [paymentRefDraft, setPaymentRefDraft] = useState('')
  const [razorpayOrder, setRazorpayOrder] = useState<RazorpayOrder | null>(null)
  const [subscriptionBusy, setSubscriptionBusy] = useState(false)
  const [subscriptionNotice, setSubscriptionNotice] = useState<Notice | null>(null)
  const [workspace, setWorkspace] = useState<ClinicWorkspace | null>(null)
  const [workspaceDraft, setWorkspaceDraft] = useState<ClinicDraft | null>(null)
  const [workspaceNotice, setWorkspaceNotice] = useState<Notice | null>(null)
  const [workspaceSaving, setWorkspaceSaving] = useState(false)
  const [staffInviteName, setStaffInviteName] = useState('')
  const [staffInvitePhone, setStaffInvitePhone] = useState('')
  const [staffInviteClosingTime, setStaffInviteClosingTime] = useState('21:00')
  const [staffInvite, setStaffInvite] = useState<StaffInvitePayload | null>(null)
  const [staffInviteSaving, setStaffInviteSaving] = useState(false)
  const [revokingStaffId, setRevokingStaffId] = useState('')
  const [deskTakeoverSaving, setDeskTakeoverSaving] = useState(false)
  const [dailyLedger, setDailyLedger] = useState<DailyLedger | null>(null)
  const [credentialAudit, setCredentialAudit] = useState<CredentialAudit | null>(null)
  const [credentialNotice, setCredentialNotice] = useState<Notice | null>(null)
  const [credentialFile, setCredentialFile] = useState<File | null>(null)
  const [credentialInputKey, setCredentialInputKey] = useState(0)
  const [antiQuackeryDeclared, setAntiQuackeryDeclared] = useState(false)
  const [credentialUploading, setCredentialUploading] = useState(false)
  const [credentialPurging, setCredentialPurging] = useState(false)
  const [confirmingPaymentId, setConfirmingPaymentId] = useState('')
  const [refundSlots, setRefundSlots] = useState<ApiSlot[]>([])
  const [refundUtrDrafts, setRefundUtrDrafts] = useState<Record<string, string>>({})
  const [refundSettlingId, setRefundSettlingId] = useState('')
  const [refundNotice, setRefundNotice] = useState<Notice | null>(null)
  const [signaturePreview, setSignaturePreview] = useState('')
  const [stampPreview, setStampPreview] = useState('')
  const [signatureUpload, setSignatureUpload] = useState<File | null>(null)
  const [stampUpload, setStampUpload] = useState<File | null>(null)
  const [consultationMode, setConsultationMode] = useState<ConsultationMode>('IN_CLINIC')
  const [patientWeightKg, setPatientWeightKg] = useState('')
  const [pediatricDose, setPediatricDose] = useState('')
  const [medicineSuggestions, setMedicineSuggestions] = useState<
    Record<number, MedicineSearchResult[]>
  >({})
  const [pendingAllergy, setPendingAllergy] = useState<{
    lineId: number
    medicine: MedicineSearchResult
    allergen: string
  } | null>(null)
  const [allergyOverrides, setAllergyOverrides] = useState<number[]>([])
  const [repeatLoading, setRepeatLoading] = useState(false)

  const loadWorkspaceAssets = async (payload: ClinicWorkspace) => {
    try {
      if (payload.signature_url) {
        const url = await fetchProtectedBlob(payload.signature_url, { role: 'DOCTOR' })
        setSignaturePreview(url)
      } else {
        setSignaturePreview('')
      }
      if (payload.stamp_url) {
        const url = await fetchProtectedBlob(payload.stamp_url, { role: 'DOCTOR' })
        setStampPreview(url)
      } else {
        setStampPreview('')
      }
    } catch {
      setSignaturePreview('')
      setStampPreview('')
    }
  }

  const loadClinicWorkspace = async () => {
    try {
      const payload = await apiRequest<ClinicWorkspace>('/doctors/me/workspace/', {
        role: 'DOCTOR',
      })
      setWorkspace(payload)
      setWorkspaceDraft({
        clinic_name: payload.clinic_name,
        tagline: payload.tagline,
        address: payload.address,
        state: payload.state || 'Maharashtra',
        district: payload.district || '',
        taluka: payload.taluka || '',
        city: payload.city || '',
        opd_timings: payload.opd_timings,
        consultation_fee: String(payload.consultation_fee),
        theme_color: payload.theme_color,
        google_maps_url: payload.google_maps_url,
        clinic_upi_id: payload.clinic_upi_id,
        clinic_closing_time: payload.clinic_closing_time || '21:00',
        is_active: payload.is_active,
        print_mode: payload.print_mode,
      })
      setStaffInviteClosingTime(payload.clinic_closing_time || '21:00')
      setWorkspaceNotice(null)
      void loadWorkspaceAssets(payload)
    } catch (error) {
      setWorkspaceNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not load the clinic branding workspace.',
        error: true,
      })
    }
  }

  const loadSubscription = async () => {
    try {
      const payload = await apiRequest<DoctorSubscription>('/doctors/subscription/', {
        role: 'DOCTOR',
      })
      setSubscription(payload)
    } catch {
      setSubscription(null)
    }
  }

  const selectSubscriptionCardCycle = (
    tier: SubscriptionTierKey,
    cycle: BillingCycleKey
  ) => {
    setSubscriptionCardCycles((current) => ({ ...current, [tier]: cycle }))
  }

  const readPendingSubscriptionPlan = (): {
    tier: SubscriptionTierKey
    cycle: BillingCycleKey
  } | null => {
    const params = new URLSearchParams(window.location.search)
    let tier = (params.get('plan') || '').toUpperCase()
    let cycle = (params.get('cycle') || '').toUpperCase()
    if (!tier || !cycle) {
      try {
        const stored = sessionStorage.getItem('gravix_pending_plan')
        if (stored) {
          const parsed = JSON.parse(stored) as { tier?: string; cycle?: string }
          tier = (parsed.tier || tier).toUpperCase()
          cycle = (parsed.cycle || cycle).toUpperCase()
          sessionStorage.removeItem('gravix_pending_plan')
        }
      } catch {
        return null
      }
    }
    const validTiers: string[] = ['STARTER', 'PRO', 'HOSPITAL']
    const validCycles: string[] = ['MONTHLY', 'HALF_YEARLY', 'ANNUAL']
    if (!validTiers.includes(tier) || !validCycles.includes(cycle)) return null
    return {
      tier: tier as SubscriptionTierKey,
      cycle: cycle as BillingCycleKey,
    }
  }

  const openSubscriptionModal = (
    tier: SubscriptionTierKey,
    cycle: BillingCycleKey
  ) => {
    setSubscriptionModal({ tier, cycle })
    setPaymentRefDraft('')
    setRazorpayOrder(null)
    setSubscriptionNotice(null)
  }

  const activateSubscription = async (extra?: {
    razorpay_order_id?: string
    razorpay_payment_id?: string
    razorpay_signature?: string
    payment_ref?: string
  }) => {
    if (!subscriptionModal || subscriptionBusy) return
    const paymentRef = (extra?.payment_ref ?? paymentRefDraft).trim()
    if (paymentRef.length < 4) {
      setSubscriptionNotice({
        text: t('Enter Razorpay / UPI payment reference'),
        error: true,
      })
      return
    }
    setSubscriptionBusy(true)
    setSubscriptionNotice(null)
    try {
      const payload = await apiRequest<DoctorSubscription>(
        '/doctors/subscription/activate/',
        {
          method: 'POST',
          role: 'DOCTOR',
          body: {
            tier: subscriptionModal.tier,
            cycle: subscriptionModal.cycle,
            razorpay_order_id: extra?.razorpay_order_id,
            razorpay_payment_id: extra?.razorpay_payment_id,
            razorpay_signature: extra?.razorpay_signature,
            payment_ref: paymentRef,
          },
        }
      )
      setSubscription(payload)
      setSubscriptionModal(null)
      setPaymentRefDraft('')
      setRazorpayOrder(null)
      setToast('Subscription activated')
    } catch (error) {
      setSubscriptionNotice({
        text:
          error instanceof ApiError
            ? error.message
            : t('Could not activate subscription'),
        error: true,
      })
    } finally {
      setSubscriptionBusy(false)
    }
  }

  const createRazorpayCheckout = async () => {
    if (!subscriptionModal || subscriptionBusy) return
    setSubscriptionBusy(true)
    setSubscriptionNotice(null)
    try {
      const order = await apiRequest<RazorpayOrder>(
        '/doctors/subscription/create-order/',
        {
          method: 'POST',
          role: 'DOCTOR',
          body: {
            tier: subscriptionModal.tier,
            cycle: subscriptionModal.cycle,
          },
        }
      )
      setRazorpayOrder(order)
      const RazorpayCtor = (
        window as unknown as {
          Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
        }
      ).Razorpay
      if (!RazorpayCtor) {
        setSubscriptionNotice({
          text: t('Activate with UPI Reference'),
          error: false,
        })
        return
      }
      const plan = SUBSCRIPTION_PLANS.find((item) => item.tier === order.tier)
      new RazorpayCtor({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: 'GRAVIX TECH',
        description: plan ? t(plan.name) : order.plan_name,
        order_id: order.order_id,
        prefill: { email: persona.email },
        theme: { color: '#0F766E' },
        handler: (response: {
          razorpay_order_id?: string
          razorpay_payment_id?: string
          razorpay_signature?: string
        }) => {
          void activateSubscription({
            payment_ref: response.razorpay_payment_id || order.order_id,
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          })
        },
      }).open()
    } catch (error) {
      const unconfigured = error instanceof ApiError && error.status === 503
      setSubscriptionNotice({
        text: unconfigured
          ? t('Razorpay is not configured yet. Enter a UPI reference to activate manually.')
          : error instanceof ApiError
            ? error.message
            : t('Could not create Razorpay order'),
        error: !unconfigured,
      })
    } finally {
      setSubscriptionBusy(false)
    }
  }

  useEffect(() => {
    const preset = readPendingSubscriptionPlan()
    if (!preset) return
    setWorkspaceTab('subscription')
    selectSubscriptionCardCycle(preset.tier, preset.cycle)
    openSubscriptionModal(preset.tier, preset.cycle)
  }, [])

  const updateWorkspaceDraft = (patch: Partial<ClinicDraft>) => {
    setWorkspaceDraft((current) => (current ? { ...current, ...patch } : current))
  }

  const saveClinicWorkspace = async () => {
    if (!workspaceDraft || workspaceSaving) return
    setWorkspaceSaving(true)
    setWorkspaceNotice(null)
    try {
      const form = new FormData()
      form.append('clinic_name', workspaceDraft.clinic_name)
      form.append('tagline', workspaceDraft.tagline)
      form.append('address', workspaceDraft.address)
      form.append('state', workspaceDraft.state)
      form.append('district', workspaceDraft.district)
      form.append('taluka', workspaceDraft.taluka)
      form.append('city', workspaceDraft.city)
      form.append('opd_timings', workspaceDraft.opd_timings)
      form.append('consultation_fee', String(Number(workspaceDraft.consultation_fee) || 0))
      form.append('theme_color', workspaceDraft.theme_color)
      form.append('google_maps_url', workspaceDraft.google_maps_url)
      form.append('clinic_upi_id', workspaceDraft.clinic_upi_id)
      form.append(
        'clinic_closing_time',
        workspaceDraft.clinic_closing_time || '21:00'
      )
      form.append('is_active', workspaceDraft.is_active ? 'true' : 'false')
      form.append('print_mode', workspaceDraft.print_mode)
      if (signatureUpload) form.append('signature_file', signatureUpload)
      if (stampUpload) form.append('stamp_file', stampUpload)
      const payload = await apiRequest<ClinicWorkspace>('/doctors/me/workspace/', {
        method: 'PATCH',
        role: 'DOCTOR',
        formData: form,
      })
      setWorkspace(payload)
      setWorkspaceDraft({
        clinic_name: payload.clinic_name,
        tagline: payload.tagline,
        address: payload.address,
        state: payload.state || 'Maharashtra',
        district: payload.district || '',
        taluka: payload.taluka || '',
        city: payload.city || '',
        opd_timings: payload.opd_timings,
        consultation_fee: String(payload.consultation_fee),
        theme_color: payload.theme_color,
        google_maps_url: payload.google_maps_url,
        clinic_upi_id: payload.clinic_upi_id,
        clinic_closing_time: payload.clinic_closing_time || '21:00',
        is_active: payload.is_active,
        print_mode: payload.print_mode,
      })
      setStaffInviteClosingTime(payload.clinic_closing_time || '21:00')
      setSignatureUpload(null)
      setStampUpload(null)
      void loadWorkspaceAssets(payload)
      setWorkspaceNotice({
        text: 'Clinic branding, print mode, signature and stamp updated.',
        error: false,
      })
    } catch (error) {
      setWorkspaceNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not save the clinic branding changes.',
        error: true,
      })
    } finally {
      setWorkspaceSaving(false)
    }
  }

  const createStaffInvite = async () => {
    if (staffInviteSaving) return
    const name = staffInviteName.trim()
    const phone = staffInvitePhone.replace(/\D/g, '')
    if (!name) {
      setWorkspaceNotice({
        text: 'Enter the receptionist name before creating an invite.',
        error: true,
      })
      return
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setWorkspaceNotice({
        text: 'Enter a valid 10-digit Indian mobile number.',
        error: true,
      })
      return
    }
    if (!/^\d{2}:\d{2}$/.test(staffInviteClosingTime)) {
      setWorkspaceNotice({
        text: 'Choose the clinic closing time.',
        error: true,
      })
      return
    }
    setStaffInviteSaving(true)
    setWorkspaceNotice(null)
    try {
      const payload = await apiRequest<StaffInvitePayload>('/doctors/staff/invite/', {
        method: 'POST',
        role: 'DOCTOR',
        body: {
          staff_name: name,
          staff_phone: phone,
          clinic_closing_time: staffInviteClosingTime,
        },
      })
      setStaffInvite(payload)
      setStaffInviteName('')
      setStaffInvitePhone('')
      setWorkspace((current) =>
        current
          ? {
              ...current,
              clinic_closing_time: payload.clinic_closing_time,
              clinic_closing_time_display: formatClinicClock(payload.clinic_closing_time),
              staff: current.staff.map((member) => ({
                ...member,
                clinic_closing_time: payload.clinic_closing_time,
                clinic_closing_time_display: formatClinicClock(payload.clinic_closing_time),
              })),
            }
          : current
      )
      setWorkspaceDraft((current) =>
        current
          ? { ...current, clinic_closing_time: payload.clinic_closing_time }
          : current
      )
      setWorkspaceNotice({
        text: `Invite ${payload.invite_code} is ready for ${payload.staff_name}. Share it before the receptionist joins.`,
        error: false,
      })
    } catch (error) {
      setWorkspaceNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not create the front-desk invite.',
        error: true,
      })
    } finally {
      setStaffInviteSaving(false)
    }
  }

  const revokeClinicStaff = async (member: ClinicStaffMember) => {
    if (revokingStaffId) return
    setRevokingStaffId(member.id)
    setWorkspaceNotice(null)
    try {
      const payload = await apiRequest<StaffRevokeResponse>(
        `/doctors/staff/${member.id}/revoke/`,
        {
          method: 'POST',
          role: 'DOCTOR',
          body: {},
        }
      )
      setWorkspace(payload.workspace)
      setStaffInvite((current) =>
        current && member.invite_code && current.invite_code === member.invite_code
          ? null
          : current
      )
      setWorkspaceNotice({
        text: `${member.staff_name}'s front-desk access has been revoked.`,
        error: false,
      })
    } catch (error) {
      setWorkspaceNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not revoke front-desk access.',
        error: true,
      })
    } finally {
      setRevokingStaffId('')
    }
  }

  const updateDeskTakeover = async (takeOver: boolean) => {
    if (deskTakeoverSaving) return
    setDeskTakeoverSaving(true)
    setWorkspaceNotice(null)
    try {
      const payload = await apiRequest<DeskTakeoverResponse>('/doctors/desk-takeover/', {
        method: 'POST',
        role: 'DOCTOR',
        body: { desk_takeover_by_doctor: takeOver },
      })
      setWorkspace(payload.workspace)
      setWorkspaceNotice({
        text: takeOver
          ? 'You have temporarily taken over the front desk. Payment controls are back with the doctor.'
          : 'Desk access has been handed back to the front desk.',
        error: false,
      })
    } catch (error) {
      setWorkspaceNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not update front-desk handover.',
        error: true,
      })
    } finally {
      setDeskTakeoverSaving(false)
    }
  }

  const loadDailyLedger = async () => {
    try {
      const payload = await apiRequest<DailyLedger>('/consultations/daily-ledger/', {
        role: 'DOCTOR',
      })
      setDailyLedger(payload)
    } catch {
      setDailyLedger(null)
    }
  }

  const loadRefundQueue = async () => {
    try {
      const payload = await apiRequest<unknown>('/consultations/refunds/', {
        role: 'DOCTOR',
      })
      setRefundSlots(unwrapList<ApiSlot>(payload))
    } catch {
      setRefundSlots([])
    }
  }

  const loadCredentialAudit = async () => {
    try {
      const payload = await apiRequest<CredentialAudit>(
        '/doctors/me/credential-audit/',
        { role: 'DOCTOR' }
      )
      setCredentialAudit(payload)
    } catch {
      setCredentialAudit(null)
    }
  }

  const uploadCertificate = async () => {
    if (!credentialFile || !antiQuackeryDeclared || credentialUploading) return
    setCredentialUploading(true)
    setCredentialNotice(null)
    try {
      const form = new FormData()
      form.append('certificate_file', credentialFile)
      form.append('anti_quackery_declared', 'true')
      const payload = await apiRequest<CredentialAudit>(
        '/doctors/me/certificate/upload/',
        { method: 'POST', role: 'DOCTOR', formData: form }
      )
      setCredentialAudit(payload)
      setCredentialFile(null)
      setCredentialInputKey((value) => value + 1)
      setCredentialNotice({
        text: t(
          'Certificate uploaded for Super Admin approval and digitally fingerprinted.'
        ),
        error: false,
      })
    } catch (error) {
      setCredentialNotice({
        text:
          error instanceof ApiError
            ? error.message
            : t('Could not upload the certificate.'),
        error: true,
      })
    } finally {
      setCredentialUploading(false)
    }
  }

  const purgeCertificate = async () => {
    if (credentialPurging) return
    setCredentialPurging(true)
    setCredentialNotice(null)
    try {
      const payload = await apiRequest<CredentialAudit>(
        '/doctors/me/certificate/purge/',
        { method: 'DELETE', role: 'DOCTOR' }
      )
      setCredentialAudit(payload)
      setCredentialNotice({
        text: t(
          'Raw certificate copy purged. Your verified status and fingerprint are retained.'
        ),
        error: false,
      })
    } catch (error) {
      setCredentialNotice({
        text:
          error instanceof ApiError
            ? error.message
            : t('Could not purge the certificate.'),
        error: true,
      })
    } finally {
      setCredentialPurging(false)
    }
  }

  const settleRefund = async (slot: ApiSlot) => {
    if (refundSettlingId) return
    const refundUtr = (refundUtrDrafts[slot.id] || '').trim()
    if (!/^\d{12}$/.test(refundUtr)) {
      setRefundNotice({
        text: t('Enter the 12-digit refund UTR.'),
        error: true,
      })
      return
    }
    setRefundSettlingId(slot.id)
    setRefundNotice(null)
    try {
      const updated = await apiRequest<ApiSlot>(
        `/consultations/${slot.id}/settle-refund/`,
        {
          method: 'POST',
          role: 'DOCTOR',
          body: { refund_utr: refundUtr },
        }
      )
      setRefundSlots((current) =>
        current.filter((item) => item.id !== updated.id)
      )
      setRefundUtrDrafts((current) => {
        const next = { ...current }
        delete next[slot.id]
        return next
      })
      setRefundNotice({
        text: t('Refund settled for {name}.', { name: updated.patient_name }),
        error: false,
      })
      void loadDailyLedger()
    } catch (error) {
      setRefundNotice({
        text:
          error instanceof ApiError
            ? error.message
            : t('Could not settle the refund.'),
        error: true,
      })
    } finally {
      setRefundSettlingId('')
    }
  }

  const loadLiveDoctorData = async () => {
    let slots: ApiSlot[] = []
    try {
      const payload = await apiRequest<unknown>('/consultations/queue/', { role: 'DOCTOR' })
      slots = unwrapList<ApiSlot>(payload)
      setLiveSlots(slots)
      setLiveReports([])
      setLiveConsentLocked(false)
      setQueue(
        slots
          .filter((slot) => slot.queue_status !== 'NO_SHOW')
          .map((slot) => ({
            id: slot.id,
            tokenNumber: slot.token_number,
            name: slot.patient_name,
            age: slot.patient_age ?? 0,
            reason: `${slot.booking_mode_label} • ${slot.queue_status_label}`,
            status: slot.queue_status as QueueStatus,
            consultationMode: slot.consultation_mode,
            waitMin: Math.max(
              0,
              Math.round((Date.now() - new Date(slot.slot_time).getTime()) / 60000)
            ),
          }))
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) return
      setLiveNotice(
        error instanceof ApiError ? error.message : 'Could not load the live consultation queue.'
      )
    }

    let patientId = ''
    try {
      patientId = localStorage.getItem('gravix_demo_patient_id') ?? ''
    } catch {
      // Local storage unavailable — fall back to the live queue patient.
    }
    if (!patientId) patientId = slots[0]?.patient_id ?? ''
    if (!patientId) {
      try {
        const profile = await apiRequest<{ id: string; full_name: string }>('/patients/me/', {
          role: 'PATIENT',
        })
        patientId = profile.id
        setLivePatientName(profile.full_name)
        setRxPatient((current) => current || profile.full_name)
      } catch {
        return
      }
    }

    setLivePatientId(patientId)
    const [timeline, reports, grievances] = await Promise.allSettled([
      apiRequest<ApiTimeline>(`/doctors/patients/${patientId}/timeline/`, { role: 'DOCTOR' }),
      apiRequest<unknown>(`/reports/?patient_id=${patientId}`, { role: 'DOCTOR' }),
      apiRequest<unknown>('/grievances/', { role: 'DOCTOR' }),
    ])

    if (timeline.status === 'fulfilled') {
      setLivePatientName(timeline.value.patient.full_name)
      setLivePatientAge(timeline.value.patient.age ?? 0)
      setLiveAllergies(timeline.value.patient.critical_allergies ?? '')
      setRxPatient((current) => current || timeline.value.patient.full_name)
      setLiveConsentLocked(false)
    } else if (
      timeline.reason instanceof ApiError &&
      (timeline.reason.status === 403 || timeline.reason.status === 404)
    ) {
      setLiveConsentLocked(true)
      setLivePatientAge(0)
      setLiveAllergies('')
    }

    if (reports.status === 'fulfilled') {
      const reportList = unwrapList<ApiReport>(reports.value)
      setLiveReports(reportList)
      const first = reportList[0]
      if (first) {
        const verified = Boolean(first.verified_at || first.is_doctor_reviewed)
        setAiReview((prev) => ({
          ...prev,
          reportName: first.title,
          patientName: first.patient_name,
          summary: first.ai_summary || prev.summary,
          status: verified ? 'APPROVED' : 'PENDING',
          doctorName: first.verified_by_doctor_name || prev.doctorName,
          doctorNote: verified
            ? first.doctor_verification_note || first.doctor_clinical_note || ''
            : '',
          approvedAt: verified ? first.verified_at ?? prev.approvedAt : undefined,
        }))
      }
    } else if (reports.reason instanceof ApiError && reports.reason.status === 403) {
      setLiveConsentLocked(true)
    }

    if (grievances.status === 'fulfilled') {
      setIssues(
        unwrapList<ApiGrievance>(grievances.value).map((ticket) => ({
          ticketId: ticket.ticket_code,
          doctorName: ticket.doctor_name,
          patientName: ticket.patient_name,
          category: ticket.category,
          description: ticket.description,
          timestamp: formatLiveDate(ticket.created_at),
          status: grievanceStatus(ticket.status),
        }))
      )
    }
  }

  useEffect(() => {
    const syncPersona = () => setPersonaState(getActivePersona('DOCTOR'))
    window.addEventListener(DEMO_PERSONA_EVENT, syncPersona)
    window.addEventListener('storage', syncPersona)
    return () => {
      window.removeEventListener(DEMO_PERSONA_EVENT, syncPersona)
      window.removeEventListener('storage', syncPersona)
    }
  }, [])

  useEffect(() => {
    void loadLiveDoctorData()
    void loadSubscription()
    void loadClinicWorkspace()
    void loadDailyLedger()
    void loadRefundQueue()
    void loadCredentialAudit()
    const refreshDoctorProfile = () => {
      void loadClinicWorkspace()
      void loadCredentialAudit()
    }
    window.addEventListener('gravix:doctor-workspace-updated', refreshDoctorProfile)
    window.addEventListener('gravix:doctor-profile-updated', refreshDoctorProfile)
    return () => {
      window.removeEventListener('gravix:doctor-workspace-updated', refreshDoctorProfile)
      window.removeEventListener('gravix:doctor-profile-updated', refreshDoctorProfile)
    }
  }, [persona.email])

  useEffect(() => {
    if (!callLive) return
    const interval = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(interval)
  }, [callLive])

  useEffect(() => {
    const refreshIssues = () => setIssues(loadDoctorIssues())
    window.addEventListener(GRIEVANCE_EVENT, refreshIssues)
    window.addEventListener('storage', refreshIssues)
    return () => {
      window.removeEventListener(GRIEVANCE_EVENT, refreshIssues)
      window.removeEventListener('storage', refreshIssues)
    }
  }, [])

  useEffect(() => {
    const refreshAdvisedTests = () => setAdvisedTests(loadAdvisedTests())
    window.addEventListener(SHARED_TESTS_EVENT, refreshAdvisedTests)
    window.addEventListener('storage', refreshAdvisedTests)
    return () => {
      window.removeEventListener(SHARED_TESTS_EVENT, refreshAdvisedTests)
      window.removeEventListener('storage', refreshAdvisedTests)
    }
  }, [])

  useEffect(() => {
    const refreshAiReview = () => setAiReview(getAiReview())
    window.addEventListener(AI_REVIEWS_EVENT, refreshAiReview)
    window.addEventListener('storage', refreshAiReview)
    return () => {
      window.removeEventListener(AI_REVIEWS_EVENT, refreshAiReview)
      window.removeEventListener('storage', refreshAiReview)
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  const pediatricMode = isPediatricAge(activePatient?.age ?? livePatientAge)
  const duplicateSaltWarnings = useMemo(() => {
    const bySalt = new Map<string, string[]>()
    rxLines.forEach((line) => {
      const salt = line.genericSalt?.trim()
      if (!salt) return
      bySalt.set(salt, [...(bySalt.get(salt) ?? []), line.medicine])
    })
    return [...bySalt.entries()].filter(([, names]) => names.length > 1)
  }, [rxLines])
  const unresolvedAllergyConflicts = useMemo(
    () =>
      rxLines.filter(
        (line) =>
          line.catalogId &&
          !allergyOverrides.includes(line.id) &&
          medicineAllergyMatch(
            { brand_name: line.brandName, generic_salt: line.genericSalt },
            liveAllergies
          )
      ),
    [rxLines, liveAllergies, allergyOverrides]
  )
  useEffect(() => {
    let disposed = false
    const timers: number[] = []
    rxLines.forEach((line) => {
      const query = line.medicine.trim()
      if (query.length < 2 || line.catalogId) {
        setMedicineSuggestions((current) =>
          current[line.id]?.length
            ? { ...current, [line.id]: [] }
            : current
        )
        return
      }
      const timer = window.setTimeout(() => {
        void (async () => {
          try {
            const payload = await apiRequest<unknown>(
              `/consultations/medicines/search/?q=${encodeURIComponent(query)}&mode=${consultationMode}`,
              { role: 'DOCTOR' }
            )
            if (disposed) return
            const results = unwrapList<MedicineSearchResult>(payload)
            setMedicineSuggestions((current) => ({
              ...current,
              [line.id]: results,
            }))
          } catch (error) {
            if (disposed) return
            if (error instanceof ApiError && error.status === 0) return
            setMedicineSuggestions((current) => ({
              ...current,
              [line.id]: [],
            }))
          }
        })()
      }, 180)
      timers.push(timer)
    })
    return () => {
      disposed = true
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [rxLines, consultationMode, persona.email])

  const addLog = (action: string) => {
    setLogs((prev) => [{ time: formatNow(), action }, ...prev].slice(0, 14))
  }

  const handleVerifyReport = async () => {
    if (liveConsentLocked) {
      setLiveNotice(t('403 Forbidden — Active Patient Consent Required'))
      return
    }
    const liveReport = liveReports[0]
    if (!liveReport) {
      setLiveNotice(t('A live patient report is required before verification.'))
      return
    }
    setVerificationSubmitting(true)
    try {
      const updated = await apiRequest<ApiReport>(
        `/reports/${liveReport.id}/verify/`,
        {
          method: 'POST',
          role: 'DOCTOR',
          body: {
            ai_summary: aiReview.summary,
            doctor_verification_note: aiReview.doctorNote,
          },
        }
      )
      setLiveReports((prev) =>
        prev.map((report) => (report.id === updated.id ? updated : report))
      )
      const verifiedAt = updated.verified_at ?? new Date().toISOString()
      const verified: AiReview = {
        ...aiReview,
        doctorName: updated.verified_by_doctor_name ?? doctorProfile.name,
        doctorNote: updated.doctor_verification_note,
        status: 'APPROVED',
        approvedAt: verifiedAt,
        updatedAt: verifiedAt,
      }
      setAiReview(verified)
      upsertAiReview(verified)
      addLog(`Report verified & note synced for ${verified.patientName} (${verified.reportName})`)
      setToast(t('Report verified. Doctor note synced to the Patient Portal.'))
    } catch (error) {
      setLiveNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not verify the live report.')
      )
    } finally {
      setVerificationSubmitting(false)
    }
  }

  const confirmLivePayment = async (slot: ApiSlot) => {
    if (confirmingPaymentId) return
    if (
      workspace &&
      workspace.active_staff_count >= 1 &&
      !workspace.desk_takeover_by_doctor
    ) {
      setLiveNotice(
        t(
          'Front desk is handling payment collection. Take over the desk temporarily to confirm payments.'
        )
      )
      return
    }
    setConfirmingPaymentId(slot.id)
    setLiveNotice('')
    try {
      const updated = await apiRequest<ApiSlot>(
        `/consultations/${slot.id}/confirm-payment/`,
        {
          method: 'POST',
          role: 'DOCTOR',
          body: { payment_mode: slot.payment_mode },
        }
      )
      setLiveSlots((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      )
      setLiveNotice(
        t('Payment confirmed for {name}.', { name: updated.patient_name })
      )
      void loadDailyLedger()
    } catch (error) {
      setLiveNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not confirm the payment.')
      )
    } finally {
      setConfirmingPaymentId('')
    }
  }

  const updateLiveSlot = async (patient: QueuePatient, status: string): Promise<boolean> => {
    const slot = liveSlots.find((item) => item.id === patient.id)
    if (!slot) return true
    try {
      const updated = await apiRequest<ApiSlot>(`/consultations/${slot.id}/status/`, {
        method: 'PATCH',
        role: 'DOCTOR',
        body: { status },
      })
      setLiveSlots((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) return true
      setLiveNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not update the live queue status.')
      )
      return false
    }
  }

  const startConsult = async (patient: QueuePatient) => {
    const synced = await updateLiveSlot(patient, 'IN_CONSULT')
    if (!synced) return
    setActivePatient(patient)
    setSeconds(0)
    setCallLive(false)
    setMuted(false)
    setSpeakerOn(true)
    setMessages([
      t('System: Audio room opened for {name}.', { name: patient.name }),
    ])
    setMessageDraft('')
    setTab('consult-room')
    addLog(`Consult started with ${patient.name} (${STATUS_META[patient.status].label})`)
  }

  const markCompleted = async (patient: QueuePatient) => {
    const synced = await updateLiveSlot(patient, 'COMPLETED')
    if (!synced) return
    setCompletedToday((value) => value + 1)
    addLog(`Queue entry marked completed for ${patient.name} without audio call`)
  }

  const startCall = () => {
    if (!activePatient) return
    setCallLive(true)
    addLog(`Live call timer started with ${activePatient.name}`)
  }

  const endCall = async () => {
    if (!activePatient) return
    const duration = formatDuration(seconds)
    await updateLiveSlot(activePatient, 'COMPLETED')
    setCallLive(false)
    setAudioConsults((value) => value + 1)
    setCompletedToday((value) => value + 1)
    addLog(`Audio consult ended with ${activePatient.name} after ${duration} (metadata only)`)
    setActivePatient(null)
    setSeconds(0)
    setMessages([])
    setTab('queue')
  }

  const completeActiveWithoutCall = async () => {
    if (!activePatient) return
    await updateLiveSlot(activePatient, 'COMPLETED')
    setCompletedToday((value) => value + 1)
    addLog(`Consult completed without audio call for ${activePatient.name}`)
    setActivePatient(null)
    setCallLive(false)
    setSeconds(0)
    setMessages([])
    setTab('queue')
  }

  const sendMessage = () => {
    const draft = messageDraft.trim()
    if (!draft) return
    setMessages((prev) => [...prev, t('You: {message}', { message: draft })])
    setMessageDraft('')
  }

  const sendAsyncVoiceNote = () => {
    if (!activePatient) return
    setMessages((prev) => [
      ...prev,
      t('System: Async voice note sent to patient (fallback for low bandwidth).'),
    ])
    addLog(`Async voice note sent to ${activePatient.name}`)
  }

  const updateRxLine = (lineId: number, patch: Partial<RxLine>) => {
    setRxLines((prev) => prev.map((line) => (line.id === lineId ? { ...line, ...patch } : line)))
  }

  const toggleDosageSlot = (lineId: number, index: 0 | 1 | 2) => {
    setRxLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line
        const match = /^(\d)-(\d)-(\d)$/.exec(line.instruction.trim())
        const current = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0]
        current[index] = current[index] === 0 ? 1 : 0
        return { ...line, instruction: current.join('-') }
      })
    )
  }

  const selectMealTiming = (lineId: number, option: string) => {
    updateRxLine(lineId, { timing: option })
  }

  const selectDuration = (lineId: number, option: string) => {
    const days = option.replace(/\D+/g, '')
    updateRxLine(lineId, { days })
  }

  const updateRxMedicineText = (lineId: number, value: string) => {
    setRxLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              medicine: value,
              catalogId: undefined,
              genericSalt: undefined,
              brandName: undefined,
              dosageForm: undefined,
              strength: undefined,
              isScheduleX: undefined,
              isPediatricFriendly: undefined,
            }
          : line
      )
    )
    setAllergyOverrides((current) => current.filter((id) => id !== lineId))
    if (pendingAllergy?.lineId === lineId) setPendingAllergy(null)
  }

  const applyCatalogMedicine = (lineId: number, medicine: MedicineSearchResult) => {
    if (medicine.online_blocked) {
      setRxNotice({
        text: 'In-clinic visit required for Schedule-X drugs',
        error: true,
      })
      return
    }
    setRxLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              medicine: formatCatalogMedicine(medicine),
              catalogId: medicine.id,
              genericSalt: medicine.generic_salt,
              brandName: medicine.brand_name,
              dosageForm: medicine.dosage_form,
              strength: medicine.default_strength,
              isScheduleX: medicine.is_schedule_x,
              isPediatricFriendly: medicine.is_pediatric_friendly,
              pediatricDose:
                pediatricMode &&
                medicine.is_pediatric_friendly &&
                (medicine.dosage_form === 'SYRUP' || medicine.dosage_form === 'DROPS')
                  ? line.pediatricDose || pediatricDose
                  : line.pediatricDose,
            }
          : line
      )
    )
    setMedicineSuggestions((current) => ({ ...current, [lineId]: [] }))
    setPendingAllergy(null)
    if (!medicineAllergyMatch(medicine, liveAllergies)) {
      setAllergyOverrides((current) => current.filter((id) => id !== lineId))
    }
  }

  const selectCatalogMedicine = (lineId: number, medicine: MedicineSearchResult) => {
    if (medicine.online_blocked) {
      setRxNotice({
        text: 'In-clinic visit required for Schedule-X drugs',
        error: true,
      })
      return
    }
    const allergen = medicineAllergyMatch(medicine, liveAllergies)
    if (allergen) {
      setPendingAllergy({ lineId, medicine, allergen })
      return
    }
    applyCatalogMedicine(lineId, medicine)
  }

  const overrideAllergyAndAdd = () => {
    if (!pendingAllergy) return
    applyCatalogMedicine(pendingAllergy.lineId, pendingAllergy.medicine)
    setAllergyOverrides((current) => [...new Set([...current, pendingAllergy.lineId])])
    setRxNotice({
      text: `Allergy override recorded for ${pendingAllergy.allergen}. Confirm this is clinically justified.`,
      error: false,
    })
    addLog(`Allergy override recorded for ${pendingAllergy.allergen}`)
    setPendingAllergy(null)
  }

  const applyPediatricDose = (dose: string) => {
    setPediatricDose(dose)
    setRxLines((prev) =>
      prev.map((line) =>
        line.dosageForm === 'SYRUP' || line.dosageForm === 'DROPS'
          ? { ...line, pediatricDose: dose }
          : line
      )
    )
  }

  const addRxLine = () => {
    setRxLines((prev) => [
      ...prev,
      {
        id: nextLineId,
        medicine: '',
        instruction: SPECIALTY_CONFIG[specialty].chips[0],
        timing: '',
        days: '',
      },
    ])
    setNextLineId((value) => value + 1)
  }

  const removeRxLine = (lineId: number) => {
    setRxLines((prev) => (prev.length === 1 ? prev : prev.filter((line) => line.id !== lineId)))
  }

  const switchSpecialty = (next: Specialty) => {
    setSpecialty(next)
    setRxLines([
      { id: nextLineId, medicine: '', instruction: SPECIALTY_CONFIG[next].chips[0], timing: '', days: '' },
    ])
    setNextLineId((value) => value + 1)
    setRxNotice(null)
  }

  const loadFavoriteCombo = async () => {
    try {
      const payload = await apiRequest<unknown>('/consultations/medicines/favorites/', {
        role: 'DOCTOR',
      })
      const favorites = unwrapList<{
        medicine: MedicineCatalogItem
        default_frequency: string
        default_timing: string
        default_duration: string
      }>(payload)
      if (favorites.length > 0) {
        setRxLines(
          favorites.map((favorite, index) => ({
            id: nextLineId + index,
            medicine: formatCatalogMedicine(favorite.medicine),
            catalogId: favorite.medicine.id,
            genericSalt: favorite.medicine.generic_salt,
            brandName: favorite.medicine.brand_name,
            dosageForm: favorite.medicine.dosage_form,
            strength: favorite.medicine.default_strength,
            isScheduleX: favorite.medicine.is_schedule_x,
            isPediatricFriendly: favorite.medicine.is_pediatric_friendly,
            instruction: favorite.default_frequency || SPECIALTY_CONFIG[specialty].chips[0],
            timing: favorite.default_timing,
            days: favorite.default_duration,
          }))
        )
        setNextLineId((value) => value + favorites.length)
        setRxNotice({
          text: t('Loaded {count} saved favorite medicines.', { count: favorites.length }),
          error: false,
        })
        addLog(`Loaded ${favorites.length} live favorite medicines`)
        return
      }
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) {
        setRxNotice({
          text:
            error instanceof ApiError
              ? error.message
              : 'Could not load saved favorite medicines.',
          error: true,
        })
        return
      }
    }
    const favorite = SPECIALTY_CONFIG[specialty].favorite
    setRxLines(
      favorite.map((item, index) => ({
        id: nextLineId + index,
        medicine: item.medicine,
        instruction: item.instruction,
        timing: '',
        days: '',
      }))
    )
    setNextLineId((value) => value + favorite.length)
    setRxNotice({
      text: t('Loaded favorite {specialty} combo.', { specialty }),
      error: false,
    })
    addLog(`Favorite ${specialty} Rx combo loaded`)
  }

  const buildSharedMedicine = (
    line: RxLine,
    forSpecialty: Specialty = specialty
  ): SharedRxMedicine => {
    const instruction = line.instruction
    const dosage = /^\d+-\d+-\d+$/.test(instruction)
      ? instruction
      : instruction === 'Globules'
        ? 'Globules'
        : ''
    const potency =
      forSpecialty === 'Homeopathy' && instruction.startsWith('Potency ')
        ? instruction.replace('Potency ', '')
        : ''
    const timing =
      line.timing.trim() ||
      (instruction === 'After Food' || instruction === 'Before Food' ? instruction : '')
    const days = line.days.trim() || (/Days$/.test(instruction) ? instruction : '')
    return {
      name: line.medicine.trim(),
      dosage,
      potency,
      timing,
      days,
      generic_salt: line.genericSalt,
      brand_name: line.brandName,
      dosage_form: line.dosageForm,
      strength: line.strength,
      pediatric_dose: line.pediatricDose,
      patient_instructions: buildAllPatientInstructions(
        instruction,
        timing,
        days,
        line.pediatricDose
      ),
      is_schedule_x: line.isScheduleX,
      is_pediatric_friendly: line.isPediatricFriendly,
    }
  }

  const issuePrescription = async () => {
    if (!rxPatient.trim()) {
      setRxNotice({ text: 'Enter the patient name before issuing a prescription.', error: true })
      return
    }
    if (pediatricMode && !patientWeightKg.trim()) {
      setRxNotice({
        text: 'Enter the pediatric patient weight before issuing this prescription.',
        error: true,
      })
      return
    }
    if (unresolvedAllergyConflicts.length > 0) {
      setRxNotice({
        text: 'Resolve or explicitly override the allergy warning before issuing.',
        error: true,
      })
      return
    }
    if (
      consultationMode === 'ONLINE' &&
      rxLines.some((line) => line.medicine.trim() && line.isScheduleX)
    ) {
      setRxNotice({
        text: 'In-clinic visit required for Schedule-X drugs',
        error: true,
      })
      return
    }
    const filled = rxLines.filter((line) => line.medicine.trim().length > 0)
    const symptoms = symptomsDraft
      .split(/[,\n]/)
      .map((symptom) => symptom.trim())
      .filter((symptom) => symptom.length > 0)
    if (filled.length === 0 && symptoms.length === 0) {
      setRxNotice({ text: 'Add at least one symptom or medicine before issuing.', error: true })
      return
    }
    const advisedTestName =
      advisedTest === 'Custom Test' ? customTest.trim() : advisedTest === 'None' ? '' : advisedTest
    const medicines = filled.map((line) => buildSharedMedicine(line))
    const snapshot = {
      lines: rxLines.map((line) => ({ ...line })),
      symptoms: symptomsDraft,
      postOpNotes,
      advisedTest,
      specialty,
      patientWeightKg,
      pediatricDose,
    }

    if (livePatientId) {
      try {
        const issuedRx = await apiRequest<ApiPrescription>(
          '/consultations/prescriptions/issue/',
          {
            method: 'POST',
            role: 'DOCTOR',
            body: {
              patient_id: livePatientId,
              consultation_id:
                liveSlots.find((slot) => slot.patient_id === livePatientId)?.id ?? null,
              medical_system: specialty.toUpperCase(),
              symptoms,
              medicines,
              advised_tests: advisedTestName ? [advisedTestName] : [],
              clinical_notes: postOpNotes.trim(),
              patient_weight_kg:
                pediatricMode && patientWeightKg.trim() ? patientWeightKg.trim() : null,
            },
          }
        )
        const newRx: IssuedRx = {
          id: issuedRx.rx_code,
          patient: livePatientName || rxPatient.trim(),
          specialty,
          medicines: medicines.map((medicine) => {
            const details = formatMedicineDetails(medicine)
            return details ? `${medicine.name} — ${details}` : medicine.name
          }),
          advisedTest: advisedTestName,
          issuedAt: formatNow(),
          serverId: issuedRx.id,
          patientId: livePatientId,
          hmac: issuedRx.hmac_signature,
          status: issuedRx.status,
          snapshot,
        }
        setIssued((prev) => [newRx, ...prev])
        setRxPreview(newRx)
        setRxNotice(null)
        setToast(
          t('Prescription {code} issued & synced to Patient Portal.', {
            code: issuedRx.rx_code,
          })
        )
        setLiveNotice(
          t('Live prescription {code} issued and signed by the backend.', {
            code: issuedRx.rx_code,
          })
        )
        addLog(`Prescription ${issuedRx.rx_code} issued live via Smart Rx Builder (${specialty})`)
        setRxPatient('')
        setSymptomsDraft('')
        setAdvisedTest('None')
        setCustomTest('')
        setPostOpNotes('')
        setPatientWeightKg('')
        setPediatricDose('')
        setAllergyOverrides([])
        setRxLines([
          {
            id: nextLineId,
            medicine: '',
            instruction: SPECIALTY_CONFIG[specialty].chips[0],
            timing: '',
            days: '',
          },
        ])
        setNextLineId((value) => value + 1)
        return
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) {
          let message = 'Could not issue the live prescription.'
          if (error instanceof ApiError) {
            message = error.message
            if (message.includes('<!DOCTYPE html>') || message.trim().startsWith('<')) {
              message = 'Unable to issue prescription right now. Please try again.'
            }
          }
          setRxNotice({
            text: message,
            error: true,
          })
          return
        }
      }
    }

    const id = nextSharedRxId(loadSharedRx())
    const sharedRx: SharedRx = {
      id,
      patientName: rxPatient.trim(),
      medicalSystem: specialty,
      doctorName: doctorProfile.name,
      councilNo: doctorProfile.councilNo,
      symptoms,
      medicines,
      advisedTest: advisedTestName,
      postOpOrDietNotes: postOpNotes.trim(),
      issuedAt: new Date().toISOString(),
      locked: true,
    }
    addSharedRx(sharedRx)
    if (advisedTestName) {
      addAdvisedTest({
        id: `${id}-T1`,
        rxId: id,
        testName: advisedTestName,
        patientName: sharedRx.patientName,
        doctorName: doctorProfile.name,
        status: 'PENDING',
        advisedAt: sharedRx.issuedAt,
      })
      setAdvisedTests(loadAdvisedTests())
    }
    appendRxAudit({
      timestamp: formatRxAuditTimestamp(),
      event: `Digital Prescription Issued (${id})`,
      role: 'Doctor',
      actorHash: hashDoctorId(`${doctorProfile.name} • ${doctorProfile.councilNo}`),
    })
    const newRx: IssuedRx = {
      id,
      patient: sharedRx.patientName,
      specialty,
      medicines: medicines.map((medicine) => {
        const details = formatMedicineDetails(medicine)
        return details ? `${medicine.name} — ${details}` : medicine.name
      }),
      advisedTest: advisedTestName,
      issuedAt: formatNow(),
      status: 'SIGNED',
      snapshot,
    }
    setIssued((prev) => [newRx, ...prev])
    setRxPreview(newRx)
    setRxNotice(null)
    setToast(
      t('Prescription {code} issued & synced to Patient Portal.', { code: id })
    )
    addLog(`Prescription ${id} issued via Smart Rx Builder (${specialty})`)
    setRxPatient('')
    setSymptomsDraft('')
    setAdvisedTest('None')
    setCustomTest('')
    setPostOpNotes('')
    setRxLines([
      { id: nextLineId, medicine: '', instruction: SPECIALTY_CONFIG[specialty].chips[0], timing: '', days: '' },
    ])
    setNextLineId((value) => value + 1)
  }

  const repeatPreviousPrescription = async () => {
    if (!livePatientId) {
      setRxNotice({
        text: 'Select a patient queue entry to repeat a previous prescription.',
        error: true,
      })
      return
    }
    setRepeatLoading(true)
    setRxNotice(null)
    try {
      const payload = await apiRequest<unknown>(
        `/consultations/prescriptions/?patient_id=${livePatientId}&status=SIGNED`,
        { role: 'DOCTOR' }
      )
      const prescriptions = unwrapList<ApiPrescription>(payload)
      const latest = [...prescriptions].sort(
        (left, right) =>
          new Date(right.issued_at).getTime() - new Date(left.issued_at).getTime()
      )[0]
      if (!latest) {
        setRxNotice({
          text: 'No previous signed prescription found for this patient.',
          error: true,
        })
        return
      }
      const lines = latest.medicines
        .map((raw, index): RxLine | null => {
          const medicine = raw as Record<string, unknown>
          const name = String(medicine.name ?? medicine.medicine ?? '').trim()
          if (!name) return null
          return {
            id: nextLineId + index,
            medicine: name,
            instruction: String(medicine.dosage ?? ''),
            timing: String(medicine.timing ?? ''),
            days: String(medicine.days ?? ''),
            catalogId: medicine.catalog_id ? String(medicine.catalog_id) : undefined,
            genericSalt: medicine.generic_salt
              ? String(medicine.generic_salt)
              : undefined,
            brandName: medicine.brand_name ? String(medicine.brand_name) : undefined,
            dosageForm: medicine.dosage_form ? String(medicine.dosage_form) : undefined,
            strength: medicine.strength ? String(medicine.strength) : undefined,
            isScheduleX: Boolean(medicine.is_schedule_x),
            isPediatricFriendly: Boolean(medicine.is_pediatric_friendly),
            pediatricDose: medicine.pediatric_dose
              ? String(medicine.pediatric_dose)
              : undefined,
          }
        })
        .filter((line): line is RxLine => line !== null)
      if (lines.length === 0) {
        setRxNotice({
          text: 'The previous prescription has no reusable medicines.',
          error: true,
        })
        return
      }
      setRxLines(lines)
      setNextLineId((value) => value + lines.length)
      setRxPatient(latest.patient_name || livePatientName)
      setSymptomsDraft(latest.symptoms.join(', '))
      setPostOpNotes(latest.clinical_notes ?? '')
      const advised = latest.advised_tests.find((item) => {
        if (typeof item === 'string') return item.trim().length > 0
        if (item && typeof item === 'object' && 'test_name' in item) {
          return Boolean((item as { test_name?: string }).test_name)
        }
        return false
      })
      const advisedName =
        typeof advised === 'string'
          ? advised
          : advised && typeof advised === 'object' && 'test_name' in advised
            ? String((advised as { test_name?: string }).test_name ?? '')
            : ''
      if (advisedName) {
        setAdvisedTest('Custom Test')
        setCustomTest(advisedName)
      }
      const nextSpecialty =
        SPECIALTY_BY_SYSTEM[latest.medical_system] ?? specialty
      setSpecialty(nextSpecialty)
      setPatientWeightKg(latest.patient_weight_kg ?? '')
      setPediatricDose(
        lines.find((line) => line.pediatricDose)?.pediatricDose ?? ''
      )
      setAllergyOverrides([])
      setPendingAllergy(null)
      setRxNotice({
        text: `Previous Rx ${latest.rx_code} copied into a new editable draft.`,
        error: false,
      })
      addLog(`Previous prescription ${latest.rx_code} copied for repeat`)
    } catch (error) {
      setRxNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not load the previous prescription.',
        error: true,
      })
    } finally {
      setRepeatLoading(false)
    }
  }

  const voidAndRevisePrescription = async (rx: IssuedRx) => {
    if (!rx.serverId) {
      setRxNotice({
        text: 'Only live backend prescriptions can be voided and reissued.',
        error: true,
      })
      return
    }
    const reason = window.prompt(
      t('Enter the clinical reason for voiding this prescription:'),
      ''
    )
    if (!reason || reason.trim().length < 3) {
      if (reason !== null) {
        setRxNotice({
          text: 'Enter a void reason of at least 3 characters.',
          error: true,
        })
      }
      return
    }
    try {
      const revisedMedicines =
        rx.snapshot?.lines
          .filter((line) => line.medicine.trim().length > 0)
          .map((line) =>
            buildSharedMedicine(line, rx.snapshot?.specialty ?? rx.specialty)
          ) ?? []
      const revisedPayload =
        rx.snapshot && rx.patientId
          ? {
              patient_id: rx.patientId,
              medical_system: rx.snapshot.specialty.toUpperCase(),
              symptoms: rx.snapshot.symptoms
                .split(/[,\n]/)
                .map((symptom) => symptom.trim())
                .filter(Boolean),
              medicines: revisedMedicines,
              advised_tests: rx.advisedTest ? [rx.advisedTest] : [],
              clinical_notes: rx.snapshot.postOpNotes,
              patient_weight_kg: rx.snapshot.patientWeightKg || null,
            }
          : null
      const body: Record<string, unknown> = { void_reason: reason.trim() }
      if (revisedPayload) body.revised_prescription = revisedPayload
      const result = await apiRequest<{
        prescription: ApiPrescription
        revised_prescription: ApiPrescription | null
      }>(`/consultations/prescriptions/${rx.serverId}/void/`, {
        method: 'POST',
        role: 'DOCTOR',
        body,
      })
      const revised = result.revised_prescription
      if (revised) {
        const newRx: IssuedRx = {
          id: revised.rx_code,
          patient: rx.patient,
          specialty: rx.snapshot?.specialty ?? rx.specialty,
          medicines: rx.medicines,
          advisedTest: rx.advisedTest,
          issuedAt: formatNow(),
          serverId: revised.id,
          patientId: rx.patientId,
          hmac: revised.hmac_signature,
          status: revised.status,
          snapshot: rx.snapshot,
        }
        setIssued((prev) => [
          newRx,
          ...prev.map((item) =>
            item.id === rx.id ? { ...item, status: 'VOIDED' as const } : item
          ),
        ])
        setRxPreview(newRx)
        setRxNotice({
          text: `Prescription ${rx.id} voided and reissued as ${revised.rx_code}.`,
          error: false,
        })
        setToast(
          t('Prescription {code} voided and reissued as {newCode}.', {
            code: rx.id,
            newCode: revised.rx_code,
          })
        )
        addLog(
          `Prescription ${rx.id} voided (${reason.trim()}) and reissued as ${revised.rx_code}`
        )
      } else {
        setIssued((prev) =>
          prev.map((item) =>
            item.id === rx.id ? { ...item, status: 'VOIDED' as const } : item
          )
        )
        setRxPreview(null)
        setRxNotice({
          text: `Prescription ${rx.id} voided. No revised Rx was generated.`,
          error: false,
        })
        addLog(`Prescription ${rx.id} voided: ${reason.trim()}`)
      }
    } catch (error) {
      setRxNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not void the prescription.',
        error: true,
      })
    }
  }

  const printRxLetterhead = () => {
    window.print()
  }

  const downloadRxPdf = async (rx: IssuedRx) => {
    if (!rx.serverId) {
      setRxNotice({
        text: 'This prescription is not linked to a live server record.',
        error: true,
      })
      return
    }
    try {
      await downloadProtectedFile(
        `/consultations/prescriptions/${rx.serverId}/pdf/`,
        `${rx.id}.pdf`,
        { role: 'DOCTOR' }
      )
      setToast(t('Prescription PDF downloaded.'))
    } catch (error) {
      setToast(
        error instanceof ApiError
          ? error.message
          : t('Could not download prescription PDF.')
      )
    }
  }

  const selectSlot = (slot: number) => {
    setSelectedSlot(slot)
    setFeeDraft(String(fees[slot]))
    setPlanNotice(null)
  }

  const savePlan = () => {
    const parsedFee = Number(feeDraft)
    if (!Number.isFinite(parsedFee) || parsedFee <= 0) {
      setPlanNotice({ text: 'Enter a valid fee greater than zero.', error: true })
      return
    }
    setFees((prev) => ({ ...prev, [selectedSlot]: parsedFee }))
    setPlanNotice({
      text: t('Saved: {slot}-min consultation fee set to ₹{fee} (synthetic).', {
        slot: selectedSlot,
        fee: parsedFee.toLocaleString('en-IN'),
      }),
      error: false,
    })
    addLog(`Consultation fee updated: ${selectedSlot}-min slot → ₹${parsedFee}`)
  }

  const submitPatientIssue = async () => {
    const description = issueDescription.trim()
    if (!description) {
      setIssueNotice({
        text: 'Describe the exact problem before submitting the report.',
        error: true,
      })
      return
    }
    if (livePatientId) {
      try {
        const ticket = await apiRequest<ApiGrievance>('/grievances/', {
          method: 'POST',
          role: 'DOCTOR',
          body: {
            patient_id: livePatientId,
            category: issueCategory,
            description,
          },
        })
        setIssues((prev) => [
          {
            ticketId: ticket.ticket_code,
            doctorName: ticket.doctor_name,
            patientName: ticket.patient_name,
            category: ticket.category,
            description: ticket.description,
            timestamp: formatLiveDate(ticket.created_at),
            status: grievanceStatus(ticket.status),
          },
          ...prev,
        ])
        setIssueDescription('')
        setIssueNotice({
          text: t(
            'Issue {ticket} submitted — synced live to the patient and Super Admin.',
            { ticket: ticket.ticket_code }
          ),
          error: false,
        })
        addLog(
          `Patient issue ${ticket.ticket_code} reported live for ${ticket.patient_name} (${issueCategory})`
        )
        return
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) {
          setIssueNotice({
            text:
              error instanceof ApiError ? error.message : 'Could not submit the live issue.',
            error: true,
          })
          return
        }
      }
    }
    const issue: DoctorIssue = {
      ticketId: nextTicketId(issues),
      doctorName: doctorProfile.name,
      patientName: issuePatient,
      category: issueCategory,
      description,
      timestamp: formatIssueTimestamp(),
      status: 'Open',
    }
    setIssues(addDoctorIssue(issue))
    setIssueDescription('')
    setIssueNotice({
      text: t(
        'Issue {ticket} submitted — synced to the patient portal and Super Admin.',
        { ticket: issue.ticketId }
      ),
      error: false,
    })
    addLog(`Patient issue ${issue.ticketId} reported for ${issue.patientName} (${issue.category})`)
  }

  const isKulkarni = persona.email === PERSONAS.doctorKulkarni.email
  const doctorProfile = isKulkarni
    ? {
        name: 'Dr. S. Kulkarni',
        councilNo: 'MMC-2021-7742',
        specialty: 'Dermatologist • Allopathy',
        clinic: 'Gravix Skin Clinic • Reg. No. MH-DERM-2026-0091',
        verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
      }
    : {
        name: 'Dr. R. Patil',
        councilNo: 'MMC-2019-4821',
        specialty: 'MS Ortho (Allopathy)',
        clinic: 'Orthopaedic Clinic • Reg. No. MH-ORTHO-2026-0042',
        verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
      }

  const credentialActionLabel = (action: string) => {
    const labels: Record<string, TranslationKey> = {
      DOCTOR_CERTIFICATE_UPLOADED: 'Certificate uploaded',
      DOCTOR_CERTIFICATE_PURGED: 'Certificate purged',
      DOCTOR_CERTIFICATE_VIEWED: 'Certificate viewed by admin',
      DOCTOR_CREDENTIAL_REVIEWED: 'Credential review completed',
    }
    return labels[action] ? t(labels[action]) : action.replaceAll('_', ' ')
  }

  useEffect(() => {
    if (workspaceTab !== 'patients') return
    let cancelled = false
    const loadDirectory = async () => {
      setDirectoryLoading(true)
      setDirectoryError('')
      try {
        const payload = await apiRequest<{ patients: DirectoryPatient[] }>(
          `/doctors/my-patients/?q=${encodeURIComponent(directoryQuery)}`,
          { role: 'DOCTOR' }
        )
        if (cancelled) return
        setDirectoryPatients(payload.patients ?? [])
        setSelectedDirectoryId((current) =>
          payload.patients?.some((item) => item.id === current)
            ? current
            : payload.patients?.[0]?.id ?? ''
        )
      } catch (error) {
        if (cancelled) return
        setDirectoryPatients([])
        setDirectoryError(
          error instanceof ApiError ? error.message : 'Could not load patient directory.'
        )
      } finally {
        if (!cancelled) setDirectoryLoading(false)
      }
    }
    void loadDirectory()
    return () => {
      cancelled = true
    }
  }, [workspaceTab, directoryQuery])

  useEffect(() => {
    if (workspaceTab !== 'patients' || !selectedDirectoryId) {
      setDirectoryRecords(null)
      return
    }
    let cancelled = false
    const loadRecords = async () => {
      setDirectoryLoading(true)
      setDirectoryError('')
      try {
        const payload = await apiRequest<DirectoryRecords>(
          `/doctors/my-patients/${selectedDirectoryId}/records/`,
          { role: 'DOCTOR' }
        )
        if (!cancelled) setDirectoryRecords(payload)
      } catch (error) {
        if (cancelled) return
        setDirectoryRecords(null)
        setDirectoryError(
          error instanceof ApiError ? error.message : 'Could not load patient clinical records.'
        )
      } finally {
        if (!cancelled) setDirectoryLoading(false)
      }
    }
    void loadRecords()
    return () => {
      cancelled = true
    }
  }, [workspaceTab, selectedDirectoryId])

  const formatDirectoryDate = (value: string | null) => {
    if (!value) return '—'
    if (value.includes('T')) return formatSharedRxDate(value)
    return value
  }

  const localizedReportSummary = (report: DirectoryReport) =>
    report.ai_summary_translations?.[lang] || report.plain_language_summary || ''

  const handleDirectorySelect = (patientId: string) => {
    if (patientId === selectedDirectoryId) return
    setSelectedDirectoryId(patientId)
    setDirectoryRecords(null)
  }

  const handlePrescribeNow = (patient: DirectoryPatient) => {
    setLivePatientId(patient.id)
    setLivePatientName(patient.name)
    setLivePatientAge(patient.age ?? 0)
    setLiveAllergies(patient.allergies ?? '')
    setLiveConsentLocked(false)
    setRxPatient(patient.name)
    setTab('rx-builder')
    focusSmartRxMedicineInput()
  }

  const openSmartRxForPatient = (patient: QueuePatient) => {
    setActivePatient(patient)
    setRxPatient(patient.name)
    setTab('rx-builder')
    focusSmartRxMedicineInput()
  }

  const handleMobilePatientToggle = (patientId: string) => {
    if (mobilePatientExpandedId === patientId) {
      setMobilePatientExpandedId('')
      return
    }
    setMobilePatientExpandedId(patientId)
    handleDirectorySelect(patientId)
  }

  const shareOrCopy = async (title: string, text: string, url?: string) => {
    const shareNavigator = navigator as Navigator & {
      share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>
    }
    try {
      if (typeof shareNavigator.share === 'function') {
        await shareNavigator.share(url ? { title, text, url } : { title, text })
        return
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText([text, url].filter(Boolean).join(' '))
        setToast('Link copied')
        return
      }
      setToast('Could not share the link.')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setToast('Could not share the link.')
    }
  }

  const handleViewDirectoryReport = async (report: DirectoryReport) => {
    try {
      await downloadProtectedFile(report.file_url, report.file_name || `${report.title}.pdf`, {
        role: 'DOCTOR',
      })
    } catch (error) {
      setToast(
        error instanceof ApiError
          ? error.message
          : t('Could not open the report file.')
      )
    }
  }

  const todayPatients = completedToday + queue.length + (activePatient ? 1 : 0)
  const mobileQueue = queue.filter((patient) => patient.status !== 'COMPLETED')
  const pendingAiReviews =
    liveReports.length > 0
      ? liveReports.filter((report) => !report.is_doctor_reviewed).length
      : queue.length + (activePatient ? 1 : 0)

  const liveTimelineEntries: TimelineEntry[] = liveReports.map((report) => ({
    id: report.id,
    title: report.title,
    date: formatLiveDate(report.created_at),
    attribution: report.is_doctor_reviewed
      ? t('Reviewed by {name}', {
          name: report.reviewed_by_name ?? doctorProfile.name,
        })
      : t('{type} • Awaiting doctor sign-off', {
          type: report.report_type_display,
        }),
    consentApproved: true,
  }))
  const timelineEntries = liveReports.length > 0 ? liveTimelineEntries : TIMELINE

  const visibleTimeline = liveConsentLocked
    ? []
    : consentOnly
      ? timelineEntries.filter((entry) => entry.consentApproved)
      : timelineEntries

  const filteredLogs = useMemo(() => {
    const query = auditSearch.trim().toLowerCase()
    if (!query) return logs
    return logs.filter((log) => `${log.time} ${log.action}`.toLowerCase().includes(query))
  }, [logs, auditSearch])

  const previewLines = (rxPreview?.snapshot?.lines ?? rxLines).filter(
    (line) => line.medicine.trim().length > 0
  )
  const previewPatient = rxPreview?.patient ?? rxPatient
  const previewSpecialty = rxPreview?.specialty ?? specialty
  const previewSymptoms =
    rxPreview?.snapshot?.symptoms ?? symptomsDraft
  const previewNotes = rxPreview?.snapshot?.postOpNotes ?? postOpNotes
  const previewWeight =
    rxPreview?.snapshot?.patientWeightKg ?? patientWeightKg
  const previewTest =
    rxPreview?.advisedTest ??
    (advisedTest === 'Custom Test'
      ? customTest
      : advisedTest === 'None'
        ? ''
        : advisedTest)
  const verifyUrl =
    rxPreview && typeof window !== 'undefined'
      ? `${window.location.origin}/verify-rx/${encodeURIComponent(rxPreview.id)}`
      : ''
  const googleMapsPreviewUrl = (workspaceDraft?.google_maps_url || '').trim()
  const canPreviewGoogleMaps = /^https?:\/\//i.test(googleMapsPreviewUrl)
  const activeFrontDeskStaff =
    (workspace?.staff ?? []).find((member) => member.is_active) ?? null
  const activeFrontDeskCount =
    workspace?.active_staff_count ??
    (workspace?.staff ?? []).filter((member) => member.is_active).length
  const frontDeskActive =
    activeFrontDeskCount >= 1 && !workspace?.desk_takeover_by_doctor
  const doctorDeskTakenOver =
    activeFrontDeskCount >= 1 && Boolean(workspace?.desk_takeover_by_doctor)
  const mobileStaffInvite = staffInvite?.is_active ? staffInvite : null
  const mobileStaffCode =
    mobileStaffInvite?.invite_code || activeFrontDeskStaff?.invite_code || 'GRX-XXXX'

  return (
    <PortalLayout
      activeTab={workspaceTab}
      setActiveTab={selectWorkspaceTab}
      tabs={TABS}
      role="Doctor"
      brand={
        workspace
          ? { name: workspace.clinic_name, themeColor: workspace.theme_color }
          : {
              name: doctorProfile.clinic.split('•')[0].trim() || doctorProfile.clinic,
              themeColor: '#0F766E',
            }
      }
      onMobileProfileClick={() => setProfileDrawerOpen(true)}
      profileSwitcher={
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {[PERSONAS.doctorPatil, PERSONAS.doctorKulkarni].map((option) => (
            <button
              key={option.email}
              type="button"
              onClick={() => {
                setActivePersona(option)
                setPersonaState(option)
              }}
              className={
                persona.email === option.email
                  ? 'rounded-lg bg-[#142D4E] px-2 py-1.5 text-[10px] font-semibold leading-tight text-white'
                  : 'rounded-lg px-2 py-1.5 text-[10px] font-semibold leading-tight text-slate-600 transition hover:bg-slate-100'
              }
            >
              {t(option.label as TranslationKey)}
            </button>
          ))}
        </div>
      }
    >
      <div className="hidden md:block">
      {liveNotice && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3 text-sm text-[#142D4E]"
        >
          <span>{t(liveNotice as TranslationKey)}</span>
          <button
            type="button"
            onClick={() => setLiveNotice('')}
            className="shrink-0 text-xs font-bold text-[#16A6A1]"
          >
            
            {t("Dismiss")}
          </button>
        </div>
      )}
      {liveConsentLocked && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          403 Forbidden — Active Patient Consent Required. Switch to Dr. R. Patil (Consented) to
          open this patient's timeline, reports and clinical actions.
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex flex-wrap items-center gap-1.5 text-base font-bold text-[#142D4E]">
              <span>
                {doctorProfile.name} • {doctorProfile.specialty}
              </span>
              <CouncilVerifiedBadge
                verificationStatus={doctorProfile.verificationStatus}
                councilRegNo={doctorProfile.councilNo}
              />
            </p>
            <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-xs font-semibold text-[#16A6A1]">
              
              {t("Documents Reviewed by Platform Admin")}
            </span>
            {livePatientName && (
              <span className="rounded-full bg-[#142D4E]/10 px-2.5 py-1 text-xs font-semibold text-[#142D4E]">
                
                {t("Patient:")} {livePatientName}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {doctorProfile.clinic}  {t("(synthetic demo profile)")}
          </p>
        </div>
        <button
          onClick={() => setShowClinicQr(true)}
          className="rounded-xl bg-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
        >
          
          {t("Open Clinic Table QR")}
        </button>
      </div>


      {workspaceTab === 'opd' && tab === 'queue' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-5">
            <p className="text-sm font-semibold text-[#142D4E]">{t("What this function does:")}</p>
            <p className="mt-1 text-sm text-slate-600">
              This workspace runs your clinic day: review the live queue, start a low-bandwidth
              audio consult, check consent-filtered history and X-rays, issue a locked prescription
              in under 30 seconds, and keep a privacy-safe audit trail. Every record here is
              synthetic demo data.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: "Today's Patients",
                value: String(todayPatients),
                hint: 'Completed + waiting + in room',
              },
              {
                label: 'QR Walk-ins',
                value: String(qrWalkIns),
                hint: 'Checked in via clinic table QR',
              },
              {
                label: 'Audio Consults',
                value: String(audioConsults),
                hint: 'Completed audio calls today',
              },
              {
                label: 'Pending AI Reviews',
                value: String(pendingAiReviews),
                hint: 'AI-ready reports awaiting review',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  {t(kpi.label as TranslationKey)}
                </p>
                <p className="mt-2 text-3xl font-bold text-[#142D4E]">{kpi.value}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {t(kpi.hint as TranslationKey)}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => setTab('queue')}
              className="rounded-xl bg-[#16A6A1] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
            >
              
              {t("Jump to Today's Queue")}
            </button>
            <button
              onClick={() => setShowClinicQr(true)}
              className="rounded-xl border border-[#142D4E] px-5 py-2.5 text-sm font-semibold text-[#142D4E] transition-colors hover:bg-[#142D4E] hover:text-white"
            >
              
              {t("Open Clinic Table QR")}
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("Queue Preview")}
                </h3>
                <button
                  onClick={() => setTab('queue')}
                  className="text-xs font-semibold text-[#16A6A1] hover:underline"
                >
                  
                  {t("Open full queue")}
                </button>
              </div>
              <ul className="mt-4 space-y-3">
                {queue.slice(0, 3).map((patient) => (
                  <li
                    key={patient.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#142D4E]">
                        {patient.name} •{' '}
                        {patient.age > 0
                          ? t('{age} yrs', { age: patient.age })
                          : t("Live queue")}
                      </p>
                      <p className="text-xs text-slate-500">
                        {t(patient.reason as TranslationKey)}  {t("• waiting")} {patient.waitMin}{' '}
                        {t("min")}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_META[patient.status].classes}`}
                    >
                      {t(STATUS_META[patient.status].label as TranslationKey)}
                    </span>
                  </li>
                ))}
              </ul>
              {queue.length === 0 && (
                <p className="mt-4 text-sm text-slate-500">
                  
                  {t("The queue is clear. New QR walk-ins appear here automatically.")}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("Recent Activity")}
              </h3>
              <ul className="mt-4 space-y-3">
                {logs.slice(0, 5).map((log, index) => (
                  <li key={`${log.time}-${index}`} className="flex items-start gap-3 text-sm">
                    <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-[#16A6A1]" />
                    <span className="text-slate-600">{t(log.action as TranslationKey)}</span>
                    <span className="ml-auto whitespace-nowrap text-xs text-slate-400">
                      {log.time}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {workspaceTab === 'patients' && (
        <section className="grid gap-6 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-base font-bold text-[#142D4E]">{t('Patient Directory')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t('Patients linked by visits, prescriptions, or consent')}</p>
            <div className="relative mt-3">
              <svg
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                type="search"
                value={directoryQuery}
                onChange={(event) => setDirectoryQuery(event.target.value)}
                placeholder={t('Search by name or phone...')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none transition focus:border-[#16A6A1] focus:bg-white"
              />
            </div>
            {directoryError && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{directoryError}</p>
            )}
            <div className="mt-4 max-h-[70vh] space-y-2 overflow-y-auto pr-1">
              {directoryLoading && directoryPatients.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">{t('Loading patients...')}</p>
              ) : directoryPatients.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">{t('No patients found')}</p>
              ) : (
                directoryPatients.map((patient) => {
                  const selected = patient.id === selectedDirectoryId
                  return (
                    <button
                      key={patient.id}
                      type="button"
                      onClick={() => handleDirectorySelect(patient.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-[#16A6A1] bg-[#16A6A1]/10 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-[#16A6A1]/50 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-[#142D4E]">{patient.name}</span>
                        <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          {patient.age ? `${patient.age}${patient.gender ? ` / ${patient.gender}` : ''}` : patient.gender || '—'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{patient.phone || '—'}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>
                          {patient.total_visits} {t('Visits')}
                        </span>
                        <span>•</span>
                        <span>
                          {t('Last visit')}: {formatDirectoryDate(patient.last_visit)}
                        </span>
                      </div>
                      {patient.allergies ? (
                        <span className="mt-2 inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                          {t('Allergies')}: {patient.allergies}
                        </span>
                      ) : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-bold text-[#142D4E]">{t('Clinical Records')}</h3>
            {!directoryRecords ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
                <p className="text-sm text-slate-400">
                  {directoryLoading ? t('Loading patient records...') : t('Select a patient to view records')}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-6">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="text-lg font-bold text-[#142D4E]">
                        {directoryRecords.patient.name}
                      </h4>
                      <p className="mt-1 text-xs text-slate-500">
                        {directoryRecords.patient.age ? `${directoryRecords.patient.age} yrs` : '—'}
                        {directoryRecords.patient.gender ? ` • ${directoryRecords.patient.gender}` : ''}
                        {directoryRecords.patient.blood_group
                          ? ` • ${t('Blood Group')}: ${directoryRecords.patient.blood_group}`
                          : ''}
                        {' • '}
                        {directoryRecords.patient.total_visits} {t('Visits')}
                        {' • '}
                        {t('Last visit')}: {formatDirectoryDate(directoryRecords.patient.last_visit)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrescribeNow(directoryRecords.patient)}
                      className="rounded-xl bg-[#16A6A1] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0F766E]"
                    >
                      {t('Prescribe Now')}
                    </button>
                  </div>
                  <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                    {t('Allergies')}: {directoryRecords.patient.allergies || t('None recorded')}
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-bold uppercase tracking-wider text-[#0F766E]">
                    {t('Medical & Lab Reports')} ({directoryRecords.reports.length})
                  </h4>
                  {directoryRecords.reports.length === 0 ? (
                    <p className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">
                      {t('No medical or lab reports for this patient')}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {directoryRecords.reports.map((report) => (
                        <div
                          key={report.id}
                          className="rounded-xl border border-slate-200 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-[#142D4E]">{report.title}</p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {report.report_type_display || report.report_type}
                                {' • '}
                                {formatDirectoryDate(report.uploaded_at)}
                                {report.is_doctor_reviewed ? ` • ${t('Reviewed by doctor')}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleViewDirectoryReport(report)}
                              className="rounded-lg border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-3 py-1.5 text-xs font-bold text-[#0F766E] transition hover:bg-[#16A6A1]/20"
                            >
                              {t('View Report')}
                            </button>
                          </div>
                          {localizedReportSummary(report) ? (
                            <div className="mt-3 rounded-lg bg-teal-50/70 p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                                {t('Plain-Language AI Summary')}
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                                {localizedReportSummary(report)}
                              </p>
                            </div>
                          ) : null}
                          {report.doctor_clinical_note ? (
                            <p className="mt-2 text-xs text-slate-600">
                              <span className="font-semibold">{t('Clinical Notes')}:</span>{' '}
                              {report.doctor_clinical_note}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-sm font-bold uppercase tracking-wider text-[#0F766E]">
                    {t('Prescription History')} ({directoryRecords.prescriptions.length})
                  </h4>
                  {directoryRecords.prescriptions.length === 0 ? (
                    <p className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">
                      {t('No prescriptions found for this patient')}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {directoryRecords.prescriptions.map((prescription) => (
                        <div
                          key={prescription.id}
                          className="rounded-xl border border-slate-200 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-[#142D4E]">
                                {prescription.rx_code}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {formatDirectoryDate(prescription.issued_at)}
                                {prescription.medical_system ? ` • ${prescription.medical_system}` : ''}
                              </p>
                            </div>
                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                              {t('Verified')}
                            </span>
                          </div>
                          {prescription.symptoms.length ? (
                            <p className="mt-3 text-xs text-slate-600">
                              <span className="font-semibold">{t('Symptoms')}:</span>{' '}
                              {prescription.symptoms.join(', ')}
                            </p>
                          ) : null}
                          {prescription.diagnosis_notes ? (
                            <p className="mt-1.5 text-xs text-slate-600">
                              <span className="font-semibold">{t('Clinical Notes')}:</span>{' '}
                              {prescription.diagnosis_notes}
                            </p>
                          ) : null}
                          {prescription.advised_tests.length ? (
                            <p className="mt-1.5 text-xs text-slate-600">
                              <span className="font-semibold">{t('Advised Tests')}:</span>{' '}
                              {prescription.advised_tests.join(', ')}
                            </p>
                          ) : null}
                          {prescription.medicines.length ? (
                            <div className="mt-3 overflow-x-auto">
                              <table className="w-full min-w-[420px] text-left text-xs">
                                <thead>
                                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-400">
                                    <th className="pb-2 pr-3 font-semibold">{t('Medicine')}</th>
                                    <th className="pb-2 pr-3 font-semibold">{t('Dosage')}</th>
                                    <th className="pb-2 pr-3 font-semibold">{t('Duration')}</th>
                                    <th className="pb-2 font-semibold">{t('Instructions')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {prescription.medicines.map((medicine, index) => (
                                    <tr key={`${prescription.id}-${index}`} className="border-b border-slate-100 last:border-b-0">
                                      <td className="py-2 pr-3 font-semibold text-[#142D4E]">
                                        {medicine.medicine}
                                        {medicine.generic_salt ? (
                                          <span className="block text-[11px] font-normal text-slate-400">
                                            {medicine.generic_salt}
                                          </span>
                                        ) : null}
                                      </td>
                                      <td className="py-2 pr-3 text-slate-600">
                                        {[medicine.dosage, medicine.timing].filter(Boolean).join(' • ') || '—'}
                                      </td>
                                      <td className="py-2 pr-3 text-slate-600">{medicine.duration || '—'}</td>
                                      <td className="py-2 text-slate-600">
                                        {medicine.instructions ||
                                          unpackLocalizedInstruction(
                                            (medicine as Record<string, unknown>).patient_instructions,
                                            lang
                                          ) ||
                                          '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {workspaceTab === 'clinic' && (
        <>
          <div className="mb-6 rounded-2xl border-2 border-[#16A6A1]/40 bg-gradient-to-br from-[#16A6A1]/10 via-white to-white p-6 shadow-[0_8px_24px_rgba(22,166,161,0.12)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                  {t('Super Admin Approval')}
                </p>
                <h3 className="mt-1 text-lg font-bold text-[#142D4E]">
                  {t('Council Verification & Shield Status')}
                </h3>
                <p className="mt-1 max-w-2xl text-xs text-slate-600">
                  {t(
                    'Upload your Medical Degree & State Medical Council Registration Certificate for Super Admin approval. GRAVIX applies a visible verification watermark and stores it privately.'
                  )}
                </p>
              </div>
              <span className="rounded-full bg-[#142D4E] px-3 py-1 text-xs font-semibold text-white">
                {credentialAudit
                  ? tStatus(credentialAudit.verification_status)
                  : t('Pending Super Admin Approval')}
              </span>
            </div>

            {credentialNotice && (
              <p
                className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                  credentialNotice.error
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                }`}
              >
                {credentialNotice.text}
              </p>
            )}

            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Medical Degree & State Medical Council Registration Certificate')}
                  <input
                    key={credentialInputKey}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                    onChange={(event) =>
                      setCredentialFile(event.target.files?.[0] ?? null)
                    }
                    className="mt-1 block w-full text-xs font-normal normal-case tracking-normal text-slate-500"
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  {t(
                    'Accepted: PNG, JPG or PDF up to 10 MB. A visible watermark is applied before private storage.'
                  )}
                </p>

                <label className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <input
                    type="checkbox"
                    checked={antiQuackeryDeclared}
                    onChange={(event) =>
                      setAntiQuackeryDeclared(event.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 accent-[#16A6A1]"
                  />
                  <span>
                    <span className="block font-semibold">
                      {t('Anti-Quackery Legal Declaration (NMC Act 2019 Sec 34)')}
                    </span>
                    <span className="mt-1 block text-xs text-amber-800">
                      {t(
                        'I declare this certificate is authentic and my registration is active.'
                      )}
                    </span>
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => void uploadCertificate()}
                  disabled={
                    !credentialFile ||
                    !antiQuackeryDeclared ||
                    credentialUploading
                  }
                  className="mt-4 rounded-xl bg-[#16A6A1] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128C88] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {credentialUploading
                    ? t('Uploading...')
                    : t('Upload for Super Admin Approval')}
                </button>
                <p className="mt-2 text-[11px] text-slate-500">
                  {t(
                    'Submitted documents are reviewed by the Super Admin before the verified shield is granted.'
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('SHA-256 Digital Fingerprint')}
                </p>
                <code className="mt-2 block break-all rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-emerald-300">
                  {credentialAudit?.certificate_sha256 ||
                    t('Not generated yet')}
                </code>

                <div className="mt-3 flex flex-wrap gap-2">
                  {credentialAudit?.certificate_available ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      {t('Certificate available')}
                    </span>
                  ) : credentialAudit?.certificate_sha256 ? (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">
                      {t('Certificate copy purged')}
                    </span>
                  ) : null}
                  {credentialAudit?.anti_quackery_declared && (
                    <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-xs font-semibold text-[#16A6A1]">
                      {t('Anti-quackery declared')}
                    </span>
                  )}
                </div>

                {credentialAudit?.certificate_uploaded_at && (
                  <p className="mt-3 text-xs text-slate-500">
                    {t('Uploaded')}:{' '}
                    {formatLiveDate(credentialAudit.certificate_uploaded_at)}
                  </p>
                )}
                {credentialAudit?.certificate_purged_at && (
                  <p className="mt-1 text-xs text-slate-500">
                    {t('Purged')}:{' '}
                    {formatLiveDate(credentialAudit.certificate_purged_at)}
                  </p>
                )}

                {credentialAudit?.certificate_available &&
                  credentialAudit.verification_status ===
                    'DOCUMENTS_REVIEWED_BY_ADMIN' && (
                    <button
                      type="button"
                      onClick={() => void purgeCertificate()}
                      disabled={credentialPurging}
                      className="mt-4 rounded-xl border border-red-300 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {credentialPurging
                        ? t('Purging...')
                        : t('Purge Raw Certificate Copy')}
                    </button>
                  )}
              </div>
            </div>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t('Admin Verification Audit Trail')}
              </h4>
              {credentialAudit?.audit_trail?.length ? (
                <ul className="mt-3 space-y-2">
                  {credentialAudit.audit_trail.slice(0, 8).map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#142D4E]">
                        {credentialActionLabel(event.action_type)}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 font-medium text-slate-500">
                        {event.actor_role}
                      </span>
                      <span className="ml-auto text-slate-400">
                        {formatLiveDate(event.timestamp)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-400">
                  {t('No credential audit events yet.')}
                </p>
              )}
            </div>
          </div>
          <HospitalWorkspace />
          <section className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-[#142D4E]">
                My Clinic Branding &amp; Staff
              </h2>
              <p className="text-sm text-slate-500">
                Control the white-label clinic page and receptionist access for your verified
                workspace.
              </p>
            </div>
            {workspace && (
              <Link
                to={`/c/${workspace.slug}`}
                className="rounded-xl border border-[#16A6A1] px-4 py-2 text-sm font-semibold text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10"
              >
                Open Public Clinic Page
              </Link>
            )}
          </div>

          {workspaceNotice && (
            <p
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                workspaceNotice.error
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-700'
              }`}
            >
              {workspaceNotice.text}
            </p>
          )}

          {workspace && (
            <TableQrStandee
              title={workspace.clinic_name}
              kicker={t('Verified Clinic')}
              specialty={workspace.doctor.specialty || t('Specialty')}
              subtitle={workspace.tagline}
              doctorName={workspace.doctor.full_name}
              showVerifiedBadge
              address={[workspace.address, workspace.city].filter(Boolean).join(', ')}
              url={`${window.location.origin}/c/${workspace.slug}`}
              cta={t('Scan to View Specialty, Live OPD Token & Book Appointment')}
              filename={`gravix-clinic-qr-${workspace.slug}.png`}
              printTitle={`${workspace.clinic_name} - Table QR`}
              accentColor={workspace.theme_color}
            />
          )}

          {workspaceDraft ? (
            <div className="grid gap-6 lg:grid-cols-[2fr,1fr]">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#142D4E]">Clinic Profile</h3>
                  <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-xs font-semibold text-[#16A6A1]">
                    /c/{workspace?.slug}
                  </span>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Clinic name
                    <input
                      value={workspaceDraft.clinic_name}
                      onChange={(event) => updateWorkspaceDraft({ clinic_name: event.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Tagline
                    <input
                      value={workspaceDraft.tagline}
                      onChange={(event) => updateWorkspaceDraft({ tagline: event.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:col-span-2">
                    Address
                    <textarea
                      value={workspaceDraft.address}
                      onChange={(event) => updateWorkspaceDraft({ address: event.target.value })}
                      rows={2}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('State')}
                    <input
                      name="state"
                      value={workspaceDraft.state}
                      onChange={(event) => updateWorkspaceDraft({ state: event.target.value })}
                      placeholder="Maharashtra"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('District')}
                    <input
                      name="district"
                      value={workspaceDraft.district}
                      onChange={(event) => updateWorkspaceDraft({ district: event.target.value })}
                      placeholder="Pune"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Taluka')}
                    <input
                      name="taluka"
                      value={workspaceDraft.taluka}
                      onChange={(event) => updateWorkspaceDraft({ taluka: event.target.value })}
                      placeholder="Haveli"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('City / Village')}
                    <input
                      name="city"
                      value={workspaceDraft.city}
                      onChange={(event) => updateWorkspaceDraft({ city: event.target.value })}
                      placeholder="Pune"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    OPD timings
                    <input
                      value={workspaceDraft.opd_timings}
                      onChange={(event) => updateWorkspaceDraft({ opd_timings: event.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Consultation fee (INR)
                    <input
                      type="number"
                      min={0}
                      value={workspaceDraft.consultation_fee}
                      onChange={(event) =>
                        updateWorkspaceDraft({ consultation_fee: event.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Theme colour
                    <input
                      type="color"
                      value={workspaceDraft.theme_color}
                      onChange={(event) => updateWorkspaceDraft({ theme_color: event.target.value })}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-2 py-1"
                    />
                  </label>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:col-span-2">
                    <label htmlFor="clinic-google-maps-link">{t('Google Maps Link')}</label>
                    <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        id="clinic-google-maps-link"
                        name="google_maps_url"
                        type="url"
                        value={workspaceDraft.google_maps_url}
                        onChange={(event) =>
                          updateWorkspaceDraft({ google_maps_url: event.target.value })
                        }
                        placeholder="https://www.google.com/maps/search/?api=1&query=..."
                        className="w-full min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                      />
                      <a
                        href={canPreviewGoogleMaps ? googleMapsPreviewUrl : '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-disabled={!canPreviewGoogleMaps}
                        onClick={(event) => {
                          if (!canPreviewGoogleMaps) event.preventDefault()
                        }}
                        className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#16A6A1] px-3 py-2 text-xs font-semibold normal-case tracking-normal text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10 ${
                          canPreviewGoogleMaps ? '' : 'pointer-events-none opacity-50'
                        }`}
                      >
                        {t('Preview on Google Maps')}
                      </a>
                    </div>
                  </div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:col-span-2">
                    Clinic UPI ID
                    <input
                      value={workspaceDraft.clinic_upi_id}
                      onChange={(event) =>
                        updateWorkspaceDraft({ clinic_upi_id: event.target.value })
                      }
                      placeholder="clinic@okicici"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                    <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-slate-400">
                      Patients pay directly to this UPI ID. GRAVIX charges 0% commission on
                      clinic UPI payments.
                    </span>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Clinic closing time')}
                    <input
                      type="time"
                      value={workspaceDraft.clinic_closing_time}
                      onChange={(event) =>
                        updateWorkspaceDraft({ clinic_closing_time: event.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    />
                    <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-slate-400">
                      {t('Used for the daily closing summary and receptionist handover.')}
                    </span>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Print mode
                    <select
                      value={workspaceDraft.print_mode}
                      onChange={(event) =>
                        updateWorkspaceDraft({
                          print_mode: event.target.value as ClinicDraft['print_mode'],
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                    >
                      <option value="FULL_DIGITAL_LETTERHEAD">
                        Full digital letterhead
                      </option>
                      <option value="PRE_PRINTED_A4_MARGIN">
                        Pre-printed A4 margin
                      </option>
                    </select>
                  </label>
                  <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 p-3">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Doctor signature
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          onChange={(event) => {
                            const file = event.target.files?.[0] ?? null
                            setSignatureUpload(file)
                            if (file) setSignaturePreview(URL.createObjectURL(file))
                          }}
                          className="mt-1 block w-full text-xs font-normal normal-case tracking-normal text-slate-500"
                        />
                      </label>
                      <p className="mt-1 text-[11px] text-slate-400">
                        PNG or JPG, max 2 MB. PDF rejected.
                      </p>
                      {signaturePreview ? (
                        <img
                          src={signaturePreview}
                          alt="Signature preview"
                          className="mt-2 h-14 object-contain"
                        />
                      ) : (
                        <div className="mt-2 flex h-14 items-center justify-center rounded border border-dashed border-slate-300 text-[11px] text-slate-400">
                          No signature uploaded
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-slate-200 p-3">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Clinic stamp
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          onChange={(event) => {
                            const file = event.target.files?.[0] ?? null
                            setStampUpload(file)
                            if (file) setStampPreview(URL.createObjectURL(file))
                          }}
                          className="mt-1 block w-full text-xs font-normal normal-case tracking-normal text-slate-500"
                        />
                      </label>
                      <p className="mt-1 text-[11px] text-slate-400">
                        PNG or JPG, max 2 MB. PDF rejected.
                      </p>
                      {stampPreview ? (
                        <img
                          src={stampPreview}
                          alt="Clinic stamp preview"
                          className="mt-2 h-16 w-16 rounded-full object-contain"
                        />
                      ) : (
                        <div className="mt-2 flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-slate-300 text-center text-[11px] text-slate-400">
                          No stamp
                        </div>
                      )}
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-600 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={workspaceDraft.is_active}
                      onChange={(event) => updateWorkspaceDraft({ is_active: event.target.checked })}
                      className="h-4 w-4 accent-[#16A6A1]"
                    />
                    Publish the public clinic page
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void saveClinicWorkspace()}
                  disabled={workspaceSaving}
                  className="mt-5 rounded-xl bg-[#16A6A1] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128C88] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {workspaceSaving ? 'Saving…' : 'Save Clinic Settings'}
                </button>
              </div>

              <div className="space-y-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                  <h3 className="text-base font-bold text-[#142D4E]">
                    {t('Invite Front Desk Receptionist')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {t("Generate a one-time invite QR and code for your clinic's front desk. The receptionist can manage only this clinic's live queue.")}
                  </p>
                  <div className="mt-4 space-y-3">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t('Receptionist name')}
                      <input
                        type="text"
                        value={staffInviteName}
                        onChange={(event) => setStaffInviteName(event.target.value)}
                        placeholder={t('e.g. Sneha Patil')}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                      />
                    </label>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t('Receptionist mobile number')}
                      <div className="mt-1 flex items-stretch overflow-hidden rounded-xl border border-slate-300 focus-within:border-[#16A6A1]">
                        <span className="flex items-center border-r border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-[#142D4E]">
                          +91
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={staffInvitePhone}
                          onChange={(event) =>
                            setStaffInvitePhone(
                              event.target.value.replace(/\D/g, '').slice(0, 10)
                            )
                          }
                          placeholder={t('10-digit mobile number')}
                          className="w-full min-w-0 px-3 py-2 text-sm font-normal tracking-[0.12em] text-[#142D4E] outline-none"
                        />
                      </div>
                    </label>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t('Clinic closing time')}
                      <input
                        type="time"
                        value={staffInviteClosingTime}
                        onChange={(event) => setStaffInviteClosingTime(event.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void createStaffInvite()}
                      disabled={staffInviteSaving}
                      className="w-full rounded-xl bg-[#16A6A1] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128C88] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {staffInviteSaving
                        ? t('Generating invite…')
                        : t('Generate Invite QR & Code')}
                    </button>
                  </div>

                  {staffInvite && staffInvite.is_active && (
                    <div className="mt-5 rounded-2xl border border-[#16A6A1]/35 bg-[#16A6A1]/5 p-4">
                      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                        <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5">
                          <QRCodeSVG
                            value={staffInvite.join_url}
                            size={112}
                            level="M"
                            marginSize={2}
                          />
                        </div>
                        <div className="min-w-0 flex-1 text-center sm:text-left">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
                            {t('Share this invite')}
                          </p>
                          <p className="mt-1 text-sm font-bold text-[#142D4E]">
                            {staffInvite.staff_name}
                          </p>
                          <p className="text-xs text-slate-500">
                            +91 {staffInvite.staff_phone}
                          </p>
                          <p className="mt-3 font-mono text-2xl font-black tracking-[0.16em] text-[#142D4E]">
                            {staffInvite.invite_code}
                          </p>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                            {t('Receptionist can scan the QR or enter this code and their mobile number at')}{' '}
                            <span className="font-semibold text-[#142D4E]">/login</span>.{' '}
                            {t('Closing time')}: {staffInvite.clinic_closing_time_display}.
                          </p>
                        </div>
                      </div>
                      <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {t('Invite join link')}
                        <input
                          type="text"
                          readOnly
                          value={staffInvite.join_url}
                          onFocus={(event) => event.currentTarget.select()}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] font-normal normal-case tracking-normal text-slate-600 outline-none focus:border-[#16A6A1]"
                        />
                      </label>
                      <p className="mt-2 text-[11px] text-slate-500">
                        {t('The invite code works once. Generate a new one if the receptionist needs to rejoin.')}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-[#142D4E]">
                      {t('Clinic Front Desk Staff')}
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        frontDeskActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {frontDeskActive
                        ? t('Handling live desk')
                        : doctorDeskTakenOver
                          ? t('Doctor took over desk')
                          : t('No active front desk')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {t("Receptionists can manage only this clinic's live queue.")}
                  </p>
                  <ul className="mt-4 space-y-3">
                    {(workspace?.staff ?? []).map((member) => (
                      <li
                        key={member.id}
                        className="rounded-xl border border-slate-200 px-3 py-3 text-sm"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#142D4E]">{member.staff_name}</p>
                            <p className="text-xs text-slate-500">
                              {member.staff_phone ? `+91 ${member.staff_phone}` : member.email}
                            </p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              member.is_active
                                ? member.desk_takeover_by_doctor
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {member.is_active
                              ? member.desk_takeover_by_doctor
                                ? t('Doctor took over')
                                : t('Active')
                              : t('Inactive')}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          {member.invite_code && (
                            <span className="font-mono font-semibold text-[#0F766E]">
                              {member.invite_code}
                            </span>
                          )}
                          {member.clinic_closing_time && (
                            <span>
                              {t('Closing time')}: {formatClinicClock(member.clinic_closing_time)}
                            </span>
                          )}
                        </div>
                        {member.is_active && (
                          <button
                            type="button"
                            onClick={() => void revokeClinicStaff(member)}
                            disabled={revokingStaffId === member.id}
                            className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {revokingStaffId === member.id
                              ? t('Revoking…')
                              : t('Revoke Access')}
                          </button>
                        )}
                      </li>
                    ))}
                    {(workspace?.staff ?? []).length === 0 && (
                      <li className="rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500">
                        {t('No receptionist has been assigned to this clinic yet.')}
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading your clinic workspace...
            </div>
          )}
        </section>
        </>
      )}

      {workspaceTab === 'opd' && (
        <section className="space-y-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-2xl font-bold text-[#142D4E]">{t("Today's Queue")}</h2>
              <button
                type="button"
                onClick={() => setShowCompleted((value) => !value)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#16A6A1]"
              >
                {showCompleted ? 'Hide Completed' : 'Show Completed'}
              </button>
            </div>
            <p className="text-sm text-slate-500">
              
              {t("Patients appear in arrival order. Start a consult or mark the visit completed.")}
            </p>
          </div>

          {activeFrontDeskCount >= 1 && workspace && (
            <div
              className={`rounded-2xl border px-4 py-3 ${
                frontDeskActive
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-[#16A6A1]/35 bg-[#16A6A1]/5 text-[#142D4E]'
              }`}
            >
              {frontDeskActive ? (
                <button
                  type="button"
                  onClick={() => void updateDeskTakeover(true)}
                  disabled={deskTakeoverSaving}
                  className="w-full text-left text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {deskTakeoverSaving
                    ? t('Taking over the front desk…')
                    : t(
                        'Front Desk Handed Over to {name} (Code {code}) • Take Over Desk Temporarily',
                        {
                          name: activeFrontDeskStaff?.staff_name || t('Front Desk'),
                          code: activeFrontDeskStaff?.invite_code || 'GRX-XXXX',
                        }
                      )}
                </button>
              ) : (
                <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold">
                      {t('You have taken over the desk temporarily.')}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {t('Front desk cannot collect payments until you hand it back.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void updateDeskTakeover(false)}
                    disabled={deskTakeoverSaving}
                    className="shrink-0 rounded-lg border border-[#16A6A1] bg-white px-3 py-1.5 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#16A6A1]/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {deskTakeoverSaving ? t('Handing back…') : t('Hand Back to Front Desk')}
                  </button>
                </div>
              )}
            </div>
          )}

          {advisedTests.length > 0 && (
            <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#142D4E]">{t("Advised Lab Tests — Live Sync")}</h3>
                  <p className="text-xs text-slate-500">
                    
                    {t("Reports uploaded by patients are marked COMPLETED automatically.")}
                  </p>
                </div>
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]">
                  {advisedTests.length}  {t("advised")}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {advisedTests.map((test) => (
                  <div
                    key={test.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#142D4E]">{test.testName}</p>
                      <p className="text-xs text-slate-500">
                        
                        {t("Patient:")} {test.patientName}  {t("• Rx")} {test.rxId}  {t("• advised")}{' '}
                        {formatSharedRxDate(test.advisedAt)}
                      </p>
                    </div>
                    <span
                      className={
                        test.status === 'COMPLETED'
                          ? 'rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]'
                          : 'rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700'
                      }
                    >
                      {test.status === 'COMPLETED' ? t("Advised Report Uploaded") : t("Awaiting Patient Upload")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            {queue.length === 0 ? (
              <p className="text-sm text-slate-500">
                
                {t("The queue is empty. New QR walk-ins appear here automatically.")}
              </p>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Token")}</th>
                      <th className="py-2 pr-4">{t("Patient")}</th>
                      <th className="py-2 pr-4">{t("Reason")}</th>
                      <th className="py-2 pr-4">{t("Status")}</th>
                      <th className="py-2 pr-4">{t("Waiting")}</th>
                      <th className="py-2 pr-4">{t("Payment")}</th>
                      <th className="py-2">{t("Action")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.filter((patient) => showCompleted || patient.status !== 'COMPLETED').map((patient) => {
                      const liveSlot = liveSlots.find((item) => item.id === patient.id)
                      const paymentFinal = liveSlot
                        ? ['PAID', 'SETTLED', 'REFUNDED'].includes(liveSlot.payment_status)
                        : true
                      const canConfirmPayment =
                        liveSlot !== undefined &&
                        !paymentFinal &&
                        (liveSlot.payment_mode === 'CASH' || Boolean(liveSlot.utr_number))
                      return (
                      <tr key={patient.id} className="cursor-pointer border-b border-slate-100 transition-colors hover:bg-slate-50/80" onClick={() => { setActivePatient(patient); setTabState('timeline'); setWorkspaceTab('opd'); setClinicalDrawerOpen(true); }}>
                        <td className="py-3 pr-4">
                          {patient.tokenNumber ? (
                            <span className="inline-flex whitespace-nowrap rounded-full bg-[#16A6A1]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#0F766E]">
                              {patient.tokenNumber}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-[#142D4E]">{patient.name}</p>
                          <p className="text-xs text-slate-500">
                            {patient.age > 0
                              ? t('{age} years', { age: patient.age })
                              : t("Live API patient")}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          <p>{t(patient.reason as TranslationKey)}</p>
                          {patient.consultationMode && (
                            <span
                              className={
                                patient.consultationMode === 'TELE_CONSULT'
                                  ? 'mt-1 inline-flex whitespace-nowrap rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700'
                                  : 'mt-1 inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600'
                              }
                            >
                              {patient.consultationMode === 'TELE_CONSULT'
                                ? t('Tele-Consult')
                                : t('In-Clinic Visit')}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${STATUS_META[patient.status].classes}`}
                          >
                            {t(STATUS_META[patient.status].label as TranslationKey)}
                          </span>
                        </td>
                        <td className="py-3 pr-4">{patient.waitMin}  {t("min")}</td>
                        <td className="py-3 pr-4">
                          {liveSlot ? (
                            <div>
                              <p className="text-xs font-semibold text-[#142D4E]">
                                {liveSlot.payment_mode_label || liveSlot.payment_mode} ·{' '}
                                {liveSlot.payment_status_label || liveSlot.payment_status}
                              </p>
                              <p className="text-xs text-slate-500">
                                ₹{liveSlot.fee_amount ?? liveSlot.amount_inr}
                                {liveSlot.utr_number ? ` · UTR ${liveSlot.utr_number}` : ''}
                              </p>
                              {!paymentFinal &&
                                liveSlot.payment_mode === 'UPI' &&
                                !liveSlot.utr_number && (
                                  <p className="mt-1 text-[11px] font-semibold text-amber-700">
                                    {t('Awaiting patient UTR')}
                                  </p>
                                )}
                              {liveSlot && canConfirmPayment && !frontDeskActive && (
                                <button
                                  type="button"
                                  onClick={() => void confirmLivePayment(liveSlot)}
                                  disabled={Boolean(confirmingPaymentId)}
                                  className="mt-2 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                >
                                  {confirmingPaymentId === liveSlot.id
                                    ? t('Confirming…')
                                    : liveSlot.payment_mode === 'UPI'
                                      ? t('Confirm UPI Payment')
                                      : t('Confirm Payment')}
                                </button>
                              )}
                              {liveSlot && canConfirmPayment && frontDeskActive && (
                                <p className="mt-1 text-[11px] font-semibold text-[#0F766E]">
                                  {t('Front desk is handling this payment.')}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3">
                          <div className="flex gap-2">
                            <button
                              onClick={() => startConsult(patient)}
                              className="rounded-lg bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#128A86]"
                            >
                              
                              {t("Start Consult")}
                            </button>
                            <button
                              onClick={() => markCompleted(patient)}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-[#142D4E]"
                            >
                              
                              {t("Mark Completed")}
                            </button>
                          </div>
                        </td>
                      </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      </div>

      {workspaceTab === 'opd' && clinicalDrawerOpen && (
        <div className="fixed inset-0 z-[70]">
          <button type="button" aria-label={t('Close')} className="absolute inset-0 bg-slate-900/40" onClick={() => setClinicalDrawerOpen(false)} />
          <aside className="absolute inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#16A6A1]">{t("Today's OPD")}</p>
                <h3 className="mt-1 text-lg font-bold text-[#142D4E] dark:text-slate-100">{activePatient?.name || livePatientName || t('Patient')}</h3>
              </div>
              <button type="button" onClick={() => setClinicalDrawerOpen(false)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{t('Close')}</button>
            </div>
            <div className="space-y-6 p-5">
              {tab === 'consult-room' && (
                <section className="space-y-6">
                  <div>
                    <h2 className="text-2xl font-bold text-[#142D4E]">{t("Audio Consult Room")}</h2>
                    <p className="text-sm text-slate-500">
                      
                      {t("Low-bandwidth friendly audio room with live timer, chat and async voice notes.")}
                    </p>
                  </div>

                  {!activePatient ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                      <p className="text-sm font-semibold text-[#142D4E]">{t("No active consult")}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        
                        {t("Start a consult from today's queue to open the audio room.")}
                      </p>
                      <button
                        onClick={() => setTab('queue')}
                        className="mt-4 rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                      >
                        
                        {t("Go to Today's Queue")}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-medium text-red-700">
                        Non-Emergency Channel — For medical emergencies call 108. This demo does not
                        connect to emergency services.
                      </div>

                      <div className="grid gap-6 lg:grid-cols-3">
                        <div className="space-y-6 lg:col-span-2">
                          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <p className="font-semibold text-[#142D4E]">{activePatient.name}</p>
                                <p className="text-xs text-slate-500">
                                  {activePatient.age > 0
                                    ? `${activePatient.age} years`
                                    : t("Live API patient")}{' '}
                                  • {activePatient.reason}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="rounded-full bg-[#142D4E]/10 px-3 py-1 text-xs font-bold text-[#142D4E]">
                                  {t(STATUS_META[activePatient.status].label as TranslationKey)}
                                </span>
                                {callLive && (
                                  <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-600">
                                    
                                    {t("LIVE")}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="mt-5 flex items-center justify-center rounded-xl bg-[#F3F6FA] py-6">
                              <p className="font-mono text-4xl font-bold tracking-widest text-[#142D4E]">
                                {formatDuration(seconds)}
                              </p>
                            </div>

                            <div className="mt-4 flex flex-wrap gap-2">
                              {!callLive ? (
                                <button
                                  onClick={startCall}
                                  className="rounded-xl bg-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                                >
                                  
                                  {t("Start Call")}
                                </button>
                              ) : (
                                <button
                                  onClick={endCall}
                                  className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
                                >
                                  
                                  {t("End Call")}
                                </button>
                              )}
                              <button
                                onClick={() => setMuted((value) => !value)}
                                className={
                                  muted
                                    ? 'rounded-xl bg-red-100 px-4 py-2 text-sm font-semibold text-red-700'
                                    : 'rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200'
                                }
                              >
                                {muted ? t("Unmute Mic") : t("Mute Mic")}
                              </button>
                              <button
                                onClick={() => setSpeakerOn((value) => !value)}
                                className={
                                  speakerOn
                                    ? 'rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200'
                                    : 'rounded-xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-700'
                                }
                              >
                                {speakerOn ? t("Speaker On") : t("Speaker Off")}
                              </button>
                              <button
                                onClick={sendAsyncVoiceNote}
                                className="rounded-xl border border-[#16A6A1] px-4 py-2 text-sm font-semibold text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10"
                              >
                                
                                {t("Send Async Voice Note")}
                              </button>
                              {!callLive && (
                                <button
                                  onClick={completeActiveWithoutCall}
                                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#142D4E]"
                                >
                                  
                                  {t("Mark Completed Without Call")}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                              
                              {t("Live Chat")}
                            </h3>
                            <div className="mt-3 h-40 space-y-2 overflow-y-auto rounded-xl bg-[#F3F6FA] p-3 text-sm text-slate-600">
                              {messages.map((message, index) => (
                                <p key={`${message}-${index}`}>
                                  {t(message as TranslationKey)}
                                </p>
                              ))}
                            </div>
                            <div className="mt-3 flex gap-2">
                              <input
                                value={messageDraft}
                                onChange={(event) => setMessageDraft(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') sendMessage()
                                }}
                                placeholder={t("Type a message to the patient")}
                                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                              />
                              <button
                                onClick={sendMessage}
                                className="rounded-xl bg-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                              >
                                
                                {t("Send")}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                          <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                            
                            {t("Consult Snapshot")}
                          </h3>
                          <ul className="mt-4 space-y-3 text-sm text-slate-600">
                            <li>
                              <span className="font-semibold text-[#142D4E]">{t("Status:")}</span>{' '}
                              {t(STATUS_META[activePatient.status].label as TranslationKey)}
                            </li>
                            <li>
                              <span className="font-semibold text-[#142D4E]">{t("Waiting:")}</span>{' '}
                              {activePatient.waitMin}  {t("min in queue")}
                            </li>
                          </ul>
                          <p className="mt-4 rounded-xl bg-[#F3F6FA] p-3 text-xs text-slate-500">
                            Prescriptions issued from this room are locked and QR-verifiable. Chat and
                            voice notes stay inside this synthetic session.
                          </p>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}

              {tab === 'timeline' && (
                <section className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-bold text-[#142D4E]">{t("Patient Timeline & X-Ray Viewer")}</h2>
                      <p className="text-sm text-slate-500">
                        
                        {t("Consent-filtered history for")} {livePatientName || 'Aarav Kulkarni'}. Read-only
                        handover records are clearly attributed.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        
                        {t("Only records with active consent")}
                      </span>
                      <button
                        role="switch"
                        aria-checked={consentOnly}
                        onClick={() => setConsentOnly((value) => !value)}
                        className={
                          consentOnly
                            ? 'relative h-6 w-11 rounded-full bg-[#16A6A1] transition-colors'
                            : 'relative h-6 w-11 rounded-full bg-slate-300 transition-colors'
                        }
                      >
                        <span
                          className={
                            consentOnly
                              ? 'absolute left-5 top-0.5 h-5 w-5 rounded-full bg-white transition-all'
                              : 'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-all'
                          }
                        />
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                      <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                        
                        {t("Consent-Filtered History")}
                      </h3>
                      <ul className="space-y-4">
                        {visibleTimeline.map((entry) => (
                          <li key={entry.id} className="flex gap-3">
                            <span className="mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-[#16A6A1]" />
                            <div>
                              <p className="text-sm font-semibold text-[#142D4E]">
                                {t(entry.title as TranslationKey)}
                              </p>
                              <p className="text-xs text-slate-400">{entry.date}</p>
                              <span
                                className={
                                  entry.attribution.includes('Read-Only')
                                    ? 'mt-1 inline-block rounded-full bg-[#142D4E]/10 px-2.5 py-0.5 text-xs font-semibold text-[#142D4E]'
                                    : 'mt-1 inline-block rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 text-xs font-semibold text-[#16A6A1]'
                                }
                              >
                                {t(entry.attribution as TranslationKey)}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                      {visibleTimeline.length < timelineEntries.length && (
                        <p className="mt-4 text-xs text-slate-400">
                          
                          {t("Hidden by consent filter:")} {timelineEntries.length - visibleTimeline.length}{' '}
                          
                          {t("record(s)")}
                        </p>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                          
                          {t("Smart X-Ray Radiology Viewer")}
                        </h3>
                        <span className="text-xs text-slate-400">{t("Synthetic educational image")}</span>
                      </div>
                      <div className="mt-4 overflow-hidden rounded-xl bg-[#0B1523]">
                        <div className="flex h-[420px] items-center justify-center">
                          <div
                            className="flex items-center justify-center transition-transform duration-200 ease-out"
                            style={{
                              transform: `scale(${xrayZoom / 100})`,
                              filter: `invert(${inverted ? 1 : 0}) brightness(${brightness}%) contrast(${contrast}%)`,
                            }}
                          >
                            <KneeXRay />
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            
                            {t("Zoom")}
                          </span>
                          {[100, 150, 200].map((level) => (
                            <button
                              key={level}
                              onClick={() => setXrayZoom(level)}
                              className={
                                xrayZoom === level
                                  ? 'rounded-lg bg-[#16A6A1] px-3 py-1.5 text-xs font-bold text-white'
                                  : 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#16A6A1]'
                              }
                            >
                              {level}%
                            </button>
                          ))}
                          <button
                            onClick={() => setInverted((value) => !value)}
                            className={
                              inverted
                                ? 'rounded-lg bg-[#142D4E] px-3 py-1.5 text-xs font-bold text-white'
                                : 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#16A6A1]'
                            }
                          >
                            
                            {t("Negative / Invert")}
                          </button>
                          <button
                            onClick={() => {
                              setXrayZoom(100)
                              setBrightness(100)
                              setContrast(100)
                              setInverted(false)
                            }}
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#16A6A1]"
                          >
                            
                            {t("Reset")}
                          </button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                            
                            {t("Brightness")} {brightness}%
                            <input
                              type="range"
                              min={40}
                              max={180}
                              value={brightness}
                              onChange={(event) => setBrightness(Number(event.target.value))}
                              className="mt-1 w-full accent-[#16A6A1]"
                            />
                          </label>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                            
                            {t("Contrast")} {contrast}%
                            <input
                              type="range"
                              min={40}
                              max={180}
                              value={contrast}
                              onChange={(event) => setContrast(Number(event.target.value))}
                              className="mt-1 w-full accent-[#16A6A1]"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                          
                          {t("AI Summary Review & Sign-Off")}
                        </h3>
                        <p className="mt-1 text-sm text-slate-500">
                          
                          {t("Uploaded report:")}{' '}
                          <span className="font-semibold text-[#142D4E]">{aiReview.reportName}</span> •
                          Patient:{' '}
                          <span className="font-semibold text-[#142D4E]">{aiReview.patientName}</span>
                        </p>
                      </div>
                      <span
                        className={
                          aiReview.status === 'APPROVED'
                            ? 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700'
                            : 'rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700'
                        }
                      >
                        {aiReview.status === 'APPROVED'
                          ? t("Doctor-Reviewed & Signed")
                          : t("Pending Doctor Review")}
                      </span>
                    </div>

                    <div className="mt-4 grid gap-4 xl:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                          
                          {t("AI Draft Summary — Editable for Clinical Safety")}
                        </label>
                        <textarea
                          rows={6}
                          value={aiReview.summary}
                          onChange={(event) =>
                            setAiReview({ ...aiReview, summary: event.target.value })
                          }
                          className="w-full rounded-xl border border-slate-200 bg-[#F3F6FA] px-3 py-2 text-sm leading-relaxed focus:border-[#16A6A1] focus:outline-none"
                        />
                        <p className="mt-2 text-xs text-slate-400">
                          Assistive AI draft only. Refine the wording before signing — the patient sees this
                          text with the pending or signed badge.
                        </p>
                      </div>
                      <div className="flex flex-col">
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                          
                          {t("Doctor Verification Note")}
                        </label>
                        <textarea
                          rows={4}
                          value={aiReview.doctorNote}
                          onChange={(event) =>
                            setAiReview({ ...aiReview, doctorNote: event.target.value })
                          }
                          placeholder={t("Add a clinical clarification or safety note for the patient (optional)…")}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm leading-relaxed focus:border-[#16A6A1] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleVerifyReport}
                          disabled={verificationSubmitting}
                          aria-busy={verificationSubmitting}
                          className="mt-3 inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#16A6A1] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          
                          {verificationSubmitting
                            ? t("Verifying…")
                            : t("Verify Report & Add Note")}
                        </button>
                        {aiReview.status === 'APPROVED' && aiReview.approvedAt && (
                          <p className="mt-2 text-xs font-medium text-emerald-700">
                            
                            {t("Signed by")} {aiReview.doctorName} • {formatAiReviewDate(aiReview.approvedAt)}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-slate-400">
                          Signing syncs a live notification to the Patient Portal and replaces the pending
                          badge with the signed review.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {tab === 'rx-builder' && (
                <section className="space-y-6">
                  <div>
                    <h2 className="text-2xl font-bold text-[#142D4E]">{t("Smart Rx Builder — 10-Sec")}</h2>
                    <p className="text-sm text-slate-500">
                      Search the medicine catalog, resolve allergy warnings, add pediatric dosing and
                      issue a signed prescription in seconds.
                    </p>
                  </div>

                  <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                        
                        {t("Patient Name")}
                      </label>
                      <input
                        value={rxPatient}
                        onChange={(event) => setRxPatient(event.target.value)}
                        placeholder={t("e.g., Aisha R.")}
                        className="w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                      />
                    </div>

                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="rounded-xl border border-slate-200 p-4">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          {t('Consultation Mode')}
                        </p>
                        <div className="flex gap-2">
                          {(['IN_CLINIC', 'ONLINE'] as ConsultationMode[]).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setConsultationMode(mode)}
                              className={
                                consultationMode === mode
                                  ? 'rounded-lg bg-[#142D4E] px-3 py-2 text-xs font-bold text-white'
                                  : 'rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600'
                              }
                            >
                              {mode === 'IN_CLINIC' ? t('In-Clinic') : t('Online')}
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-xs text-slate-400">
                          {t('Schedule-X medicines are blocked in Online mode.')}
                        </p>
                      </div>

                      <div
                        className={
                          liveAllergies
                            ? 'rounded-xl border border-red-200 bg-red-50 p-4'
                            : 'rounded-xl border border-emerald-200 bg-emerald-50 p-4'
                        }
                      >
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                          {t('Live Patient Allergy Cross-Check')}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-[#142D4E]">
                          {livePatientName || t('No live patient selected')}
                          {livePatientAge > 0 ? ` · ${livePatientAge} ${t('yrs')}` : ''}
                        </p>
                        <p
                          className={
                            liveAllergies
                              ? 'mt-1 text-sm font-bold text-red-700'
                              : 'mt-1 text-sm text-emerald-700'
                          }
                        >
                          {liveAllergies
                            ? `${t('Allergies on file')}: ${liveAllergies}`
                            : t('No known allergies recorded for this patient.')}
                        </p>
                      </div>
                    </div>

                    {pediatricMode && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <div className="flex flex-wrap items-end gap-3">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                              {t('Pediatric Mode')} · {activePatient?.age ?? livePatientAge} {t('yrs')}
                            </p>
                            <label className="mt-2 block text-xs font-semibold text-amber-900">
                              {t('Patient Weight (kg)')}
                            </label>
                            <input
                              type="number"
                              min="0.5"
                              max="250"
                              step="0.1"
                              value={patientWeightKg}
                              onChange={(event) => setPatientWeightKg(event.target.value)}
                              placeholder="12.5"
                              className="mt-1 w-32 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <p className="mb-1 text-xs font-semibold text-amber-900">
                              {t('Liquid / drop dose')}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {PEDIATRIC_DOSE_OPTIONS.map((dose) => (
                                <button
                                  key={dose}
                                  type="button"
                                  onClick={() => applyPediatricDose(dose)}
                                  className={
                                    pediatricDose === dose
                                      ? 'rounded-full bg-amber-600 px-3 py-2 text-xs font-bold text-white'
                                      : 'rounded-full border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-800'
                                  }
                                >
                                  {dose}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-amber-700">
                          {t('Weight is mandatory before issuing a pediatric prescription.')}
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                        
                        {t("Symptoms / Clinical Notes (at least one symptom or medicine required)")}
                      </label>
                      <input
                        value={symptomsDraft}
                        onChange={(event) => setSymptomsDraft(event.target.value)}
                        placeholder={t("e.g., Knee pain, morning stiffness, no fever")}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                      />
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        
                        {t("Specialty Switcher")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {SPECIALTY_ORDER.map((item) => (
                          <button
                            key={item}
                            onClick={() => switchSpecialty(item)}
                            className={
                              specialty === item
                                ? 'rounded-xl bg-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-white'
                                : 'rounded-xl border border-slate-200 px-4 py-2 min-h-[40px] text-sm font-semibold text-slate-600 hover:border-[#16A6A1]'
                            }
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-slate-400">
                        
                        {t("Dosage chips below update automatically for")} {specialty}.
                      </p>
                    </div>

                    {duplicateSaltWarnings.length > 0 && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                        <p className="font-bold">{t('Duplicate generic salt warning')}</p>
                        <p className="mt-1">
                          {duplicateSaltWarnings
                            .map(([salt, names]) => `${salt}: ${names.join(', ')}`)
                            .join(' · ')}
                        </p>
                        <p className="mt-1 text-xs text-amber-700">
                          {t('Therapeutic duplication detected. Review before issuing.')}
                        </p>
                      </div>
                    )}

                    {pendingAllergy && (
                      <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4">
                        <p className="text-sm font-bold text-red-800">
                          {t('Allergy conflict')}: {pendingAllergy.allergen}
                        </p>
                        <p className="mt-1 text-sm text-red-700">
                          {formatCatalogMedicine(pendingAllergy.medicine)} —{' '}
                          {t('This medicine may cross-react with the documented allergy.')}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={overrideAllergyAndAdd}
                            className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white"
                          >
                            {t('Override & Add')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingAllergy(null)}
                            className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-700"
                          >
                            {t('Cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-4">
                      {rxLines.map((line, index) => (
                        <div key={line.id} className="rounded-xl border border-slate-200 p-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#142D4E]/10 text-xs font-bold text-[#142D4E]">
                              {index + 1}
                            </span>
                            <div className="relative min-w-[240px] flex-1">
                              <input
                                id={index === 0 ? 'smart-rx-medicine-input' : undefined}
                                value={line.medicine}
                                onChange={(event) =>
                                  updateRxMedicineText(line.id, event.target.value)
                                }
                                placeholder={t("Search medicine or type manually (e.g., Dolo 650)")}
                                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                              />
                              {(medicineSuggestions[line.id]?.length ?? 0) > 0 && (
                                <div className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                  {medicineSuggestions[line.id].map((medicine) => {
                                    const authority = (
                                      medicine.regulatory_authority ||
                                      (medicine.medical_system === 'ALLOPATHY'
                                        ? 'CDSCO India'
                                        : 'AYUSH Govt')
                                    ).toLowerCase()
                                    const registryBadge = authority.includes('fda') || authority.includes('rxnorm')
                                      ? t('US FDA Registered')
                                      : authority.includes('ayush')
                                        ? t('AYUSH Registered')
                                        : t('CDSCO Registered')
                                    const strength = medicine.strength || medicine.default_strength
                                    return (
                                      <button
                                        key={medicine.id}
                                        type="button"
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => selectCatalogMedicine(line.id, medicine)}
                                        className="block w-full border-b border-slate-100 px-3 py-2 text-left last:border-b-0 hover:bg-[#16A6A1]/5"
                                      >
                                        <span className="flex flex-wrap items-center gap-2">
                                          <span className="text-sm font-semibold text-[#142D4E]">
                                            {formatCatalogMedicine(medicine)}
                                          </span>
                                          <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                                            {registryBadge}
                                          </span>
                                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                            {medicine.dosage_form_label}
                                          </span>
                                          {strength && (
                                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                              {t('Strength:')} {strength}
                                            </span>
                                          )}
                                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                            {medicine.medical_system_label}
                                          </span>
                                          {medicine.is_schedule_x && (
                                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                              {t('Schedule X')}
                                            </span>
                                          )}
                                          {medicine.is_pediatric_friendly && (
                                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                              {t('Pediatric')}
                                            </span>
                                          )}
                                        </span>
                                        <span className="mt-0.5 block text-xs text-slate-500">
                                          {t('Generic salt:')} {medicine.generic_salt}
                                        </span>
                                        {medicine.warning && (
                                          <span className="mt-0.5 block text-[11px] font-semibold text-red-600">
                                            {medicine.warning}
                                          </span>
                                        )}
                                      </button>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                            <button
                              onClick={() => removeRxLine(line.id)}
                              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 transition-colors hover:border-red-300 hover:text-red-600"
                            >
                              
                              {t("Remove")}
                            </button>
                          </div>
                          {(line.genericSalt || line.isScheduleX || line.isPediatricFriendly) && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {line.genericSalt && (
                                <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">
                                  {line.genericSalt}
                                </span>
                              )}
                              {line.strength && (
                                <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">
                                  {line.strength}
                                </span>
                              )}
                              {line.isScheduleX && (
                                <span className="rounded-full bg-red-100 px-2 py-1 text-[11px] font-bold text-red-700">
                                  {t('Schedule X')}
                                </span>
                              )}
                              {line.isPediatricFriendly && (
                                <span className="rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800">
                                  {t('Pediatric friendly')}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="mt-3 space-y-2">
                            <div>
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Dosage</p>
                              <div className="flex flex-wrap gap-2">
                                {SLOT_OPTIONS.map((slot) => {
                                  const match = /^(\d)-(\d)-(\d)$/.exec(line.instruction.trim())
                                  const count = match ? Number(match[slot.index + 1]) : 0
                                  const active = count > 0
                                  return (
                                    <button
                                      key={slot.label}
                                      type="button"
                                      onClick={() => toggleDosageSlot(line.id, slot.index)}
                                      className={
                                        active
                                          ? 'rounded-full bg-[#16A6A1] px-3 py-2 min-h-[40px] text-xs font-bold text-white'
                                          : 'rounded-full bg-slate-100 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-[#16A6A1]/10'
                                      }
                                    >
                                      {slot.label}
                                    </button>
                                  )
                                })}
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {DOSAGE_PRESETS.map((preset) => {
                                  const presetValue = preset === 'SOS' ? '1-1-1' : preset
                                  const active = line.instruction === presetValue
                                  return (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => updateRxLine(line.id, { instruction: presetValue })}
                                      className={
                                        active
                                          ? 'rounded-full bg-[#16A6A1] px-3 py-2 min-h-[40px] text-xs font-bold text-white'
                                          : 'rounded-full bg-slate-100 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-[#16A6A1]/10'
                                      }
                                    >
                                      {preset}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Meal Timing</p>
                              <div className="flex flex-wrap gap-2">
                                {MEAL_TIMING_OPTIONS.map((option) => {
                                  const active = line.timing === option
                                  return (
                                    <button
                                      key={option}
                                      type="button"
                                      onClick={() => selectMealTiming(line.id, option)}
                                      className={
                                        active
                                          ? 'rounded-full bg-[#16A6A1] px-3 py-2 min-h-[40px] text-xs font-bold text-white'
                                          : 'rounded-full bg-slate-100 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-[#16A6A1]/10'
                                      }
                                    >
                                      {option}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Duration</p>
                              <div className="flex flex-wrap gap-2">
                                {DURATION_OPTIONS.map((option) => {
                                  const days = option.replace(/\D+/g, '')
                                  const active = line.days === days
                                  return (
                                    <button
                                      key={option}
                                      type="button"
                                      onClick={() => selectDuration(line.id, option)}
                                      className={
                                        active
                                          ? 'rounded-full bg-[#16A6A1] px-3 py-2 min-h-[40px] text-xs font-bold text-white'
                                          : 'rounded-full bg-slate-100 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-[#16A6A1]/10'
                                      }
                                    >
                                      {option}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                          <DosageTiming instruction={line.instruction} timing={line.timing} />
                          {line.medicine.trim() && (
                            <p className="mt-2 rounded-lg bg-[#16A6A1]/5 px-3 py-2 text-xs font-medium text-[#0F766E]">
                              {buildPatientInstructions(
                                line.instruction,
                                line.timing,
                                line.days,
                                lang,
                                line.pediatricDose
                              )}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        
                        {t("Advise Lab Test / Scan (Optional)")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {ADVISED_TEST_OPTIONS.map((option) => (
                          <button
                            key={option}
                            onClick={() => setAdvisedTest(option)}
                            className={
                              advisedTest === option
                                ? 'rounded-full bg-[#16A6A1] px-3 py-2 min-h-[40px] text-xs font-bold text-white'
                                : 'rounded-full bg-slate-100 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-[#16A6A1]/10'
                            }
                          >
                            {t(option as TranslationKey)}
                          </button>
                        ))}
                      </div>
                      {advisedTest === 'Custom Test' && (
                        <input
                          value={customTest}
                          onChange={(event) => setCustomTest(event.target.value)}
                          placeholder={t("Enter custom test or scan name")}
                          className="mt-2 w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                        
                        {t("Post-Op / Diet Instructions (Optional)")}
                      </label>
                      <textarea
                        rows={2}
                        value={postOpNotes}
                        onChange={(event) => setPostOpNotes(event.target.value)}
                        placeholder={t("e.g., Suture removal on day 10 • Low-salt diet • Physiotherapy from week 2")}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => void loadFavoriteCombo()}
                        className="rounded-xl border border-[#142D4E] px-4 py-2 min-h-[40px] text-sm font-semibold text-[#142D4E] transition-colors hover:bg-[#142D4E] hover:text-white"
                      >
                        
                        {t("Load Favorite Combo")}
                      </button>
                      <button
                        onClick={addRxLine}
                        className="rounded-xl border border-slate-200 px-4 py-2 min-h-[40px] text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]"
                      >
                        
                        {t("+ Add Medicine")}
                      </button>
                      <button
                        onClick={() => void repeatPreviousPrescription()}
                        disabled={repeatLoading || !livePatientId}
                        className="rounded-xl border border-slate-200 px-4 py-2 min-h-[40px] text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {repeatLoading ? t('Loading…') : t('Repeat Last Rx')}
                      </button>
                      <button
                        onClick={() => void issuePrescription()}
                        className="rounded-xl bg-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                      >
                        
                        {t("Issue Prescription")}
                      </button>
                      <button
                        onClick={printRxLetterhead}
                        className="rounded-xl border border-slate-200 px-4 py-2 min-h-[40px] text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]"
                      >
                        {t('Print Letterhead')}
                      </button>
                    </div>

                    {rxNotice && (
                      <p
                        className={
                          rxNotice.error
                            ? 'text-sm font-medium text-red-600'
                            : 'text-sm font-medium text-[#16A6A1]'
                        }
                      >
                        {t(rxNotice.text as TranslationKey)}
                      </p>
                    )}
                  </div>

                  <div
                    id="rx-letterhead"
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(20,45,78,0.04)]"
                  >
                    <div
                      className="border-b-4 p-6"
                      style={{ borderColor: workspace?.theme_color || '#16A6A1' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="w-full text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                              GRAVIX TECH
                            </p>
                            <h3 className="text-xl font-bold text-[#142D4E]">
                              {workspace?.clinic_name || doctorProfile.clinic}
                            </h3>
                            <CouncilVerifiedBadge />
                          </div>
                          <p className="mt-1 text-sm font-semibold" style={{ color: workspace?.theme_color || '#16A6A1' }}>
                            {workspace?.tagline || t('GRAVIX TECH Smart Rx')}
                          </p>
                          <p className="mt-2 text-xs text-slate-500">
                            {[workspace?.address, workspace?.city].filter(Boolean).join(', ') ||
                              t('Clinic address not configured')}
                          </p>
                          <p className="text-xs text-slate-500">
                            {doctorProfile.name} · {t('Reg. No.')} {doctorProfile.councilNo} ·{' '}
                            {previewSpecialty}
                          </p>
                          {workspace?.print_mode === 'PRE_PRINTED_A4_MARGIN' && (
                            <p className="mt-1 text-[11px] font-semibold text-slate-400">
                              {t('Pre-printed A4 margin mode')}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col items-center">
                          {verifyUrl ? (
                            <QRCodeSVG value={verifyUrl} size={88} level="M" />
                          ) : (
                            <div className="flex h-[88px] w-[88px] items-center justify-center rounded border border-dashed border-slate-300 p-2 text-center text-[10px] font-semibold text-slate-400">
                              {t('QR generated after issue')}
                            </div>
                          )}
                          <p className="mt-1 max-w-[110px] text-center text-[10px] font-semibold text-slate-500">
                            {t('Scan to verify Rx')}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className={workspace?.print_mode === 'PRE_PRINTED_A4_MARGIN' ? 'p-10' : 'p-6'}>
                      <div className="grid gap-2 text-xs sm:grid-cols-4">
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-slate-400">
                            {t('Patient')}
                          </p>
                          <p className="font-bold text-[#142D4E]">{previewPatient || '—'}</p>
                        </div>
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-slate-400">
                            {t('Date')}
                          </p>
                          <p className="font-semibold text-slate-700">
                            {rxPreview?.issuedAt || t('Draft preview')}
                          </p>
                        </div>
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-slate-400">
                            {t('Rx Code')}
                          </p>
                          <p className="font-mono font-bold text-[#142D4E]">
                            {rxPreview?.id || t('Not issued')}
                          </p>
                        </div>
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-slate-400">
                            {t('Weight')}
                          </p>
                          <p className="font-semibold text-slate-700">
                            {previewWeight ? `${previewWeight} kg` : '—'}
                          </p>
                        </div>
                      </div>

                      {previewSymptoms && (
                        <p className="mt-3 text-xs text-slate-600">
                          <span className="font-bold text-[#142D4E]">{t('Symptoms')}:</span>{' '}
                          {previewSymptoms}
                        </p>
                      )}

                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[520px] text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-left uppercase tracking-wider text-slate-400">
                              <th className="py-2 pr-3">{t('Medicine')}</th>
                              <th className="py-2 pr-3">{t('Patient Instructions')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {previewLines.length > 0 ? (
                              previewLines.map((line) => (
                                <tr key={line.id} className="border-b border-slate-100 align-top">
                                  <td className="py-2 pr-3 font-semibold text-[#142D4E]">
                                    {line.medicine}
                                  </td>
                                  <td className="py-2 pr-3 text-slate-600">
                                    {buildPatientInstructions(
                                      line.instruction,
                                      line.timing,
                                      line.days,
                                      lang,
                                      line.pediatricDose
                                    )}
                                  </td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td colSpan={2} className="py-4 text-center text-slate-400">
                                  {t('No medicines added yet.')}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      {(previewTest || previewNotes) && (
                        <div className="mt-3 space-y-1 text-xs text-slate-600">
                          {previewTest && (
                            <p>
                              <span className="font-bold text-[#142D4E]">{t('Advice')}:</span>{' '}
                              {previewTest}
                            </p>
                          )}
                          {previewNotes && (
                            <p>
                              <span className="font-bold text-[#142D4E]">{t('Notes')}:</span>{' '}
                              {previewNotes}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {t('Digital signature')}
                          </p>
                          {signaturePreview ? (
                            <img
                              src={signaturePreview}
                              alt={t('Doctor signature')}
                              className="mt-1 h-14 object-contain"
                            />
                          ) : (
                            <div className="mt-1 flex h-12 w-36 items-center justify-center rounded border border-dashed border-slate-300 text-[10px] text-slate-400">
                              {t('Upload signature in My Clinic')}
                            </div>
                          )}
                          {rxPreview?.hmac && (
                            <p className="mt-1 max-w-[280px] break-all font-mono text-[9px] text-slate-400">
                              HMAC: {rxPreview.hmac.slice(0, 40)}…
                            </p>
                          )}
                        </div>
                        <div className="text-center">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {t('Clinic stamp')}
                          </p>
                          {stampPreview ? (
                            <img
                              src={stampPreview}
                              alt={t('Clinic stamp')}
                              className="mt-1 h-20 w-20 rounded-full object-contain"
                            />
                          ) : (
                            <div className="mt-1 flex h-20 w-20 items-center justify-center rounded-full border border-dashed border-slate-300 p-2 text-center text-[9px] text-slate-400">
                              {t('Upload stamp')}
                            </div>
                          )}
                        </div>
                      </div>

                      <p className="mt-4 border-t border-slate-100 pt-2 text-[9px] text-slate-400">
                        {t('Synthetic demonstration record. Scan the QR or open the public verification link.')}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                    <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                      {t('Issued Today ({count})', { count: issued.length })}
                    </h3>
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-[760px] text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                            <th className="py-2 pr-4">{t("Prescription ID")}</th>
                            <th className="py-2 pr-4">{t("Patient")}</th>
                            <th className="py-2 pr-4">{t("Specialty")}</th>
                            <th className="py-2 pr-4">{t("Issued")}</th>
                            <th className="py-2 pr-4">{t('Status')}</th>
                            <th className="py-2">{t('Actions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {issued.map((rx) => (
                            <tr key={rx.id} className="border-b border-slate-100">
                              <td className="py-3 pr-4 font-mono text-xs font-bold text-[#142D4E]">
                                {rx.id}
                              </td>
                              <td className="py-3 pr-4">{rx.patient}</td>
                              <td className="py-3 pr-4">{rx.specialty}</td>
                              <td className="py-3 pr-4">{rx.issuedAt}</td>
                              <td className="py-3 pr-4">
                                <span
                                  className={
                                    rx.status === 'VOIDED'
                                      ? 'rounded-full bg-red-100 px-2 py-1 text-[11px] font-bold text-red-700'
                                      : 'rounded-full bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-700'
                                  }
                                >
                                  {rx.status === 'VOIDED' ? t('Voided') : t('Signed')}
                                </span>
                              </td>
                              <td className="py-3">
                                <div className="flex flex-wrap gap-2">
                                  <Link
                                    to={`/verify-rx/${encodeURIComponent(rx.id)}`}
                                    className="text-xs font-semibold text-[#16A6A1] hover:underline"
                                  >
                                    {t('Verify')}
                                  </Link>
                                  {rx.serverId && rx.status !== 'VOIDED' && (
                                    <button
                                      type="button"
                                      onClick={() => void voidAndRevisePrescription(rx)}
                                      className="text-xs font-semibold text-red-600 hover:underline"
                                    >
                                      {t('Void & Revise')}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              )}


            </div>
          </aside>
        </div>
      )}

      <div className="hidden md:block">
      {workspaceTab === 'subscription' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">
              {t('Subscription & Plans')}
            </h2>
            <p className="text-sm text-slate-500">
              {t('30-Day Free Trial included on every plan')}
            </p>
          </div>
          <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#142D4E]">
                  {t('Subscription & 30-Day Free Trial')}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {subscription?.subscription_tier === 'TRIAL'
                    ? t('Trial ends in {days} days', {
                        days: subscription.trial_days_remaining,
                      })
                    : subscription?.subscription_expires_at
                      ? t('Active until {date}', {
                          date: formatSubscriptionDate(
                            subscription.subscription_expires_at
                          ),
                        })
                      : t('30-Day Free Trial included on every plan')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {subscription &&
                  subscription.subscription_tier !== 'TRIAL' && (
                    <span className="rounded-full border border-[#0F766E]/30 bg-white px-3 py-1 text-[11px] font-bold text-[#0F766E]">
                      {t('Current Plan')}:{' '}
                      {t(
                        SUBSCRIPTION_PLANS.find(
                          (item) => item.tier === subscription.subscription_tier
                        )?.name ?? 'Clinic Pro'
                      )}
                    </span>
                  )}
                <span className="rounded-full bg-[#0F766E] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
                  {t('30-Day Free Trial')}
                </span>
              </div>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-3">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const active = subscription?.subscription_tier === plan.tier
                const selectedCycle = subscriptionCardCycles[plan.tier]
                const selectedOption = SUBSCRIPTION_CYCLES.find(
                  (option) => option.key === selectedCycle
                )
                return (
                  <article
                    key={plan.tier}
                    className={`flex flex-col rounded-xl border p-4 ${
                      plan.popular
                        ? 'border-[#0F766E] bg-[#0F766E]/5'
                        : 'border-slate-200 bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#142D4E]">{t(plan.name)}</p>
                      <span className="rounded-full bg-[#0F766E]/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#0F766E]">
                        {t('30-Day Free Trial')}
                      </span>
                    </div>
                    {plan.popular && (
                      <span className="mt-2 inline-flex w-fit rounded-full bg-[#0F766E] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
                        {t('Most Popular')}
                      </span>
                    )}
                    {active && (
                      <span className="mt-2 inline-flex w-fit rounded-full border border-[#0F766E]/30 bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#0F766E]">
                        {t('Current Plan')}
                      </span>
                    )}
                    <div
                      className="mt-4 grid gap-2"
                      role="radiogroup"
                      aria-label={t('Billing cycle')}
                    >
                      {SUBSCRIPTION_CYCLES.map((option) => {
                        const selected = selectedCycle === option.key
                        return (
                          <button
                            key={option.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() =>
                              selectSubscriptionCardCycle(plan.tier, option.key)
                            }
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              selected
                                ? 'border-teal-600 bg-teal-50/60 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-teal-600/50'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                  selected
                                    ? 'border-teal-600 bg-teal-600'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {selected && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                                )}
                              </span>
                              <span
                                className={`text-[11px] font-bold uppercase tracking-[0.08em] ${
                                  selected ? 'text-teal-700' : 'text-slate-500'
                                }`}
                              >
                                {t(option.label)}
                              </span>
                            </span>
                            <span className="flex items-center gap-1.5">
                              {selected && (
                                <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-white">
                                  {t('Selected')}
                                </span>
                              )}
                              <span className="whitespace-nowrap text-sm font-bold text-[#142D4E]">
                                ₹{plan.prices[option.key]}
                                {t(option.suffix)}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    <p className="mt-3 text-xs leading-5 text-slate-500">
                      {t(plan.description)}
                    </p>
                    <ul className="mt-3 flex-1 space-y-1.5 text-xs text-slate-600">
                      {plan.features.map((feature) => (
                        <li key={feature}>- {t(feature)}</li>
                      ))}
                    </ul>
                    <div className="mt-4 space-y-2">
                      <button
                        type="button"
                        onClick={() => openSubscriptionModal(plan.tier, selectedCycle)}
                        className={`inline-flex min-h-[42px] w-full items-center justify-center rounded-xl px-4 text-xs font-bold transition-colors ${
                          plan.popular
                            ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                            : 'border border-[#0F172A] bg-white text-[#0F172A] hover:bg-[#0F172A] hover:text-white'
                        }`}
                      >
                        {t('Subscribe — ₹{price} ({duration})', {
                          price: plan.prices[selectedCycle],
                          duration: t(selectedOption?.label ?? 'Monthly'),
                        })}
                      </button>
                      <Link
                        to={`/doctor-signup?trial=1&plan=${plan.tier}`}
                        className="inline-flex min-h-[38px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:border-[#0F172A] hover:bg-slate-50"
                      >
                        {t('Start 30-Day Free Trial')}
                      </Link>
                    </div>
                  </article>
                )
              })}
            </div>
            <p className="mt-4 text-center text-xs text-slate-500">
              {t('No hidden fees. Cancel anytime.')}
            </p>
          </div>
        </section>
      )}

      {workspaceTab === 'accounts' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t('Accounts & Vault')}</h2>
            <p className="text-sm text-slate-500">{t('Direct clinic UPI and cash payments for today.')}</p>
          </div>
          <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#142D4E]">
                  {t('Direct Clinic UPI QR (0% Commission)')}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {t('Patients pay directly to your clinic UPI QR. GRAVIX charges 0% commission on clinic UPI payments.')}
                </p>
              </div>
              <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]">
                0% {t('commission')}
              </span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t('Clinic UPI ID')}
                <input
                  value={workspaceDraft?.clinic_upi_id || ''}
                  onChange={(event) =>
                    updateWorkspaceDraft({ clinic_upi_id: event.target.value })
                  }
                  placeholder="clinic@okicici"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void saveClinicWorkspace()}
                  disabled={workspaceSaving || !workspaceDraft}
                  className="min-h-[40px] w-full rounded-xl bg-[#16A6A1] px-4 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {workspaceSaving ? t('Saving...') : t('Save UPI QR Settings')}
                </button>
              </div>
            </div>
            {workspaceNotice && (
              <p
                role={workspaceNotice.error ? 'alert' : 'status'}
                className={
                  workspaceNotice.error
                    ? 'mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700'
                    : 'mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-700'
                }
              >
                {workspaceNotice.text}
              </p>
            )}
          </div>
          {dailyLedger && (
            <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#142D4E]">
                    {t("Today's Collections")}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {t('Direct clinic UPI and cash payments for today.')}
                  </p>
                </div>
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]">
                  0% {t('commission')}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                {[
                  { label: t('Cash collected'), value: `\u20B9${dailyLedger.cash_collected}` },
                  { label: t('UPI collected'), value: `\u20B9${dailyLedger.upi_collected}` },
                  { label: t('Refunded'), value: `\u20B9${dailyLedger.refunded_amount}` },
                  { label: t('Net collection'), value: `\u20B9${dailyLedger.net_collection}` },
                  { label: t('Pending'), value: `\u20B9${dailyLedger.pending_amount}` },
                  { label: t('UPI pending'), value: String(dailyLedger.upi_pending_count) },
                  { label: t('Appointments'), value: String(dailyLedger.total_appointments) },
                ].map((card) => (
                  <div key={card.label} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {card.label}
                    </p>
                    <p className="mt-1 text-xl font-bold text-[#142D4E]">{card.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {refundSlots.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#142D4E]">
                    {t('Pending Refunds')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {t('Settle within 48 hours or the request is escalated to Super Admin.')}
                  </p>
                </div>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
                  {refundSlots.length} {t('pending')}
                </span>
              </div>
              {refundNotice && (
                <p
                  role={refundNotice.error ? 'alert' : 'status'}
                  className={
                    refundNotice.error
                      ? 'mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700'
                      : 'mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-700'
                  }
                >
                  {refundNotice.text}
                </p>
              )}
              <div className="mt-4 space-y-3">
                {refundSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#142D4E]">
                          {slot.patient_name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {slot.refund_reason || t('No reason provided')}
                        </p>
                        <div className="mt-2 grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
                          <p>
                            <span className="text-slate-400">{t('Original UTR:')}</span>{' '}
                            <span className="font-mono">{slot.utr_number || 'Cash'}</span>
                          </p>
                          <p>
                            <span className="text-slate-400">{t('Refund UPI:')}</span>{' '}
                            <span className="font-mono">{slot.patient_refund_upi}</span>
                          </p>
                          <p>
                            <span className="text-slate-400">{t('Requested:')}</span>{' '}
                            <span className="font-semibold text-amber-700">
                              {t('{hours}h ago', {
                                hours: slot.refund_elapsed_hours ?? 0,
                              })}
                            </span>
                          </p>
                          <p>
                            <span className="text-slate-400">{t('Amount:')}</span>{' '}
                            <span className="font-semibold text-[#142D4E]">
                              {'\u20B9'}{slot.fee_amount}
                            </span>
                          </p>
                        </div>
                        <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-amber-700">
                          {tStatus(slot.refund_status)}
                        </p>
                      </div>
                      <div className="w-full sm:w-64">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          {t('Refund UTR')}
                          <input
                            value={refundUtrDrafts[slot.id] || ''}
                            onChange={(event) =>
                              setRefundUtrDrafts((current) => ({
                                ...current,
                                [slot.id]: event.target.value
                                  .replace(/\D/g, '')
                                  .slice(0, 12),
                              }))
                            }
                            inputMode="numeric"
                            maxLength={12}
                            placeholder="123456789012"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void settleRefund(slot)}
                          disabled={refundSettlingId === slot.id}
                          className="mt-2 w-full rounded-xl bg-[#16A6A1] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          {refundSettlingId === slot.id
                            ? t('Settling...')
                            : t('Mark Refund Paid')}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {workspaceTab === 'clinic' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Consultation Plans")}</h2>
            <p className="text-sm text-slate-500">
              Set slot duration and consultation fee. Changes apply to new bookings in this
              synthetic clinic.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("Slot Duration")}
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {[15, 30, 45, 60].map((slot) => (
                  <button
                    key={slot}
                    onClick={() => selectSlot(slot)}
                    className={
                      selectedSlot === slot
                        ? 'rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white'
                        : 'rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {slot}  {t("mins")}
                  </button>
                ))}
              </div>

              <div className="mt-5">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  
                  {t("Consultation Fee (₹) —")} {selectedSlot}{t("-min slot")}
                </label>
                <input
                  type="number"
                  min={0}
                  value={feeDraft}
                  onChange={(event) => setFeeDraft(event.target.value)}
                  className="w-full max-w-xs rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                />
              </div>

              <button
                onClick={savePlan}
                className="mt-4 rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
              >
                
                {t("Update Fee")}
              </button>

              {planNotice && (
                <p
                  className={
                    planNotice.error
                      ? 'mt-3 text-sm font-medium text-red-600'
                      : 'mt-3 text-sm font-medium text-[#16A6A1]'
                  }
                >
                  {t(planNotice.text as TranslationKey)}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("Current Fee Table")}
              </h3>
              <ul className="mt-3 space-y-2">
                {[15, 30, 45, 60].map((slot) => (
                  <li
                    key={slot}
                    className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm"
                  >
                    <span className="font-medium text-[#142D4E]">{slot}{t("-min consult")}</span>
                    <span className="font-bold text-[#16A6A1]">
                      ₹{fees[slot].toLocaleString('en-IN')}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-slate-400">
                
                {t("Synthetic clinic configuration only — no real payments are collected in this demo.")}
              </p>
            </div>
          </div>
        </section>
      )}

      {workspaceTab === 'clinic' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Audit Logs")}</h2>
            <p className="text-sm text-slate-500">
              
              {t("Searchable doctor activity trail. Metadata only — no clinical content is stored.")}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <input
              value={auditSearch}
              onChange={(event) => setAuditSearch(event.target.value)}
              placeholder={t("Search audit entries (e.g., prescription, call, QR)")}
              className="w-full max-w-md rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
            />
            {filteredLogs.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={t("No audit entries found")}
                  description={
                    auditSearch.trim()
                      ? `No audit entries match "${auditSearch}". Reset the search to view the full doctor activity trail.`
                      : 'Doctor activity events will appear here as prescriptions, calls, and QR actions are recorded.'
                  }
                  onAction={() => setAuditSearch('')}
                />
              </div>
            ) : (
              <div className="mt-4 w-full overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Time")}</th>
                      <th className="py-2">{t("Action")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((log, index) => (
                      <tr key={`${log.time}-${index}`} className="border-b border-slate-100">
                        <td className="whitespace-nowrap py-3 pr-4 text-slate-500">{log.time}</td>
                        <td className="py-3 text-slate-700">
                          {t(log.action as TranslationKey)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {workspaceTab === 'clinic' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Report Patient Issue")}</h2>
            <p className="text-sm text-slate-500">
              Raise a formal, traceable issue against a patient. Every report syncs live to the
              patient portal and the Super Admin grievance desk.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("New Issue Report")}
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Patient")}
                  </label>
                  <select
                    value={issuePatient}
                    onChange={(event) => setIssuePatient(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  >
                    {ISSUE_PATIENTS.map((patient) => (
                      <option key={patient} value={patient}>
                        {patient}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Issue Category")}
                  </label>
                  <select
                    value={issueCategory}
                    onChange={(event) => setIssueCategory(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  >
                    {ISSUE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Exact Problem")}
                  </label>
                  <textarea
                    rows={4}
                    value={issueDescription}
                    onChange={(event) => setIssueDescription(event.target.value)}
                    placeholder={t("Describe exactly what happened — dates, amounts, behaviour, or records involved.")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  />
                </div>
                <button
                  onClick={submitPatientIssue}
                  className="w-full rounded-xl bg-[#16A6A1] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                >
                  
                  {t("Submit Issue Report")}
                </button>
                {issueNotice && (
                  <p
                    className={
                      issueNotice.error
                        ? 'text-xs font-medium text-red-600'
                        : 'text-xs font-medium text-[#16A6A1]'
                    }
                  >
                    {issueNotice.error
                      ? t(issueNotice.text as TranslationKey)
                      : `${t(issueNotice.text as TranslationKey)}`}
                  </p>
                )}
                <p className="text-xs text-slate-400">
                  Ticket IDs follow GRX-DOC-2026-XX. Reports are visible to the patient and Super
                  Admin in real time (synthetic demo data only).
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("My Reported Issues")}
                </h3>
                <span className="rounded-full bg-[#142D4E]/10 px-2.5 py-1 text-xs font-bold text-[#142D4E]">
                  {issues.length}  {t("total")}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {issues.map((issue) => (
                  <div key={issue.ticketId} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-xs font-bold text-[#16A6A1]">{issue.ticketId}</p>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-bold ${GRIEVANCE_STATUS_STYLES[issue.status]}`}
                      >
                        {tStatus(issue.status)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-[#142D4E]">
                      {issue.patientName} • {t(issue.category as TranslationKey)}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">{issue.description}</p>
                    <p className="mt-2 text-xs text-slate-400">
                      {issue.timestamp}  {t("• Raised by")} {issue.doctorName}
                    </p>
                  </div>
                ))}
                {issues.length === 0 && (
                  <p className="text-sm text-slate-500">{t("No patient issues reported yet.")}</p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      </div>

      <div className="space-y-5 pb-4 md:hidden">
        {workspaceTab === 'opd' && (
          <section className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                  {t("Today's OPD")}
                </p>
                <h1 className="mt-1 text-2xl font-black tracking-tight text-[#142D4E]">
                  {t('OPD Queue')}
                </h1>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {mobileQueue.length} {t('Active queue')}
              </span>
            </div>

            {mobileQueue.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
                <p className="text-sm font-bold text-[#142D4E]">
                  {t('The queue is clear')}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {t('New QR walk-ins and bookings will appear here automatically.')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {mobileQueue.map((patient) => {
                  const liveSlot = liveSlots.find((item) => item.id === patient.id)
                  const isTele = patient.consultationMode === 'TELE_CONSULT'
                  const statusMeta = STATUS_META[patient.status]
                  return (
                    <article
                      key={patient.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_4px_16px_rgba(20,45,78,0.05)]"
                    >
                      <div className="flex items-start gap-3">
                        <span className="flex h-11 min-w-[3rem] shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 px-2 font-mono text-[13px] font-black text-[#0F766E]">
                          {patient.tokenNumber || '—'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[15px] font-extrabold text-[#142D4E]">
                                {patient.name}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                {patient.age > 0
                                  ? t('{age} years', { age: patient.age })
                                  : t('Live API patient')}
                                {' · '}
                                {patient.waitMin} {t('min')}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusMeta.classes}`}
                            >
                              {t(statusMeta.label as TranslationKey)}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isTele
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isTele ? t('Tele-Consult') : t('In-Clinic')}
                            </span>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              {liveSlot
                                ? `${liveSlot.payment_mode_label || liveSlot.payment_mode} · ${
                                    liveSlot.payment_status_label || liveSlot.payment_status
                                  }`
                                : `${t('Cash')} · ${t('Paid')}`}
                            </span>
                          </div>
                          <p className="mt-2 truncate text-xs text-slate-600">
                            {t(patient.reason as TranslationKey)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openSmartRxForPatient(patient)}
                        className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#115E59]"
                      >
                        <PenLine size={15} />
                        {t('Write Smart Rx')}
                      </button>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {workspaceTab === 'patients' && (
          <section className="space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Patient Directory')}
              </p>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-[#142D4E]">
                {t('Patients')}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {t('Patients linked by visits, prescriptions, or consent')}
              </p>
            </div>

            <div className="relative">
              <Search
                size={17}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                value={directoryQuery}
                onChange={(event) => {
                  setDirectoryQuery(event.target.value)
                  setMobilePatientExpandedId('')
                }}
                placeholder={t('Search by name or phone...')}
                aria-label={t('Search by name or phone...')}
                className="min-h-[46px] w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-800 shadow-sm outline-none transition focus:border-[#0F766E]"
              />
            </div>

            {directoryError && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {directoryError}
              </p>
            )}

            {directoryLoading && directoryPatients.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400">
                {t('Loading patients...')}
              </div>
            ) : directoryPatients.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-xs text-slate-500">
                {t('No patients found')}
              </div>
            ) : (
              <div className="space-y-3">
                {directoryPatients.map((patient) => {
                  const expanded = mobilePatientExpandedId === patient.id
                  const records =
                    expanded && directoryRecords?.patient.id === patient.id
                      ? directoryRecords
                      : null
                  return (
                    <article
                      key={patient.id}
                      className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                        expanded ? 'border-[#0F766E]/40' : 'border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleMobilePatientToggle(patient.id)}
                        aria-expanded={expanded}
                        className="flex w-full items-start gap-3 p-4 text-left"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0F766E]/10 text-xs font-extrabold text-[#0F766E]">
                          {patientInitials(patient.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="truncate text-sm font-extrabold text-[#142D4E]">
                              {patient.name}
                            </span>
                            <ChevronDown
                              size={17}
                              className={`shrink-0 text-slate-400 transition-transform ${
                                expanded ? 'rotate-180' : ''
                              }`}
                            />
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <Phone size={11} />
                              {patient.phone || '—'}
                            </span>
                            <span>
                              {patient.age
                                ? t('{age} years', { age: patient.age })
                                : patient.gender || '—'}
                              {patient.age && patient.gender ? ` · ${patient.gender}` : ''}
                            </span>
                          </span>
                          <span className="mt-2 flex flex-wrap gap-1.5">
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {patient.total_visits} {t('Visits')}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {t('Last visit')}: {formatDirectoryDate(patient.last_visit)}
                            </span>
                            {patient.allergies ? (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                {t('Allergies')}: {patient.allergies}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      </button>

                      {expanded && (
                        <div className="border-t border-slate-100 bg-slate-50 px-4 pb-4 pt-3">
                          {directoryLoading && !records ? (
                            <p className="py-5 text-center text-xs text-slate-400">
                              {t('Loading patient records...')}
                            </p>
                          ) : !records ? (
                            <p className="py-5 text-center text-xs text-slate-400">
                              {t('Select a patient to view records')}
                            </p>
                          ) : (
                            <div className="space-y-4">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                                    {t('Clinical Records')}
                                  </p>
                                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                    {t('Blood Group')}: {records.patient.blood_group || '—'} ·{' '}
                                    {t('Allergies')}:{' '}
                                    {records.patient.allergies || t('None recorded')}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handlePrescribeNow(records.patient)}
                                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-[11px] font-bold text-white transition-colors hover:bg-[#115E59]"
                                >
                                  <PenLine size={14} />
                                  {t('Prescribe Now')}
                                </button>
                              </div>

                              <div>
                                <div className="flex items-center gap-2">
                                  <ClipboardList size={14} className="text-[#0F766E]" />
                                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                                    {t('Past Prescriptions')} ({records.prescriptions.length})
                                  </h4>
                                </div>
                                {records.prescriptions.length === 0 ? (
                                  <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-[11px] text-slate-400">
                                    {t('No past prescriptions yet.')}
                                  </p>
                                ) : (
                                  <div className="mt-2 space-y-2">
                                    {records.prescriptions.map((prescription) => (
                                      <div
                                        key={prescription.id}
                                        className="rounded-xl border border-slate-200 bg-white p-3"
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                            <p className="truncate font-mono text-[11px] font-bold text-[#142D4E]">
                                              {prescription.rx_code}
                                            </p>
                                            <p className="mt-0.5 text-[10px] text-slate-500">
                                              {formatDirectoryDate(prescription.issued_at)}
                                              {prescription.medical_system
                                                ? ` · ${prescription.medical_system}`
                                                : ''}
                                            </p>
                                          </div>
                                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                            {t('Verified')}
                                          </span>
                                        </div>
                                        {prescription.medicines.length > 0 && (
                                          <div className="mt-2 flex flex-wrap gap-1.5">
                                            {prescription.medicines
                                              .slice(0, 3)
                                              .map((medicine, index) => (
                                                <span
                                                  key={`${prescription.id}-${index}`}
                                                  className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700"
                                                >
                                                  {medicine.medicine}
                                                  {medicine.dosage
                                                    ? ` · ${medicine.dosage}`
                                                    : ''}
                                                </span>
                                              ))}
                                            {prescription.medicines.length > 3 && (
                                              <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500">
                                                +{prescription.medicines.length - 3}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                        {prescription.symptoms.length > 0 && (
                                          <p className="mt-2 text-[11px] text-slate-500">
                                            {t('Symptoms')}: {prescription.symptoms.join(', ')}
                                          </p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div>
                                <div className="flex items-center gap-2">
                                  <FlaskConical size={14} className="text-[#0F766E]" />
                                  <h4 className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                                    {t('Shared Lab Reports + AI Summary')} (
                                    {records.reports.length})
                                  </h4>
                                </div>
                                {records.reports.length === 0 ? (
                                  <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-[11px] text-slate-400">
                                    {t('No shared lab reports yet.')}
                                  </p>
                                ) : (
                                  <div className="mt-2 space-y-2">
                                    {records.reports.map((report) => (
                                      <div
                                        key={report.id}
                                        className="rounded-xl border border-slate-200 bg-white p-3"
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                            <p className="truncate text-xs font-bold text-[#142D4E]">
                                              {report.title}
                                            </p>
                                            <p className="mt-0.5 text-[10px] text-slate-500">
                                              {report.report_type_display || report.report_type}
                                              {' · '}
                                              {formatDirectoryDate(report.uploaded_at)}
                                            </p>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleViewDirectoryReport(report)
                                            }
                                            className="min-h-[36px] shrink-0 rounded-lg border border-[#0F766E]/30 bg-white px-2.5 text-[10px] font-bold text-[#0F766E]"
                                          >
                                            {t('View Report')}
                                          </button>
                                        </div>
                                        {localizedReportSummary(report) && (
                                          <div className="mt-2 rounded-lg bg-[#0F766E]/5 p-2.5">
                                            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                                              <Sparkles size={11} />
                                              {t('Plain-Language AI Summary')}
                                            </p>
                                            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                                              {localizedReportSummary(report)}
                                            </p>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {workspaceTab === 'clinic' && (
          <section className="space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Clinic & Hospital')}
              </p>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-[#142D4E]">
                {t('Clinic QR')}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {t('Printable and shareable QR access for your clinic')}
              </p>
            </div>

            {workspace && workspaceDraft ? (
              <>
                <TableQrStandee
                  title={workspace.clinic_name}
                  kicker={t('Verified Clinic')}
                  specialty={workspace.doctor.specialty || t('Specialty')}
                  subtitle={workspace.tagline}
                  doctorName={workspace.doctor.full_name}
                  showVerifiedBadge
                  address={[workspace.address, workspace.city].filter(Boolean).join(', ')}
                  url={`${window.location.origin}/c/${workspace.slug}`}
                  cta={t('Scan to View Specialty, Live OPD Token & Book Appointment')}
                  filename={`gravix-clinic-qr-${workspace.slug}.png`}
                  printTitle={`${workspace.clinic_name} - Table QR`}
                  accentColor={workspace.theme_color}
                />
                <button
                  type="button"
                  onClick={() =>
                    void shareOrCopy(
                      workspace.clinic_name,
                      t('Scan to View Specialty, Live OPD Token & Book Appointment'),
                      `${window.location.origin}/c/${workspace.slug}`
                    )
                  }
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#0F766E]/30 bg-white px-4 text-xs font-bold text-[#0F766E] shadow-sm transition-colors hover:bg-[#0F766E]/5"
                >
                  <Share2 size={16} />
                  {t('Share Clinic QR Link')}
                </button>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
                      <IndianRupee size={17} />
                    </span>
                    <div>
                      <h2 className="text-sm font-extrabold text-[#142D4E]">
                        {t('Direct Clinic UPI (0% Commission)')}
                      </h2>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        {t(
                          'Patients pay directly to your clinic UPI QR. GRAVIX charges 0% commission on clinic UPI payments.'
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 space-y-3">
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {t('Clinic UPI ID')}
                      </span>
                      <input
                        type="text"
                        value={workspaceDraft.clinic_upi_id}
                        onChange={(event) =>
                          updateWorkspaceDraft({ clinic_upi_id: event.target.value })
                        }
                        placeholder="clinic@upi"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-[#142D4E] outline-none transition focus:border-[#0F766E] focus:bg-white"
                      />
                    </label>
                    <label className="block">
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <Clock3 size={12} />
                        {t('Clinic Closing Time')}
                      </span>
                      <input
                        type="time"
                        value={workspaceDraft.clinic_closing_time || '21:00'}
                        onChange={(event) =>
                          updateWorkspaceDraft({ clinic_closing_time: event.target.value })
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-[#142D4E] outline-none transition focus:border-[#0F766E] focus:bg-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void saveClinicWorkspace()}
                      disabled={workspaceSaving}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {workspaceSaving ? t('Saving...') : t('Save Clinic Settings')}
                    </button>
                    {workspaceNotice && (
                      <p
                        role={workspaceNotice.error ? 'alert' : 'status'}
                        className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                          workspaceNotice.error
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {workspaceNotice.text}
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-extrabold text-[#142D4E]">
                        {t('30-Sec Receptionist Staff Invite')}
                      </h2>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        {t('Receptionists can manage only this clinic\'s live queue.')}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[#0F766E]/10 px-2.5 py-1.5 font-mono text-[11px] font-black tracking-[0.08em] text-[#0F766E]">
                      {mobileStaffCode}
                    </span>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {t('Receptionist name')}
                      </span>
                      <input
                        type="text"
                        value={staffInviteName}
                        onChange={(event) => setStaffInviteName(event.target.value)}
                        placeholder={t('Receptionist name')}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-[#142D4E] outline-none transition focus:border-[#0F766E] focus:bg-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {t('Receptionist mobile number')}
                      </span>
                      <div className="mt-1 flex min-h-[44px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 transition focus-within:border-[#0F766E] focus-within:bg-white">
                        <span className="flex items-center border-r border-slate-200 px-3 text-xs font-bold text-slate-500">
                          +91
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={staffInvitePhone}
                          onChange={(event) =>
                            setStaffInvitePhone(
                              event.target.value.replace(/\D/g, '').slice(0, 10)
                            )
                          }
                          placeholder={t('10-digit mobile number')}
                          className="min-w-0 flex-1 bg-transparent px-3 text-sm tracking-[0.08em] text-[#142D4E] outline-none"
                        />
                      </div>
                    </label>
                    <label className="block">
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <Clock3 size={12} />
                        {t('Clinic Closing Time')}
                      </span>
                      <input
                        type="time"
                        value={staffInviteClosingTime}
                        onChange={(event) => setStaffInviteClosingTime(event.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-[#142D4E] outline-none transition focus:border-[#0F766E] focus:bg-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void createStaffInvite()}
                      disabled={staffInviteSaving}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#142D4E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#0B1F38] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {staffInviteSaving
                        ? t('Generating invite…')
                        : t('Generate Invite QR & Code')}
                    </button>
                  </div>

                  {mobileStaffInvite && (
                    <div className="mt-4 rounded-2xl border border-[#0F766E]/25 bg-[#0F766E]/5 p-3">
                      <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
                        <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2">
                          <QRCodeSVG
                            value={mobileStaffInvite.join_url}
                            size={104}
                            level="M"
                            marginSize={2}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                            {t('Share this invite')}
                          </p>
                          <p className="mt-1 break-words text-sm font-bold text-[#142D4E]">
                            {mobileStaffInvite.staff_name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            +91 {mobileStaffInvite.staff_phone}
                          </p>
                          <p className="mt-2 font-mono text-xl font-black tracking-[0.1em] text-[#142D4E]">
                            {mobileStaffInvite.invite_code}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            {t('Closing time')}:{' '}
                            {mobileStaffInvite.clinic_closing_time_display}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void shareOrCopy(
                            mobileStaffInvite.clinic_name,
                            `${t('Clinic Invite Code')}: ${mobileStaffInvite.invite_code}`,
                            mobileStaffInvite.join_url
                          )
                        }
                        className="mt-3 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#115E59]"
                      >
                        <Share2 size={15} />
                        {t('Share Invite')}
                      </button>
                    </div>
                  )}

                  {activeFrontDeskStaff && !mobileStaffInvite && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#142D4E]">
                          {activeFrontDeskStaff.staff_name}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          +91 {activeFrontDeskStaff.staff_phone} ·{' '}
                          {t('Closing time')}:{' '}
                          {activeFrontDeskStaff.clinic_closing_time_display}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {t('Active')}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-500">
                {t('Loading clinic workspace...')}
              </div>
            )}
          </section>
        )}

        {workspaceTab === 'subscription' && (
          <section className="space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Subscription & Plans')}
              </p>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-[#142D4E]">
                {t('Plans')}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {t('30-Day Free Trial included on every plan')}
              </p>
            </div>

            <div className="rounded-2xl bg-gradient-to-br from-[#0F766E] to-[#115E59] p-4 text-white shadow-lg">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-teal-100">
                    {t('Current Plan')}
                  </p>
                  <p className="mt-1 text-base font-extrabold">
                    {subscription && subscription.subscription_tier !== 'TRIAL'
                      ? t(
                          SUBSCRIPTION_PLANS.find(
                            (item) => item.tier === subscription.subscription_tier
                          )?.name ?? 'Clinic Pro'
                        )
                      : t('30-Day Free Trial')}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-teal-50">
                    {subscription?.subscription_tier === 'TRIAL'
                      ? t('Trial ends in {days} days', {
                          days: subscription.trial_days_remaining,
                        })
                      : subscription?.subscription_expires_at
                        ? t('Active until {date}', {
                            date: formatSubscriptionDate(
                              subscription.subscription_expires_at
                            ),
                          })
                        : t('30-Day Free Trial included on every plan')}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold">
                  {subscription?.subscription_tier === 'TRIAL' || !subscription
                    ? t('30-Day Free Trial')
                    : t('Active')}
                </span>
              </div>
            </div>

            <div
              className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1"
              role="tablist"
              aria-label={t('Billing cycle')}
            >
              {SUBSCRIPTION_CYCLES.map((option) => {
                const selected = mobilePlanCycle === option.key
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setMobilePlanCycle(option.key)}
                    className={`min-h-[40px] rounded-xl px-2 text-[11px] font-bold transition ${
                      selected
                        ? 'bg-white text-[#0F766E] shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {t(option.label)}
                  </button>
                )
              })}
            </div>

            <div className="space-y-3">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const active = subscription?.subscription_tier === plan.tier
                const selectedOption = SUBSCRIPTION_CYCLES.find(
                  (option) => option.key === mobilePlanCycle
                )
                return (
                  <article
                    key={plan.tier}
                    className={`rounded-2xl border p-4 shadow-sm ${
                      plan.popular
                        ? 'border-[#0F766E] bg-[#0F766E]/5'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-extrabold text-[#142D4E]">
                          {t(plan.name)}
                        </h2>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {t(plan.description)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {plan.popular && (
                          <span className="rounded-full bg-[#0F766E] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white">
                            {t('Most Popular')}
                          </span>
                        )}
                        {active && (
                          <span className="rounded-full border border-[#0F766E]/30 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#0F766E]">
                            {t('Current Plan')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex items-end gap-1">
                      <span className="text-3xl font-black tracking-tight text-[#142D4E]">
                        ₹{plan.prices[mobilePlanCycle]}
                      </span>
                      <span className="pb-1 text-[11px] font-semibold text-slate-500">
                        {t(selectedOption?.suffix ?? '/mo')}
                      </span>
                    </div>

                    <ul className="mt-3 space-y-1.5">
                      {plan.features.map((feature) => (
                        <li
                          key={feature}
                          className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-600"
                        >
                          <Check
                            size={13}
                            className="mt-0.5 shrink-0 text-[#0F766E]"
                            strokeWidth={3}
                          />
                          <span>{t(feature)}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openSubscriptionModal(plan.tier, mobilePlanCycle)
                        }
                        className={`inline-flex min-h-[42px] items-center justify-center rounded-xl px-3 text-[11px] font-bold transition-colors ${
                          plan.popular
                            ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                            : 'bg-[#142D4E] text-white hover:bg-[#0B1F38]'
                        }`}
                      >
                        {t('Subscribe — ₹{price} ({duration})', {
                          price: plan.prices[mobilePlanCycle],
                          duration: t(selectedOption?.label ?? 'Monthly'),
                        })}
                      </button>
                      <Link
                        to={`/doctor-signup?trial=1&plan=${plan.tier}`}
                        className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-center text-[11px] font-bold leading-tight text-[#142D4E] transition-colors hover:border-[#142D4E]"
                      >
                        {t('Start 30-Day Free Trial')}
                      </Link>
                    </div>
                  </article>
                )
              })}
            </div>

            <p className="text-center text-[11px] text-slate-500">
              {t('No hidden fees. Cancel anytime.')}
            </p>
          </section>
        )}
      </div>

      <nav
        aria-label={t('Mobile portal tabs')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-end px-2 pb-1.5 pt-1.5">
          <button
            type="button"
            onClick={() => selectWorkspaceTab('opd')}
            aria-current={workspaceTab === 'opd' ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-colors ${
              workspaceTab === 'opd' ? 'bg-[#0F766E]/10 text-[#0F766E]' : 'text-slate-500'
            }`}
          >
            <ClipboardList size={19} aria-hidden="true" />
            <span className="w-full truncate text-center">{t('OPD Queue')}</span>
          </button>
          <button
            type="button"
            onClick={() => selectWorkspaceTab('patients')}
            aria-current={workspaceTab === 'patients' ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-colors ${
              workspaceTab === 'patients' ? 'bg-[#0F766E]/10 text-[#0F766E]' : 'text-slate-500'
            }`}
          >
            <Users size={19} aria-hidden="true" />
            <span className="w-full truncate text-center">{t('Patients')}</span>
          </button>
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={openQuickRx}
              aria-label={t('Quick Rx')}
              className="-mt-5 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#0F766E] text-white shadow-[0_10px_24px_rgba(15,118,110,0.35)] ring-4 ring-white transition-colors hover:bg-[#115E59]"
            >
              <PenLine size={23} aria-hidden="true" />
            </button>
            <span className="mt-0.5 text-[10px] font-bold text-[#0F766E]">{t('Quick Rx')}</span>
          </div>
          <button
            type="button"
            onClick={() => selectWorkspaceTab('clinic')}
            aria-current={workspaceTab === 'clinic' ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-colors ${
              workspaceTab === 'clinic' ? 'bg-[#0F766E]/10 text-[#0F766E]' : 'text-slate-500'
            }`}
          >
            <QrCode size={19} aria-hidden="true" />
            <span className="w-full truncate text-center">{t('Clinic QR')}</span>
          </button>
          <button
            type="button"
            onClick={() => selectWorkspaceTab('subscription')}
            aria-current={workspaceTab === 'subscription' ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-colors ${
              workspaceTab === 'subscription'
                ? 'bg-[#0F766E]/10 text-[#0F766E]'
                : 'text-slate-500'
            }`}
          >
            <IndianRupee size={19} aria-hidden="true" />
            <span className="w-full truncate text-center">{t('Plans')}</span>
          </button>
        </div>
      </nav>

      <DoctorProfileDrawer
        open={profileDrawerOpen}
        onClose={() => setProfileDrawerOpen(false)}
        displayName={workspace?.doctor.full_name || doctorProfile.name}
        email={persona.email}
        clinicName={workspace?.clinic_name || doctorProfile.clinic}
        clinicSlug={workspace?.slug}
        verificationStatus={
          workspace?.doctor.verification_status || doctorProfile.verificationStatus || null
        }
        fallbackProfile={{
          qualification: workspace?.doctor.qualification,
          councilRegNo: workspace?.doctor.council_reg_no,
          specialty: workspace?.doctor.specialty || doctorProfile.specialty,
        }}
        onSignOut={() => void signOutDoctor()}
      />

      {showClinicQr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('Clinic table QR')}
        >
          <div className="mx-3 w-full max-w-lg rounded-2xl bg-white p-4 shadow-xl">
            <div className="max-h-[78vh] overflow-y-auto">
              {workspace ? (
                <TableQrStandee
                  title={workspace.clinic_name}
                  kicker={t('Verified Clinic')}
                  specialty={workspace.doctor.specialty || t('Specialty')}
                  subtitle={workspace.tagline}
                  doctorName={workspace.doctor.full_name}
                  showVerifiedBadge
                  address={[workspace.address, workspace.city].filter(Boolean).join(', ')}
                  url={`${window.location.origin}/c/${workspace.slug}`}
                  cta={t('Scan to View Specialty, Live OPD Token & Book Appointment')}
                  filename={`gravix-clinic-qr-${workspace.slug}.png`}
                  printTitle={`${workspace.clinic_name} - Table QR`}
                  accentColor={workspace.theme_color}
                />
              ) : (
                <p className="p-4 text-sm text-slate-500">{t('Loading.')}</p>
              )}
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setShowClinicQr(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:border-slate-300"
              >
                {t('Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {rxPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t("Issued prescription preview")}
        >
          <div className="w-full max-w-md rounded-2xl bg-white max-h-[90vh] overflow-y-auto mx-3 p-6 shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xl font-bold text-[#142D4E]">{t("Prescription Issued")}</h3>
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-700">
                
                {t("LOCKED")}
              </span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-[#16A6A1]">{rxPreview.id}</p>
            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
              <p>
                <span className="font-semibold text-slate-500">{t("Patient:")}</span>{' '}
                <span className="font-semibold text-[#142D4E]">{rxPreview.patient}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-500">{t("Specialty:")}</span>{' '}
                {rxPreview.specialty}
              </p>
              <div>
                <p className="font-semibold text-slate-500">{t("Medicines:")}</p>
                <ul className="mt-1 space-y-1">
                  {rxPreview.medicines.map((medicine, index) => (
                    <li key={`${medicine}-${index}`} className="text-[#142D4E]">
                      • {medicine}
                      <DosageTiming instruction={medicine} compact />
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-slate-400">
                
                {t("Issued at")} {rxPreview.issuedAt}  {t("• Immutable after issue")}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <QRCodeSVG value={verifyUrl} size={56} level="M" />
                <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-xs font-bold text-[#16A6A1]">
                  
                  {t("QR Verified")}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void downloadRxPdf(rxPreview)}
                  className="rounded-xl border border-[#16A6A1] px-4 py-2 min-h-[40px] text-sm font-semibold text-[#128A86] hover:bg-[#16A6A1]/10"
                >
                  {t("Download PDF")}
                </button>
                <button
                  onClick={() => setRxPreview(null)}
                  className="rounded-xl bg-[#142D4E] px-4 py-2 min-h-[40px] text-sm font-semibold text-white hover:bg-[#0f233d]"
                >
                  
                  {t("Done")}
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              
              {t("Locked prescriptions cannot be edited — corrections create a new linked record.")}
            </p>
          </div>
        </div>
      )}
      {subscriptionModal && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('Upgrade / Activate Plan')}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#142D4E]">
                  {t('Upgrade / Activate Plan')}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {t('30-Day Free Trial included on every plan')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !subscriptionBusy && setSubscriptionModal(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-50"
              >
                ×
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-[#142D4E]">
                  {t(
                    SUBSCRIPTION_PLANS.find(
                      (plan) => plan.tier === subscriptionModal.tier
                    )?.name ?? 'Clinic Pro'
                  )}
                </span>
                <span className="rounded-full bg-[#0F766E]/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#0F766E]">
                  {t(
                    SUBSCRIPTION_CYCLES.find(
                      (option) => option.key === subscriptionModal.cycle
                    )?.label ?? 'Monthly'
                  )}
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t('Amount due')}
                </span>
                <span className="text-2xl font-bold tracking-[-0.04em] text-[#142D4E]">
                  ₹
                  {
                    SUBSCRIPTION_PLANS.find(
                      (plan) => plan.tier === subscriptionModal.tier
                    )?.prices[subscriptionModal.cycle] ?? 299
                  }
                  {t(
                    SUBSCRIPTION_CYCLES.find(
                      (option) => option.key === subscriptionModal.cycle
                    )?.suffix ?? '/mo'
                  )}
                </span>
              </div>
              {razorpayOrder && (
                <p className="mt-2 font-mono text-[11px] text-slate-500">
                  {razorpayOrder.order_id}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={subscriptionBusy}
              onClick={() => void createRazorpayCheckout()}
              className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-5 text-sm font-bold text-white transition-colors hover:bg-[#115E59] disabled:opacity-60"
            >
              {subscriptionBusy && !razorpayOrder
                ? t('Creating order...')
                : t('Pay with Razorpay / UPI')}
            </button>

            <div className="my-5 border-t border-slate-200" />

            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              {t('Activate with UPI Reference')}
            </label>
            <input
              type="text"
              value={paymentRefDraft}
              onChange={(event) => setPaymentRefDraft(event.target.value)}
              placeholder={t('Enter Razorpay / UPI payment reference')}
              className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm text-[#142D4E] outline-none focus:border-[#0F766E]"
            />
            <button
              type="button"
              disabled={subscriptionBusy}
              onClick={() => void activateSubscription()}
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#0F172A] bg-white px-5 text-sm font-bold text-[#0F172A] transition-colors hover:bg-[#0F172A] hover:text-white disabled:opacity-60"
            >
              {subscriptionBusy
                ? t('Activating...')
                : t('Activate with UPI Reference')}
            </button>

            {subscriptionNotice && (
              <p
                role={subscriptionNotice.error ? 'alert' : 'status'}
                className={`mt-3 rounded-xl border p-2.5 text-xs font-semibold ${
                  subscriptionNotice.error
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {subscriptionNotice.text}
              </p>
            )}
          </div>
        </div>
      )}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-4 right-4 z-[60] max-w-[calc(100vw-2rem)] rounded-xl bg-[#142D4E] px-4 py-3 text-sm font-medium text-white shadow-2xl"
        >
          {t(toast as TranslationKey)}
        </div>
      )}
    </PortalLayout>
  )
}

export default DoctorPortal

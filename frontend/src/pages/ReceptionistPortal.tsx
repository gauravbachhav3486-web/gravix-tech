import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  AlertTriangle,
  BadgeCheck,
  Bell,
  Camera,
  CameraOff,
  Check,
  ClipboardList,
  Copy,
  IndianRupee,
  Languages,
  LogOut,
  Mail,
  Phone,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Stethoscope,
  UserPlus,
  X,
} from 'lucide-react'
import CouncilVerifiedBadge from '../components/CouncilVerifiedBadge'
import PortalLayout from '../components/PortalLayout'
import type { PortalTab } from '../components/PortalLayout'
import { useLanguage } from '../i18n/LanguageContext'
import { ApiError, apiRequest, fetchCurrentUser, logoutUser } from '../lib/apiClient'

type ClinicStaff = {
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

type ClinicDoctor = {
  id: string
  full_name: string
  email?: string
  medical_system: string
  medical_system_display: string
  specialty: string
  council_reg_no: string
  verification_status: string
  is_verified?: boolean
  live_opd_status?: string
  live_opd_status_display?: string
}

type ReceptionClinic = {
  clinic_name: string
  slug: string
  tagline: string
  address: string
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
  doctor: ClinicDoctor
  staff: ClinicStaff[]
}

type QueueSlot = {
  id: string
  token_number: string
  patient_name: string
  slot_time: string
  duration_mins: number
  queue_status: string
  queue_status_label: string
  booking_mode: string
  booking_mode_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  utr_number: string | null
  collected_by: string
  paid_at: string | null
  amount_inr: string
  has_uploaded_report: boolean
  refund_status: string
  refund_status_label: string
  refund_reason: string
  patient_refund_upi: string
  refund_utr: string | null
  refund_requested_at: string | null
  refund_elapsed_hours: number | null
  patient_age?: number | null
  patient_phone?: string
  patient_gender?: string
  rx_code?: string
  local?: boolean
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

type ClosingSummary = {
  clinic_name: string
  clinic_slug: string
  doctor_name: string
  doctor_phone: string
  date: string
  total_opd: number
  completed_count: number
  paid_count: number
  online_upi_total: number
  cash_collected_total: number
  grand_total: number
  collected_by_staff_name: string
  clinic_closing_time: string
  clinic_closing_time_display: string
  summary_text: string
  whatsapp_url: string
  sms_url: string
  notification_sent?: boolean
  notification_id?: string
}

const TABS: PortalTab[] = [
  { key: 'queue', label: 'Desk Queue' },
  { key: 'walkin', label: 'Walk-In' },
  { key: 'upi', label: 'UPI Cash' },
  { key: 'doctors', label: 'Doctors' },
]
const RECEPTIONIST_MOBILE_TABS = TABS

const STAFF_LANGUAGE_OPTIONS = [
  { value: 'en', short: 'EN', label: 'English' },
  { value: 'mr', short: 'MR', label: 'मराठी' },
  { value: 'hi', short: 'HI', label: 'हिंदी' },
] as const

type EmergencyReason = 'AMBULANCE_TRAUMA' | 'ER_ADMISSION' | 'UNCONSCIOUS_PATIENT'

type DevicePermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

type PrescriptionVerifyResponse = {
  valid: boolean
  status: string
  rx_code?: string
  doctor_name?: string
  council_reg_no?: string
  clinic_name?: string | null
  issued_at?: string
  void_reason?: string | null
  voided_at?: string | null
}

type EmergencyUnlockResponse = {
  blood_group?: string | null
  critical_allergies?: string | null
  emergency_contact_name?: string | null
  emergency_contact_phone?: string | null
  expires_at?: string
}

type WalkInFormState = {
  patientName: string
  age: string
  phone: string
  gender: string
  paymentMode: 'CASH' | 'UPI'
  utr: string
  rxCode: string
}

const WALK_IN_FORM_DEFAULT: WalkInFormState = {
  patientName: '',
  age: '',
  phone: '',
  gender: '',
  paymentMode: 'CASH',
  utr: '',
  rxCode: '',
}

const MOBILE_QUEUE_FILTERS = ['ALL', 'WAITING', 'IN_CONSULT', 'COMPLETED', 'NO_SHOW'] as const

const EMERGENCY_REASON_OPTIONS: {
  value: EmergencyReason
  labelKey: 'Ambulance / Road Accident' | 'Hospital ER Admission' | 'Unconscious Patient Care'
}[] = [
  { value: 'AMBULANCE_TRAUMA', labelKey: 'Ambulance / Road Accident' },
  { value: 'ER_ADMISSION', labelKey: 'Hospital ER Admission' },
  { value: 'UNCONSCIOUS_PATIENT', labelKey: 'Unconscious Patient Care' },
]

const OPD_STATUS_OPTIONS = [
  { value: 'AVAILABLE', labelKey: 'Available', dotClass: 'bg-emerald-500' },
  { value: 'IN_CONSULT', labelKey: 'In Consultation', dotClass: 'bg-sky-500' },
  { value: 'ON_BREAK', labelKey: 'On Break', dotClass: 'bg-amber-500' },
  { value: 'CLOSED', labelKey: 'Closed', dotClass: 'bg-slate-400' },
] as const

type ReceptionScanResult =
  | {
      kind: 'token'
      token: string
      patientName: string
      statusLabel: string
      slotId: string
      queueStatus: string
      paymentFinal: boolean
      paymentMode: 'CASH' | 'UPI'
      canConfirm: boolean
    }
  | { kind: 'clinic'; clinicName: string }
  | {
      kind: 'prescription'
      rxCode: string
      valid: boolean
      status: string
      doctorName: string
      clinicName: string
      issuedAt: string
      voidReason: string
      patientName?: string
      patientPhone?: string
    }
  | { kind: 'emergencyPrompt'; token: string; patientName?: string }
  | {
      kind: 'emergency'
      token: string
      patientName?: string
      bloodGroup: string
      criticalAllergies: string
      emergencyContactName: string
      emergencyContactPhone: string
      expiresAt: string
    }

const slotFeeValue = (slot: QueueSlot) => Number(slot.fee_amount ?? slot.amount_inr ?? 0)

const sumSlotFees = (rows: QueueSlot[]) =>
  rows.reduce((total, slot) => total + slotFeeValue(slot), 0)

const toDevicePermissionState = (value: string): DevicePermissionState => {
  if (value === 'granted' || value === 'denied') return value
  if (value === 'prompt' || value === 'default') return 'prompt'
  return 'unsupported'
}

const readScannedUrlParam = (rawValue: string, names: string[]): string => {
  try {
    const url = new URL(rawValue, 'http://localhost')
    for (const name of names) {
      const value = url.searchParams.get(name)
      if (value && value.trim()) return value.trim()
    }
  } catch {
    void 0
  }
  return ''
}

const getStaffInitials = (name: string) => {
  const cleaned = name.replace(/^(dr|mr|mrs|ms|prof|smt|shri)\.?\s+/i, '').trim()
  const initials = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase()
  return initials || 'R'
}

const extractClinicSlug = (rawValue: string): string => {
  const value = rawValue.trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      const match = url.pathname.match(/\/c\/([^/?#]+)/i)
      return match ? decodeURIComponent(match[1]) : ''
    } catch {
      return ''
    }
  }
  const pathMatch = value.match(/\/c\/([^/?#]+)/i)
  if (pathMatch) return decodeURIComponent(pathMatch[1])
  if (/^[a-z0-9][a-z0-9-]*$/i.test(value)) return value
  return ''
}

const formatSlotTime = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const formatClinicClock = (value: string) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(value || '')
  if (!match) return value || ''
  const hours = Number(match[1])
  const minutes = match[2]
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const displayHour = hours % 12 || 12
  return `${displayHour}:${minutes} ${suffix}`
}

const parseRows = (payload: unknown): QueueSlot[] => {
  if (Array.isArray(payload)) return payload as QueueSlot[]
  if (
    payload &&
    typeof payload === 'object' &&
    Array.isArray((payload as { results?: unknown }).results)
  ) {
    return (payload as { results: QueueSlot[] }).results
  }
  return []
}

const statusStyles: Record<string, string> = {
  WAITING: 'bg-amber-100 text-amber-800',
  IN_CONSULT: 'bg-sky-100 text-sky-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  NO_SHOW: 'bg-slate-200 text-slate-700',
}

const isPaymentFinal = (status: string) =>
  ['PAID', 'SETTLED', 'REFUNDED'].includes(status)

const ReceptionistPortal = () => {
  const { lang, setLang, t, tStatus } = useLanguage()
  const [tab, setTab] = useState('queue')
  const [workspace, setWorkspace] = useState<ReceptionClinic | null>(null)
  const [slots, setSlots] = useState<QueueSlot[]>([])
  const [loading, setLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [clinicError, setClinicError] = useState('')
  const [accessRevoked, setAccessRevoked] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeTone, setNoticeTone] = useState<'info' | 'error'>('info')
  const [updatingId, setUpdatingId] = useState('')
  const [confirmingId, setConfirmingId] = useState('')
  const [ledger, setLedger] = useState<DailyLedger | null>(null)
  const [refunds, setRefunds] = useState<QueueSlot[]>([])
  const [refundUtrDrafts, setRefundUtrDrafts] = useState<Record<string, string>>({})
  const [refundSettlingId, setRefundSettlingId] = useState('')
  const [closingSummary, setClosingSummary] = useState<ClosingSummary | null>(null)
  const [sendingSummary, setSendingSummary] = useState(false)
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false)
  const [currentUserEmail, setCurrentUserEmail] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scannerManualCode, setScannerManualCode] = useState('')
  const [scannerError, setScannerError] = useState('')
  const [scannerBusy, setScannerBusy] = useState(false)
  const [scannerResult, setScannerResult] = useState<ReceptionScanResult | null>(null)
  const [scannerCameraState, setScannerCameraState] = useState<'starting' | 'live' | 'error'>('starting')
  const [scannerCameraError, setScannerCameraError] = useState('')
  const [queueSearch, setQueueSearch] = useState('')
  const [queueFilter, setQueueFilter] = useState<(typeof MOBILE_QUEUE_FILTERS)[number]>('ALL')
  const [priorityIds, setPriorityIds] = useState<Set<string>>(() => new Set())
  const [checkedInIds, setCheckedInIds] = useState<Set<string>>(() => new Set())
  const [localWalkIns, setLocalWalkIns] = useState<QueueSlot[]>([])
  const [walkInForm, setWalkInForm] = useState<WalkInFormState>(() => ({
    ...WALK_IN_FORM_DEFAULT,
  }))
  const [walkInError, setWalkInError] = useState('')
  const [doctorStatuses, setDoctorStatuses] = useState<Record<string, string>>({})
  const [cameraPermission, setCameraPermission] = useState<DevicePermissionState>('prompt')
  const [notificationPermission, setNotificationPermission] =
    useState<DevicePermissionState>('prompt')
  const [emergencyResponder, setEmergencyResponder] = useState('')
  const [emergencyReason, setEmergencyReason] = useState<EmergencyReason | ''>('')
  const [emergencyError, setEmergencyError] = useState('')
  const [emergencyUnlocking, setEmergencyUnlocking] = useState(false)
  const scannerVideoRef = useRef<HTMLVideoElement | null>(null)
  const scannerHandlingRef = useRef(false)
  const slotsRef = useRef<QueueSlot[]>([])
  const workspaceRef = useRef<ReceptionClinic | null>(null)

  const showNotice = (text: string, tone: 'info' | 'error' = 'info') => {
    setNotice(text)
    setNoticeTone(tone)
  }

  const signOutToLogin = async () => {
    try {
      await logoutUser()
    } catch {
      void 0
    }
    window.location.assign('/login')
  }

  const loadReceptionData = async () => {
    setLoading(true)
    const [clinicResult, queueResult, ledgerResult, refundResult, summaryResult] =
      await Promise.allSettled([
        apiRequest<ReceptionClinic>('/doctors/me/workspace/', { role: 'RECEPTIONIST' }),
        apiRequest<unknown>('/consultations/queue/', { role: 'RECEPTIONIST' }),
        apiRequest<DailyLedger>('/consultations/daily-ledger/', { role: 'RECEPTIONIST' }),
        apiRequest<unknown>('/consultations/refunds/', { role: 'RECEPTIONIST' }),
        apiRequest<ClosingSummary>('/doctors/daily-closing-summary/', {
          role: 'RECEPTIONIST',
        }),
      ])

    const forbidden =
      clinicResult.status === 'rejected' &&
      clinicResult.reason instanceof ApiError &&
      clinicResult.reason.status === 403
    if (forbidden) {
      setWorkspace(null)
      setSlots([])
      setLedger(null)
      setRefunds([])
      setClosingSummary(null)
      setClinicError(
        clinicResult.reason instanceof ApiError
          ? clinicResult.reason.message
          : t('Your front-desk access has been revoked.')
      )
      setQueueError('')
      setAccessRevoked(true)
      setLoading(false)
      return
    }

    if (clinicResult.status === 'fulfilled') {
      setWorkspace(clinicResult.value)
      setClinicError('')
      setAccessRevoked(false)
    } else {
      const reason = clinicResult.reason
      setClinicError(
        reason instanceof ApiError ? reason.message : t('Could not load the assigned clinic.')
      )
    }

    if (queueResult.status === 'fulfilled') {
      setSlots(parseRows(queueResult.value))
      setQueueError('')
    } else {
      const reason = queueResult.reason
      setQueueError(
        reason instanceof ApiError ? reason.message : t('Could not load the clinic queue.')
      )
    }

    if (ledgerResult.status === 'fulfilled') {
      setLedger(ledgerResult.value)
    } else {
      setLedger(null)
    }

    if (refundResult.status === 'fulfilled') {
      setRefunds(parseRows(refundResult.value))
    } else {
      setRefunds([])
    }

    if (summaryResult.status === 'fulfilled') {
      setClosingSummary(summaryResult.value)
    } else {
      setClosingSummary(null)
    }

    setLoading(false)
  }

  useEffect(() => {
    void loadReceptionData()
    void fetchCurrentUser()
      .then((user) => setCurrentUserEmail(user?.email ?? ''))
      .catch(() => setCurrentUserEmail(''))
  }, [])

  const updateSlotStatus = async (slot: QueueSlot, status: string) => {
    if (updatingId) return
    setUpdatingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(`/consultations/${slot.id}/status/`, {
        method: 'PATCH',
        role: 'RECEPTIONIST',
        body: { status },
      })
      setSlots((current) => current.map((row) => (row.id === updated.id ? updated : row)))
      showNotice(
        t('{name} updated to {status}.', {
          name: updated.patient_name,
          status: updated.queue_status_label,
        })
      )
    } catch (error) {
      showNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not update the consultation status.'),
        'error'
      )
    } finally {
      setUpdatingId('')
    }
  }

  const confirmPayment = async (
    slot: QueueSlot,
    options?: { markCheckedIn?: boolean }
  ): Promise<boolean> => {
    if (confirmingId) return false
    if (workspace?.desk_takeover_by_doctor) {
      showNotice(
        t(
          'Doctor has temporarily taken over the desk. Payment collection is paused.'
        ),
        'error'
      )
      return false
    }
    setConfirmingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(
        `/consultations/${slot.id}/confirm-payment/`,
        {
          method: 'POST',
          role: 'RECEPTIONIST',
          body: { payment_mode: slot.payment_mode },
        }
      )
      setSlots((current) =>
        current.map((row) => (row.id === updated.id ? updated : row))
      )
      if (options?.markCheckedIn) {
        setCheckedInIds((current) => new Set(current).add(updated.id))
      }
      showNotice(t('Payment confirmed for {name}.', { name: updated.patient_name }))
      await loadReceptionData()
      return true
    } catch (error) {
      showNotice(
        error instanceof ApiError ? error.message : t('Could not confirm the payment.'),
        'error'
      )
      return false
    } finally {
      setConfirmingId('')
    }
  }

  const settleRefund = async (slot: QueueSlot) => {
    if (refundSettlingId) return
    if (workspace?.desk_takeover_by_doctor) {
      showNotice(
        t('Doctor has temporarily taken over the desk. Refund settlement is paused.'),
        'error'
      )
      return
    }
    const refundUtr = (refundUtrDrafts[slot.id] || '').trim()
    if (!/^\d{12}$/.test(refundUtr)) {
      showNotice(t('Enter the 12-digit refund UTR.'), 'error')
      return
    }
    setRefundSettlingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(
        `/consultations/${slot.id}/settle-refund/`,
        {
          method: 'POST',
          role: 'RECEPTIONIST',
          body: { refund_utr: refundUtr },
        }
      )
      setRefunds((current) => current.filter((row) => row.id !== updated.id))
      setRefundUtrDrafts((current) => {
        const next = { ...current }
        delete next[slot.id]
        return next
      })
      showNotice(t('Refund settled for {name}.', { name: updated.patient_name }))
      await loadReceptionData()
    } catch (error) {
      showNotice(
        error instanceof ApiError ? error.message : t('Could not settle the refund.'),
        'error'
      )
    } finally {
      setRefundSettlingId('')
    }
  }

  const sendClosingSummary = async () => {
    if (sendingSummary) return
    setSendingSummary(true)
    setNotice('')
    try {
      const payload = await apiRequest<ClosingSummary>('/doctors/daily-closing-summary/', {
        method: 'POST',
        role: 'RECEPTIONIST',
        body: {},
      })
      setClosingSummary(payload)
      showNotice(
        t('Closing summary sent to {name}.', { name: payload.doctor_name })
      )
    } catch (error) {
      showNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not send the closing summary.'),
        'error'
      )
    } finally {
      setSendingSummary(false)
    }
  }

  const openScanner = () => {
    scannerHandlingRef.current = false
    setScannerManualCode('')
    setScannerError('')
    setScannerBusy(false)
    setScannerResult(null)
    setScannerCameraState('starting')
    setScannerCameraError('')
    setEmergencyResponder('')
    setEmergencyReason('')
    setEmergencyError('')
    setEmergencyUnlocking(false)
    setScannerOpen(true)
  }

  const closeScanner = () => {
    scannerHandlingRef.current = false
    setScannerOpen(false)
    setScannerManualCode('')
    setScannerError('')
    setScannerBusy(false)
    setScannerResult(null)
    setScannerCameraState('starting')
    setScannerCameraError('')
    setEmergencyResponder('')
    setEmergencyReason('')
    setEmergencyError('')
    setEmergencyUnlocking(false)
  }

  const resetScannerForAnother = () => {
    scannerHandlingRef.current = false
    setScannerManualCode('')
    setScannerError('')
    setScannerBusy(false)
    setScannerResult(null)
    setScannerCameraState('starting')
    setScannerCameraError('')
    setEmergencyResponder('')
    setEmergencyReason('')
    setEmergencyError('')
    setEmergencyUnlocking(false)
  }

  const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  const verifyScannedPrescription = async (
    rxCode: string,
    patientName?: string,
    patientPhone?: string
  ) => {
    setScannerBusy(true)
    setScannerError('')
    setScannerResult(null)
    try {
      const result = await apiRequest<PrescriptionVerifyResponse>(
        `/consultations/verify-rx/${encodeURIComponent(rxCode)}/`,
        { role: 'RECEPTIONIST' }
      )
      setScannerResult({
        kind: 'prescription',
        rxCode: result.rx_code || rxCode,
        valid: Boolean(result.valid),
        status: result.status || '',
        doctorName: result.doctor_name || '',
        clinicName: result.clinic_name || '',
        issuedAt: result.issued_at || '',
        voidReason: result.void_reason || '',
        patientName: patientName || undefined,
        patientPhone: patientPhone || undefined,
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setScannerError('Prescription not found')
      } else {
        setScannerError(
          error instanceof ApiError
            ? error.message
            : t('Could not verify this prescription right now.')
        )
      }
      scannerHandlingRef.current = false
    } finally {
      setScannerBusy(false)
    }
  }

  const handleScannedCode = (rawValue: string) => {
    const raw = rawValue.trim()
    if (!raw) {
      setScannerError(t('Enter a token or clinic code.'))
      return
    }

    const rxMatch = raw.match(/GRX-RX-[A-Z0-9-]+/i)
    if (rxMatch) {
      scannerHandlingRef.current = true
      const rxCode = rxMatch[0].toUpperCase()
      const patientName = readScannedUrlParam(raw, ['patient_name', 'name'])
      const patientPhone = readScannedUrlParam(raw, ['phone', 'mobile'])
      void verifyScannedPrescription(rxCode, patientName, patientPhone)
      return
    }

    const emergencyMatch = raw.match(/GRX-(?:EMG|EMER)-[A-Z0-9-]+/i)
    if (emergencyMatch) {
      scannerHandlingRef.current = true
      const expiresRaw = readScannedUrlParam(raw, ['expires'])
      const expiresAt = Number(expiresRaw)
      if (
        expiresRaw &&
        Number.isFinite(expiresAt) &&
        expiresAt > 0 &&
        expiresAt <= Date.now()
      ) {
        setScannerBusy(false)
        setScannerResult(null)
        setScannerError(
          t('This emergency QR has expired. Ask the patient to renew the 4-hour emergency card.')
        )
        window.setTimeout(() => {
          scannerHandlingRef.current = false
        }, 1500)
        return
      }
      setScannerBusy(false)
      setScannerError('')
      setEmergencyResponder('')
      setEmergencyReason('')
      setEmergencyError('')
      setScannerResult({
        kind: 'emergencyPrompt',
        token: emergencyMatch[0].toUpperCase(),
        patientName: readScannedUrlParam(raw, ['name', 'patient_name']) || undefined,
      })
      return
    }

    const normalized = raw.toUpperCase()
    const activeSlots = slotsRef.current
    const tokenMatch = activeSlots
      .filter((slot) => Boolean((slot.token_number || '').trim()))
      .sort(
        (left, right) =>
          (right.token_number || '').trim().length - (left.token_number || '').trim().length
      )
      .find((slot) => {
        const token = (slot.token_number || '').trim().toUpperCase()
        if (!token) return false
        if (normalized === token) return true
        if (normalized.endsWith(`/${token}`)) return true
        if (normalized.endsWith(`#${token}`)) return true
        if (normalized.endsWith(`?token=${token}`)) return true
        if (normalized.endsWith(`&token=${token}`)) return true
        return new RegExp(
          `(?:^|[^A-Z0-9-])${escapeRegExp(token)}(?:$|[^A-Z0-9-])`,
          'i'
        ).test(normalized)
      })
    if (tokenMatch) {
      scannerHandlingRef.current = true
      setScannerBusy(false)
      setScannerError('')
      const paymentFinal = isPaymentFinal(tokenMatch.payment_status)
      setScannerResult({
        kind: 'token',
        token: tokenMatch.token_number || tokenMatch.id,
        patientName: tokenMatch.patient_name || '-',
        statusLabel:
          tokenMatch.queue_status_label || tokenMatch.queue_status || tokenMatch.payment_status_label || '-',
        slotId: tokenMatch.id,
        queueStatus: tokenMatch.queue_status,
        paymentFinal,
        paymentMode: tokenMatch.payment_mode,
        canConfirm:
          !paymentFinal &&
          (tokenMatch.payment_mode === 'CASH' || Boolean(tokenMatch.utr_number)),
      })
      return
    }

    const currentWorkspace = workspaceRef.current
    const clinicSlug = extractClinicSlug(raw)
    if (
      clinicSlug &&
      currentWorkspace?.slug &&
      clinicSlug.toLowerCase() === currentWorkspace.slug.toLowerCase()
    ) {
      scannerHandlingRef.current = true
      setScannerBusy(false)
      setScannerError('')
      setScannerResult({
        kind: 'clinic',
        clinicName: currentWorkspace.clinic_name || clinicSlug,
      })
      return
    }

    scannerHandlingRef.current = true
    setScannerBusy(false)
    setScannerResult(null)
    setScannerError(t('No matching queue token found for this QR.'))
    window.setTimeout(() => {
      scannerHandlingRef.current = false
    }, 1500)
  }

  const submitScannerManual = () => {
    if (scannerBusy) return
    const value = scannerManualCode.trim()
    if (!value) {
      setScannerError(t('Enter a token or clinic code.'))
      return
    }
    scannerHandlingRef.current = false
    handleScannedCode(value)
  }

  useEffect(() => {
    if (!scannerOpen || scannerResult || scannerBusy) return
    let cancelled = false
    let stream: MediaStream | null = null
    let detectTimer: number | null = null
    setScannerCameraState('starting')
    setScannerCameraError('')

    const stopStream = () => {
      if (detectTimer !== null) {
        window.clearInterval(detectTimer)
        detectTimer = null
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop())
        stream = null
      }
      const video = scannerVideoRef.current
      if (video) {
        video.pause()
        video.srcObject = null
      }
    }

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (cancelled) return
        setScannerCameraState('error')
        setScannerCameraError(t('Camera unavailable. Enter the clinic code manually.'))
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        const video = scannerVideoRef.current
        if (video) {
          video.srcObject = stream
          try {
            await video.play()
          } catch {
            void 0
          }
        }
        if (cancelled) return
        setScannerCameraState('live')
        setCameraPermission('granted')

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (options: { formats: string[] }) => {
              detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>
            }
          }
        ).BarcodeDetector
        if (!BarcodeDetectorCtor) return
        const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] })
        detectTimer = window.setInterval(() => {
          if (cancelled || scannerHandlingRef.current) return
          const activeVideo = scannerVideoRef.current
          if (!activeVideo || activeVideo.readyState < 2) return
          void detector
            .detect(activeVideo)
            .then((codes) => {
              if (cancelled || scannerHandlingRef.current) return
              const raw = codes.find((code) => (code.rawValue ?? '').trim())?.rawValue?.trim()
              if (!raw) return
              scannerHandlingRef.current = true
              handleScannedCode(raw)
            })
            .catch(() => {
              void 0
            })
        }, 450)
      } catch (error) {
        if (cancelled) return
        setScannerCameraState('error')
        const errorName = error instanceof DOMException ? error.name : ''
        if (errorName === 'NotAllowedError' || errorName === 'SecurityError') {
          setCameraPermission('denied')
        }
        setScannerCameraError(
          errorName === 'NotAllowedError' || errorName === 'SecurityError'
            ? t(
                'Camera access is blocked. Allow camera permission or enter the clinic code manually.'
              )
            : t('Camera unavailable. Enter the clinic code manually.')
        )
      }
    }

    void startCamera()
    return () => {
      cancelled = true
      stopStream()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scannerOpen, scannerResult, scannerBusy, t])

  useEffect(() => {
    if (!profileDrawerOpen && !scannerOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (scannerOpen) {
        closeScanner()
        return
      }
      setProfileDrawerOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileDrawerOpen, scannerOpen])

  useEffect(() => {
    if (!profileDrawerOpen) return
    let active = true
    let cameraStatus: PermissionStatus | null = null
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported')
    } else {
      setNotificationPermission(toDevicePermissionState(Notification.permission))
    }
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (!active) return
          cameraStatus = status
          setCameraPermission(toDevicePermissionState(status.state))
          status.onchange = () => {
            if (active) setCameraPermission(toDevicePermissionState(status.state))
          }
        })
        .catch(() => {
          if (active) setCameraPermission('unsupported')
        })
    } else {
      setCameraPermission('unsupported')
    }
    return () => {
      active = false
      if (cameraStatus) cameraStatus.onchange = null
    }
  }, [profileDrawerOpen])

  const currentStaff = useMemo(() => {
    const staff = workspace?.staff ?? []
    const email = currentUserEmail.trim().toLowerCase()
    const activeStaff = staff.filter((member) => member.is_active)
    return (
      (email
        ? activeStaff.find(
            (member) => (member.email || '').trim().toLowerCase() === email
          )
        : null) ||
      activeStaff[0] ||
      staff[0] ||
      null
    )
  }, [workspace, currentUserEmail])

  const activeQueue = useMemo(
    () =>
      slots.filter(
        (slot) => slot.queue_status !== 'COMPLETED' && slot.queue_status !== 'NO_SHOW'
      ),
    [slots]
  )
  const completedCount = slots.filter((slot) => slot.queue_status === 'COMPLETED').length
  const inConsult = slots.filter((slot) => slot.queue_status === 'IN_CONSULT').length
  const walkInSlots = useMemo(
    () =>
      slots.filter(
        (slot) =>
          slot.booking_mode === 'CLINIC_QR_WALKIN' ||
          /walk[\s-]?in/i.test(slot.booking_mode_label || '')
      ),
    [slots]
  )
  const pendingUpiSlots = useMemo(
    () =>
      slots.filter(
        (slot) =>
          slot.payment_mode === 'UPI' &&
          Boolean(slot.utr_number) &&
          !isPaymentFinal(slot.payment_status)
      ),
    [slots]
  )
  const frontDeskTakenOver = Boolean(workspace?.desk_takeover_by_doctor)
  const clinicPublicUrl =
    workspace && typeof window !== 'undefined'
      ? `${window.location.origin}/c/${workspace.slug}`
      : ''
  const brandInitials = (workspace?.clinic_name || 'Clinic')
    .replace(/\bclinic\b/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('') || 'C'
  const currentStaffName =
    (currentStaff?.staff_name || '').trim() || t('Receptionist')
  const currentStaffInviteCode = (currentStaff?.invite_code || '').trim() || 'GRX-XXXX'
  const currentStaffClosingTime =
    workspace?.clinic_closing_time_display ||
    formatClinicClock(
      workspace?.clinic_closing_time || currentStaff?.clinic_closing_time || ''
    )

  const mergedMobileSlots = useMemo(
    () => [...localWalkIns, ...slots],
    [localWalkIns, slots]
  )
  const mobileQueueSlots = useMemo(
    () =>
      [...mergedMobileSlots].sort((left, right) => {
        const priorityDifference =
          Number(priorityIds.has(right.id)) - Number(priorityIds.has(left.id))
        if (priorityDifference !== 0) return priorityDifference
        return new Date(left.slot_time).getTime() - new Date(right.slot_time).getTime()
      }),
    [mergedMobileSlots, priorityIds]
  )
  const mobileWalkInSlots = useMemo(
    () =>
      mergedMobileSlots.filter(
        (slot) =>
          slot.booking_mode === 'CLINIC_QR_WALKIN' ||
          /walk[\s-]?in/i.test(slot.booking_mode_label || '')
      ),
    [mergedMobileSlots]
  )
  const mobilePendingUpiSlots = useMemo(
    () =>
      mergedMobileSlots.filter(
        (slot) =>
          slot.payment_mode === 'UPI' &&
          Boolean(slot.utr_number) &&
          !isPaymentFinal(slot.payment_status)
      ),
    [mergedMobileSlots]
  )
  const mobileNextWaiting =
    mobileQueueSlots.find((slot) => slot.queue_status === 'WAITING') ?? null
  const mobileSearchTerm = queueSearch.trim().toLowerCase()
  const mobileFilteredQueue = mobileQueueSlots.filter((slot) => {
    if (queueFilter !== 'ALL' && slot.queue_status !== queueFilter) return false
    if (!mobileSearchTerm) return true
    return [slot.patient_name, slot.token_number, slot.patient_phone || '']
      .join(' ')
      .toLowerCase()
      .includes(mobileSearchTerm)
  })
  const mobileActiveCount = mergedMobileSlots.filter(
    (slot) => slot.queue_status !== 'COMPLETED' && slot.queue_status !== 'NO_SHOW'
  ).length
  const mobileInConsultCount = mergedMobileSlots.filter(
    (slot) => slot.queue_status === 'IN_CONSULT'
  ).length
  const mobileCompletedCount = mergedMobileSlots.filter(
    (slot) => slot.queue_status === 'COMPLETED'
  ).length
  const localPaidWalkIns = localWalkIns.filter((slot) =>
    isPaymentFinal(slot.payment_status)
  )
  const localCashCollected = sumSlotFees(
    localPaidWalkIns.filter((slot) => slot.payment_mode === 'CASH')
  )
  const localUpiCollected = sumSlotFees(
    localPaidWalkIns.filter((slot) => slot.payment_mode === 'UPI')
  )
  const localPendingWalkIns = localWalkIns.filter(
    (slot) => !isPaymentFinal(slot.payment_status)
  )
  const localPendingUpis = localPendingWalkIns.filter(
    (slot) => slot.payment_mode === 'UPI' && Boolean(slot.utr_number)
  )
  const mobileCashCollected = Number(ledger?.cash_collected ?? 0) + localCashCollected
  const mobileUpiCollected = Number(ledger?.upi_collected ?? 0) + localUpiCollected
  const mobilePendingAmount =
    Number(ledger?.pending_amount ?? 0) + sumSlotFees(localPendingWalkIns)
  const mobileNetCollection =
    Number(ledger?.net_collection ?? 0) + localCashCollected + localUpiCollected
  const mobileUpiPendingCount =
    Number(ledger?.upi_pending_count ?? 0) + localPendingUpis.length
  const mobileAppointmentsCount =
    Number(ledger?.total_appointments ?? 0) + localWalkIns.length
  const accent = workspace?.theme_color || '#0F766E'
  const clinicUpiUri = workspace?.clinic_upi_id
    ? `upi://pay?pa=${encodeURIComponent(workspace.clinic_upi_id)}&pn=${encodeURIComponent(
        workspace.clinic_name || 'Clinic'
      )}&am=${encodeURIComponent(String(workspace.consultation_fee ?? 0))}&cu=INR`
    : ''
  const currentDoctorStatus = workspace
    ? doctorStatuses[workspace.doctor.id] || workspace.doctor.live_opd_status || 'AVAILABLE'
    : 'AVAILABLE'

  useEffect(() => {
    if (scannerResult?.kind !== 'emergencyPrompt') return
    setEmergencyResponder((current) => current || currentStaffName)
  }, [scannerResult, currentStaffName])

  slotsRef.current = mergedMobileSlots
  workspaceRef.current = workspace

  const slotQueueStatusLabel = (slot: QueueSlot) =>
    slot.queue_status_label || tStatus(slot.queue_status) || slot.queue_status || '-'
  const slotPaymentStatusLabel = (slot: QueueSlot) =>
    slot.payment_status_label ||
    tStatus(slot.payment_status) ||
    slot.payment_status ||
    '-'

  const togglePriority = (slotId: string) => {
    setPriorityIds((current) => {
      const next = new Set(current)
      if (next.has(slotId)) next.delete(slotId)
      else next.add(slotId)
      return next
    })
  }

  const markSlotCheckedIn = (slot: QueueSlot) => {
    setCheckedInIds((current) => new Set(current).add(slot.id))
    showNotice(`${slot.patient_name} checked in.`)
  }

  const handleMobileUpdateStatus = async (slot: QueueSlot, status: string) => {
    if (updatingId) return
    if (slot.local) {
      setUpdatingId(slot.id)
      setLocalWalkIns((current) =>
        current.map((row) =>
          row.id === slot.id
            ? {
                ...row,
                queue_status: status,
                queue_status_label: tStatus(status),
              }
            : row
        )
      )
      if (status === 'IN_CONSULT') {
        setCheckedInIds((current) => new Set(current).add(slot.id))
      }
      showNotice(
        t('{name} updated to {status}.', {
          name: slot.patient_name,
          status: tStatus(status),
        })
      )
      setUpdatingId('')
      return
    }
    await updateSlotStatus(slot, status)
  }

  const handleMobileConfirmPayment = async (
    slot: QueueSlot,
    markCheckedIn: boolean
  ) => {
    if (confirmingId) return
    if (slot.local) {
      if (frontDeskTakenOver) {
        showNotice(
          t(
            'Doctor has temporarily taken over the desk. Payment collection is paused.'
          ),
          'error'
        )
        return
      }
      setConfirmingId(slot.id)
      setLocalWalkIns((current) =>
        current.map((row) =>
          row.id === slot.id
            ? {
                ...row,
                payment_status: 'PAID',
                payment_status_label: t('Paid'),
                collected_by: currentStaffName,
                paid_at: new Date().toISOString(),
              }
            : row
        )
      )
      if (markCheckedIn) {
        setCheckedInIds((current) => new Set(current).add(slot.id))
      }
      showNotice(t('Payment confirmed for {name}.', { name: slot.patient_name }))
      setConfirmingId('')
      return
    }
    await confirmPayment(slot, { markCheckedIn })
  }

  const handleScannerCheckIn = async (
    result: Extract<ReceptionScanResult, { kind: 'token' }>
  ) => {
    const slot = mergedMobileSlots.find((row) => row.id === result.slotId)
    closeScanner()
    setTab('queue')
    if (!slot) return
    if (result.paymentFinal) {
      markSlotCheckedIn(slot)
      return
    }
    if (frontDeskTakenOver) {
      showNotice(
        t(
          'Doctor has temporarily taken over the desk. Payment collection is paused.'
        ),
        'error'
      )
      return
    }
    await handleMobileConfirmPayment(slot, true)
  }

  const handleAddWalkIn = () => {
    if (!workspace) return
    const name = walkInForm.patientName.trim()
    if (!name) {
      setWalkInError('Enter the patient name.')
      return
    }
    const ageRaw = walkInForm.age.trim()
    if (ageRaw && (!/^\d{1,3}$/.test(ageRaw) || Number(ageRaw) > 120)) {
      setWalkInError('Enter a valid age between 0 and 120.')
      return
    }
    const phone = walkInForm.phone.replace(/\D/g, '')
    if (phone && !/^\d{10}$/.test(phone)) {
      setWalkInError('Enter a valid 10-digit mobile number.')
      return
    }
    const utr = walkInForm.utr.replace(/\D/g, '')
    if (walkInForm.paymentMode === 'UPI' && !/^\d{12}$/.test(utr)) {
      setWalkInError('Enter the 12-digit UTR.')
      return
    }
    const usedNumbers = mergedMobileSlots
      .map((slot) => /^W-(\d+)$/i.exec((slot.token_number || '').trim())?.[1])
      .filter((value): value is string => Boolean(value))
      .map((value) => Number(value))
    const nextToken = `W-${String(Math.max(0, ...usedNumbers) + 1).padStart(2, '0')}`
    const fee = Number(workspace.consultation_fee ?? 0)
    const newSlot: QueueSlot = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      token_number: nextToken,
      patient_name: name,
      patient_age: ageRaw ? Number(ageRaw) : null,
      patient_phone: phone || undefined,
      patient_gender: walkInForm.gender || undefined,
      rx_code: walkInForm.rxCode || undefined,
      local: true,
      slot_time: new Date().toISOString(),
      duration_mins: 15,
      queue_status: 'WAITING',
      queue_status_label: t('Waiting'),
      booking_mode: 'CLINIC_QR_WALKIN',
      booking_mode_label: t('Walk-In'),
      payment_status: 'PENDING',
      payment_status_label: t('Pending'),
      payment_mode: walkInForm.paymentMode,
      payment_mode_label: walkInForm.paymentMode === 'CASH' ? t('Cash') : t('UPI'),
      fee_amount: fee,
      utr_number: walkInForm.paymentMode === 'UPI' ? utr : null,
      collected_by: '',
      paid_at: null,
      amount_inr: String(fee),
      has_uploaded_report: false,
      refund_status: 'NONE',
      refund_status_label: '',
      refund_reason: '',
      patient_refund_upi: '',
      refund_utr: null,
      refund_requested_at: null,
      refund_elapsed_hours: null,
    }
    setLocalWalkIns((current) => [...current, newSlot])
    setWalkInForm((current) => ({
      ...WALK_IN_FORM_DEFAULT,
      paymentMode: current.paymentMode,
    }))
    setWalkInError('')
    showNotice(
      `Walk-In token ${nextToken} created for ${name}.`
    )
  }

  const copyToClipboard = async (text: string, successMessage: string) => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      showNotice(successMessage)
    } catch {
      showNotice('Could not copy the link.', 'error')
    }
  }

  const shareClinicLink = async () => {
    if (!clinicPublicUrl) return
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: workspace?.clinic_name || 'Clinic',
          text: `${workspace?.clinic_name || 'Clinic'} ${t('Walk-In')}`,
          url: clinicPublicUrl,
        })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    await copyToClipboard(clinicPublicUrl, t('Link copied'))
  }

  const openRxFollowUp = (
    rxCode: string,
    patientName?: string,
    patientPhone?: string
  ) => {
    setWalkInForm((current) => ({
      ...WALK_IN_FORM_DEFAULT,
      paymentMode: current.paymentMode,
      patientName: patientName || '',
      phone: patientPhone || '',
      rxCode,
    }))
    setWalkInError('')
    closeScanner()
    setTab('walkin')
    showNotice(`Follow-Up prescription ${rxCode} attached to the Walk-In form.`)
  }

  const submitEmergencyUnlock = async () => {
    if (scannerResult?.kind !== 'emergencyPrompt' || emergencyUnlocking) return
    const responder = emergencyResponder.trim()
    if (!responder) {
      setEmergencyError(t('Enter your responder name and hospital ID.'))
      return
    }
    if (!emergencyReason) {
      setEmergencyError(t('Select an emergency purpose before unlocking.'))
      return
    }
    setEmergencyUnlocking(true)
    setEmergencyError('')
    try {
      const payload = await apiRequest<EmergencyUnlockResponse>(
        `/consultations/emergency/${encodeURIComponent(scannerResult.token)}/unlock/`,
        {
          method: 'POST',
          role: 'RECEPTIONIST',
          body: {
            responder_name: responder,
            emergency_reason: emergencyReason,
          },
        }
      )
      setScannerResult({
        kind: 'emergency',
        token: scannerResult.token,
        patientName: scannerResult.patientName,
        bloodGroup: payload.blood_group || '',
        criticalAllergies: payload.critical_allergies || '',
        emergencyContactName: payload.emergency_contact_name || '',
        emergencyContactPhone: payload.emergency_contact_phone || '',
        expiresAt: payload.expires_at || '',
      })
    } catch (error) {
      setEmergencyError(
        error instanceof ApiError
          ? error.message
          : t('Could not unlock the emergency profile.')
      )
    } finally {
      setEmergencyUnlocking(false)
    }
  }

  const setLocalDoctorStatus = (status: string, label: string) => {
    if (!workspace) return
    setDoctorStatuses((current) => ({ ...current, [workspace.doctor.id]: status }))
    showNotice(`${workspace.doctor.full_name} marked ${label} on this device.`)
  }

  const requestCameraAccess = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraPermission('unsupported')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      stream.getTracks().forEach((track) => track.stop())
      setCameraPermission('granted')
    } catch (error) {
      const errorName = error instanceof DOMException ? error.name : ''
      setCameraPermission(
        errorName === 'NotAllowedError' || errorName === 'SecurityError'
          ? 'denied'
          : 'prompt'
      )
    }
  }

  const requestNotificationAccess = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported')
      return
    }
    try {
      const result = await Notification.requestPermission()
      setNotificationPermission(toDevicePermissionState(result))
    } catch {
      setNotificationPermission('prompt')
    }
  }

  const permissionLabel = (state: DevicePermissionState) => {
    if (state === 'granted') return 'Allowed'
    if (state === 'denied') return 'Blocked'
    if (state === 'prompt') return 'Ask'
    return 'Not supported'
  }

  const permissionClass = (state: DevicePermissionState) => {
    if (state === 'granted') return 'bg-emerald-50 text-emerald-700'
    if (state === 'denied') return 'bg-red-50 text-red-700'
    if (state === 'prompt') return 'bg-amber-50 text-amber-700'
    return 'bg-slate-100 text-slate-500'
  }

  const rxStatusLabel = (status: string) => {
    if (status === 'VALID') return 'Valid'
    if (status === 'VOIDED') return t('Voided')
    if (status === 'TAMPERED') return 'Tampered'
    return status
  }

  if (accessRevoked) {
    return (
      <PortalLayout
        activeTab="queue"
        setActiveTab={setTab}
        tabs={[]}
        role="Receptionist"
      >
        <section className="mx-auto mt-8 max-w-lg rounded-2xl border border-red-200 bg-white p-7 text-center shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-lg font-black text-red-600">
            !
          </span>
          <h2 className="mt-4 text-xl font-bold text-[#142D4E]">
            {t('Front-desk access revoked')}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {t(
              'Your clinic access has ended. The doctor must send a new invite before this mobile number can rejoin the front desk.'
            )}
          </p>
          {clinicError && (
            <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              {clinicError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void signOutToLogin()}
            className="mt-5 rounded-xl bg-[#142D4E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0f233d]"
          >
            {t('Sign Out')}
          </button>
        </section>
      </PortalLayout>
    )
  }

  return (
    <PortalLayout
      activeTab={tab}
      setActiveTab={setTab}
      tabs={TABS}
      mobileTabs={RECEPTIONIST_MOBILE_TABS}
      role="Receptionist"
      brand={
        workspace
          ? { name: workspace.clinic_name, themeColor: workspace.theme_color }
          : undefined
      }
      onMobileProfileClick={() => setProfileDrawerOpen(true)}
      onMobileScanQr={openScanner}
      headerExtra={
        workspace ? (
          <span
            className="hidden rounded-full px-3 py-1 text-xs font-semibold text-white lg:inline-flex"
            style={{ backgroundColor: workspace.theme_color }}
          >
            {frontDeskTakenOver
              ? t('Doctor has taken over desk')
              : `${t('Closing time')}: ${formatClinicClock(workspace.clinic_closing_time)}`}
          </span>
        ) : null
      }
    >
      {notice && (
        <div
          role="status"
          className={`mb-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            noticeTone === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-[#16A6A1]/40 bg-[#16A6A1]/10 text-[#142D4E]'
          }`}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="shrink-0 text-xs font-bold text-[#16A6A1]"
          >
            {t('Dismiss')}
          </button>
        </div>
      )}

      {clinicError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {clinicError}
        </div>
      )}

      {frontDeskTakenOver && workspace && (
        <div
          role="alert"
          className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900"
        >
          <p className="text-sm font-bold">
            {t('Doctor has temporarily taken over the desk')}
          </p>
          <p className="mt-1 text-xs leading-relaxed">
            {t(
              'Payment collection and refund controls are paused. Queue management remains available until the doctor hands the desk back.'
            )}
          </p>
        </div>
      )}

      {loading && !workspace && !clinicError && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {t('Loading your front desk...')}
        </div>
      )}

      {workspace && (
        <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: workspace.theme_color }} />
          <div className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-black text-white shadow-sm"
                style={{ backgroundColor: workspace.theme_color || '#0F766E' }}
                aria-hidden="true"
              >
                {brandInitials}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#16A6A1]">
                  {t('Front desk workspace')}
                </p>
                <h2 className="mt-1 truncate text-xl font-bold text-[#142D4E]">
                  {workspace.clinic_name}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                  <span>{workspace.doctor.full_name}</span>
                  <CouncilVerifiedBadge
                    verificationStatus={workspace.doctor.verification_status}
                    councilRegNo={workspace.doctor.council_reg_no}
                  />
                  <span>• {workspace.doctor.specialty}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                to={`/c/${workspace.slug}`}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#142D4E] transition-colors hover:border-[#16A6A1]"
              >
                {t('View public clinic page')}
              </Link>
              <button
                type="button"
                onClick={() => void loadReceptionData()}
                disabled={loading}
                className="inline-flex min-h-[40px] items-center rounded-xl bg-[#142D4E] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {loading ? t('Refreshing…') : t('Refresh queue')}
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === 'queue' && workspace && (
        <section className="space-y-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: t('Active queue'), value: activeQueue.length },
              { label: t('In consult'), value: inConsult },
              { label: t('Completed today'), value: completedCount },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-200 bg-white p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {card.label}
                </p>
                <p className="mt-1 text-2xl font-bold text-[#142D4E]">{card.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#142D4E]">
                  {t("Today's clinic queue")}
                </h2>
                <p className="text-xs text-slate-500">
                  {t(
                    'Only appointments assigned to this clinic are shown. Clinical records remain locked.'
                  )}
                </p>
              </div>
              <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800">
                {t('Front desk access: queue status only')}
              </span>
            </div>

            {queueError && (
              <p
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700"
              >
                {queueError}
              </p>
            )}

            {!queueError && slots.length === 0 && !loading && (
              <p className="mt-6 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                {t('No appointments are booked at this clinic today.')}
              </p>
            )}

            <div className="mt-4 space-y-3">
              {slots.map((slot) => {
                const isTerminal =
                  slot.queue_status === 'COMPLETED' || slot.queue_status === 'NO_SHOW'
                const paymentFinal = isPaymentFinal(slot.payment_status)
                const canConfirm =
                  !paymentFinal &&
                  (slot.payment_mode === 'CASH' || Boolean(slot.utr_number))
                const isWalkIn =
                  slot.booking_mode === 'CLINIC_QR_WALKIN' ||
                  /walk[\s-]?in/i.test(slot.booking_mode_label || '')
                return (
                  <article
                    key={slot.id}
                    className="rounded-2xl border border-slate-200 p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {slot.token_number && (
                            <span
                              title={t('Token')}
                              className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]"
                            >
                              {slot.token_number}
                            </span>
                          )}
                          <p className="text-base font-bold text-[#142D4E]">
                            {slot.patient_name}
                          </p>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              statusStyles[slot.queue_status] ??
                              'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {slot.queue_status_label}
                          </span>
                          {isWalkIn && (
                            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                              {t('Walk-In')}
                            </span>
                          )}
                          {slot.has_uploaded_report && (
                            <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#16A6A1]">
                              {t('Report uploaded')}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatSlotTime(slot.slot_time)} • {slot.duration_mins} min •{' '}
                          {slot.booking_mode_label}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {slot.payment_mode_label || slot.payment_mode} •{' '}
                          {slot.payment_status_label || slot.payment_status} • ₹
                          {slot.fee_amount ?? slot.amount_inr}
                          {slot.utr_number ? ` • UTR ${slot.utr_number}` : ''}
                          {slot.collected_by ? ` • ${slot.collected_by}` : ''}
                        </p>
                        {!paymentFinal &&
                          slot.payment_mode === 'UPI' &&
                          !slot.utr_number && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-700">
                              {t('Awaiting patient UTR')}
                            </p>
                          )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canConfirm && (
                          <button
                            type="button"
                            onClick={() => void confirmPayment(slot)}
                            disabled={Boolean(confirmingId) || frontDeskTakenOver}
                            title={
                              frontDeskTakenOver
                                ? t('Doctor has taken over the desk')
                                : undefined
                            }
                            className="min-h-[36px] rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {confirmingId === slot.id
                              ? t('Confirming…')
                              : slot.payment_mode === 'UPI'
                                ? t('Confirm UPI Payment')
                                : t('Confirm Payment')}
                          </button>
                        )}
                        {slot.queue_status === 'WAITING' && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'IN_CONSULT')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg bg-[#16A6A1] px-3 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {t('Start consult')}
                          </button>
                        )}
                        {slot.queue_status === 'IN_CONSULT' && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'COMPLETED')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg bg-[#142D4E] px-3 text-xs font-bold text-white transition-colors hover:bg-[#0f233d] disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {t('Complete')}
                          </button>
                        )}
                        {!isTerminal && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'NO_SHOW')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 transition-colors hover:border-red-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {t('No show')}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium leading-relaxed text-amber-900">
            {t(
              'Receptionist access is restricted to the assigned clinic queue. Clinical reports, AI summaries, and prescriptions return 403 Forbidden.'
            )}
          </div>
        </section>
      )}

      {tab === 'walkin' && workspace && (
        <section className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="h-1.5 w-full" style={{ backgroundColor: workspace.theme_color }} />
            <div className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t('Walk-In Check-In')}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-slate-500">
                    {t(
                      'Patients scan this clinic QR to join today’s walk-in queue from their phone. Their token appears here in the desk queue automatically.'
                    )}
                  </p>
                </div>
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-[11px] font-bold text-[#0F766E]">
                  {t('Clinic QR')}
                </span>
              </div>

              <div className="mt-5 grid items-start gap-6 md:grid-cols-[220px,1fr]">
                <div className="mx-auto w-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-sm md:mx-0">
                  {clinicPublicUrl ? (
                    <QRCodeSVG
                      value={clinicPublicUrl}
                      size={188}
                      level="M"
                      marginSize={2}
                      fgColor="#142D4E"
                    />
                  ) : (
                    <div className="flex h-[188px] w-[188px] items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">
                      {t('Clinic QR unavailable')}
                    </div>
                  )}
                  <p className="mt-2 text-center text-[11px] font-semibold text-slate-500">
                    {workspace.clinic_name}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {[
                      {
                        step: '1',
                        text: t('Patient scans the clinic QR or opens the public clinic page.'),
                      },
                      {
                        step: '2',
                        text: t('Patient chooses Walk-In and confirms their visit.'),
                      },
                      {
                        step: '3',
                        text: t('Token appears in Desk Queue for payment and queue status.'),
                      },
                    ].map((item) => (
                      <div
                        key={item.step}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                      >
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#142D4E] text-[11px] font-bold text-white">
                          {item.step}
                        </span>
                        <p className="mt-2 text-xs leading-relaxed text-slate-600">
                          {item.text}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/c/${workspace.slug}`}
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-[#16A6A1] px-4 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#16A6A1]/10"
                    >
                      {t('Open Walk-In Page')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => void loadReceptionData()}
                      disabled={loading}
                      className="inline-flex min-h-[40px] items-center rounded-xl bg-[#142D4E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#0f233d] disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {loading ? t('Refreshing…') : t('Refresh queue')}
                    </button>
                  </div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {t('Walk-in link')}
                    <input
                      type="text"
                      readOnly
                      value={clinicPublicUrl}
                      onFocus={(event) => event.currentTarget.select()}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] font-normal normal-case tracking-normal text-slate-600 outline-none focus:border-[#16A6A1]"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#142D4E]">
                  {t("Today’s Walk-Ins")}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('Patients who joined today’s queue from the clinic QR.')}
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700">
                {walkInSlots.length} {t('walk-ins')}
              </span>
            </div>

            {walkInSlots.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
                {t('No walk-in patients have joined today yet.')}
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {walkInSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {slot.token_number && (
                        <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]">
                          {slot.token_number}
                        </span>
                      )}
                      <p className="text-sm font-semibold text-[#142D4E]">
                        {slot.patient_name}
                      </p>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          statusStyles[slot.queue_status] ?? 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {slot.queue_status_label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {slot.payment_mode_label || slot.payment_mode} •{' '}
                      {slot.payment_status_label || slot.payment_status} • ₹
                      {slot.fee_amount ?? slot.amount_inr}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'upi' && workspace && (
        <section className="space-y-4">
          {ledger && (
            <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t("Today's Collections")}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t('Direct clinic UPI and cash payments for today.')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-[11px] font-bold text-[#16A6A1]">
                    0% {t('commission')}
                  </span>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                    {workspace.clinic_upi_id || t('Clinic UPI not set')}
                  </span>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-7">
                {[
                  { label: t('Cash collected'), value: `₹${ledger.cash_collected}` },
                  { label: t('UPI collected'), value: `₹${ledger.upi_collected}` },
                  { label: t('Refunded'), value: `₹${ledger.refunded_amount}` },
                  { label: t('Net collection'), value: `₹${ledger.net_collection}` },
                  { label: t('Pending'), value: `₹${ledger.pending_amount}` },
                  { label: t('UPI pending'), value: String(ledger.upi_pending_count) },
                  { label: t('Appointments'), value: String(ledger.total_appointments) },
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

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)] sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t('Daily Closing Summary')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t('One-click summary for the doctor with today’s collections.')}
                  </p>
                </div>
                {closingSummary && (
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                    {closingSummary.date}
                  </span>
                )}
              </div>

              {closingSummary ? (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: t('Total OPD'), value: closingSummary.total_opd },
                      { label: t('Completed'), value: closingSummary.completed_count },
                      { label: t('Paid'), value: closingSummary.paid_count },
                      {
                        label: t('Grand total'),
                        value: `₹${closingSummary.grand_total}`,
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {item.label}
                        </p>
                        <p className="mt-1 text-lg font-bold text-[#142D4E]">
                          {item.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                    <span>
                      {t('Online UPI')}:{' '}
                      <strong className="text-[#142D4E]">
                        ₹{closingSummary.online_upi_total}
                      </strong>
                    </span>
                    <span>
                      {t('Cash collected')}:{' '}
                      <strong className="text-[#142D4E]">
                        ₹{closingSummary.cash_collected_total}
                      </strong>
                    </span>
                    <span>
                      {t('Collected by')}:{' '}
                      <strong className="text-[#142D4E]">
                        {closingSummary.collected_by_staff_name || t('Not recorded')}
                      </strong>
                    </span>
                    <span>
                      {t('Closing time')}:{' '}
                      <strong className="text-[#142D4E]">
                        {closingSummary.clinic_closing_time_display ||
                          formatClinicClock(closingSummary.clinic_closing_time)}
                      </strong>
                    </span>
                  </div>

                  <pre className="mt-4 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-600">
                    {closingSummary.summary_text}
                  </pre>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void sendClosingSummary()}
                      disabled={sendingSummary}
                      className="min-h-[44px] w-full rounded-xl bg-[#16A6A1] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300 sm:w-auto"
                    >
                      {sendingSummary
                        ? t('Sending Summary…')
                        : t('Send Closing Summary to Doctor')}
                    </button>
                    {closingSummary.notification_sent && (
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                        {t('Sent to doctor')}
                      </span>
                    )}
                  </div>

                  {closingSummary.notification_sent && (
                    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                      <p className="text-xs font-semibold text-emerald-800">
                        {t(
                          'Opening WhatsApp or SMS does not send automatically — press send in that app to share the prefilled summary.'
                        )}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {closingSummary.whatsapp_url && (
                          <a
                            href={closingSummary.whatsapp_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[36px] items-center rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
                          >
                            {t('Share on WhatsApp')}
                          </a>
                        )}
                        {closingSummary.sms_url && (
                          <a
                            href={closingSummary.sms_url}
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-emerald-300 bg-white px-3 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-50"
                          >
                            {t('Share via SMS')}
                          </a>
                        )}
                        {!closingSummary.whatsapp_url && !closingSummary.sms_url && (
                          <span className="text-[11px] text-slate-500">
                            {t(
                              'Add the doctor mobile number to enable WhatsApp and SMS sharing.'
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
                  {t('Closing summary is not available right now.')}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t('UPI Awaiting Confirmation')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t('Verify the patient UTR before confirming payment.')}
                  </p>
                </div>
                <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800">
                  {pendingUpiSlots.length} {t('pending')}
                </span>
              </div>

              {pendingUpiSlots.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
                  {t('No UPI payments are waiting for confirmation.')}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {pendingUpiSlots.map((slot) => (
                    <div
                      key={slot.id}
                      className="rounded-xl border border-slate-200 p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {slot.token_number && (
                              <span className="rounded-full bg-[#16A6A1]/10 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]">
                                {slot.token_number}
                              </span>
                            )}
                            <p className="text-sm font-bold text-[#142D4E]">
                              {slot.patient_name}
                            </p>
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            UTR <span className="font-mono">{slot.utr_number}</span> • ₹
                            {slot.fee_amount ?? slot.amount_inr}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void confirmPayment(slot)}
                          disabled={Boolean(confirmingId) || frontDeskTakenOver}
                          title={
                            frontDeskTakenOver
                              ? t('Doctor has taken over the desk')
                              : undefined
                          }
                          className="min-h-[36px] rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          {confirmingId === slot.id
                            ? t('Confirming…')
                            : t('Confirm UPI Payment')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {refunds.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t('Pending Refunds')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t(
                      'Settle within 48 hours or the request is escalated to Super Admin.'
                    )}
                  </p>
                </div>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
                  {refunds.length} {t('pending')}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {refunds.map((slot) => (
                  <div key={slot.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {slot.token_number && (
                            <span
                              title={t('Token')}
                              className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]"
                            >
                              {slot.token_number}
                            </span>
                          )}
                          <p className="font-semibold text-[#142D4E]">
                            {slot.patient_name}
                          </p>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {slot.refund_reason || t('No reason provided')}
                        </p>
                        <p className="mt-2 text-xs text-slate-600">
                          <span className="text-slate-400">{t('Original UTR:')}</span>{' '}
                          <span className="font-mono">{slot.utr_number || 'Cash'}</span>
                          {' | '}
                          <span className="text-slate-400">{t('Refund UPI:')}</span>{' '}
                          <span className="font-mono">{slot.patient_refund_upi}</span>
                        </p>
                        <p className="mt-1 text-xs text-amber-700">
                          {t('Requested:')}{' '}
                          {t('{hours}h ago', {
                            hours: slot.refund_elapsed_hours ?? 0,
                          })}{' '}
                          | {slot.refund_status_label || slot.refund_status} | ₹
                          {slot.fee_amount}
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
                          disabled={
                            refundSettlingId === slot.id || frontDeskTakenOver
                          }
                          className="mt-2 w-full rounded-xl bg-[#16A6A1] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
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

      {tab === 'doctors' && workspace && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <h2 className="text-lg font-bold text-[#142D4E]">
              {t('Clinic Profile')}
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t('Address')}
                </dt>
                <dd className="mt-0.5 text-slate-700">
                  {workspace.address || t('Not set')}
                  {workspace.city ? `, ${workspace.city}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t('OPD timings')}
                </dt>
                <dd className="mt-0.5 text-slate-700">
                  {workspace.opd_timings || t('Not set')}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {t('Consultation fee')}
                  </dt>
                  <dd className="mt-0.5 text-slate-700">₹{workspace.consultation_fee}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {t('Closing time')}
                  </dt>
                  <dd className="mt-0.5 text-slate-700">
                    {formatClinicClock(workspace.clinic_closing_time)}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t('Public link')}
                </dt>
                <dd className="mt-0.5">
                  <Link
                    to={`/c/${workspace.slug}`}
                    className="font-semibold text-[#16A6A1] hover:underline"
                  >
                    /c/{workspace.slug}
                  </Link>
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <h2 className="text-lg font-bold text-[#142D4E]">
              {t('Clinic Team')}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {t('The doctor manages branding and staff from the Doctor Portal.')}
            </p>
            <div className="mt-4 space-y-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#142D4E]">
                  {workspace.doctor.full_name}
                  <CouncilVerifiedBadge
                    verificationStatus={workspace.doctor.verification_status}
                    councilRegNo={workspace.doctor.council_reg_no}
                  />
                </p>
                <p className="text-xs text-slate-500">
                  {workspace.doctor.specialty} •{' '}
                  {workspace.doctor.medical_system_display ||
                    workspace.doctor.medical_system}
                </p>
              </div>
              {workspace.staff.map((member) => (
                <div key={member.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#142D4E]">
                      {member.staff_name}
                    </p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        !member.is_active
                          ? 'bg-slate-100 text-slate-500'
                          : member.desk_takeover_by_doctor
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-[#16A6A1]/10 text-[#16A6A1]'
                      }`}
                    >
                      {!member.is_active
                        ? t('Inactive')
                        : member.desk_takeover_by_doctor
                          ? t('Doctor took over')
                          : t('Receptionist')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {member.staff_phone ? `+91 ${member.staff_phone}` : member.email}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {member.invite_code && (
                      <span className="font-mono font-semibold text-[#0F766E]">
                        {member.invite_code}
                      </span>
                    )}
                    {member.clinic_closing_time && (
                      <span>
                        {t('Closing time')}:{' '}
                        {formatClinicClock(member.clinic_closing_time)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}



      {profileDrawerOpen && (
        <div className="fixed inset-0 z-[90] md:hidden">
          <button
            type="button"
            aria-label={t('Dismiss')}
            onClick={() => setProfileDrawerOpen(false)}
            className="absolute inset-0 h-full w-full bg-[#142D4E]/50 backdrop-blur-[2px]"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('Receptionist Profile')}
            className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col overflow-y-auto bg-[#F8FAFC] shadow-2xl"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#16A6A1]">
                  {t('Front Desk')}
                </p>
                <h2 className="truncate text-base font-bold text-[#142D4E]">
                  {t('Receptionist Profile')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setProfileDrawerOpen(false)}
                aria-label={t('Dismiss')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 pb-8">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <span
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-black text-white shadow-sm"
                  style={{ backgroundColor: workspace?.theme_color || '#0F766E' }}
                  aria-hidden="true"
                >
                  {getStaffInitials(currentStaffName)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-base font-bold text-[#142D4E]">
                      {currentStaffName}
                    </p>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <BadgeCheck size={12} />
                      {t('Verified Staff')}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {currentStaff?.email || currentStaff?.staff_phone || t('Front Desk')}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <dl className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-xs font-semibold text-slate-500">
                      {t('Receptionist name')}
                    </dt>
                    <dd className="text-right text-sm font-bold text-[#142D4E]">
                      {currentStaffName}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-xs font-semibold text-slate-500">
                      {t('Verified Staff Invite Code')}
                    </dt>
                    <dd className="text-right">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E]/10 px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-[#0F766E]">
                        <ShieldCheck size={14} />
                        {currentStaffInviteCode}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-xs font-semibold text-slate-500">
                      {t('Linked Clinic & Doctor')}
                    </dt>
                    <dd className="text-right text-sm font-bold text-[#142D4E]">
                      {workspace?.clinic_name || '-'}
                      <span className="mt-0.5 block text-xs font-medium text-slate-500">
                        {workspace?.doctor?.full_name || '-'}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-xs font-semibold text-slate-500">
                      {t('Clinic Closing Time')}
                    </dt>
                    <dd className="text-right text-sm font-bold text-[#142D4E]">
                      {currentStaffClosingTime || '-'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {t('Camera & Notifications Permissions')}
                </p>
                <div className="mt-3 space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-600">{t('Camera')}</span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${permissionClass(cameraPermission)}`}>
                      {permissionLabel(cameraPermission)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-600">{t('Notifications')}</span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${permissionClass(notificationPermission)}`}>
                      {permissionLabel(notificationPermission)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Languages size={15} />
                  {t('Language')}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {STAFF_LANGUAGE_OPTIONS.map((option) => {
                    const active = lang === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setLang(option.value)}
                        aria-pressed={active}
                        title={option.label}
                        className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-xs transition-colors ${
                          active
                            ? 'border-[#0F766E] bg-[#0F766E] font-bold text-white'
                            : 'border-slate-200 bg-slate-50 font-semibold text-slate-600 hover:border-[#0F766E]/40'
                        }`}
                      >
                        <span>{option.short}</span>
                        <span
                          className={`mt-0.5 text-[10px] font-medium ${
                            active ? 'text-white/85' : 'text-slate-400'
                          }`}
                        >
                          {option.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void signOutToLogin()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-700 transition-colors hover:bg-red-100"
              >
                <LogOut size={16} />
                {t('Sign Out')}
              </button>
            </div>
          </aside>
        </div>
      )}

      {scannerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('SCAN QR')}
          className="fixed inset-0 z-[110] flex items-end justify-center bg-[#0B1F36]/70 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="flex max-h-[94vh] w-full max-w-md flex-col overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white px-4 pb-3 pt-4">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold text-[#142D4E]">
                  <QrCode size={16} className="text-[#0F766E]" />
                  {t('SCAN QR')}
                </p>
                <p className="mt-1 text-xs leading-snug text-slate-500">
                  {t('Scan patient token QR or enter the code manually.')}
                </p>
              </div>
              <button
                type="button"
                onClick={closeScanner}
                aria-label={t('Dismiss')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {scannerResult ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <Check size={26} strokeWidth={2.6} />
                  </span>
                  {scannerResult.kind === 'token' ? (
                    <>
                      <p className="mt-3 text-xs font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                        {t('Token')}
                      </p>
                      <p className="mt-1 text-2xl font-black tracking-wide text-[#142D4E]">
                        {scannerResult.token}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-slate-700">
                        {scannerResult.patientName}
                      </p>
                      <p className="mt-1 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                        {scannerResult.statusLabel}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-3 text-base font-bold text-[#142D4E]">
                        {t('Clinic QR verified')}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        {scannerResult.kind === 'clinic' ? scannerResult.clinicName : ''}
                      </p>
                    </>
                  )}
                  <div className="mt-4 grid gap-2">
                    {scannerResult.kind === 'token' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const result = scannerResult
                          closeScanner()
                          setTab('queue')
                          if (result.kind === 'token') {
                            showNotice(
                              t('Token {token} found for {name}.', {
                                token: result.token,
                                name: result.patientName,
                              })
                            )
                          }
                        }}
                        className="min-h-[44px] w-full rounded-xl bg-[#0F766E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#0B5F59]"
                      >
                        {t('Open Desk Queue')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          closeScanner()
                          setTab('walkin')
                        }}
                        className="min-h-[44px] w-full rounded-xl bg-[#0F766E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#0B5F59]"
                      >
                        {t('Open Walk-In')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetScannerForAnother}
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-100"
                    >
                      {t('Scan another QR')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="relative h-60 overflow-hidden rounded-2xl border border-slate-200 bg-[#0B1F36]">
                    <video
                      ref={scannerVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full object-cover"
                    />
                    {scannerCameraState !== 'live' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B1F36]/85 px-4 text-center text-white">
                        {scannerCameraState === 'starting' ? (
                          <>
                            <Camera size={24} className="animate-pulse text-[#5EEAD4]" />
                            <p className="text-xs font-semibold">{t('Starting camera...')}</p>
                          </>
                        ) : (
                          <>
                            <CameraOff size={24} className="text-amber-300" />
                            <p className="max-w-xs text-xs leading-relaxed text-slate-200">
                              {scannerCameraError ||
                                t('Camera unavailable. Enter the clinic code manually.')}
                            </p>
                          </>
                        )}
                      </div>
                    )}
                    {scannerCameraState === 'live' && (
                      <>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div className="h-36 w-36 rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(11,31,54,0.35)]" />
                        </div>
                        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1F36]/80 px-3 py-1 text-[11px] font-semibold text-white">
                            <ScanLine size={13} />
                            {t('Scanning QR...')}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {scannerError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700"
                    >
                      <X size={15} className="mt-0.5 shrink-0" />
                      <span>{scannerError}</span>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                    <label
                      htmlFor="reception-scanner-code"
                      className="text-xs font-bold text-slate-700"
                    >
                      {t('Enter token or clinic code manually')}
                    </label>
                    <div className="mt-2 flex gap-2">
                      <input
                        id="reception-scanner-code"
                        type="text"
                        value={scannerManualCode}
                        onChange={(event) => setScannerManualCode(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            submitScannerManual()
                          }
                        }}
                        placeholder={t('Token or clinic code')}
                        autoComplete="off"
                        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#142D4E] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                      />
                      <button
                        type="button"
                        onClick={submitScannerManual}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#0B5F59]"
                      >
                        <QrCode size={16} />
                        {t('Find Token')}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </PortalLayout>
  )
}

export default ReceptionistPortal

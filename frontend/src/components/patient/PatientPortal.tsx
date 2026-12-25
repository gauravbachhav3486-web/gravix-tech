import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useNavigate } from 'react-router-dom'
import GravixLogo from '../GravixLogo'
import PortalLayout from '../PortalLayout'
import CouncilVerifiedBadge from '../CouncilVerifiedBadge'
import DosageTiming from '../DosageTiming'
import LocationPicker from '../LocationPicker'
import { useSelectedLocation } from '../../hooks/useSelectedLocation'
import {
  buildIndiaDirectoryParams,
  type SelectedLocation,
} from '../../data/indiaLocations'
import {
  addPatientComplaint,
  DOCTOR_ISSUE_CATEGORIES,
  DOCTOR_ISSUE_OPTIONS,
  formatIssueTimestamp,
  GRIEVANCE_EVENT,
  GRIEVANCE_STATUS_STYLES,
  loadDoctorIssues,
  loadPatientComplaints,
  nextPatientTicketId,
  PATIENT_COMPLAINT_STATUS_STYLES,
  PATIENT_ISSUE_EVENT,
} from '../../lib/grievances'
import type { DoctorIssue, PatientComplaint } from '../../lib/grievances'
import { saveEmergencyProfile, saveEmergencyScanContext } from '../../lib/emergency'
import { formatAiReviewDate } from '../../lib/aiReviews'
import type { AiReview } from '../../lib/aiReviews'
import {
  ApiError,
  apiRequest,
  downloadProtectedFile,
  fetchProtectedBlob,
  getActivePatientId,
  unwrapList,
} from '../../lib/apiClient'
import {
  loadOfflineVault,
  saveOfflineVault,
  type OfflineVaultSnapshot,
} from '../../lib/offlineVault'
import { useLanguage } from '../../i18n/LanguageContext'
import type { TranslationKey } from '../../i18n/translations'
import { getMedicalSystemLabel } from '../../data/medicalSpecialties'

type Doctor = {
  id: string
  name: string
  system: string
  medicalSystem: string
  specialty: string
  clinic: string
  nextSlot: string
  fee?: number
  verificationStatus?: string
  councilRegNo?: string
}

type VaultFile = {
  id: string
  name: string
  type: string
  sizeKb: number
  date: string
  fileUrl?: string
  patientId?: string
}

type AuditEntry = {
  time: string
  action: string
}

type UpcomingConsult = {
  doctor: string
  specialty: string
  when: string
}

type ConsultationMode = 'IN_CLINIC' | 'TELE_CONSULT'

type IssueNotice = {
  text: string
  error: boolean
}

type ApiProfile = {
  id: string
  full_name: string
  blood_group: string
  critical_allergies: string
  emergency_contact_name: string
  emergency_contact_phone: string
  emergency_token: string
  relationship_label?: string
}

type ApiDoctor = {
  id: string
  full_name: string
  medical_system: string
  medical_system_display: string
  specialty: string
  council_reg_no: string
  consultation_fee: string
  verification_status: string
  is_active: boolean
}

type ApiDirectoryVerifiedClinic = {
  id: string
  doctor_name: string
  clinic_name: string
  slug: string
  medical_system: string
  specialty: string
  council_reg_no: string
  state: string
  district: string
  taluka: string
  city: string
  address: string
  google_maps_url: string
  consultation_fee: number | string
  verified: boolean
}

type ApiDirectoryClaimPrefill = {
  clinic_name?: string
  address?: string
  area?: string
  city?: string
  taluka?: string
  district?: string
  state?: string
  pincode?: string
  google_maps_url?: string
}

type ApiDirectoryPublicClinic = {
  osm_id: string
  name: string
  specialty?: string
  address: string
  city: string
  taluka: string
  district: string
  state: string
  pincode?: string
  medical_system: string
  google_maps_url: string
  verified: boolean
  source?: 'catalog' | 'openstreetmap' | string
  claim_url?: string
  claim_prefill?: ApiDirectoryClaimPrefill
}

type ApiResolvedLocation = {
  label: string
  area: string
  taluka: string
  district: string
  state: string
  pincode: string
}

type ApiIndiaDirectoryResponse = {
  resolved_location?: ApiResolvedLocation | null
  verified_clinics?: ApiDirectoryVerifiedClinic[]
  public_map_clinics?: ApiDirectoryPublicClinic[]
  exact_google_maps_search_url?: string | null
}

type ApiDirectorySuggestClinicResponse = {
  clinic?: ApiDirectoryPublicClinic
  created?: boolean
}

type ApiReport = {
  id: string
  patient_id?: string
  patient_name: string
  title: string
  report_type: string
  mime_type: string
  file_size_bytes: number
  ai_summary: string
  ai_summary_translations?: Record<string, string>
  file_name: string
  file_url: string
  regenerations_remaining: number
  is_doctor_reviewed: boolean
  reviewed_by_name: string | null
  doctor_clinical_note: string
  verified_by_doctor: string | null
  verified_by_doctor_name: string | null
  verified_at: string | null
  doctor_verification_note: string
  created_at: string
}

type ApiPrescription = {
  id: string
  patient_id?: string
  rx_code: string
  patient_name: string
  doctor_name: string
  medical_system_label: string
  medicines: unknown[]
  advised_tests: unknown[]
  issued_at: string
  is_locked: boolean
  is_signature_valid: boolean
  clinical_notes: string
  status?: 'SIGNED' | 'VOIDED'
  status_label?: string
  void_reason?: string
  voided_at?: string | null
}

type ApiAdvisedTest = {
  id: string
  patient_id?: string
  patient_name?: string
  test_name: string
  status: string
  status_display: string
  created_at: string
}

type ApiConsent = {
  id: string
  doctor_id: string
  doctor_name: string
  medical_system: string
  specialty: string
  is_active: boolean
}

type ApiSlot = {
  id: string
  token_number: string
  patient_id?: string
  patient_name?: string
  doctor_name: string
  doctor_specialty: string
  slot_time: string
  queue_status: string
  queue_status_label: string
  booking_mode_label: string
  consultation_mode: string
  consultation_mode_label: string
  has_uploaded_report: boolean
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  utr_number: string | null
  clinic_name: string | null
  clinic_upi_id: string
  refund_status: string
  refund_status_label: string
  refund_reason: string
  patient_refund_upi: string
  refund_utr: string | null
  refund_requested_at: string | null
  refund_settled_at: string | null
  refund_elapsed_hours: number | null
  refund_eligible: boolean
}

type ApiGrievance = {
  id: string
  patient_id?: string
  ticket_code: string
  direction: string
  patient_name: string
  doctor_name: string
  category: string
  description: string
  status: string
  status_display: string
  created_at: string
}

type ApiVerifyResult = {
  valid: boolean
  status: string
  doctor_name: string | null
  issued_at: string | null
  void_reason?: string | null
  voided_at?: string | null
}

type ConsentRow = {
  id: string
  doctorId: string
  name: string
  role: string
  active: boolean
  verificationStatus?: string
  councilRegNo?: string
}

type FamilyMember = {
  id: string
  full_name: string
  blood_group: string
  critical_allergies: string
  emergency_contact_name: string
  emergency_contact_phone: string
  emergency_token: string
  relationship_label?: string
}

const FAMILY_RELATIONSHIP_OPTIONS = ['MOTHER', 'FATHER', 'CHILD', 'SPOUSE'] as const

const patientComplaintStatus = (status: string): PatientComplaint['status'] => {
  if (status === 'RESOLVED') return 'Resolved'
  if (status === 'ACCOUNT_RESTRICTED') return 'Doctor Suspended'
  if (status === 'WARNING_ISSUED') return 'Warning Issued'
  return 'Open'
}

const doctorGrievanceStatus = (status: string): DoctorIssue['status'] => {
  if (status === 'RESOLVED') return 'Resolved'
  if (status === 'ACCOUNT_RESTRICTED') return 'Booking Restricted'
  if (status === 'WARNING_ISSUED') return 'Notice Sent to Patient'
  return 'Open'
}

const formatLiveDate = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

const medicineLabel = (medicine: unknown): string => {
  if (typeof medicine === 'string') return medicine
  if (medicine && typeof medicine === 'object') {
    const record = medicine as Record<string, unknown>
    const name =
      typeof record.name === 'string'
        ? record.name
        : typeof record.medicine === 'string'
          ? record.medicine
          : 'Medicine'
    const details = [record.dosage, record.timing, record.days]
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .join(' • ')
    return details ? `${name} — ${details}` : name
  }
  return 'Medicine'
}

const safeMedicineList = (medicines: unknown): unknown[] =>
  Array.isArray(medicines) ? medicines : []

const medicineSummary = (medicines: unknown): string =>
  safeMedicineList(medicines).map(medicineLabel).join(' • ')

const normalizeFamilyMemberName = (name: string | null | undefined): string =>
  (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

type MemberScopedRecord = {
  patient_id?: string | null
  patient_name?: string | null
  patientName?: string | null
}

const recordBelongsToMember = (
  record: MemberScopedRecord,
  memberId: string,
  memberName: string
): boolean => {
  const recordId = (record.patient_id ?? '').trim()
  const scopedMemberId = memberId.trim()
  if (scopedMemberId) {
    return Boolean(recordId && recordId === scopedMemberId)
  }
  const recordName = normalizeFamilyMemberName(record.patient_name ?? record.patientName)
  const scopedName = normalizeFamilyMemberName(memberName)
  return Boolean(recordName && scopedName && recordName === scopedName)
}

const createEmptyAiReview = (): AiReview => ({
  id: '',
  patientName: '',
  doctorName: '',
  reportName: '',
  summary: '',
  doctorNote: '',
  status: 'PENDING',
  updatedAt: '',
})

const familyMemberNameKey = (member: Pick<FamilyMember, 'id' | 'full_name'>): string =>
  normalizeFamilyMemberName(member.full_name) || `id:${member.id}`

type FamilyMembersPayload =
  | FamilyMember[]
  | {
      primary?: FamilyMember
      dependents?: FamilyMember[]
      members?: FamilyMember[]
    }

type CollectedFamilyMembers = {
  visibleMembers: FamilyMember[]
  primary?: FamilyMember
  idsByName: Map<string, string[]>
}

const isFamilyMember = (value: unknown): value is FamilyMember => {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return typeof record.id === 'string' && typeof record.full_name === 'string'
}

const collectFamilyMembers = (
  payload: unknown,
  fallbackPrimary: { id?: string; full_name?: string } = {}
): CollectedFamilyMembers => {
  const raw: FamilyMember[] = []
  const push = (value: unknown) => {
    if (isFamilyMember(value)) raw.push(value)
  }
  let primary: FamilyMember | undefined

  if (Array.isArray(payload)) {
    payload.forEach(push)
    primary = raw.find(
      (member) =>
        (member.relationship_label ?? '').trim().toUpperCase() === 'SELF' ||
        (Boolean(fallbackPrimary.id) && member.id === fallbackPrimary.id)
    )
  } else if (payload && typeof payload === 'object') {
    const result = payload as Exclude<FamilyMembersPayload, FamilyMember[]>
    if (isFamilyMember(result.primary)) {
      primary = result.primary
      push(result.primary)
    }
    if (Array.isArray(result.dependents)) {
      result.dependents.forEach(push)
    } else if (Array.isArray(result.members)) {
      result.members.forEach(push)
      if (!primary) {
        primary = result.members.find(
          (member) =>
            isFamilyMember(member) &&
            ((member.relationship_label ?? '').trim().toUpperCase() === 'SELF' ||
              (Boolean(fallbackPrimary.id) && member.id === fallbackPrimary.id))
        )
      }
    }
  }

  const uniqueRaw: FamilyMember[] = []
  const seenIds = new Set<string>()
  raw.forEach((member) => {
    if (seenIds.has(member.id)) return
    seenIds.add(member.id)
    uniqueRaw.push(member)
  })

  const idsByName = new Map<string, string[]>()
  const seenNames = new Set<string>()
  const primaryId = primary?.id || fallbackPrimary.id || ''
  const primaryName = normalizeFamilyMemberName(
    primary?.full_name || fallbackPrimary.full_name
  )
  const visibleMembers: FamilyMember[] = []

  uniqueRaw.forEach((member) => {
    const key = familyMemberNameKey(member)
    const ids = idsByName.get(key) ?? []
    if (!ids.includes(member.id)) ids.push(member.id)
    idsByName.set(key, ids)

    const isPrimary =
      (Boolean(primaryId) && member.id === primaryId) ||
      (member.relationship_label ?? '').trim().toUpperCase() === 'SELF' ||
      (Boolean(primaryName) && normalizeFamilyMemberName(member.full_name) === primaryName)
    if (isPrimary || seenNames.has(key)) return
    seenNames.add(key)
    visibleMembers.push(member)
  })

  return { visibleMembers, primary, idsByName }
}

const REFUND_REASONS = [
  'Doctor unavailable',
  'Consultation cancelled',
  'Duplicate payment',
  'Other',
] as const

const TABS = [
  { key: 'health', label: 'My Health & Rx' },
  { key: 'book', label: 'Book Doctor' },
  { key: 'family', label: 'Family & Vault' },
]

const DOCTORS: Doctor[] = [
  {
    id: 'd1',
    name: 'Dr. R. Patil',
    system: 'Allopathy',
    medicalSystem: 'ALLOPATHY',
    specialty: 'General Physician',
    clinic: 'Gravix Clinic, Pune',
    nextSlot: 'Today • 4:30 PM',
    verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
    councilRegNo: 'MMC-2019-4821',
  },
  {
    id: 'd2',
    name: 'Dr. S. Sharma',
    system: 'Homeopathy',
    medicalSystem: 'HOMEOPATHY',
    specialty: 'Homeopathic Consultant',
    clinic: 'Gravix Clinic, Pune',
    nextSlot: 'Tomorrow • 10:30 AM',
  },
  {
    id: 'd3',
    name: 'Dr. K. Singh',
    system: 'Ayurveda',
    medicalSystem: 'AYURVEDA',
    specialty: 'Ayurvedic Physician',
    clinic: 'Gravix Wellness, Nashik',
    nextSlot: 'Today • 6:00 PM',
  },
  {
    id: 'd4',
    name: 'Dr. P. Jain',
    system: 'Allopathy',
    medicalSystem: 'ALLOPATHY',
    specialty: 'Dermatologist',
    clinic: 'Gravix Skin Care, Mumbai',
    nextSlot: 'Tomorrow • 11:15 AM',
  },
  {
    id: 'd5',
    name: 'Dr. Kavita Deshpande',
    system: 'Allopathy',
    medicalSystem: 'ALLOPATHY',
    specialty: 'IVF & Fertility Specialist (Reproductive Medicine)',
    clinic: 'Gravix Fertility Centre, Pune',
    nextSlot: 'Tomorrow • 9:30 AM',
    verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
    councilRegNo: 'MMC-2026-7712',
  },
  {
    id: 'd6',
    name: 'Dr. Imran Shaikh',
    system: 'Allopathy',
    medicalSystem: 'ALLOPATHY',
    specialty: 'Cardiologist',
    clinic: 'Gravix Heart Institute, Mumbai',
    nextSlot: 'Today • 5:30 PM',
  },
]

const SLOTS = ['10:30 AM', '11:15 AM', '4:30 PM', '5:00 PM']

const DIRECTORY_SYSTEM_FILTERS = [
  { code: 'All', label: 'All' },
  { code: 'ALLOPATHY', label: 'Allopathy' },
  { code: 'AYURVEDA', label: 'Ayurveda' },
  { code: 'HOMEOPATHY', label: 'Homeopathy' },
  { code: 'DENTISTRY', label: 'Dental' },
] as const

const formatClinicLocation = (parts: Array<string | null | undefined>): string =>
  Array.from(
    new Set(
      parts
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean)
    )
  ).join(', ')

const formatNow = () =>
  new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })

const isValidEmergencyPhone = (value: string): boolean => {
  if (!/^[+\d\s()-]+$/.test(value.trim())) return false
  const digits = value.replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}

const EMERGENCY_PHONE_ERROR =
  'Enter a valid emergency phone number with 10–15 digits (e.g., +91 98765 43210).'

const PatientPortal = () => {
  const navigate = useNavigate()
  const { lang, setLang, t, tStatus } = useLanguage()
  const [workspaceTab, setWorkspaceTab] = useState<'health' | 'book' | 'family'>('health')
  const [view, setViewState] = useState('dashboard')
  const setView = (next: string) => {
    setViewState(next)
    if (next === 'health-vault' || next === 'ai-summaries' || next === 'prescriptions' || next === 'dashboard') setWorkspaceTab('health')
    else if (next === 'find-doctors') setWorkspaceTab('book')
    else if (next === 'emergency-card' || next === 'dpdp-consent' || next === 'report-doctor-issue') setWorkspaceTab('family')
  }
  const selectWorkspaceTab = (next: string) => {
    if (next === 'book') {
      setWorkspaceTab('book')
      setViewState('find-doctors')
      return
    }
    if (next === 'family') {
      setWorkspaceTab('family')
      setViewState('emergency-card')
      return
    }
    setWorkspaceTab('health')
    setViewState('dashboard')
  }

  const [files, setFiles] = useState<VaultFile[]>([])
  const [uploadError, setUploadError] = useState('')
  const [reportOpen, setReportOpen] = useState<VaultFile | null>(null)

  const [regenerateLeft, setRegenerateLeft] = useState(0)
  const [selectedReportForAi, setSelectedReportForAi] = useState<VaultFile | null>(null)
  const [aiReview, setAiReview] = useState<AiReview>(() => createEmptyAiReview())

  const [system, setSystem] = useState<string>('All')
  const [selectedLocation, setSelectedLocation] = useSelectedLocation()
  const [locationEditorOpen, setLocationEditorOpen] = useState(true)
  const [directorySearch, setDirectorySearch] = useState('')
  const [submittedLocationQuery, setSubmittedLocationQuery] = useState('')
  const [directoryRequestVersion, setDirectoryRequestVersion] = useState(0)
  const [resolvedLocation, setResolvedLocation] = useState<ApiResolvedLocation | null>(null)
  const [verifiedClinics, setVerifiedClinics] = useState<ApiDirectoryVerifiedClinic[]>([])
  const [publicMapClinics, setPublicMapClinics] = useState<ApiDirectoryPublicClinic[]>([])
  const [exactGoogleMapsLink, setExactGoogleMapsLink] = useState<{
    contextKey: string
    url: string
  } | null>(null)
  const [indiaDirectoryLoading, setIndiaDirectoryLoading] = useState(false)
  const [indiaDirectoryError, setIndiaDirectoryError] = useState('')
  const [suggestClinicOpen, setSuggestClinicOpen] = useState(false)
  const [suggestGoogleMapsUrl, setSuggestGoogleMapsUrl] = useState('')
  const [suggestClinicName, setSuggestClinicName] = useState('')
  const [suggestClinicCity, setSuggestClinicCity] = useState('')
  const [suggestClinicDistrict, setSuggestClinicDistrict] = useState('')
  const [suggestClinicState, setSuggestClinicState] = useState('')
  const [suggestSubmitting, setSuggestSubmitting] = useState(false)
  const [suggestError, setSuggestError] = useState('')
  const [suggestSuccessMessage, setSuggestSuccessMessage] = useState('')
  const [bookingDoctor, setBookingDoctor] = useState<Doctor | null>(null)
  const [selectedSlot, setSelectedSlot] = useState(SLOTS[0])
  const [consultationMode, setConsultationMode] = useState<ConsultationMode>('IN_CLINIC')
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI'>('CASH')
  const [upiSlot, setUpiSlot] = useState<ApiSlot | null>(null)
  const [upiUtr, setUpiUtr] = useState('')
  const [upiError, setUpiError] = useState('')
  const [upiSubmitting, setUpiSubmitting] = useState(false)
  const [refundSlot, setRefundSlot] = useState<ApiSlot | null>(null)
  const [refundReason, setRefundReason] = useState('Doctor unavailable')
  const [refundUpi, setRefundUpi] = useState('')
  const [refundError, setRefundError] = useState('')
  const [refundSubmitting, setRefundSubmitting] = useState(false)
  const [bookingMessage, setBookingMessage] = useState('')
  const [upcoming, setUpcoming] = useState<UpcomingConsult | null>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const [qrStage, setQrStage] = useState<'idle' | 'scanning' | 'done'>('idle')
  const [queueToken, setQueueToken] = useState<string | null>(null)
  const [qrError, setQrError] = useState('')
  const [prepDone, setPrepDone] = useState(false)

  const [rxOpen, setRxOpen] = useState(false)

  const [bloodGroup, setBloodGroup] = useState('')
  const [allergies, setAllergies] = useState('')
  const [contact, setContact] = useState('')
  const [emergencySaved, setEmergencySaved] = useState(false)
  const [emergencyError, setEmergencyError] = useState('')
  const [consent, setConsent] = useState({ dr1: false, dr2: false })
  const [audit, setAudit] = useState<AuditEntry[]>([])

  const [patientIssues, setPatientIssues] = useState<DoctorIssue[]>([])
  const [complaints, setComplaints] = useState<PatientComplaint[]>([])
  const [complaintDoctor, setComplaintDoctor] = useState<string>(DOCTOR_ISSUE_OPTIONS[0].name)
  const [complaintCategory, setComplaintCategory] = useState<string>(DOCTOR_ISSUE_CATEGORIES[0])
  const [complaintDescription, setComplaintDescription] = useState('')
  const [complaintNotice, setComplaintNotice] = useState<IssueNotice | null>(null)

  const [patientName, setPatientName] = useState('')
  const [liveDoctors, setLiveDoctors] = useState<ApiDoctor[]>([])
  const [liveReports, setLiveReports] = useState<ApiReport[]>([])
  const [livePrescriptions, setLivePrescriptions] = useState<ApiPrescription[]>([])
  const [liveAdvisedTests, setLiveAdvisedTests] = useState<ApiAdvisedTest[]>([])
  const [liveConsents, setLiveConsents] = useState<ApiConsent[]>([])
  const [liveSlots, setLiveSlots] = useState<ApiSlot[]>([])
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [advisedTestId, setAdvisedTestId] = useState('')
  const [liveNotice, setLiveNotice] = useState('')
  const [selectedRx, setSelectedRx] = useState<ApiPrescription | null>(null)
  const [chemistQrRx, setChemistQrRx] = useState<ApiPrescription | null>(null)
  const [rxVerify, setRxVerify] = useState('')
  const [reportBlobError, setReportBlobError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [regenerateSubmitting, setRegenerateSubmitting] = useState(false)
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const [consentPendingId, setConsentPendingId] = useState<string | null>(null)
  const [emergencySaving, setEmergencySaving] = useState(false)
  const [grievanceSubmitting, setGrievanceSubmitting] = useState(false)

  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [activePatient, setActivePatient] = useState<ApiProfile>({
    id: '',
    full_name: '',
    blood_group: '',
    critical_allergies: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_token: '',
  })
  const [selfProfile, setSelfProfile] = useState<ApiProfile>({
    id: '',
    full_name: '',
    blood_group: '',
    critical_allergies: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_token: '',
  })
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([])
  const [aiTranslations, setAiTranslations] = useState<Record<string, string>>({})
  const [newDependentName, setNewDependentName] = useState('')
  const [newDependentRelationship, setNewDependentRelationship] = useState<string>('CHILD')
  const [familyActionError, setFamilyActionError] = useState('')
  const [familyAdding, setFamilyAdding] = useState(false)
  const [familyAddOpen, setFamilyAddOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<FamilyMember | null>(null)
  const [familyDeleting, setFamilyDeleting] = useState(false)
  const familyIdsByNameRef = useRef<Map<string, string[]>>(new Map())
  const loadRequestSeqRef = useRef(0)

  const loadLiveData = async (memberIdOverride: string = selectedMemberId) => {
    const requestSeq = ++loadRequestSeqRef.current
    const targetMemberId = memberIdOverride
    const targetPatientId = targetMemberId || undefined
    const targetMember = targetMemberId
      ? familyMembers.find((member) => member.id === targetMemberId)
      : undefined
    const isCurrentRequest = () => requestSeq === loadRequestSeqRef.current
    let loadedProfile: ApiProfile | null = null
    let scopedMemberId = targetMemberId || selfProfile.id
    let scopedMemberName = targetMember?.full_name || selfProfile.full_name

    try {
      const profile = await apiRequest<ApiProfile>('/patients/me/', {
        role: 'PATIENT',
        patientId: targetPatientId,
      })
      if (!isCurrentRequest()) return
      loadedProfile = profile
      scopedMemberId = targetMemberId || profile.id
      scopedMemberName = profile.full_name
      const isSelfProfile =
        !targetMemberId ||
        (Boolean(selfProfile.id) && profile.id === selfProfile.id) ||
        (profile.relationship_label ?? '').trim().toUpperCase() === 'SELF'
      if (isSelfProfile) setSelfProfile(profile)
      setActivePatient(profile)
      setPatientName(profile.full_name)
      setBloodGroup(profile.blood_group || '')
      setAllergies(profile.critical_allergies || '')
      setContact(profile.emergency_contact_phone || '')
      setEmergencySaved(false)
      setEmergencyError('')
      const offlinePatientId = targetMemberId || profile.id
      const offlineRelationshipLabel = targetMemberId
        ? targetMember?.relationship_label ||
          profile.relationship_label ||
          'Family Member'
        : 'Self'
      const offlineSnapshot: OfflineVaultSnapshot = {
        patientId: offlinePatientId,
        fullName: profile.full_name,
        relationshipLabel: offlineRelationshipLabel,
        bloodGroup: profile.blood_group || '',
        criticalAllergies: profile.critical_allergies || '',
        emergencyToken: profile.emergency_token || '',
        emergencyContactName: profile.emergency_contact_name || '',
        emergencyContactPhone: profile.emergency_contact_phone || '',
        prescriptions: [],
        syncedAtISO: new Date().toISOString(),
      }
      if (saveOfflineVault(offlineSnapshot)) setLastSyncedAt(offlineSnapshot.syncedAtISO)
      try {
        localStorage.setItem('gravix_demo_patient_id', profile.id)
      } catch {
        // Local storage is unavailable - doctor persona fallback stays local.
      }
    } catch (error) {
      if (!isCurrentRequest()) return
      if (error instanceof ApiError && error.status === 0) {
        const offlinePatientId =
          targetMemberId || getActivePatientId() || selfProfile.id || activePatient.id || ''
        const vault = loadOfflineVault(offlinePatientId)
        if (vault) {
          setPatientName(vault.fullName)
          setBloodGroup(vault.bloodGroup)
          setAllergies(vault.criticalAllergies)
          setContact(vault.emergencyContactPhone)
          setEmergencySaved(false)
          setLastSyncedAt(vault.syncedAtISO)
          const offlineMemberId = offlinePatientId || vault.patientId
          setLivePrescriptions(
            vault.prescriptions
              .filter((prescription) =>
                recordBelongsToMember(
                  {
                    patient_id: offlineMemberId,
                    patient_name: prescription.patientName,
                  },
                  offlineMemberId,
                  vault.fullName
                )
              )
              .map((prescription, index) => {
                let medicines: unknown[] = []
                let advisedTests: unknown[] = []
                try {
                  const parsedMedicines: unknown = JSON.parse(prescription.medicines)
                  if (Array.isArray(parsedMedicines)) medicines = parsedMedicines
                } catch {
                  medicines = prescription.medicines ? [prescription.medicines] : []
                }
                try {
                  const parsedTests: unknown = JSON.parse(prescription.advisedTests)
                  if (Array.isArray(parsedTests)) advisedTests = parsedTests
                } catch {
                  advisedTests = []
                }
                return {
                  id: `offline-${offlineMemberId}-${prescription.rxCode}-${index}`,
                  patient_id: offlineMemberId,
                  rx_code: prescription.rxCode,
                  patient_name: prescription.patientName || vault.fullName,
                  doctor_name: prescription.doctorName,
                  medical_system_label: '',
                  medicines,
                  advised_tests: advisedTests,
                  issued_at: vault.syncedAtISO,
                  is_locked: true,
                  is_signature_valid: false,
                  clinical_notes: '',
                  status: 'SIGNED',
                }
              })
          )
        }
        return
      }
    }

    const patientRequestOptions = { role: 'PATIENT' as const, patientId: targetPatientId }
    const [consents, reports, prescriptions, advised, doctors, queue, grievances] =
      await Promise.allSettled([
        apiRequest<unknown>('/patients/consents/', patientRequestOptions),
        apiRequest<unknown>('/reports/', patientRequestOptions),
        apiRequest<unknown>('/consultations/prescriptions/', patientRequestOptions),
        apiRequest<unknown>('/reports/advised-tests/', patientRequestOptions),
        apiRequest<unknown>('/doctors/', { role: 'PATIENT' }),
        apiRequest<unknown>('/consultations/queue/', patientRequestOptions),
        apiRequest<unknown>('/grievances/', patientRequestOptions),
      ])

    if (!isCurrentRequest()) return

    const belongsToScope = (record: MemberScopedRecord) =>
      recordBelongsToMember(record, scopedMemberId, scopedMemberName)
    let scopedPrescriptions: ApiPrescription[] = []

    if (consents.status === 'fulfilled') {
      setLiveConsents(unwrapList<ApiConsent>(consents.value))
    }
    if (reports.status === 'fulfilled') {
      const nextReports = unwrapList<ApiReport>(reports.value).filter(belongsToScope)
      setLiveReports(nextReports)
      setFiles(
        nextReports.map((report) => ({
          id: report.id,
          name: report.file_name || report.title,
          type: report.report_type === 'XRAY_IMAGE' ? 'Image' : 'PDF',
          sizeKb: Math.max(1, Math.round(report.file_size_bytes / 1024)),
          date: report.created_at.slice(0, 10),
          fileUrl: report.file_url,
          patientId: scopedMemberId,
        }))
      )
      setSelectedReportForAi((current) =>
        current && nextReports.some((report) => report.id === current.id) ? current : null
      )
      const primary = nextReports[0]
      setRegenerateLeft(primary?.regenerations_remaining ?? 0)
      setAiTranslations(primary?.ai_summary_translations ?? {})
      if (primary) {
        const verified = Boolean(primary.verified_at || primary.is_doctor_reviewed)
        setAiReview({
          id: primary.id,
          patientName: primary.patient_name || scopedMemberName,
          doctorName: verified
            ? primary.verified_by_doctor_name || primary.reviewed_by_name || ''
            : '',
          reportName: primary.file_name || primary.title,
          summary: primary.ai_summary || '',
          doctorNote: verified
            ? primary.doctor_verification_note || primary.doctor_clinical_note || ''
            : '',
          status: verified ? 'APPROVED' : 'PENDING',
          updatedAt: primary.verified_at ?? primary.created_at,
          approvedAt: verified ? primary.verified_at ?? undefined : undefined,
        })
      } else {
        setAiReview(createEmptyAiReview())
      }
    }
    if (prescriptions.status === 'fulfilled') {
      scopedPrescriptions = unwrapList<ApiPrescription>(prescriptions.value).filter(
        belongsToScope
      )
      setLivePrescriptions(scopedPrescriptions)
    }
    if (advised.status === 'fulfilled') {
      setLiveAdvisedTests(unwrapList<ApiAdvisedTest>(advised.value).filter(belongsToScope))
    }
    if (doctors.status === 'fulfilled') {
      const directory = unwrapList<ApiDoctor>(doctors.value).filter(
        (doctor) => doctor.is_active && doctor.verification_status !== 'REJECTED'
      )
      setLiveDoctors(directory)
    }
    if (queue.status === 'fulfilled') {
      const slots = unwrapList<ApiSlot>(queue.value).filter(belongsToScope)
      setLiveSlots(slots)
      const nextSlot = slots.find(
        (slot) => slot.queue_status === 'WAITING' || slot.queue_status === 'IN_CONSULT'
      )
      if (nextSlot) {
        setUpcoming({
          doctor: nextSlot.doctor_name,
          specialty: nextSlot.doctor_specialty,
          when: formatLiveDate(nextSlot.slot_time),
        })
      } else {
        setUpcoming(null)
      }
    }
    if (grievances.status === 'fulfilled') {
      const tickets = unwrapList<ApiGrievance>(grievances.value).filter(belongsToScope)
      setComplaints(
        tickets
          .filter((ticket) => ticket.direction === 'PATIENT_TO_DOCTOR')
          .map((ticket) => ({
            id: ticket.ticket_code,
            patientName: ticket.patient_name,
            doctorName: ticket.doctor_name,
            doctorSpecialty: 'Consent-verified live doctor',
            category: ticket.category,
            description: ticket.description,
            timestamp: formatLiveDate(ticket.created_at),
            status: patientComplaintStatus(ticket.status),
          }))
      )
      setPatientIssues(
        tickets
          .filter((ticket) => ticket.direction === 'DOCTOR_TO_PATIENT')
          .map((ticket) => ({
            ticketId: ticket.ticket_code,
            doctorName: ticket.doctor_name,
            patientName: ticket.patient_name,
            category: ticket.category,
            description: ticket.description,
            timestamp: formatLiveDate(ticket.created_at),
            status: doctorGrievanceStatus(ticket.status),
          }))
      )
    }

    let nextFamilyMembers: FamilyMember[] = []
    let nextFamilyIdsByName = new Map<string, string[]>()
    try {
      const familyRes = await apiRequest<FamilyMembersPayload>('/api/patients/family/', {
        role: 'PATIENT',
        patientId: selfProfile.id || undefined,
      })
      if (!isCurrentRequest()) return
      const collected = collectFamilyMembers(familyRes, {
        id: selfProfile.id,
        full_name: selfProfile.full_name,
      })
      nextFamilyMembers = collected.visibleMembers
      nextFamilyIdsByName = collected.idsByName
      if (collected.primary) {
        setSelfProfile((prev) => ({ ...prev, ...collected.primary }))
      }
    } catch {
      nextFamilyMembers = []
      nextFamilyIdsByName = new Map()
    }
    familyIdsByNameRef.current = nextFamilyIdsByName
    setFamilyMembers(nextFamilyMembers)

    if (prescriptions.status === 'fulfilled') {
      const latest = scopedPrescriptions[0]
      if (latest) {
        const offlineSnapshot: OfflineVaultSnapshot = {
          patientId: loadedProfile?.id || targetMemberId || selfProfile.id || activePatient.id || '',
          fullName: loadedProfile?.full_name || scopedMemberName || patientName,
          relationshipLabel: targetMemberId
            ? targetMember?.relationship_label ||
              loadedProfile?.relationship_label ||
              'Family Member'
            : 'Self',
          bloodGroup: loadedProfile?.blood_group || bloodGroup,
          criticalAllergies: loadedProfile?.critical_allergies || allergies,
          emergencyToken: loadedProfile?.emergency_token || '',
          emergencyContactName: loadedProfile?.emergency_contact_name || '',
          emergencyContactPhone: loadedProfile?.emergency_contact_phone || contact,
          prescriptions: scopedPrescriptions.slice(0, 3).map((prescription) => ({
            rxCode: prescription.rx_code,
            patientName: prescription.patient_name,
            doctorName: prescription.doctor_name,
            medicines: JSON.stringify(safeMedicineList(prescription.medicines)),
            advisedTests: JSON.stringify(
              Array.isArray(prescription.advised_tests) ? prescription.advised_tests : []
            ),
          })),
          syncedAtISO: new Date().toISOString(),
        }
        if (saveOfflineVault(offlineSnapshot)) setLastSyncedAt(offlineSnapshot.syncedAtISO)
      }
    }
  }

  const loadLiveDataRef = useRef<() => void>(() => {})

  useEffect(() => {
    loadLiveDataRef.current = () => {
      void loadLiveData()
    }
  }, [loadLiveData])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      void loadLiveDataRef.current()
    }
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    void loadLiveData()
  }, [])

  const exactSearchContextKey = [
    directorySearch.trim(),
    submittedLocationQuery.trim(),
    selectedLocation.state,
    selectedLocation.district,
    selectedLocation.taluka,
    selectedLocation.city,
  ].join('|')

  useEffect(() => {
    const controller = new AbortController()
    const params = buildIndiaDirectoryParams(
      selectedLocation,
      system,
      directorySearch,
      submittedLocationQuery
    )
    setIndiaDirectoryLoading(true)
    setIndiaDirectoryError('')
    setExactGoogleMapsLink(null)
    const loadIndiaDirectory = async () => {
      try {
        const payload = await apiRequest<ApiIndiaDirectoryResponse>(
          `/doctors/india-directory/?${params.toString()}`,
          { role: 'PATIENT', signal: controller.signal }
        )
        const nextResolvedLocation = payload?.resolved_location
        setResolvedLocation(
          nextResolvedLocation &&
            typeof nextResolvedLocation.label === 'string' &&
            nextResolvedLocation.label.trim()
            ? nextResolvedLocation
            : null
        )
        setVerifiedClinics(
          Array.isArray(payload?.verified_clinics)
            ? payload.verified_clinics
            : []
        )
        setPublicMapClinics(
          Array.isArray(payload?.public_map_clinics)
            ? payload.public_map_clinics
            : []
        )
        const nextExactGoogleMapsUrl = payload?.exact_google_maps_search_url
        setExactGoogleMapsLink(
          typeof nextExactGoogleMapsUrl === 'string' &&
            nextExactGoogleMapsUrl.trim()
            ? {
                contextKey: exactSearchContextKey,
                url: nextExactGoogleMapsUrl,
              }
            : null
        )
      } catch (error) {
        if (controller.signal.aborted) return
        setResolvedLocation(null)
        setVerifiedClinics([])
        setPublicMapClinics([])
        setExactGoogleMapsLink(null)
        setIndiaDirectoryError(
          error instanceof ApiError && error.status !== 0
            ? error.message
            : t('Could not load clinics near you.')
        )
      } finally {
        if (!controller.signal.aborted) setIndiaDirectoryLoading(false)
      }
    }
    void loadIndiaDirectory()
    return () => controller.abort()
  }, [
    selectedLocation,
    system,
    directorySearch,
    submittedLocationQuery,
    directoryRequestVersion,
    exactSearchContextKey,
    t,
  ])

  useEffect(() => {
    const refreshGrievances = () => {
      void loadLiveDataRef.current()
    }
    window.addEventListener(GRIEVANCE_EVENT, refreshGrievances)
    window.addEventListener(PATIENT_ISSUE_EVENT, refreshGrievances)
    window.addEventListener('storage', refreshGrievances)
    return () => {
      window.removeEventListener(GRIEVANCE_EVENT, refreshGrievances)
      window.removeEventListener(PATIENT_ISSUE_EVENT, refreshGrievances)
      window.removeEventListener('storage', refreshGrievances)
    }
  }, [])

  const handleSelectFamilyMember = async (memberId: string) => {
    const nextMember = memberId
      ? familyMembers.find((member) => member.id === memberId)
      : undefined
    if (memberId && !nextMember) return

    setSelectedMemberId(memberId)
    if (nextMember) {
      setActivePatient((prev) => ({
        ...prev,
        id: nextMember.id,
        full_name: nextMember.full_name,
        blood_group: nextMember.blood_group,
        critical_allergies: nextMember.critical_allergies,
        emergency_contact_name: nextMember.emergency_contact_name,
        emergency_contact_phone: nextMember.emergency_contact_phone,
        emergency_token: nextMember.emergency_token,
        relationship_label: nextMember.relationship_label,
      }))
      setPatientName(nextMember.full_name)
      setBloodGroup(nextMember.blood_group || '')
      setAllergies(nextMember.critical_allergies || '')
      setContact(nextMember.emergency_contact_phone || '')
      setLiveNotice('Switched to the selected family patient record.')
    } else {
      setActivePatient(selfProfile)
      setPatientName(selfProfile.full_name)
      setBloodGroup(selfProfile.blood_group || '')
      setAllergies(selfProfile.critical_allergies || '')
      setContact(selfProfile.emergency_contact_phone || '')
      setLiveNotice('')
    }

    setAdvisedTestId('')
    setBookingDoctor(null)
    setUpiSlot(null)
    setUpiUtr('')
    setUpiError('')
    setRefundSlot(null)
    setRefundReason('Doctor unavailable')
    setRefundUpi('')
    setRefundError('')
    setBookingMessage('')
    setComplaintNotice(null)
    setComplaintDescription('')
    setEmergencySaved(false)
    setEmergencyError('')
    setSelectedRx(null)
    setChemistQrRx(null)
    setRxOpen(false)
    setRxVerify('')
    setLiveReports([])
    setFiles([])
    setUploadError('')
    setReportBlobError('')
    setSelectedReportForAi(null)
    setReportOpen(null)
    setRegenerateLeft(0)
    setRegenerateSubmitting(false)
    setAiTranslations({})
    setAiReview(createEmptyAiReview())
    setLivePrescriptions([])
    setLiveConsents([])
    setLiveAdvisedTests([])
    setLiveSlots([])
    setComplaints([])
    setPatientIssues([])
    setLiveDoctors([])
    setUpcoming(null)
    setAudit([])
    setPrepDone(false)
    setQrOpen(false)
    setQrStage('idle')
    setQueueToken(null)
    setQrError('')
    await loadLiveData(memberId)
  }

  const handleDeleteFamilyMember = async (member: FamilyMember) => {
    if (familyDeleting) return
    const deletedKey = familyMemberNameKey(member)
    const idsToDelete = Array.from(
      new Set([...(familyIdsByNameRef.current.get(deletedKey) ?? []), member.id])
    )
    const activeMember = selectedMemberId
      ? familyMembers.find((item) => item.id === selectedMemberId)
      : undefined
    const activeMemberKey = activeMember ? familyMemberNameKey(activeMember) : ''
    const wasActive =
      Boolean(selectedMemberId) &&
      (selectedMemberId === member.id ||
        (Boolean(activeMemberKey) && activeMemberKey === deletedKey))

    setFamilyDeleting(true)
    setFamilyActionError('')
    try {
      for (const memberId of idsToDelete) {
        await apiRequest(`/api/patients/family/${memberId}/delete/`, {
          method: 'DELETE',
          role: 'PATIENT',
          patientId: selfProfile.id || undefined,
        })
      }
      familyIdsByNameRef.current.delete(deletedKey)
      setFamilyMembers((prev) =>
        prev.filter((item) => familyMemberNameKey(item) !== deletedKey)
      )
      setPendingDelete(null)
      setLiveNotice('Family member deleted.')
      if (wasActive) {
        await handleSelectFamilyMember('')
      } else {
        await loadLiveData(selectedMemberId)
      }
    } catch (error) {
      setFamilyActionError(
        error instanceof ApiError ? error.message : 'Could not delete the family member.'
      )
    } finally {
      setFamilyDeleting(false)
    }
  }

  const addFamilyMember = async () => {
    const name = newDependentName.trim()
    if (!name) {
      setFamilyActionError('Enter the full name of the family member.')
      return
    }
    if (familyAdding) return
    setFamilyAdding(true)
    setFamilyActionError('')
    try {
      await apiRequest('/patients/family/add/', {
        method: 'POST',
        role: 'PATIENT',
        patientId: selfProfile.id || undefined,
        body: { full_name: name, relationship_label: newDependentRelationship },
      })
      setNewDependentName('')
      setNewDependentRelationship('CHILD')
      setFamilyAddOpen(false)
      setLiveNotice(
        t(
          'Family member {name} added. Switch to them from the family list.',
          { name }
        )
      )
      await loadLiveData(selectedMemberId)
    } catch (error) {
      setFamilyActionError(error instanceof ApiError ? error.message : 'Could not add the family member.')
    } finally {
      setFamilyAdding(false)
    }
  }

  const addAudit = (action: string) => {
    setAudit((prev) => [{ time: formatNow(), action }, ...prev].slice(0, 8))
  }

  const submitDoctorIssue = async () => {
    if (grievanceSubmitting) return
    const description = complaintDescription.trim()
    if (!description) {
      setComplaintNotice({
        text: t('Describe the exact problem before submitting the report.'),
        error: true,
      })
      return
    }
    const doctor =
      complaintDoctorOptions.find((option) => option.name === complaintDoctor) ??
      complaintDoctorOptions[0]
    const liveDoctor = liveDoctors.find((item) => item.full_name === doctor.name)
    setGrievanceSubmitting(true)
    try {
      if (liveDoctor) {
        try {
          const ticket = await apiRequest<ApiGrievance>('/grievances/', {
            method: 'POST',
            role: 'PATIENT',
            patientId: selectedMemberId || undefined,
            body: {
              doctor_id: liveDoctor.id,
              category: complaintCategory,
              description,
            },
          })
          setComplaintDescription('')
          setComplaintNotice({
            text: t(
              'Issue {ticket} submitted — synced live to the Super Admin grievance desk.',
              { ticket: ticket.ticket_code }
            ),
            error: false,
          })
          addAudit(
            `Doctor issue ${ticket.ticket_code} reported against ${doctor.name} (${complaintCategory})`
          )
          await loadLiveData()
          return
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 0)) {
            setComplaintNotice({
              text: error instanceof ApiError ? error.message : 'Could not submit the issue.',
              error: true,
            })
            return
          }
        }
      }

      const complaint: PatientComplaint = {
        id: nextPatientTicketId(complaints),
        patientName,
        doctorName: doctor.name,
        doctorSpecialty: doctor.specialty,
        category: complaintCategory,
        description,
        timestamp: formatIssueTimestamp(),
        status: 'Open',
      }
      setComplaints(addPatientComplaint(complaint))
      setComplaintDescription('')
      setComplaintNotice({
        text: t(
          'Issue {ticket} submitted — synced to the Super Admin grievance desk.',
          { ticket: complaint.id }
        ),
        error: false,
      })
      addAudit(
        `Doctor issue ${complaint.id} reported against ${doctor.name} (${complaintCategory})`
      )
    } finally {
      setGrievanceSubmitting(false)
    }
  }

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    if (uploading) return
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    const allowed = ['pdf', 'jpg', 'jpeg', 'png']
    if (!allowed.includes(extension)) {
      setUploadError('Unsupported file type. Upload a PDF, JPG, JPEG, or PNG file only.')
      input.value = ''
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('File is larger than 10 MB. Please choose a smaller report.')
      input.value = ''
      return
    }
    if (file.size === 0) {
      setUploadError('This file is empty (0 KB). Please choose a valid report.')
      input.value = ''
      return
    }
    setUploadError('')
    setReportBlobError('')
    const advised = liveAdvisedTests.find((test) => test.id === advisedTestId)
    const title = advised?.test_name || file.name.replace(/\.[^.]+$/, '')
    const reportType = /x-?ray/i.test(file.name)
      ? 'XRAY_IMAGE'
      : extension === 'pdf'
        ? 'LAB_REPORT'
        : 'OTHER'
    const formData = new FormData()
    formData.append('title', title)
    formData.append('report_type', reportType)
    formData.append('file', file)
    if (advised) formData.append('advised_test_id', advised.id)

    setUploading(true)
    try {
      await apiRequest<ApiReport>('/reports/upload/', {
        method: 'POST',
        role: 'PATIENT',
        patientId: selectedMemberId || undefined,
        formData,
      })
      setAdvisedTestId('')
      setLiveNotice(
        t('Report {name} uploaded to the live encrypted vault.', { name: file.name })
      )
      addAudit(`Health Vault report ${file.name} uploaded to live API`)
      await loadLiveData()
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) {
        setUploadError(error instanceof ApiError ? error.message : 'Upload failed.')
        return
      }
      const entry: VaultFile = {
        id: `f${Date.now()}`,
        name: file.name,
        type: extension === 'pdf' ? 'PDF' : 'Image',
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        date: new Date().toISOString().slice(0, 10),
        patientId: selectedMemberId || selfProfile.id || activePatient.id || undefined,
      }
      setFiles((prev) => [entry, ...prev])
      addAudit(`Health Vault report ${file.name} uploaded (local fallback)`)
    } finally {
      setUploading(false)
      input.value = ''
    }
  }

  const handleSummarizeReport = async (file: VaultFile) => {
    setSelectedReportForAi(file)
    const liveReport = liveReports.find((report) => report.id === file.id)
    if (!liveReport) {
      setRegenerateLeft(0)
      setAiTranslations({})
      setAiReview({
        ...createEmptyAiReview(),
        patientName,
        reportName: file.name,
      })
      setLiveNotice(
        t('Connect to internet to generate an AI summary for this report.')
      )
      return
    }
    setRegenerateLeft(liveReport.regenerations_remaining)
    setAiTranslations(liveReport.ai_summary_translations ?? {})
    const verified = Boolean(liveReport.verified_at || liveReport.is_doctor_reviewed)
    setAiReview({
      id: liveReport.id,
      patientName: liveReport.patient_name || patientName,
      doctorName: verified
        ? liveReport.verified_by_doctor_name || liveReport.reviewed_by_name || ''
        : '',
      reportName: liveReport.file_name || liveReport.title || file.name,
      summary: liveReport.ai_summary || '',
      doctorNote: verified
        ? liveReport.doctor_verification_note || liveReport.doctor_clinical_note || ''
        : '',
      status: verified ? 'APPROVED' : 'PENDING',
      approvedAt: verified ? liveReport.verified_at ?? undefined : undefined,
      updatedAt: liveReport.verified_at ?? liveReport.created_at,
    })
    await handleRegenerate(file)
  }

  const handleRegenerate = async (targetFile?: VaultFile) => {
    const reportForAi = targetFile ?? selectedReportForAi
    const liveReport = reportForAi
      ? liveReports.find((report) => report.id === reportForAi.id)
      : liveReports[0]
    if (!liveReport) {
      setLiveNotice(
        t('Upload a report for this family member and connect to the internet to generate an AI summary.')
      )
      return
    }
    const targetName =
      targetFile?.name ||
      reportForAi?.name ||
      liveReport.file_name ||
      liveReport.title ||
      'report'
    if (liveReport.regenerations_remaining === 0 || regenerateSubmitting) return
    if (targetFile) setSelectedReportForAi(targetFile)
    setRegenerateSubmitting(true)
    try {
      const updated = await apiRequest<ApiReport>(
        `/reports/${liveReport.id}/regenerate-ai/`,
        {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
        }
      )
      setLiveReports((prev) =>
        prev.map((report) => (report.id === updated.id ? updated : report))
      )
      setRegenerateLeft(updated.regenerations_remaining)
      setAiTranslations(updated.ai_summary_translations ?? {})
      const verified = Boolean(updated.verified_at || updated.is_doctor_reviewed)
      setAiReview({
        id: updated.id,
        patientName: updated.patient_name || patientName,
        doctorName: verified
          ? updated.verified_by_doctor_name || updated.reviewed_by_name || ''
          : '',
        reportName: updated.file_name || updated.title || targetName,
        summary: updated.ai_summary || '',
        doctorNote: verified
          ? updated.doctor_verification_note || updated.doctor_clinical_note || ''
          : '',
        status: verified ? 'APPROVED' : 'PENDING',
        approvedAt: verified ? updated.verified_at ?? undefined : undefined,
        updatedAt: new Date().toISOString(),
      })
      setLiveNotice(
        t('Plain-language AI summary updated for {filename}', {
          filename: targetName,
        })
      )
      addAudit(`AI summary regenerated for ${targetName} — doctor re-review required`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        setLiveNotice(t('Connect to internet to regenerate AI summaries.'))
        return
      }
      if (error instanceof ApiError && error.status === 429) {
        setRegenerateLeft(0)
        setLiveReports((prev) =>
          prev.map((report) =>
            report.id === liveReport.id
              ? { ...report, regenerations_remaining: 0 }
              : report
          )
        )
      }
      setLiveNotice(error instanceof ApiError ? error.message : 'Regeneration failed.')
    } finally {
      setRegenerateSubmitting(false)
    }
  }

  const slotTimeIso = (slot: string) => {
    const [time, meridiem] = slot.split(' ')
    const [hourText, minuteText] = time.split(':')
    const hour = Number(hourText)
    const minute = Number(minuteText)
    const normalizedHour =
      meridiem === 'PM' && hour !== 12 ? hour + 12 : meridiem === 'AM' && hour === 12 ? 0 : hour
    const date = new Date()
    date.setHours(normalizedHour, minute, 0, 0)
    return date.toISOString()
  }

  const confirmBooking = async () => {
    if (!bookingDoctor || bookingSubmitting) return
    setBookingSubmitting(true)
    const when = `Today • ${selectedSlot}`
    if (liveDoctors.some((doctor) => doctor.id === bookingDoctor.id)) {
      try {
        const created = await apiRequest<ApiSlot>('/consultations/book/', {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
          body: {
            doctor_id: bookingDoctor.id,
            booking_mode: 'SCHEDULED_AUDIO',
            consultation_mode: consultationMode,
            slot_time: slotTimeIso(selectedSlot),
            duration_mins: 15,
            payment_mode: paymentMode,
            amount_inr: bookingDoctor.fee ?? 300,
          },
        })
        setUpcoming({
          doctor: bookingDoctor.name,
          specialty: bookingDoctor.specialty,
          when,
        })
        setBookingDoctor(null)
        if (paymentMode === 'UPI' && created.clinic_upi_id) {
          setUpiSlot(created)
          setUpiUtr('')
          setUpiError('')
          setBookingMessage('')
        } else if (paymentMode === 'UPI') {
          setBookingMessage(
            t('UPI QR is not configured for this clinic. Please pay at the clinic.')
          )
        } else {
          setBookingMessage(
            t('Cash payment. Pay ₹{amount} at the clinic front desk.', {
              amount: created.fee_amount,
            })
          )
        }
        addAudit(`15-minute consult booked live with ${bookingDoctor.name} at ${selectedSlot}`)
        await loadLiveData()
        setBookingSubmitting(false)
        return
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) {
          setBookingMessage(error instanceof ApiError ? error.message : 'Booking failed.')
          setBookingSubmitting(false)
          return
        }
      }
    }
    setUpcoming({
      doctor: bookingDoctor.name,
      specialty: bookingDoctor.specialty,
      when,
    })
    setBookingMessage(
      t(
        'Slot confirmed with {doctor} at {slot}. It is now shown on your dashboard.',
        { doctor: bookingDoctor.name, slot: selectedSlot }
      )
    )
    addAudit(`15-minute consult booked with ${bookingDoctor.name} at ${selectedSlot}`)
    setBookingDoctor(null)
    setBookingSubmitting(false)
  }

  const submitUpiUtr = async () => {
    if (!upiSlot || upiSubmitting) return
    if (!/^\d{12}$/.test(upiUtr)) {
      setUpiError(t('Enter the 12-digit UTR from your UPI app.'))
      return
    }
    setUpiSubmitting(true)
    setUpiError('')
    try {
      const updated = await apiRequest<ApiSlot>(
        `/consultations/${upiSlot.id}/submit-upi/`,
        {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
          body: { utr_number: upiUtr },
        }
      )
      setUpiSlot(null)
      setBookingMessage(
        t('UPI payment submitted. Clinic verification is pending.')
      )
      addAudit(`UPI UTR submitted for ${updated.doctor_name}`)
      await loadLiveData()
    } catch (error) {
      setUpiError(
        error instanceof ApiError ? error.message : t('Could not submit UTR.')
      )
    } finally {
      setUpiSubmitting(false)
    }
  }

  const openRefund = (slot: ApiSlot) => {
    setRefundSlot(slot)
    setRefundReason(REFUND_REASONS[0])
    setRefundUpi(slot.patient_refund_upi || '')
    setRefundError('')
  }

  const submitRefundRequest = async () => {
    if (!refundSlot || refundSubmitting) return
    const upiId = refundUpi.trim()
    if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) {
      setRefundError(t('Enter a valid UPI ID, for example name@bank.'))
      return
    }
    setRefundSubmitting(true)
    setRefundError('')
    try {
      const updated = await apiRequest<ApiSlot>(
        `/consultations/${refundSlot.id}/request-refund/`,
        {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
          body: {
            refund_reason: refundReason,
            patient_refund_upi: upiId,
          },
        }
      )
      setLiveSlots((current) =>
        current.map((slot) => (slot.id === updated.id ? updated : slot))
      )
      setRefundSlot(null)
      setRefundUpi('')
      setLiveNotice(
        t('Refund request submitted. The clinic has 48 hours to settle it.')
      )
      addAudit(`Refund requested for ${updated.doctor_name}`)
      await loadLiveData()
    } catch (error) {
      setRefundError(
        error instanceof ApiError
          ? error.message
          : t('Could not submit the refund request.')
      )
    } finally {
      setRefundSubmitting(false)
    }
  }

  const startQrScan = () => {
    setQrStage('scanning')
    setQrError('')
    window.setTimeout(async () => {
      const doctor = liveDoctors[0]
      if (!doctor) {
        setQrStage('idle')
        setQrError(t('Could not complete clinic QR check-in. Please try again.'))
        return
      }
      try {
        const slot = await apiRequest<ApiSlot>('/consultations/book/', {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
          body: {
            doctor_id: doctor.id,
            booking_mode: 'CLINIC_QR_WALKIN',
            duration_mins: 15,
          },
        })
        if (!slot.token_number) {
          setQrStage('idle')
          setQrError(t('Could not complete clinic QR check-in. Please try again.'))
          return
        }
        setQueueToken(slot.token_number)
        setQrStage('done')
        addAudit(`Walk-in check-in completed via clinic QR (token ${slot.token_number})`)
        await loadLiveData()
      } catch {
        setQrStage('idle')
        setQrError(t('Could not complete clinic QR check-in. Please try again.'))
      }
    }, 1200)
  }

  const closeQr = () => {
    setQrOpen(false)
    setQrStage('idle')
    setQueueToken(null)
    setQrError('')
  }

  const consentRows: ConsentRow[] =
    liveDoctors.length > 0
      ? liveDoctors.slice(0, 3).map((doctor) => {
          const grant = liveConsents.find(
            (item) => item.doctor_id === doctor.id && item.is_active
          )
          return {
            id: grant?.id ?? doctor.id,
            doctorId: doctor.id,
            name: doctor.full_name,
            role: `${doctor.specialty} • ${doctor.medical_system_display}`,
            active: Boolean(grant),
            verificationStatus: doctor.verification_status,
            councilRegNo: doctor.council_reg_no,
          }
        })
      : [
          {
            id: 'dr1',
            doctorId: '',
            name: 'Dr. R. Patil',
            role: 'Dr. R. Patil • General Physician',
            active: consent.dr1,
            verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
            councilRegNo: 'MMC-2019-4821',
          },
          {
            id: 'dr2',
            doctorId: '',
            name: 'Dr. S. Sharma',
            role: 'Dr. S. Sharma • Homeopathic Consultant',
            active: consent.dr2,
          },
        ]

  const toggleConsentRow = async (row: ConsentRow) => {
    if (!row.doctorId) {
      const key = row.id === 'dr1' ? 'dr1' : 'dr2'
      const nextValue = !consent[key]
      setConsent({ ...consent, [key]: nextValue })
      addAudit(`Access consent ${nextValue ? 'granted to' : 'revoked from'} ${row.name}`)
      return
    }
    if (consentPendingId) return
    setConsentPendingId(row.doctorId)
    try {
      if (row.active) {
        await apiRequest(`/patients/consents/${row.doctorId}/revoke/`, {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
        })
        addAudit(`Access consent revoked from ${row.name} (live DPDP API)`)
      } else {
        await apiRequest('/patients/consents/grant/', {
          method: 'POST',
          role: 'PATIENT',
          patientId: selectedMemberId || undefined,
          body: { doctor_id: row.doctorId },
        })
        addAudit(`Access consent granted to ${row.name} (live DPDP API)`)
      }
      await loadLiveData()
    } catch (error) {
      setLiveNotice(error instanceof ApiError ? error.message : 'Consent update failed.')
    } finally {
      setConsentPendingId(null)
    }
  }

  const saveEmergencyCard = async () => {
    if (emergencySaving) return false
    if (!isValidEmergencyPhone(contact)) {
      setEmergencyError(EMERGENCY_PHONE_ERROR)
      setEmergencySaved(false)
      return false
    }
    const targetMemberId = selectedMemberId || selfProfile.id || activePatient.id
    if (!targetMemberId) {
      setEmergencyError('Select a patient profile before saving the emergency card.')
      setEmergencySaved(false)
      return false
    }
    setEmergencyError('')
    setEmergencySaving(true)
    let updatedProfile: ApiProfile | null = null
    try {
      updatedProfile = await apiRequest<ApiProfile>('/patients/me/emergency/', {
        method: 'PATCH',
        role: 'PATIENT',
        patientId: selectedMemberId || undefined,
        body: {
          blood_group: bloodGroup,
          critical_allergies: allergies,
          emergency_contact_phone: contact,
        },
      })
      setLiveNotice('Emergency card synced to the live patient profile.')
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) {
        setEmergencyError(error instanceof ApiError ? error.message : 'Could not save emergency card.')
        setEmergencySaved(false)
        return false
      }
    } finally {
      setEmergencySaving(false)
    }
    const baseProfile = selectedMemberId ? activePatient : selfProfile
    const savedProfile: ApiProfile = updatedProfile ?? {
      ...baseProfile,
      blood_group: bloodGroup,
      critical_allergies: allergies,
      emergency_contact_phone: contact,
    }
    setActivePatient(savedProfile)
    if (!selectedMemberId) setSelfProfile(savedProfile)
    if (selectedMemberId) {
      setFamilyMembers((prev) =>
        prev.map((member) =>
          member.id === selectedMemberId
            ? {
                ...member,
                blood_group: savedProfile.blood_group || '',
                critical_allergies: savedProfile.critical_allergies || '',
                emergency_contact_phone: savedProfile.emergency_contact_phone || '',
              }
            : member
        )
      )
    }
    saveEmergencyProfile(
      {
        bloodGroup: savedProfile.blood_group || bloodGroup,
        allergies: savedProfile.critical_allergies || allergies,
        contact: savedProfile.emergency_contact_phone || contact,
      },
      targetMemberId
    )
    setEmergencySaved(true)
    addAudit('Emergency card updated (blood group, allergies, contact)')
    return true
  }

  const openEmergencyScan = async () => {
    const saved = await saveEmergencyCard()
    if (!saved) return
    const selectedMember = selectedMemberId
      ? familyMembers.find((member) => member.id === selectedMemberId)
      : undefined
    const targetMemberId = selectedMemberId || selfProfile.id || activePatient.id
    const token = selectedMemberId
      ? selectedMember?.emergency_token || activePatient.emergency_token
      : selfProfile.emergency_token || activePatient.emergency_token
    if (!targetMemberId || !token) {
      setEmergencyError('No emergency QR token is available for this patient yet.')
      setEmergencySaved(false)
      return
    }
    saveEmergencyScanContext({
      patientId: targetMemberId,
      token,
      fullName:
        selectedMember?.full_name ||
        selfProfile.full_name ||
        activePatient.full_name ||
        patientName,
    })
    navigate('/emergency-scan')
  }

  const verifyPrescription = async (rxCode: string) => {
    setRxVerify(t('Verifying against the live clinic registry…'))
    try {
      const result = await apiRequest<ApiVerifyResult>(
        `/consultations/verify-rx/${encodeURIComponent(rxCode)}/`,
        { role: 'PATIENT' }
      )
      const doctorName = result.doctor_name ?? t('Gravix doctor')
      if (result.status === 'VOIDED') {
        setRxVerify(
          result.void_reason
            ? `${t('Voided Prescription')}: ${result.void_reason}`
            : t('Voided Prescription')
        )
        return
      }
      if (result.status === 'TAMPERED') {
        setRxVerify(t('Tamper Detected'))
        return
      }
      if (result.status === 'NOT_FOUND') {
        setRxVerify(t('Prescription Not Found'))
        return
      }
      setRxVerify(
        result.issued_at
          ? t('Valid • issued by {doctor} on {date}.', {
              doctor: doctorName,
              date: formatLiveDate(result.issued_at),
            })
          : t('Valid • issued by {doctor}.', { doctor: doctorName })
      )
    } catch (error) {
      setRxVerify(
        error instanceof ApiError
          ? error.message
          : t('Live verification is unavailable right now.')
      )
    }
  }

  const downloadPrescription = async (prescription: ApiPrescription) => {
    try {
      await downloadProtectedFile(
        `/consultations/prescriptions/${prescription.id}/pdf/`,
        `${prescription.rx_code}.pdf`,
        { role: 'PATIENT', patientId: selectedMemberId || selfProfile.id || undefined }
      )
      addAudit(`Prescription ${prescription.rx_code} PDF downloaded from the live API`)
    } catch (error) {
      setLiveNotice(
        error instanceof ApiError ? error.message : 'Could not download the prescription PDF.'
      )
    }
  }

  const exportMetadataCsv = () => {
    const rows = audit.map((entry) => `"${entry.time}","${entry.action.replace(/"/g, '""')}"`)
    const csv = ['time,action', ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'gravix-dpdp-audit-metadata.csv'
    link.click()
    URL.revokeObjectURL(url)
    addAudit('DPDP consent audit metadata exported as CSV')
  }

  const doctorBadgeProps = (name: string) => {
    const liveDoctor = liveDoctors.find((item) => item.full_name === name)
    const verifiedClinic = verifiedClinics.find((item) => item.doctor_name === name)
    const fallbackDoctor = DOCTORS.find((item) => item.name === name)
    return {
      verificationStatus:
        liveDoctor?.verification_status ??
        (verifiedClinic
          ? 'DOCUMENTS_REVIEWED_BY_ADMIN'
          : fallbackDoctor?.verificationStatus),
      councilRegNo:
        liveDoctor?.council_reg_no ??
        verifiedClinic?.council_reg_no ??
        fallbackDoctor?.councilRegNo,
    }
  }

  const complaintDoctorOptions =
    liveDoctors.length > 0
      ? liveDoctors.map((doctor) => ({ name: doctor.full_name, specialty: doctor.specialty }))
      : DOCTOR_ISSUE_OPTIONS

  const selectedLocationLabel =
    formatClinicLocation([
      selectedLocation.city || selectedLocation.taluka,
      selectedLocation.district,
      selectedLocation.state,
    ]) || t('All Cities')

  const directoryLocationLabel =
    resolvedLocation?.label?.trim() ||
    submittedLocationQuery ||
    selectedLocationLabel

  const typedDirectoryQuery = directorySearch.trim()
  const fallbackExactLocationParts: string[] = []
  const seenFallbackExactLocationParts = new Set<string>()
  if (submittedLocationQuery.trim()) {
    fallbackExactLocationParts.push(submittedLocationQuery.trim())
  } else {
    for (const part of [
      selectedLocation.city,
      selectedLocation.taluka,
      selectedLocation.district,
      selectedLocation.state,
    ]) {
      const cleaned = (part || '').trim()
      const key = cleaned.toLowerCase()
      if (cleaned && !seenFallbackExactLocationParts.has(key)) {
        seenFallbackExactLocationParts.add(key)
        fallbackExactLocationParts.push(cleaned)
      }
    }
  }
  const fallbackExactLocation = fallbackExactLocationParts.join(', ')
  const encodeExactMapsPart = (value: string) =>
    encodeURIComponent(value).replace(/%20/g, '+')
  const fallbackExactGoogleMapsSearchUrl = typedDirectoryQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeExactMapsPart(
        typedDirectoryQuery
      )}${
        fallbackExactLocation
          ? `+${encodeExactMapsPart(fallbackExactLocation)}`
          : ''
      }`
    : null
  const backendExactGoogleMapsUrl =
    exactGoogleMapsLink?.contextKey === exactSearchContextKey
      ? exactGoogleMapsLink.url
      : null
  const exactGoogleMapsHref = typedDirectoryQuery
    ? backendExactGoogleMapsUrl || fallbackExactGoogleMapsSearchUrl
    : null

  const consultationModeLabel = (mode?: string) =>
    mode === 'TELE_CONSULT' ? t('Tele-Consult') : t('In-Clinic Visit')

  const openNearbyMedicalShops = () => {
    const location = [
      selectedLocation.city || selectedLocation.taluka,
      selectedLocation.district,
      selectedLocation.state,
    ]
      .filter(Boolean)
      .join(', ')
    const query = `medical shop pharmacy near ${location || selectedLocationLabel}`
    window.open(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
      '_blank',
      'noopener,noreferrer'
    )
  }

  const openRxVerificationPage = (prescription: ApiPrescription) => {
    setChemistQrRx(null)
    navigate(`/verify-rx/${encodeURIComponent(prescription.rx_code)}`)
  }

  const chemistQrUrl = (rxCode: string) =>
    `${window.location.origin}/verify-rx/${encodeURIComponent(rxCode)}`

  const directorySystemLabel = (code: string): string => {
    const normalized = (code || '').trim().toUpperCase()
    if (
      normalized === 'ALLOPATHY' ||
      normalized === 'AYURVEDA' ||
      normalized === 'HOMEOPATHY'
    ) {
      return t(normalized as TranslationKey)
    }
    if (normalized === 'HOSPITAL') return t('Hospital')
    if (normalized === 'DENTAL' || normalized === 'DENTISTRY') {
      return t('Dental')
    }
    if (normalized === 'GENERAL') return t('Allopathy')
    return getMedicalSystemLabel(normalized)
  }

  const handleBookVerifiedClinic = (clinic: ApiDirectoryVerifiedClinic) => {
    const liveDoctor =
      liveDoctors.find(
        (doctor) =>
          doctor.full_name === clinic.doctor_name &&
          doctor.council_reg_no === clinic.council_reg_no
      ) ?? liveDoctors.find((doctor) => doctor.full_name === clinic.doctor_name)
    setBookingDoctor({
      id: liveDoctor?.id ?? clinic.id,
      name: clinic.doctor_name,
      system: directorySystemLabel(clinic.medical_system),
      medicalSystem: clinic.medical_system,
      specialty: clinic.specialty,
      clinic: clinic.clinic_name,
      nextSlot: 'Live API',
      fee: Number(clinic.consultation_fee) || undefined,
      verificationStatus: liveDoctor?.verification_status ?? 'DOCUMENTS_REVIEWED_BY_ADMIN',
      councilRegNo: clinic.council_reg_no,
    })
    setSelectedSlot(SLOTS[0])
    setConsultationMode('IN_CLINIC')
    setPaymentMode('CASH')
  }

  const handleDirectoryLocationChange = (next: SelectedLocation) => {
    setSelectedLocation(next)
    setSubmittedLocationQuery('')
  }

  const handleDirectoryLocationSubmit = (rawQuery: string) => {
    setSubmittedLocationQuery(rawQuery.trim())
    setDirectoryRequestVersion((version) => version + 1)
    setLocationEditorOpen(false)
  }

  const handleUseAllCities = () => {
    setSelectedLocation({
      state: '',
      district: '',
      taluka: '',
      city: '',
    })
    setSubmittedLocationQuery('')
    setLocationEditorOpen(false)
  }

  const handleDirectorySearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setDirectoryRequestVersion((version) => version + 1)
  }

  const handleToggleSuggestClinic = () => {
    setSuggestClinicOpen((open) => !open)
    setSuggestError('')
    setSuggestSuccessMessage('')
  }

  const handleSuggestClinicSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault()
    const mapsUrl = suggestGoogleMapsUrl.trim()
    setSuggestError('')
    setSuggestSuccessMessage('')
    if (!mapsUrl) {
      setSuggestError(t('Paste a Google Maps link.'))
      return
    }
    const body: Record<string, string> = {
      google_maps_url: mapsUrl,
    }
    const optionalFields: Array<[string, string]> = [
      ['clinic_name', suggestClinicName.trim()],
      ['city', suggestClinicCity.trim()],
      ['district', suggestClinicDistrict.trim()],
      ['state', suggestClinicState.trim()],
    ]
    for (const [key, value] of optionalFields) {
      if (value) body[key] = value
    }
    setSuggestSubmitting(true)
    try {
      const payload = await apiRequest<ApiDirectorySuggestClinicResponse>(
        '/doctors/india-directory/suggest/',
        {
          method: 'POST',
          role: 'PATIENT',
          body,
        }
      )
      const savedClinic = payload?.clinic
      if (
        !savedClinic ||
        typeof savedClinic.osm_id !== 'string' ||
        typeof savedClinic.name !== 'string'
      ) {
        throw new Error('Invalid clinic response')
      }
      setPublicMapClinics((current) => [
        savedClinic,
        ...current.filter((clinic) => clinic.osm_id !== savedClinic.osm_id),
      ])
      setSuggestSuccessMessage(
        payload.created === false
          ? t('Clinic already exists in the directory. Listing refreshed.')
          : `${savedClinic.name} ${t('was saved to the public directory.')}`
      )
      setSuggestGoogleMapsUrl('')
      setSuggestClinicName('')
      setSuggestClinicCity('')
      setSuggestClinicDistrict('')
      setSuggestClinicState('')
    } catch (error) {
      setSuggestError(
        error instanceof ApiError && error.status !== 0 && error.message
          ? error.message
          : t('Could not save this clinic. Try again.')
      )
    } finally {
      setSuggestSubmitting(false)
    }
  }

  const activeMember = selectedMemberId
    ? familyMembers.find((member) => member.id === selectedMemberId)
    : undefined
  const activeMemberId = selectedMemberId || selfProfile.id || activePatient.id
  const activeMemberName =
    activeMember?.full_name ||
    (selectedMemberId ? activePatient.full_name : selfProfile.full_name || activePatient.full_name) ||
    patientName
  const belongsToActiveMember = (record: MemberScopedRecord) =>
    recordBelongsToMember(record, activeMemberId, activeMemberName)
  const visibleReports = liveReports.filter(belongsToActiveMember)
  const visibleFiles = files.filter((file) =>
    belongsToActiveMember({ patient_id: file.patientId })
  )
  const visiblePrescriptions = livePrescriptions.filter(belongsToActiveMember)
  const visibleSlots = liveSlots.filter(belongsToActiveMember)
  const visibleAdvisedTests = liveAdvisedTests.filter(belongsToActiveMember)

  const consentsGranted =
    liveDoctors.length > 0
      ? consentRows.filter((row) => row.active).length
      : Number(consent.dr1) + Number(consent.dr2)
  const consentTotal = Math.max(1, consentRows.length)
  const activeConsultCount = visibleSlots.filter(
    (slot) => slot.queue_status === 'WAITING' || slot.queue_status === 'IN_CONSULT'
  ).length
  const activePrescriptionCount = visiblePrescriptions.filter(
    (rx) => rx.is_locked && rx.status !== 'VOIDED'
  ).length
  const bookingUpiUri = upiSlot?.clinic_upi_id
    ? `upi://pay?pa=${encodeURIComponent(upiSlot.clinic_upi_id)}&pn=${encodeURIComponent(upiSlot.clinic_name || 'Clinic')}&am=${upiSlot.fee_amount}&cu=INR`
    : ''

  const kpis = [
    {
      label: t('Health Records'),
      value: String(visibleFiles.length),
      hint: visibleFiles.length > 0 ? t('Encrypted vault uploads') : t('No uploaded reports'),
    },
    {
      label: t('Upcoming Consults'),
      value: String(activeConsultCount),
      hint: upcoming?.when ? upcoming.when : t('No upcoming consults'),
    },
    {
      label: t('Active Prescriptions'),
      value: String(activePrescriptionCount),
      hint:
        visiblePrescriptions.length > 0
          ? t('Live locked prescriptions')
          : t('No active prescriptions'),
    },
    {
      label: t('Consents Granted'),
      value: `${consentsGranted}/${consentTotal}`,
      hint: t('Doctor access control'),
    },
  ]

  const selectedVisibleReportForAi =
    (selectedReportForAi
      ? visibleReports.find((report) => report.id === selectedReportForAi.id)
      : undefined) || visibleReports[0]
  const selectedReportName = selectedVisibleReportForAi
    ? selectedVisibleReportForAi.file_name || selectedVisibleReportForAi.title
    : ''
  const summaryText = selectedVisibleReportForAi
    ? (aiTranslations[lang] ?? '').trim() || aiReview.summary.trim()
    : ''
  const hasAiSummary = Boolean(summaryText)
  const openReport = reportOpen
    ? visibleReports.find((report) => report.id === reportOpen.id)
    : undefined
  const openReportVerified = Boolean(
    openReport?.verified_at || openReport?.is_doctor_reviewed
  )
  const openReportDoctorName =
    openReport?.verified_by_doctor_name || openReport?.reviewed_by_name || ''

  const isPrimaryFamilyMember = (member: FamilyMember): boolean => {
    const relationship = (member.relationship_label ?? '').trim().toUpperCase()
    const memberName = normalizeFamilyMemberName(member.full_name)
    const selfName = normalizeFamilyMemberName(selfProfile.full_name)
    return (
      (Boolean(selfProfile.id) && member.id === selfProfile.id) ||
      relationship === 'SELF' ||
      (Boolean(memberName) && memberName === selfName)
    )
  }

  const visibleFamilyMembers = Array.from(
    familyMembers
      .filter((member) => !isPrimaryFamilyMember(member))
      .reduce((membersByKey, member) => {
        const key = familyMemberNameKey(member)
        if (!membersByKey.has(key)) membersByKey.set(key, member)
        return membersByKey
      }, new Map<string, FamilyMember>())
      .values()
  )

  const profileSwitcher = (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => void handleSelectFamilyMember('')}
        aria-pressed={!selectedMemberId}
        className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
          !selectedMemberId
            ? 'border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]'
            : 'border-slate-200 bg-white text-[#142D4E] hover:bg-slate-50'
        }`}
      >
        <span className="truncate">
          {selfProfile.full_name || patientName
            ? t('{name} (Self)', {
                name: selfProfile.full_name || patientName,
              })
            : patientName || t('Self')}
        </span>
        {!selectedMemberId && <span className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]" />}
      </button>
      {visibleFamilyMembers.map((member) => (
        <div key={member.id} className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleSelectFamilyMember(member.id)}
            aria-pressed={member.id === selectedMemberId}
            className={`flex min-w-0 flex-1 items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
              member.id === selectedMemberId
                ? 'border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]'
                : 'border-slate-200 bg-white text-[#142D4E] hover:bg-slate-50'
            }`}
          >
            <span className="truncate">{t('{name} ({relationship})', { name: member.full_name, relationship: t((member.relationship_label ?? 'SELF') as TranslationKey) })}</span>
            {member.id === selectedMemberId && <span className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setFamilyActionError('')
              setPendingDelete(member)
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600"
            aria-label={t('Delete family member')}
            title={t('Delete family member')}
          >
            {String.fromCharCode(215)}
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setFamilyActionError('')
          setFamilyAddOpen(true)
        }}
        disabled={familyAdding}
        className="flex w-full items-center justify-center rounded-lg border border-dashed border-[#0F766E]/50 px-2.5 py-2 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#0F766E]/5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        + {t('Add Family Member')}
      </button>
    </div>
  )

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900"
        >
          <p className="text-sm font-semibold">
            {t('Offline Clinic Mode • Last Synced: {time}', {
              time: lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : '',
            })}
          </p>
          <p className="mt-2 text-xs font-medium text-amber-800">
            {t('Connect to internet to upload or download files')}
          </p>
        </div>
      )}
      <PortalLayout activeTab={workspaceTab} setActiveTab={selectWorkspaceTab} tabs={TABS} role="Patient" profileSwitcher={profileSwitcher}>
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
      {workspaceTab === 'health' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t('Welcome back')}, {patientName}</h2>
            <p className="text-sm text-slate-500">
              
              {t("Here is your care snapshot for the selected family member.")}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-5"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  {t(kpi.label as TranslationKey)}
                </p>
                <p className="text-3xl font-bold text-[#142D4E] mt-2">{kpi.value}</p>
                <p className="text-xs text-slate-400 mt-1">
                  {kpi.hint}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => setView('report-doctor-issue')}
              className="rounded-xl bg-[#16A6A1] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
            >
              
              {t("Report Doctor Issue")}
            </button>
            <button
              onClick={() => setView('emergency-card')}
              className="rounded-xl border border-[#142D4E] px-5 py-2.5 text-sm font-semibold text-[#142D4E] transition-colors hover:bg-[#142D4E] hover:text-white"
            >
              
              {t("Open Emergency Card")}
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                {t('My Appointments & Refunds')}
              </h3>
              <span className="text-xs font-medium text-slate-500">
                {t('48-hour transparent refund window')}
              </span>
            </div>
            {visibleSlots.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-[#F8FAFC] px-4 py-5 text-sm text-slate-500">
                {t('No appointments or refunds for {name} yet.', {
                  name: activeMemberName,
                })}
              </p>
            ) : (
              <div className="space-y-3">
                {visibleSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#142D4E]">{slot.doctor_name}</p>
                        <p className="text-xs text-slate-500">
                          {slot.doctor_specialty} | {slot.clinic_name || t('Clinic')} |{' '}
                          {formatLiveDate(slot.slot_time)}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          {slot.token_number && (
                            <span
                              title={t('Token')}
                              className="rounded-full bg-[#16A6A1]/10 px-2 py-0.5 font-mono font-bold text-[#0F766E]"
                            >
                              {slot.token_number}
                            </span>
                          )}
                          <span
                            className={
                              slot.consultation_mode === 'TELE_CONSULT'
                                ? 'rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700'
                                : 'rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700'
                            }
                          >
                            {consultationModeLabel(slot.consultation_mode)}
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 ring-1 ring-slate-200">
                            {tStatus(slot.queue_status)}
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 ring-1 ring-slate-200">
                            {tStatus(slot.payment_status)}
                          </span>
                          <span className="font-semibold text-[#142D4E]">
                            {'\u20B9'}{slot.fee_amount}
                          </span>
                          {slot.refund_status !== 'NONE' && (
                            <span
                              className={
                                slot.refund_status === 'REFUNDED'
                                  ? 'rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700'
                                  : slot.refund_status === 'REJECTED'
                                    ? 'rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700'
                                    : 'rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700'
                              }
                            >
                              {tStatus(slot.refund_status)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        {slot.refund_eligible && (
                          <button
                            type="button"
                            onClick={() => openRefund(slot)}
                            className="rounded-xl border border-[#16A6A1] px-3 py-2 text-xs font-semibold text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10"
                          >
                            {t('Request Refund')}
                          </button>
                        )}
                        {(slot.refund_status === 'REQUESTED' ||
                          slot.refund_status === 'ESCALATED') && (
                          <p className="mt-1 text-[11px] font-medium text-amber-700">
                            {t('Refund pending for {hours}h', {
                              hours: slot.refund_elapsed_hours ?? 0,
                            })}
                          </p>
                        )}
                        {slot.refund_status === 'REFUNDED' && slot.refund_utr && (
                          <p className="mt-1 text-[11px] font-medium text-emerald-700">
                            {t('Refund UTR:')} {slot.refund_utr}
                          </p>
                        )}
                      </div>
                    </div>
                    {slot.refund_status === 'REQUESTED' && (
                      <p className="mt-2 text-[11px] text-slate-500">
                        {t('The clinic must settle or reject this refund within 48 hours, or Super Admin will review it automatically.')}
                      </p>
                    )}
                    {slot.refund_status === 'ESCALATED' && (
                      <p className="mt-2 text-[11px] text-amber-700">
                        {t('This refund crossed 48 hours and is now with Super Admin.')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  {t("Upcoming Audio Consult")}
                </h3>
                {upcoming && (
                  <span className="text-xs font-medium bg-[#16A6A1]/10 text-[#142D4E] rounded-full px-2.5 py-1">
                    {t(upcoming.when as TranslationKey)}
                  </span>
                )}
              </div>
              {upcoming ? (
                <>
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl bg-[#16A6A1]/10 flex items-center justify-center flex-shrink-0">
                      <GravixLogo variant="light" size="sm" width={20} height={20} />
                    </div>
                    <div>
                      <p className="font-semibold text-[#142D4E]">{upcoming.doctor}</p>
                      <p className="text-sm text-slate-500">{upcoming.specialty}</p>
                      <p className="text-xs text-slate-400 mt-1">
                        {t("15-minute audio consultation • joining link appears 5 minutes before the slot")}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setPrepDone(true)
                      addAudit(`Mic and speaker check completed for consult with ${upcoming.doctor}`)
                    }}
                    className="mt-5 w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                  >
                    {t("Run Mic & Speaker Check")}
                  </button>
                  {prepDone && (
                    <p className="mt-3 text-xs text-[#16A6A1] font-medium">
                      {t("Device check complete — you are ready for")} {upcoming.doctor}.
                    </p>
                  )}
                </>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-200 bg-[#F8FAFC] px-4 py-5 text-sm text-slate-500">
                  {t('No upcoming consultations for {name} yet.', {
                    name: activeMemberName,
                  })}
                </p>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
                
                {t("Mini Emergency QR")}
              </h3>
              <div className="flex items-center gap-5">
                <svg
                  width="88"
                  height="88"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#16A6A1"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <path d="M14 14h3v3h-3zM20 14v2M20 20h-2M14 20v1" />
                </svg>
                <div className="text-sm space-y-1">
                  <p>
                    <span className="text-slate-500">{t("Blood group:")}</span>{' '}
                    <span className="font-semibold text-[#142D4E]">
                      {bloodGroup || t('Not recorded')}
                    </span>
                  </p>
                  <p>
                    <span className="text-slate-500">{t("Allergies:")}</span>{' '}
                    <span className="font-semibold text-[#142D4E]">
                      {allergies || t('Not recorded')}
                    </span>
                  </p>
                  <p className="text-xs text-slate-400">
                    
                    {t("Scannable by first responders.")}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setView('emergency-card')}
                className="mt-5 w-full rounded-xl border border-[#16A6A1] text-[#16A6A1] text-sm font-semibold py-2.5 hover:bg-[#16A6A1]/10 transition-colors"
              >
                
                {t("Open Emergency Card")}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
              
              {t("Recent Activity")}
            </h3>
            {audit.length === 0 ? (
              <p className="text-sm text-slate-500">
                {t('No recent activity for {name} yet.', { name: activeMemberName })}
              </p>
            ) : (
              <ul className="space-y-3">
                {audit.slice(0, 3).map((entry, index) => (
                  <li key={`${entry.time}-${index}`} className="flex items-start gap-3 text-sm">
                    <span className="mt-1.5 w-2 h-2 rounded-full bg-[#16A6A1] flex-shrink-0" />
                    <span className="text-slate-600">{entry.action}</span>
                    <span className="ml-auto text-xs text-slate-400 whitespace-nowrap">
                      {entry.time}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {workspaceTab === 'health' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Health Vault")}</h2>
            <p className="text-sm text-slate-500">
              {t('Upload reports as PDF, JPG or PNG up to 10 MB for the selected family member.')}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
              
              {t("Upload Medical Report")}
            </h3>
            {visibleAdvisedTests.length > 0 && (
              <div className="mb-4">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t("Link an advised test (optional)")}
                </label>
                <select
                  value={advisedTestId}
                  onChange={(event) => setAdvisedTestId(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                >
                  <option value="">{t("No advised test — standalone report")}</option>
                  {visibleAdvisedTests
                    .filter((test) => test.status !== 'FULFILLED')
                    .map((test) => (
                      <option key={test.id} value={test.id}>
                        {test.test_name} — {test.status_display}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-[#F3F6FA] px-6 py-10 cursor-pointer hover:border-[#16A6A1] transition-colors">
              <span className="text-sm font-medium text-[#142D4E]">
                {uploading ? t("Uploading securely…") : t("Choose a file to upload")}
              </span>
              <span className="text-xs text-slate-500">{t("PDF • JPG • PNG — maximum 10 MB")}</span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={handleUpload}
                disabled={uploading || !isOnline}
                title={t('Connect to internet to upload or download files')}
                className="sr-only"
              />
            </label>
            {uploadError && (
              <div
                role="alert"
                className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3"
              >
                <p className="text-sm font-medium text-red-700">
                  {t(uploadError as TranslationKey)}
                </p>
                <button
                  type="button"
                  onClick={() => setUploadError('')}
                  aria-label={t("Dismiss upload error")}
                  className="shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold text-red-600 transition-colors hover:bg-red-100"
                >
                  
                  {t("Dismiss")}
                </button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
              
              {t('Uploaded Reports ({count})', { count: visibleFiles.length })}
            </h3>
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[600px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-4">{t("File")}</th>
                    <th className="py-2 pr-4">{t("Type")}</th>
                    <th className="py-2 pr-4">{t("Size")}</th>
                    <th className="py-2 pr-4">{t("Uploaded")}</th>
                    <th className="py-2">{t("Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFiles.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                        {t('No reports uploaded for {name} yet', {
                          name: activeMemberName,
                        })}
                      </td>
                    </tr>
                  ) : (
                    visibleFiles.map((file) => (
                    <tr key={file.id} className="border-b border-slate-100">
                      <td className="py-3 pr-4 font-medium text-[#142D4E]">{file.name}</td>
                      <td className="py-3 pr-4">{file.type}</td>
                      <td className="py-3 pr-4">{file.sizeKb}  {t("KB")}</td>
                      <td className="py-3 pr-4">{file.date}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setReportBlobError('')
                              setReportOpen(file)
                            }}
                            className="text-sm font-semibold text-[#16A6A1] hover:underline"
                          >
                            {t("View Report")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSummarizeReport(file)}
                            disabled={regenerateSubmitting || !isOnline}
                            className={
                              regenerateSubmitting || !isOnline
                                ? 'text-sm font-semibold text-slate-400 cursor-not-allowed'
                                : 'text-sm font-semibold text-[#142D4E] hover:text-[#16A6A1] hover:underline'
                            }
                          >
                            {t('Summarize with AI')}
                          </button>
                        </div>
                      </td>
                    </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {reportOpen && (
            <div className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto mx-3 p-6">
                <h3 className="text-xl font-bold text-[#142D4E]">{t("Report —")} {reportOpen.name}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {openReport?.report_type || reportOpen.type} • {openReport?.patient_name || activeMemberName} •{' '}
                  {openReport?.created_at ? formatLiveDate(openReport.created_at) : reportOpen.date}
                </p>
                <div className="mt-4 rounded-xl bg-[#F3F6FA] p-4 text-sm space-y-2">
                  <p>
                    <span className="font-semibold">{t("File:")}</span>{' '}
                    {openReport?.file_name || reportOpen.name}
                  </p>
                  <p>
                    <span className="font-semibold">{t("Patient:")}</span>{' '}
                    {openReport?.patient_name || activeMemberName}
                  </p>
                  {openReport?.title && (
                    <p>
                      <span className="font-semibold">{t("Title:")}</span> {openReport.title}
                    </p>
                  )}
                  <p>
                    <span className="font-semibold">{t("Status:")}</span>{' '}
                    {openReport ? (
                      openReportVerified ? (
                        <span className="font-semibold text-emerald-700">
                          {t("Verified by Dr. {name}", { name: openReportDoctorName })}
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700">
                          {t("Pending Doctor Review — Assistive AI Draft Only")}
                        </span>
                      )
                    ) : (
                      <span className="font-semibold text-slate-600">
                        {t("Uploaded file — report details load when you are online")}
                      </span>
                    )}
                  </p>
                  {openReportVerified && (
                    openReport?.doctor_verification_note ||
                    openReport?.doctor_clinical_note
                  ) && (
                    <p>
                      <span className="font-semibold">
                        {t("Doctor's Verification Note")}:
                      </span>{' '}
                      {openReport?.doctor_verification_note ||
                        openReport?.doctor_clinical_note}
                    </p>
                  )}
                </div>
                <p className="mt-3 text-xs text-amber-600 font-medium">{t('ai.disclaimer')}</p>
                {reportBlobError && (
                  <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {t(reportBlobError as TranslationKey)}
                  </p>
                )}
                <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                  {reportOpen.fileUrl && (
                    <>
                      <button
                        onClick={async () => {
                          setReportBlobError('')
                          try {
                            const url = await fetchProtectedBlob(reportOpen.fileUrl ?? '', {
                              role: 'PATIENT',
                              patientId: selectedMemberId || selfProfile.id || undefined,
                            })
                            window.open(url, '_blank', 'noopener,noreferrer')
                          } catch (error) {
                            setReportBlobError(
                              error instanceof ApiError
                                ? error.message
                                : 'Could not load the protected report file.'
                            )
                          }
                        }}
                        className="w-full rounded-xl border border-[#16A6A1] text-[#16A6A1] text-sm font-semibold py-2.5 hover:bg-[#16A6A1]/10 transition-colors"
                      >
                        
                        {t("Open Protected File")}
                      </button>
                      <button
                        disabled={!isOnline}
                        onClick={async () => {
                          setReportBlobError('')
                          try {
                            await downloadProtectedFile(reportOpen.fileUrl ?? '', reportOpen.name, {
                              role: 'PATIENT',
                              patientId: selectedMemberId || selfProfile.id || undefined,
                            })
                          } catch (error) {
                            setReportBlobError(
                              error instanceof ApiError
                                ? error.message
                                : 'Could not download the protected report file.'
                            )
                          }
                        }}
                        className="w-full rounded-xl bg-[#142D4E] text-white text-sm font-semibold py-2.5 hover:bg-[#0f233d] transition-colors"
                      >
                        
                        {t("Download")}
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setReportOpen(null)}
                    className="w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                  >
                    
                    {t("Close Report")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {workspaceTab === 'health' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-[#142D4E]">{t('ai.title')}</h2>
              <p className="text-sm text-slate-500">
                {t('AI summaries for {name}', { name: activeMemberName })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-500">{regenerateLeft}{t("/2 left")}</span>
              <button
                onClick={() => void handleRegenerate()}
                disabled={
                  !selectedVisibleReportForAi ||
                  regenerateLeft === 0 ||
                  regenerateSubmitting ||
                  !isOnline
                }
                aria-busy={regenerateSubmitting}
                className={
                  !selectedVisibleReportForAi ||
                  regenerateLeft === 0 ||
                  regenerateSubmitting ||
                  !isOnline
                    ? 'rounded-xl bg-slate-200 text-slate-400 text-sm font-semibold px-4 py-2 cursor-not-allowed'
                    : 'rounded-xl bg-[#16A6A1] text-white text-sm font-semibold px-4 py-2 hover:bg-[#128A86] transition-colors'
                }
              >
                {regenerateSubmitting ? t("Regenerating…") : t('ai.regenerate')}
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bg-white rounded-2xl border border-slate-200 border-b-4 border-b-[#142D4E] shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500 mb-3">
                {t("Original Report")}
              </h3>
              {selectedVisibleReportForAi ? (
                <div className="space-y-2 text-sm text-slate-600">
                  <p>
                    <span className="font-semibold">{t('File:')}</span>{' '}
                    {selectedVisibleReportForAi.file_name || selectedVisibleReportForAi.title}
                  </p>
                  <p>
                    <span className="font-semibold">{t('Patient:')}</span>{' '}
                    {selectedVisibleReportForAi.patient_name || activeMemberName}
                  </p>
                  <p>
                    <span className="font-semibold">{t('Report type:')}</span>{' '}
                    {selectedVisibleReportForAi.report_type || t('Report')}
                  </p>
                  <p>
                    <span className="font-semibold">{t('Uploaded:')}</span>{' '}
                    {formatLiveDate(selectedVisibleReportForAi.created_at)}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  {t('No reports uploaded for {name} yet', {
                    name: activeMemberName,
                  })}
                </p>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 border-b-4 border-b-[#16A6A1] shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-3">
                {t("Plain-Language AI Summary")}
              </h3>
              {!selectedVisibleReportForAi ? (
                <p className="text-sm text-slate-500">
                  {t('No AI summaries for {name} yet.', { name: activeMemberName })}
                </p>
              ) : !hasAiSummary ? (
                <>
                  <p className="mb-3 break-all text-xs font-semibold text-[#16A6A1]">
                    {t('AI Summary for {filename}', { filename: selectedReportName })}
                  </p>
                  <p className="text-sm leading-relaxed text-slate-600">
                    {t('No AI summary has been generated for this report yet.')}
                  </p>
                </>
              ) : (
                <>
                  <p className="mb-3 break-all text-xs font-semibold text-[#16A6A1]">
                    {t('AI Summary for {filename}', { filename: selectedReportName })}
                  </p>
                  <p className="text-sm leading-relaxed text-slate-600">{summaryText}</p>
                  {aiReview.status === 'APPROVED' ? (
                    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                      <span className="text-xs font-semibold text-emerald-800">
                        {t("Verified by Dr. {name}", { name: aiReview.doctorName })}
                      </span>
                      {aiReview.approvedAt && (
                        <span className="ml-2 text-xs text-emerald-700">
                          {formatAiReviewDate(aiReview.approvedAt)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                      <span className="text-xs font-semibold text-amber-800">
                        {t("Pending Doctor Review — Assistive AI Draft Only")}
                      </span>
                    </div>
                  )}
                  {aiReview.status === 'APPROVED' && aiReview.doctorNote.trim() && (
                    <div className="mt-3 rounded-xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#16A6A1]">
                        {t("Doctor's Verification Note")}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">
                        {aiReview.doctorNote}
                      </p>
                      {aiReview.approvedAt && (
                        <p className="mt-2 text-xs text-slate-400">
                          {t("Signed by")} {aiReview.doctorName} • {formatAiReviewDate(aiReview.approvedAt)}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-bold text-amber-700">{t('ai.disclaimer')}</p>
                <p className="text-xs text-amber-700/80 mt-1">
                  This summary is generated by AI for education only. It does not diagnose or
                  treat any condition. Always consult your doctor for medical decisions.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {workspaceTab === 'book' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-[#142D4E]">
                {t('Find Doctors & QR Walk-in')}
              </h2>
              <p className="text-sm text-slate-500">
                Filter by system of medicine, book a 15-minute slot, or check in by scanning the
                clinic QR.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="rounded-xl bg-[#142D4E] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0f233d]"
            >
              {t('Scan Clinic QR')}
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Showing Clinics for:')}
                </p>
                <p className="mt-1 text-base font-bold text-[#142D4E]">
                  {directoryLocationLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseAllCities}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#16A6A1]"
                >
                  {t('Use All Cities')}
                </button>
                <button
                  type="button"
                  onClick={() => setLocationEditorOpen((open) => !open)}
                  aria-expanded={locationEditorOpen}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#16A6A1]"
                >
                  {t('Change Location')}
                </button>
              </div>
            </div>

            {locationEditorOpen && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <LocationPicker
                  value={selectedLocation}
                  onChange={handleDirectoryLocationChange}
                  onSubmit={handleDirectoryLocationSubmit}
                  idPrefix="patient-directory-location"
                />
              </div>
            )}

            <div className="mt-4 border-t border-slate-100 pt-4">
              <label
                htmlFor="clinic-directory-search"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                {t('Search by PIN, City, Village, State, Specialty, Doctor or Clinic...')}
              </label>
              <form
                onSubmit={handleDirectorySearchSubmit}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  id="clinic-directory-search"
                  type="search"
                  value={directorySearch}
                  onChange={(event) => setDirectorySearch(event.target.value)}
                  placeholder={t('Search by PIN, City, Village, State, Specialty, Doctor or Clinic...')}
                  className="w-full flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#16A6A1] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                >
                  {t('Find Clinics')}
                </button>
              </form>
              <div className="mt-3 flex flex-wrap gap-2">
                {DIRECTORY_SYSTEM_FILTERS.map((option) => {
                  const selected = system === option.code
                  return (
                    <button
                      key={option.code}
                      type="button"
                      onClick={() => setSystem(option.code)}
                      aria-pressed={selected}
                      className={
                        selected
                          ? 'rounded-full bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white'
                          : 'rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-[#16A6A1]'
                      }
                    >
                      {t(option.label as TranslationKey)}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  {t('Missing a clinic? Paste its Google Maps link to add it to the directory.')}
                </p>
                <button
                  type="button"
                  onClick={handleToggleSuggestClinic}
                  aria-expanded={suggestClinicOpen}
                  aria-controls="directory-suggest-clinic-drawer"
                  className="rounded-xl border border-[#16A6A1] px-4 py-2 text-sm font-semibold text-[#0F766E] transition-colors hover:bg-[#16A6A1]/10"
                >
                  {t('Add / Suggest Missing Clinic via Google Maps Link')}
                </button>
              </div>
              {suggestClinicOpen && (
                <div
                  id="directory-suggest-clinic-drawer"
                  className="mt-4 rounded-2xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-4"
                >
                  <form onSubmit={handleSuggestClinicSubmit} className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-[#142D4E]">
                          {t('Save a Clinic from Google Maps')}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600">
                          {t('Paste a Google Maps link to save a real clinic permanently in the public directory.')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSuggestClinicOpen(false)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#0F766E]"
                      >
                        {t('Close')}
                      </button>
                    </div>
                    <div>
                      <label
                        htmlFor="suggest-clinic-maps-url"
                        className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                      >
                        {t('Google Maps Link')}
                      </label>
                      <input
                        id="suggest-clinic-maps-url"
                        type="text"
                        inputMode="url"
                        autoComplete="url"
                        required
                        value={suggestGoogleMapsUrl}
                        onChange={(event) => setSuggestGoogleMapsUrl(event.target.value)}
                        placeholder="https://maps.app.goo.gl/... or https://www.google.com/maps/place/..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                      />
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        {t('Supports maps.app.goo.gl share links and full google.com/maps/place links.')}
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-3">
                        <label
                          htmlFor="suggest-clinic-name"
                          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {t('Clinic Name (optional)')}
                        </label>
                        <input
                          id="suggest-clinic-name"
                          type="text"
                          value={suggestClinicName}
                          onChange={(event) => setSuggestClinicName(event.target.value)}
                          placeholder={t('Clinic Name')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="suggest-clinic-city"
                          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {t('City / Village (optional)')}
                        </label>
                        <input
                          id="suggest-clinic-city"
                          type="text"
                          value={suggestClinicCity}
                          onChange={(event) => setSuggestClinicCity(event.target.value)}
                          placeholder={t('City / Village (optional)')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="suggest-clinic-district"
                          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {t('District (optional)')}
                        </label>
                        <input
                          id="suggest-clinic-district"
                          type="text"
                          value={suggestClinicDistrict}
                          onChange={(event) => setSuggestClinicDistrict(event.target.value)}
                          placeholder={t('District (optional)')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="suggest-clinic-state"
                          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {t('State (optional)')}
                        </label>
                        <input
                          id="suggest-clinic-state"
                          type="text"
                          value={suggestClinicState}
                          onChange={(event) => setSuggestClinicState(event.target.value)}
                          placeholder={t('State (optional)')}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {t('Optional fields help place the clinic. Leave blank to auto-detect from the link.')}
                    </p>
                    {suggestError && (
                      <p
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                      >
                        {suggestError}
                      </p>
                    )}
                    {suggestSuccessMessage && (
                      <p
                        role="status"
                        className="rounded-xl border border-[#16A6A1]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0F766E]"
                      >
                        {suggestSuccessMessage}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={suggestSubmitting}
                        className="rounded-xl bg-[#16A6A1] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {suggestSubmitting
                          ? t('Saving...')
                          : t('Save Clinic to Directory')}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            {(indiaDirectoryLoading || indiaDirectoryError) && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                {indiaDirectoryLoading && (
                  <span className="font-medium text-slate-500">
                    {t('Loading clinics near you…')}
                  </span>
                )}
                {indiaDirectoryError && (
                  <span role="alert" className="font-medium text-red-600">
                    {indiaDirectoryError}
                  </span>
                )}
              </div>
            )}
          </div>

          <section className="space-y-3">
            <div>
              <h3 className="text-lg font-bold text-[#142D4E]">
                {t('GRAVIX TECH Verified Clinics')}
              </h3>
              <p className="text-xs text-slate-500">
                {t('Verified clinics matching your location')}
              </p>
            </div>
            {verifiedClinics.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500">
                {indiaDirectoryLoading
                  ? t('Loading clinics near you…')
                  : t('No verified clinics found in this location yet.')}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {verifiedClinics.map((clinic) => (
                  <div
                    key={clinic.id}
                    className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-base font-bold text-[#142D4E]">
                          {clinic.clinic_name}
                        </h4>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#142D4E]">
                          <span>{clinic.doctor_name}</span>
                          <CouncilVerifiedBadge
                            verificationStatus="DOCUMENTS_REVIEWED_BY_ADMIN"
                            councilRegNo={clinic.council_reg_no}
                          />
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">{clinic.specialty}</p>
                      </div>
                      <span className="whitespace-nowrap rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-[10px] font-bold text-[#0F766E]">
                        {t('Live verified clinic')}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-slate-700">{clinic.address}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatClinicLocation([
                        clinic.city,
                        clinic.taluka,
                        clinic.district,
                        clinic.state,
                      ])}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                        {directorySystemLabel(clinic.medical_system)}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {t('Council Registration')}: {clinic.council_reg_no}
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleBookVerifiedClinic(clinic)}
                        className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
                      >
                        {t('Book 15-Min Slot')}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/c/${clinic.slug}`)}
                        className="rounded-xl border border-[#16A6A1] px-4 py-2 text-sm font-semibold text-[#0F766E] transition-colors hover:bg-[#16A6A1]/10"
                      >
                        {t('Open Clinic Portal')}
                      </button>
                      {clinic.google_maps_url && (
                        <a
                          href={clinic.google_maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#0F766E]"
                        >
                          {t('Open in Google Maps')}
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-lg font-bold text-[#142D4E]">
                {t('All-India Clinics & Hospitals Directory')}
              </h3>
              <p className="text-xs text-slate-500">
                {t('Verified and public clinic listings across India')}
              </p>
            </div>
            {publicMapClinics.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500">
                {indiaDirectoryLoading
                  ? t('Loading clinics near you…')
                  : t('No public clinics found in this location yet.')}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {publicMapClinics.map((clinic) => {
                  const isCatalogClinic = clinic.source === 'catalog'
                  const isGoogleLiveClinic = clinic.source === 'google_places'
                  const isGoogleMapsSavedClinic =
                    clinic.source === 'GOOGLE_MAPS_LINK'
                  const isGoogleSourcedClinic =
                    isGoogleLiveClinic || isGoogleMapsSavedClinic
                  const cardTone = isCatalogClinic
                    ? 'border-slate-200'
                    : isGoogleSourcedClinic
                      ? 'border-[#16A6A1]/40'
                      : 'border-amber-200'
                  const badgeTone = isCatalogClinic
                    ? 'bg-slate-100 text-slate-700'
                    : isGoogleSourcedClinic
                      ? 'bg-[#16A6A1]/10 text-[#0F766E]'
                      : 'bg-amber-50 text-amber-700'
                  const badgeLabel = isCatalogClinic
                    ? t('Public Directory Listing')
                    : isGoogleLiveClinic
                      ? t('Live Google Maps Listing')
                      : isGoogleMapsSavedClinic
                        ? t('Saved from Google Maps')
                        : t('Unverified Public Listing • Online Booking Not Active')
                  return (
                    <div
                      key={clinic.osm_id}
                      className={`flex flex-col rounded-2xl border ${cardTone} bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-base font-bold text-[#142D4E]">
                            {clinic.name}
                          </h4>
                          {clinic.specialty && (
                            <p className="mt-0.5 text-xs font-semibold text-[#0F766E]">
                              {clinic.specialty}
                            </p>
                          )}
                        </div>
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ${badgeTone}`}
                        >
                          {badgeLabel}
                        </span>
                      </div>
                      <p className="mt-3 text-sm text-slate-700">{clinic.address}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatClinicLocation([
                          clinic.city,
                          clinic.taluka,
                          clinic.district,
                          clinic.state,
                        ])}
                      </p>
                      <div className="mt-2">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                          {directorySystemLabel(clinic.medical_system)}
                        </span>
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {clinic.google_maps_url && (
                          <a
                            href={clinic.google_maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#0F766E]"
                          >
                            {t('Open in Google Maps')}
                          </a>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {exactGoogleMapsHref && typedDirectoryQuery && (
            <section
              aria-label={t('Search on Google Maps')}
              className="rounded-2xl border border-[#142D4E] bg-[#142D4E] p-5 text-white shadow-[0_10px_30px_rgba(20,45,78,0.18)]"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7DD3CE]">
                    {t('Exact Google Maps Search')}
                  </p>
                  <h3 className="mt-1 text-lg font-bold leading-snug">
                    {t('Search')} &lsquo;{typedDirectoryQuery}&rsquo;{' '}
                    {t('Directly on Google Maps')}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-200">
                    {t('Open this exact clinic name and location directly in Google Maps for the closest match.')}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-[#B7E4E2]">
                    {t('Location')}: {directoryLocationLabel}
                  </p>
                </div>
                <a
                  href={exactGoogleMapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#142D4E] transition-colors hover:bg-[#E6FAF8]"
                >
                  {t('Search on Google Maps')}
                </a>
              </div>
            </section>
          )}

          {bookingMessage && (
            <div className="rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3 text-sm text-[#142D4E] flex items-start justify-between gap-3">
              <span>{t(bookingMessage as TranslationKey)}</span>
              <button
                onClick={() => setBookingMessage('')}
                className="text-xs font-bold text-[#16A6A1]"
              >
                
                {t("Dismiss")}
              </button>
            </div>
          )}

          {bookingDoctor && (
            <div className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto mx-3 p-6">
                <h3 className="text-xl font-bold text-[#142D4E]">{t("Book 15-Min Slot")}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
                  {bookingDoctor.name}
                  <CouncilVerifiedBadge
                    verificationStatus={bookingDoctor.verificationStatus}
                    councilRegNo={bookingDoctor.councilRegNo}
                  />
                  <span>• {bookingDoctor.specialty}</span>
                </p>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mt-4 mb-2">
                  {t('Choose consultation mode')}
                </p>
                <div
                  className="grid grid-cols-2 gap-2"
                  role="radiogroup"
                  aria-label={t('Consultation mode')}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={consultationMode === 'IN_CLINIC'}
                    onClick={() => setConsultationMode('IN_CLINIC')}
                    className={
                      consultationMode === 'IN_CLINIC'
                        ? 'rounded-xl border border-[#16A6A1] bg-[#16A6A1]/10 px-3 py-2 text-left text-sm font-semibold text-[#142D4E]'
                        : 'rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {t('In-Clinic Visit')}
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                      {t('Visit the clinic in person')}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={consultationMode === 'TELE_CONSULT'}
                    onClick={() => setConsultationMode('TELE_CONSULT')}
                    className={
                      consultationMode === 'TELE_CONSULT'
                        ? 'rounded-xl border border-[#16A6A1] bg-[#16A6A1]/10 px-3 py-2 text-left text-sm font-semibold text-[#142D4E]'
                        : 'rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {t('Online Tele-Consult (Ghar Baithe)')}
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                      {t('Consult from home')}
                    </span>
                  </button>
                </div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mt-5 mb-2">
                  {t("Choose a time slot")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {SLOTS.map((slot) => (
                    <button
                      key={slot}
                      onClick={() => setSelectedSlot(slot)}
                      className={
                        selectedSlot === slot
                          ? 'rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2 min-h-[40px]'
                          : 'rounded-xl border border-slate-200 text-slate-600 text-sm font-medium py-2 min-h-[40px] hover:border-[#16A6A1]'
                      }
                    >
                      {slot}
                    </button>
                  ))}
                </div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mt-5 mb-2">
                  {t('Choose payment method')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMode('CASH')}
                    className={
                      paymentMode === 'CASH'
                        ? 'rounded-xl border border-[#16A6A1] bg-[#16A6A1]/10 px-3 py-2 text-left text-sm font-semibold text-[#142D4E]'
                        : 'rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {t('Pay at Clinic (Cash)')}
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                      {t('Pay at the front desk')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('UPI')}
                    className={
                      paymentMode === 'UPI'
                        ? 'rounded-xl border border-[#16A6A1] bg-[#16A6A1]/10 px-3 py-2 text-left text-sm font-semibold text-[#142D4E]'
                        : 'rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {t('Pay via UPI')}
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                      {t('0% commission • Direct to clinic')}
                    </span>
                  </button>
                </div>
                <div className="mt-5 flex gap-3">
                  <button
                    onClick={() => setBookingDoctor(null)}
                    className="flex-1 rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold py-2.5"
                  >
                    
                    {t("Cancel")}
                  </button>
                  <button
                    onClick={confirmBooking}
                    disabled={bookingSubmitting}
                    aria-busy={bookingSubmitting}
                    className="flex-1 rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {bookingSubmitting ? t("Booking…") : t("Confirm Booking")}
                  </button>
                </div>
              </div>
            </div>
          )}

          {upiSlot && (
            <div className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto mx-3 p-6">
                <h3 className="text-xl font-bold text-[#142D4E]">
                  {t('Clinic UPI QR')}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {t(
                    'Pay ₹{amount} directly to {clinic} using the clinic UPI QR.',
                    {
                      amount: upiSlot.fee_amount,
                      clinic: upiSlot.clinic_name || t('the clinic'),
                    }
                  )}
                </p>
                {bookingUpiUri ? (
                  <div className="mt-5 flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-4">
                    <QRCodeSVG value={bookingUpiUri} size={180} level="M" />
                    <p className="mt-3 text-xs font-semibold text-[#142D4E]">
                      {t('Scan this QR in any UPI app')}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                      {upiSlot.clinic_upi_id}
                    </p>
                    <p className="mt-2 text-sm font-bold text-[#142D4E]">
                      ₹{upiSlot.fee_amount}
                    </p>
                  </div>
                ) : (
                  <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800">
                    {t('UPI QR is not configured for this clinic. Please pay at the clinic.')}
                  </p>
                )}
                <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Enter 12-digit UTR')}
                  <input
                    value={upiUtr}
                    onChange={(event) =>
                      setUpiUtr(event.target.value.replace(/\D/g, '').slice(0, 12))
                    }
                    inputMode="numeric"
                    maxLength={12}
                    placeholder="123456789012"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  {t('The 12-digit UTR is shown in your UPI app after payment.')}
                </p>
                {upiError && (
                  <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700">
                    {upiError}
                  </p>
                )}
                <div className="mt-5 flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setUpiSlot(null)
                      setBookingMessage(
                        t('UPI payment pending. Show your UTR at the clinic front desk.')
                      )
                    }}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-600"
                  >
                    {t('Close')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitUpiUtr()}
                    disabled={upiSubmitting}
                    className="flex-1 rounded-xl bg-[#16A6A1] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {upiSubmitting ? t('Submitting…') : t('Submit UTR')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {refundSlot && (
            <div className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto mx-3 p-6">
                <h3 className="text-xl font-bold text-[#142D4E]">
                  {t('Request Refund')}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {t('{doctor} | {amount}', {
                    doctor: refundSlot.doctor_name,
                    amount: `\u20B9${refundSlot.fee_amount}`,
                  })}
                </p>
                <p className="mt-3 rounded-xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-3 text-xs text-[#142D4E]">
                  {t('The clinic must settle this refund within 48 hours. After that it is automatically escalated to Super Admin.')}
                </p>
                <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Refund reason')}
                  <select
                    value={refundReason}
                    onChange={(event) => setRefundReason(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                  >
                    {REFUND_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {t(reason as TranslationKey)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Your refund UPI ID')}
                  <input
                    value={refundUpi}
                    onChange={(event) => setRefundUpi(event.target.value)}
                    placeholder="name@bank"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  {t('The clinic will send the refund to this UPI ID and provide a 12-digit refund UTR.')}
                </p>
                {refundError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700"
                  >
                    {refundError}
                  </p>
                )}
                <div className="mt-5 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setRefundSlot(null)}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-600"
                  >
                    {t('Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitRefundRequest()}
                    disabled={refundSubmitting}
                    className="flex-1 rounded-xl bg-[#16A6A1] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {refundSubmitting ? t('Submitting...') : t('Submit Refund Request')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {qrOpen && (
            <div className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto mx-3 p-6 text-center">
                <h3 className="text-xl font-bold text-[#142D4E]">{t("Scan Clinic QR")}</h3>
                {qrStage === 'idle' && (
                  <>
                    <svg
                      width="96"
                      height="96"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#16A6A1"
                      strokeWidth="1.6"
                      className="mx-auto mt-4"
                      aria-hidden="true"
                    >
                      <rect x="3" y="3" width="7" height="7" rx="1" />
                      <rect x="14" y="3" width="7" height="7" rx="1" />
                      <rect x="3" y="14" width="7" height="7" rx="1" />
                      <path d="M14 14h3v3h-3zM20 14v2M20 20h-2M14 20v1" />
                    </svg>
                    <p className="text-sm text-slate-500 mt-3">
                      Point your camera at the QR code at the clinic reception to check in as a
                      walk-in patient.
                    </p>
                    {qrError && (
                      <p
                        role="alert"
                        className="mt-3 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700"
                      >
                        {qrError}
                      </p>
                    )}
                    <button
                      onClick={startQrScan}
                      className="mt-5 w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                    >
                      
                      {t("Simulate Scan")}
                    </button>
                  </>
                )}
                {qrStage === 'scanning' && (
                  <>
                    <div className="mx-auto mt-6 h-16 w-16 rounded-full border-4 border-[#16A6A1]/20 border-t-[#16A6A1] animate-spin" />
                    <p className="text-sm text-slate-600 mt-4 font-medium">
                      
                      {t("Scanning QR and contacting clinic terminal…")}
                    </p>
                  </>
                )}
                {qrStage === 'done' && (
                  <>
                    <div className="mx-auto mt-4 w-14 h-14 rounded-full bg-[#16A6A1] text-white flex items-center justify-center text-2xl font-bold">
                      </div>
                    <p className="text-sm font-semibold text-[#142D4E] mt-3">
                      {t('Check-in successful — token')}{' '}
                      <span className="font-mono text-base">{queueToken}</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Please take a seat. You are in the live walk-in queue and will be called in
                      arrival order.
                    </p>
                    <button
                      onClick={closeQr}
                      className="mt-5 w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                    >
                      
                      {t("Done")}
                    </button>
                  </>
                )}
                {qrStage !== 'done' && (
                  <button
                    onClick={closeQr}
                    className="mt-3 w-full rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold py-2.5"
                  >
                    
                    {t("Close")}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {workspaceTab === 'health' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Prescriptions")}</h2>
            <p className="text-sm text-slate-500">
              
              {t("Digitally issued prescriptions are locked on issue and verifiable by QR.")}
            </p>
          </div>

          <div className="space-y-4">
            {visiblePrescriptions.map((prescription) => (
              <div
                key={prescription.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm font-bold text-[#142D4E]">
                      {prescription.rx_code}
                    </p>
                    <p className="text-sm text-slate-600 mt-1">
                      {medicineSummary(prescription.medicines) ||
                        t('No medicines recorded')}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-400">
                      <span>{t("Issued by")}</span>
                      <span className="inline-flex items-center gap-1">
                        {prescription.doctor_name}
                        <CouncilVerifiedBadge {...doctorBadgeProps(prescription.doctor_name)} />
                      </span>
                      <span>{t("on")}</span>
                      <span>{formatLiveDate(prescription.issued_at)}</span>
                      <span>•</span>
                      <span>{t(prescription.medical_system_label as TranslationKey)}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        prescription.status === 'VOIDED'
                          ? 'text-xs font-semibold rounded-full bg-red-600 text-white px-3 py-1'
                          : 'text-xs font-semibold rounded-full bg-[#142D4E] text-white px-3 py-1'
                      }
                    >
                      {prescription.status === 'VOIDED'
                        ? t('Voided')
                        : prescription.is_locked
                          ? t('Locked')
                          : t('Draft')}
                    </span>
                    <button
                      onClick={() => {
                        setSelectedRx(prescription)
                        setRxVerify('')
                        setRxOpen(true)
                      }}
                      className="rounded-xl bg-[#16A6A1] text-white text-sm font-semibold px-4 py-2 hover:bg-[#128A86] transition-colors"
                    >
                      
                      {t("View Prescription Sheet")}
                    </button>
                    <button
                      onClick={() => {
                        void verifyPrescription(prescription.rx_code)
                      }}
                      className="rounded-xl border border-[#16A6A1] text-[#16A6A1] text-sm font-semibold px-4 py-2 hover:bg-[#16A6A1]/10 transition-colors"
                    >
                      
                      {t("Verify QR")}
                    </button>
                    <button
                      disabled={!isOnline}
                      onClick={() => {
                        void downloadPrescription(prescription)
                      }}
                      className="rounded-xl bg-[#142D4E] text-white text-sm font-semibold px-4 py-2 hover:bg-[#0f233d] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      
                      {t("Download PDF")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setChemistQrRx(prescription)}
                      className="rounded-xl border border-[#142D4E] text-[#142D4E] text-sm font-semibold px-4 py-2 hover:bg-[#142D4E]/5 transition-colors"
                    >
                      {t('Show Chemist QR')}
                    </button>
                    <button
                      type="button"
                      onClick={openNearbyMedicalShops}
                      className="rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold px-4 py-2 hover:border-[#16A6A1] hover:text-[#0F766E] transition-colors"
                    >
                      {t('Find Nearby Medical Shops')}
                    </button>
                  </div>
                </div>
                {prescription.status === 'VOIDED' && (
                  <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {t('Void reason')}: {prescription.void_reason || '—'}
                  </p>
                )}
                {rxVerify && (
                  <p className="mt-3 rounded-lg border border-[#16A6A1]/30 bg-[#16A6A1]/5 px-3 py-2 text-xs font-medium text-[#142D4E]">
                    {rxVerify}
                  </p>
                )}
              </div>
            ))}

            {visiblePrescriptions.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-sm text-slate-500">
                {t('No prescriptions for {name} yet.', { name: activeMemberName })}
              </div>
            )}
          </div>

          {rxOpen && selectedRx && (
            <div
              className="print-overlay fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label={t("Prescription Sheet")}
            >
              <div className="print-panel bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto mx-3 p-6">
                <div className="print-sheet">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#16A6A1]">
                        
                        {t("GRAVIX HEALTH")}
                      </p>
                      <h3 className="text-xl font-bold text-[#142D4E]">{t("Prescription Sheet")}</h3>
                      <p className="font-mono text-xs text-slate-500 mt-1">
                        {selectedRx.rx_code}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#16A6A1]/10 text-[#16A6A1] text-xs font-bold px-3 py-1">
                      
                      {t("QR Verified")}
                    </span>
                  </div>
                  <div className="mt-4 rounded-xl bg-[#F3F6FA] p-4 text-sm space-y-1.5">
                    <p>
                      <span className="font-semibold">{t("Patient:")}</span>{' '}
                      {selectedRx.patient_name || activeMemberName}
                    </p>
                    <p className="flex flex-wrap items-center gap-1">
                      <span className="font-semibold">{t("Doctor:")}</span>{' '}
                      <span>{selectedRx.doctor_name}</span>
                      <CouncilVerifiedBadge
                        {...doctorBadgeProps(selectedRx.doctor_name)}
                      />
                    </p>
                    <p>
                      <span className="font-semibold">{t("Medicine:")}</span>{' '}
                      {medicineSummary(selectedRx.medicines) || t('No medicines recorded')}
                    </p>
                    <p>
                      <span className="font-semibold">{t("System:")}</span>{' '}
                      {selectedRx.medical_system_label}
                    </p>
                    <p>
                      <span className="font-semibold">{t("Issued:")}</span>{' '}
                      {formatLiveDate(selectedRx.issued_at)}
                    </p>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {t("Verification QR content:")} {selectedRx.rx_code} verified
                    against the clinic registry. This sheet is locked and cannot be edited
                    after issue.
                  </p>
                  {rxVerify && (
                    <p className="mt-2 rounded-lg border border-[#16A6A1]/30 bg-[#16A6A1]/5 px-3 py-2 text-xs font-medium text-[#142D4E]">
                      {rxVerify}
                    </p>
                  )}
                </div>
                <div className="no-print mt-5 flex flex-col gap-2 sm:flex-row">
                  <button
                    onClick={() => window.print()}
                    className="w-full rounded-xl bg-[#142D4E] text-white text-sm font-semibold py-2.5 transition-colors hover:bg-[#0f233d]"
                  >
                    
                    {t("Print / Save A4 PDF")}
                  </button>
                  <button
                    onClick={() => setRxOpen(false)}
                    className="w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                  >
                    
                    {t("Close")}
                  </button>
                </div>
              </div>
            </div>
          )}

          {chemistQrRx && (
            <div
              className="fixed inset-0 z-50 bg-[#142D4E]/60 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label={t('Chemist Verification QR')}
            >
              <div className="bg-white rounded-2xl max-w-sm w-full mx-3 p-6 text-center">
                <h3 className="text-xl font-bold text-[#142D4E]">
                  {t('Chemist Verification QR')}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {t('Ask the chemist to scan this QR to verify the prescription before dispensing.')}
                </p>
                <div className="mt-5 flex justify-center">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <QRCodeSVG
                      value={chemistQrUrl(chemistQrRx.rx_code)}
                      size={200}
                      level="M"
                      className="h-48 w-48 block"
                    />
                  </div>
                </div>
                <p className="mt-4 font-mono text-sm font-bold text-[#142D4E]">
                  {chemistQrRx.rx_code}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {chemistQrRx.doctor_name}
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => openRxVerificationPage(chemistQrRx)}
                    className="w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
                  >
                    {t('Open Verification Page')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChemistQrRx(null)}
                    className="w-full rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold py-2.5"
                  >
                    {t('Close')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {workspaceTab === 'family' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Emergency Card")}</h2>
            <p className="text-sm text-slate-500">
              Editable QR card for first responders. Consent switches control which doctors can
              open your records.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
                
                {t("Editable QR Card")}
              </h3>
              <div className="rounded-xl bg-[#F3F6FA] p-5 text-center">
                <svg
                  width="96"
                  height="96"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#16A6A1"
                  strokeWidth="1.6"
                  className="mx-auto"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <path d="M14 14h3v3h-3zM20 14v2M20 20h-2M14 20v1" />
                </svg>
                <p className="text-sm font-semibold text-[#142D4E]">
                  {bloodGroup || t('Not recorded')} • {allergies || t('No known allergies')}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {t("Emergency contact:")} {contact || t('Not recorded')}
                </p>
              </div>

              <button
                onClick={() => {
                  void openEmergencyScan()
                }}
                className="mt-4 w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors"
              >
                
                {t("Simulate Emergency QR Scan")}
              </button>
              <p className="mt-2 text-center text-xs text-slate-400">
                {t('Saves the emergency card for {name} to the live patient profile, then opens the controlled responder gate.', {
                  name: activeMemberName,
                })}
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    
                    {t("Blood Group")}
                  </label>
                  <input
                    type="text"
                    value={bloodGroup}
                    onChange={(event) => {
                      setBloodGroup(event.target.value)
                      setEmergencySaved(false)
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#16A6A1]"
                    placeholder={t("e.g., A+, O-, AB+")}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    
                    {t("Allergies")}
                  </label>
                  <input
                    type="text"
                    value={allergies}
                    onChange={(event) => {
                      setAllergies(event.target.value)
                      setEmergencySaved(false)
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#16A6A1]"
                    placeholder={t("e.g., Penicillin, Latex")}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    
                    {t("Emergency Contact")}
                  </label>
                  <input
                    type="text"
                    value={contact}
                    onChange={(event) => {
                      setContact(event.target.value)
                      setEmergencySaved(false)
                      setEmergencyError('')
                    }}
                    aria-invalid={Boolean(emergencyError)}
                    className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none ${
                      emergencyError
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-200 focus:border-[#16A6A1]'
                    }`}
                    placeholder={t("e.g., +91 98765 43210")}
                  />
                  {emergencyError && (
                    <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                      {t(emergencyError as TranslationKey)}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => {
                    void saveEmergencyCard()
                  }}
                  disabled={emergencySaving}
                  aria-busy={emergencySaving}
                  className="w-full rounded-xl bg-[#16A6A1] text-white text-sm font-semibold py-2.5 hover:bg-[#128A86] transition-colors disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {emergencySaving ? t("Saving…") : t("Save Changes")}
                </button>
                {emergencySaved && (
                  <p className="text-xs font-medium text-[#16A6A1]">
                    
                    {t("Saved — the QR card now shows the updated details.")}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
                  
                  {t("Doctor Consent")}
                </h3>
                <div className="space-y-3">
                  {consentRows.map((doctor) => (
                    <div
                      key={doctor.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3"
                    >
                      <div>
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#142D4E]">
                          {doctor.name}
                          <CouncilVerifiedBadge
                            verificationStatus={doctor.verificationStatus}
                            councilRegNo={doctor.councilRegNo}
                          />
                        </p>
                        <p className="text-xs text-slate-500">
                          {t(doctor.role as TranslationKey)}
                        </p>
                      </div>
                      <button
                        role="switch"
                        aria-checked={doctor.active}
                        aria-busy={consentPendingId === doctor.doctorId}
                        disabled={Boolean(consentPendingId)}
                        onClick={() => {
                          void toggleConsentRow(doctor)
                        }}
                        className={
                          doctor.active
                            ? 'relative h-6 w-11 rounded-full bg-[#16A6A1] transition-colors'
                            : 'relative h-6 w-11 rounded-full bg-slate-300 transition-colors'
                        }
                      >
                        <span
                          className={
                            doctor.active
                              ? 'absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-white shadow transition-all'
                              : 'absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-all'
                          }
                        />
                      </button>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {t('{granted} of {total} doctors currently hold access consent.', {
                    granted: consentsGranted,
                    total: consentTotal,
                  })}
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
                  
                  {t("Live Audit Log")}
                </h3>
                <ul className="space-y-3">
                  {audit.slice(0, 5).map((entry, index) => (
                    <li key={`${entry.time}-${index}`} className="flex items-start gap-3 text-sm">
                      <span className="mt-1.5 w-2 h-2 rounded-full bg-[#16A6A1] flex-shrink-0" />
                      <span className="text-slate-600">{entry.action}</span>
                      <span className="ml-auto text-xs text-slate-400 whitespace-nowrap">
                        {entry.time}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      {workspaceTab === 'family' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("DPDP Consent & Privacy")}</h2>
            <p className="text-sm text-slate-500">
              Your rights and consent records under India's DPDP Act 2023. Audit metadata excludes
              clinical content.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {[
              {
                title: 'Right to Notice',
                detail: 'You are told why data is collected before it is used.',
              },
              {
                title: 'Right to Consent',
                detail: 'Doctor access requires your explicit, revocable consent.',
              },
              {
                title: 'Right to Access',
                detail: 'You can view every record stored in your Health Vault.',
              },
              {
                title: 'Right to Erasure',
                detail: 'You can request deletion of synthetic records at any time.',
              },
            ].map((right) => (
              <div
                key={right.title}
                className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-5"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#16A6A1]/15 text-[#16A6A1] text-xs font-bold flex items-center justify-center">
                    </span>
                  <p className="font-semibold text-[#142D4E] text-sm">
                    {t(right.title as TranslationKey)}
                  </p>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  {t(right.detail as TranslationKey)}
                </p>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1] mb-4">
              
              {t("Consent Records")}
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              {consentRows.map((doctor) => (
                <div
                  key={doctor.id}
                  className="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#142D4E]">
                      {doctor.name}
                      <CouncilVerifiedBadge
                        verificationStatus={doctor.verificationStatus}
                        councilRegNo={doctor.councilRegNo}
                      />
                    </p>
                    <p className="text-xs text-slate-500">
                      {t(doctor.role as TranslationKey)}
                    </p>
                    <p
                      className={
                        doctor.active
                          ? 'text-xs font-semibold text-[#16A6A1] mt-1'
                          : 'text-xs font-semibold text-slate-400 mt-1'
                      }
                    >
                      {doctor.active ? t("Consented") : t("Not consented")}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      void toggleConsentRow(doctor)
                    }}
                    disabled={Boolean(consentPendingId)}
                    aria-busy={consentPendingId === doctor.doctorId}
                    className="rounded-xl border border-[#16A6A1] text-[#16A6A1] text-xs font-semibold px-3 py-1.5 hover:bg-[#16A6A1]/10 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {consentPendingId === doctor.doctorId
                      ? t("Updating…")
                      : doctor.active
                        ? 'Revoke'
                        : 'Grant'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-[0_2px_10px_rgba(20,45,78,0.04)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("Audit Metadata Export")}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Download a CSV of consent events with timestamps. Metadata only — no clinical
                  content.
                </p>
              </div>
              <button
                onClick={exportMetadataCsv}
                className="rounded-xl bg-[#142D4E] text-white text-sm font-semibold px-4 py-2 hover:bg-[#0f233d] transition-colors"
              >
                
                {t("Export Metadata CSV")}
              </button>
            </div>
          </div>
        </section>
      )}

      {workspaceTab === 'family' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Report Doctor Issue")}</h2>
            <p className="text-sm text-slate-500">
              Raise a formal, traceable issue against a doctor and follow every admin action in real
              time.
            </p>
          </div>

          <div className="rounded-2xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-5">
            <p className="text-sm font-semibold text-[#142D4E]">{t("What this function does:")}</p>
            <p className="mt-1 text-sm text-slate-600">
              Report doctor no-shows, overcharging, incomplete prescriptions, or behaviour issues
              directly to the Super Admin. Every report gets a GRX-PAT-2026-XX ticket, syncs to the
              admin grievance desk, and shows the live resolution status here. All records are
              synthetic demo data.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("Submit Doctor Issue Report")}
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Doctor")}
                  </label>
                  <select
                    value={complaintDoctor}
                    onChange={(event) => setComplaintDoctor(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  >
                    {complaintDoctorOptions.map((doctor) => (
                      <option key={doctor.name} value={doctor.name}>
                        {doctor.name} — {doctor.specialty}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Problem Category")}
                  </label>
                  <select
                    value={complaintCategory}
                    onChange={(event) => setComplaintCategory(event.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  >
                    {DOCTOR_ISSUE_CATEGORIES.map((category) => (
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
                    value={complaintDescription}
                    onChange={(event) => {
                      setComplaintDescription(event.target.value)
                      if (complaintNotice?.error) setComplaintNotice(null)
                    }}
                    aria-invalid={Boolean(complaintNotice?.error)}
                    placeholder={t("Describe exactly what happened — dates, fees, missing medicines, or behaviour involved.")}
                    className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none ${
                      complaintNotice?.error
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-200 focus:border-[#16A6A1]'
                    }`}
                  />
                </div>
                <button
                  onClick={submitDoctorIssue}
                  disabled={grievanceSubmitting}
                  aria-busy={grievanceSubmitting}
                  className="w-full rounded-xl bg-[#16A6A1] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {grievanceSubmitting ? t("Submitting…") : t("Submit Doctor Issue")}
                </button>
                {complaintNotice && (
                  <p
                    className={
                      complaintNotice.error
                        ? 'text-xs font-medium text-red-600'
                        : 'text-xs font-medium text-[#16A6A1]'
                    }
                  >
                    {complaintNotice.error
                      ? t(complaintNotice.text as TranslationKey)
                      : `${t(complaintNotice.text as TranslationKey)}`}
                  </p>
                )}
                <p className="text-xs text-slate-400">
                  Ticket IDs follow GRX-PAT-2026-XX. Reports are visible to the Super Admin
                  immediately (synthetic demo data only).
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("My Reported Issues Against Doctors")}
                </h3>
                <span className="rounded-full bg-[#142D4E]/10 px-2.5 py-1 text-xs font-bold text-[#142D4E]">
                  {complaints.length}  {t("total")}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {complaints.map((complaint) => (
                  <div key={complaint.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-xs font-bold text-[#16A6A1]">{complaint.id}</p>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-bold ${PATIENT_COMPLAINT_STATUS_STYLES[complaint.status]}`}
                      >
                        {tStatus(complaint.status)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-[#142D4E]">
                      {complaint.doctorName} • {complaint.doctorSpecialty}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">
                      {t(complaint.category as TranslationKey)}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">{complaint.description}</p>
                    <p className="mt-2 text-xs text-slate-400">
                      {complaint.timestamp}  {t("• Raised by")} {complaint.patientName}
                    </p>
                  </div>
                ))}
                {complaints.length === 0 && (
                  <p className="text-sm text-slate-500">{t("No doctor issues reported yet.")}</p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                
                {t("Notices Raised Against Me by Doctors")}
              </h3>
              <span className="rounded-full bg-[#142D4E]/10 px-2.5 py-1 text-xs font-bold text-[#142D4E]">
                {patientIssues.length}
              </span>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {patientIssues.map((issue) => (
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
                    {issue.doctorName} • {issue.category}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{issue.description}</p>
                  <p className="mt-2 text-xs text-slate-400">
                    
                    {t("Target patient:")} {issue.patientName} • {issue.timestamp}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-500">
                    
                    {t("Admin Action Status:")} {tStatus(issue.status)}
                  </p>
                </div>
              ))}
              {patientIssues.length === 0 && (
                <p className="text-sm text-slate-500">
                  
                  {t("No doctor-raised notices against you right now.")}
                </p>
              )}
            </div>
            <p className="mt-4 text-xs text-slate-400">
              Synthetic demo view — all doctor-raised notices are listed, including the target
              patient name, so cross-portal sync is easy to verify.
            </p>
          </div>
        </section>
      )}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-family-member-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_20px_60px_rgba(20,45,78,0.25)]">
            <h3
              id="remove-family-member-title"
              className="text-lg font-bold text-[#142D4E]"
            >
              {t('Remove Family Member?')}
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              {t('Are you sure you want to remove {name} from your family profiles?', {
                name: pendingDelete.full_name,
              })}
            </p>
            {familyActionError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {t(familyActionError as TranslationKey)}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  if (familyDeleting) return
                  setPendingDelete(null)
                  setFamilyActionError('')
                }}
                disabled={familyDeleting}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-[#142D4E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFamilyMember(pendingDelete)}
                disabled={familyDeleting}
                aria-busy={familyDeleting}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('Confirm Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
      {familyAddOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_20px_60px_rgba(20,45,78,0.25)]">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">{t('Add Family Member')}</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">{t('Full Name')}</label>
                <input
                  value={newDependentName}
                  onChange={(e) => setNewDependentName(e.target.value)}
                  placeholder={t('Full Name')}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#142D4E] outline-none focus:border-[#16A6A1]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">{t('Relationship')}</label>
                <select
                  value={newDependentRelationship}
                  onChange={(e) => setNewDependentRelationship(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#142D4E] outline-none focus:border-[#16A6A1]"
                >
                  <option value="CHILD">{t('CHILD')}</option>
                  <option value="PARENT">{t('PARENT')}</option>
                  <option value="SIBLING">{t('SIBLING')}</option>
                  <option value="SPOUSE">{t('SPOUSE')}</option>
                  <option value="OTHER">{t('OTHER')}</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFamilyAddOpen(false)
                    setFamilyActionError('')
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-[#142D4E]"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => void addFamilyMember()}
                  disabled={familyAdding}
                  className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {familyAdding ? t('Submitting...') : t('Add')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PortalLayout>
    </>
  )
}

export default PatientPortal

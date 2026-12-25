import { useEffect, useMemo, useState } from 'react'
import PortalLayout from '../PortalLayout'
import EmptyState from '../EmptyState'
import CouncilVerifiedBadge from '../CouncilVerifiedBadge'
import {
  GRIEVANCE_EVENT,
  GRIEVANCE_STATUS_STYLES,
  loadDoctorIssues,
  loadPatientComplaints,
  PATIENT_COMPLAINT_STATUS_STYLES,
  PATIENT_ISSUE_EVENT,
  updateDoctorIssueStatus,
  updatePatientComplaintStatus,
} from '../../lib/grievances'
import type {
  DoctorIssue,
  GrievanceStatus,
  PatientComplaint,
  PatientComplaintStatus,
} from '../../lib/grievances'
import { EMERGENCY_EVENT, loadEmergencyAudit } from '../../lib/emergency'
import { ApiError, apiRequest, fetchProtectedBlob, unwrapList } from '../../lib/apiClient'
import { useLanguage } from '../../i18n/LanguageContext'
import type { TranslationKey } from '../../i18n/translations'

type DoctorStatus = 'Pending' | 'Approved' | 'Rejected'

type DoctorRecord = {
  id: string
  name: string
  system: string
  degree: string
  regNo: string
  docs: string[]
  status: DoctorStatus
  verificationStatus?: string
  councilRegNo?: string
  reviewedAt?: string
  certificateAvailable?: boolean
  certificateUrl?: string | null
  certificateMimeType?: string
  certificateSha256?: string
  certificateUploadedAt?: string | null
  certificatePurgedAt?: string | null
  antiQuackeryDeclared?: boolean
  registryLinks?: Array<{ name: string; url: string }>
}

type PlatformUser = {
  id: string
  name: string
  role: 'Patient' | 'Doctor'
  status: 'Active' | 'Suspended'
  actorHash: string
}

type AuditRole = 'Admin' | 'Doctor' | 'Patient' | 'System' | 'Emergency Responder'

type AuditLog = {
  timestamp: string
  action: string
  role: AuditRole
  actorHash: string
}

type ComplianceControl = {
  id: string
  title: string
  status: string
  detail: string
  lastVerified: string
}

type ApiCredentialDoctor = {
  id: string
  full_name: string
  medical_system_display: string
  specialty: string
  council_reg_no: string
  verification_status: string
  verification_status_display: string
  is_active: boolean
  consultation_fee: string
  certificate_available: boolean
  certificate_url: string | null
  certificate_mime_type: string
  certificate_sha256: string
  certificate_uploaded_at: string | null
  certificate_purged_at: string | null
  anti_quackery_declared: boolean
  council_registry_links: Array<{ name: string; url: string }>
}

type ApiGrievance = {
  id: string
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

type ApiRefundSlot = {
  id: string
  patient_name: string
  doctor_name: string
  fee_amount: number
  utr_number: string | null
  refund_status: string
  refund_status_label: string
  refund_reason: string
  patient_refund_upi: string
  refund_requested_at: string | null
  refund_elapsed_hours: number | null
}

type ApiAuditLog = {
  id: string
  timestamp: string
  actor_hashed_id: string
  actor_role: string
  action_type: string
  target_resource_type: string
  metadata_json: Record<string, unknown>
}

const formatLiveTimestamp = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const credentialStatus = (status: string): DoctorStatus => {
  if (status === 'DOCUMENTS_REVIEWED_BY_ADMIN' || status === 'APPROVED') return 'Approved'
  if (status === 'REJECTED') return 'Rejected'
  return 'Pending'
}

const OFFICIAL_REGISTRY_LINKS: Record<string, Array<{ name: string; url: string }>> = {
  Allopathy: [
    {
      name: 'NMC Indian Medical Register',
      url: 'https://www.nmc.org.in/information-desk/indian-medical-register/',
    },
    {
      name: 'Maharashtra Medical Council',
      url: 'https://www.maharashtramedicalcouncil.org/',
    },
  ],
  Ayurveda: [
    {
      name: 'National Commission for Indian System of Medicine (NCISM)',
      url: 'https://ncismindia.org/',
    },
  ],
  Unani: [
    {
      name: 'National Commission for Indian System of Medicine (NCISM)',
      url: 'https://ncismindia.org/',
    },
  ],
  Siddha: [
    {
      name: 'National Commission for Indian System of Medicine (NCISM)',
      url: 'https://ncismindia.org/',
    },
  ],
  Homeopathy: [
    {
      name: 'National Commission for Homoeopathy (NCH)',
      url: 'https://www.nch.org.in/',
    },
  ],
  Dentistry: [
    {
      name: 'Dental Council of India (DCI)',
      url: 'https://dciindia.gov.in/',
    },
  ],
}

const registryLinksFor = (doctor: DoctorRecord) =>
  doctor.registryLinks && doctor.registryLinks.length > 0
    ? doctor.registryLinks
    : OFFICIAL_REGISTRY_LINKS[doctor.system] ?? []

const patientComplaintStatus = (status: string): PatientComplaintStatus => {
  if (status === 'RESOLVED') return 'Resolved'
  if (status === 'ACCOUNT_RESTRICTED') return 'Doctor Suspended'
  if (status === 'WARNING_ISSUED') return 'Warning Issued'
  return 'Open'
}

const doctorGrievanceStatus = (status: string): GrievanceStatus => {
  if (status === 'RESOLVED') return 'Resolved'
  if (status === 'ACCOUNT_RESTRICTED') return 'Booking Restricted'
  if (status === 'WARNING_ISSUED') return 'Notice Sent to Patient'
  return 'Open'
}

const resolveStatus = (status: PatientComplaintStatus | GrievanceStatus): string => {
  if (status === 'Resolved') return 'RESOLVED'
  if (status === 'Warning Issued' || status === 'Notice Sent to Patient') {
    return 'WARNING_ISSUED'
  }
  return 'ACCOUNT_RESTRICTED'
}

const auditRoleLabel = (role: string): AuditRole => {
  if (role === 'DOCTOR') return 'Doctor'
  if (role === 'PATIENT') return 'Patient'
  if (role === 'SUPER_ADMIN') return 'Admin'
  if (role === 'EMERGENCY_RESPONDER') return 'Emergency Responder'
  return 'System'
}

const TABS = [
  { key: 'overview', label: 'Overview & Governance' },
  { key: 'credentialing', label: 'Doctor Credentialing' },
  { key: 'users', label: 'User Management' },
  { key: 'grievances', label: 'Grievances & Disputes' },
  { key: 'refunds', label: 'Refund Escalations' },
  { key: 'audit-logs', label: 'Privacy-Safe Audit Logs' },
  { key: 'dpdp', label: 'DPDP Compliance' },
]

const USER_FILTERS = ['All', 'Patients', 'Doctors'] as const
const AUDIT_ROLES: Array<'All' | AuditRole> = [
  'All',
  'Patient',
  'Doctor',
  'Admin',
  'Emergency Responder',
  'System',
]

const formatNow = () =>
  new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })

const AdminPortal = () => {
  const { lang, setLang, t, tStatus } = useLanguage()
  const [tab, setTab] = useState('overview')
  const [toast, setToast] = useState<string | null>(null)

  const [doctors, setDoctors] = useState<DoctorRecord[]>([
    {
      id: 'd1',
      name: 'Dr. R. Patil',
      system: 'Allopathy',
      degree: 'MS Ortho',
      regNo: 'MMC-2019-4821',
      docs: [
        'Medical Council Registration Certificate (synthetic)',
        'MS Ortho Degree Certificate (synthetic)',
        'Clinic Address Proof (synthetic)',
        'Government Photo ID (synthetic)',
      ],
      status: 'Approved',
      verificationStatus: 'DOCUMENTS_REVIEWED_BY_ADMIN',
      councilRegNo: 'MMC-2019-4821',
      reviewedAt: 'Reviewed • 09:15 AM',
    },
    {
      id: 'd2',
      name: 'Dr. S. Kulkarni',
      system: 'Homeopathy',
      degree: 'BHMS',
      regNo: 'CCH-88412',
      docs: [
        'Homeopathy Council Registration (synthetic)',
        'BHMS Degree Certificate (synthetic)',
        'Government Photo ID (synthetic)',
      ],
      status: 'Pending',
    },
    {
      id: 'd3',
      name: 'Dr. A. Deshmukh',
      system: 'Ayurveda',
      degree: 'BAMS',
      regNo: 'NCISM-55210',
      docs: [
        'Ayurveda Council Registration (synthetic)',
        'BAMS Degree Certificate (synthetic)',
        'Clinic Address Proof (synthetic)',
        'Government Photo ID (synthetic)',
      ],
      status: 'Pending',
    },
    {
      id: 'd4',
      name: 'Dr. N. Joshi',
      system: 'Allopathy',
      degree: 'General Surgeon',
      regNo: 'MMC-2021-9043',
      docs: [
        'Medical Council Registration Certificate (synthetic)',
        'MS General Surgery Degree (synthetic)',
        'Hospital Affiliation Letter (synthetic)',
      ],
      status: 'Pending',
    },
  ])
  const [docsDoctor, setDocsDoctor] = useState<DoctorRecord | null>(null)
  const [certificatePreviewUrl, setCertificatePreviewUrl] = useState('')
  const [certificatePreviewIsPdf, setCertificatePreviewIsPdf] = useState(false)
  const [certificatePreviewLoading, setCertificatePreviewLoading] = useState(false)
  const [certificatePreviewError, setCertificatePreviewError] = useState('')

  const [users, setUsers] = useState<PlatformUser[]>([
    { id: 'u1', name: 'Aisha R.', role: 'Patient', status: 'Active', actorHash: 'usr_8f92a1c4' },
    { id: 'u2', name: 'Rahul T.', role: 'Patient', status: 'Active', actorHash: 'usr_31c9d7e2' },
    { id: 'u3', name: 'Meera K.', role: 'Patient', status: 'Suspended', actorHash: 'usr_5a44b0f9' },
    { id: 'u4', name: 'Vikram S.', role: 'Patient', status: 'Active', actorHash: 'usr_c7e18a3d' },
    { id: 'u5', name: 'Dr. R. Patil', role: 'Doctor', status: 'Active', actorHash: 'usr_2b6f9e81' },
    { id: 'u6', name: 'Dr. S. Kulkarni', role: 'Doctor', status: 'Active', actorHash: 'usr_94d2c5a7' },
    { id: 'u7', name: 'Dr. A. Deshmukh', role: 'Doctor', status: 'Active', actorHash: 'usr_6e3a8f10' },
    { id: 'u8', name: 'Dr. N. Joshi', role: 'Doctor', status: 'Suspended', actorHash: 'usr_1f7b4c96' },
  ])
  const [userFilter, setUserFilter] = useState<'All' | 'Patients' | 'Doctors'>('All')
  const [userSearch, setUserSearch] = useState('')

  const [logs, setLogs] = useState<AuditLog[]>([
    {
      timestamp: '10:05 AM',
      action: 'Reviewed credential documents for Dr. S. Kulkarni (platform review only)',
      role: 'Admin',
      actorHash: 'usr_adm1n001',
    },
    {
      timestamp: '09:58 AM',
      action: 'DPDP consent expiry sweep completed — metadata only',
      role: 'System',
      actorHash: 'usr_sys0x9a1',
    },
    {
      timestamp: '09:42 AM',
      action: 'Prescription GRX-RX-2026-0142 issued — metadata event only',
      role: 'Doctor',
      actorHash: 'usr_2b6f9e81',
    },
    {
      timestamp: '09:20 AM',
      action: 'Audio consult session closed — duration metadata only',
      role: 'Doctor',
      actorHash: 'usr_2b6f9e81',
    },
    {
      timestamp: '09:05 AM',
      action: 'AI summary reviewed by clinician — metadata event only',
      role: 'Doctor',
      actorHash: 'usr_2b6f9e81',
    },
    {
      timestamp: '08:58 AM',
      action: 'Clinic table QR printed for walk-in check-in',
      role: 'Doctor',
      actorHash: 'usr_2b6f9e81',
    },
    {
      timestamp: '08:40 AM',
      action: 'Account suspended pending consent renewal',
      role: 'Admin',
      actorHash: 'usr_adm1n001',
    },
    {
      timestamp: '08:15 AM',
      action: 'Emergency profile access granted — synthetic card only',
      role: 'Patient',
      actorHash: 'usr_8f92a1c4',
    },
  ])
  const [auditRole, setAuditRole] = useState<'All' | AuditRole>('All')
  const [auditSearch, setAuditSearch] = useState('')

  const [grievanceView, setGrievanceView] = useState<'patient-doctor' | 'doctor-patient'>(
    'patient-doctor'
  )
  const [grievanceIssues, setGrievanceIssues] = useState<DoctorIssue[]>(loadDoctorIssues)
  const [patientComplaints, setPatientComplaints] =
    useState<PatientComplaint[]>(loadPatientComplaints)

  const [controls, setControls] = useState<ComplianceControl[]>([
    {
      id: 'c1',
      title: 'Super Admin Clinical Record Isolation',
      status: 'Enforced',
      detail: 'Super Admin views can never open raw clinical files — metadata only.',
      lastVerified: 'Verified today',
    },
    {
      id: 'c2',
      title: 'Append-Only Tamper-Proof Audit Trail',
      status: 'Active',
      detail: 'Every governance action appends an immutable metadata event.',
      lastVerified: 'Verified today',
    },
    {
      id: 'c3',
      title: 'Zero-Paywall Emergency Profile',
      status: 'Verified',
      detail: 'Emergency QR card access stays free for every patient.',
      lastVerified: 'Verified today',
    },
    {
      id: 'c4',
      title: 'Synthetic Demo Mode',
      status: 'Active',
      detail: 'No real patient data exists anywhere in this environment.',
      lastVerified: 'Verified today',
    },
  ])

  const [liveNotice, setLiveNotice] = useState('')
  const [liveTicketIds, setLiveTicketIds] = useState<Record<string, string>>({})
  const [liveCredentialIds, setLiveCredentialIds] = useState<string[]>([])
  const [refundEscalations, setRefundEscalations] = useState<ApiRefundSlot[]>([])
  const [refundUtrDrafts, setRefundUtrDrafts] = useState<Record<string, string>>({})
  const [resolvingRefundId, setResolvingRefundId] = useState('')
  const [refundNotice, setRefundNotice] = useState('')

  const loadLiveAdminData = async () => {
    const [credentialing, grievances, audit, refunds] =
      await Promise.allSettled([
        apiRequest<unknown>('/admin/credentialing/', { role: 'SUPER_ADMIN' }),
        apiRequest<unknown>('/grievances/', { role: 'SUPER_ADMIN' }),
        apiRequest<unknown>('/admin/audit-logs/', { role: 'SUPER_ADMIN' }),
        apiRequest<unknown>('/super-admin/refund-escalations/', {
          role: 'SUPER_ADMIN',
        }),
      ])

    if (credentialing.status === 'fulfilled') {
      const queue = unwrapList<ApiCredentialDoctor>(credentialing.value)
      setLiveCredentialIds(queue.map((doctor) => doctor.id))
      setDoctors(
        queue.map((doctor) => ({
          id: doctor.id,
          name: doctor.full_name,
          system: doctor.medical_system_display,
          degree: doctor.specialty,
          regNo: doctor.council_reg_no,
          docs: [
            'Medical Council Registration Certificate (live)',
            'Degree Certificate (live)',
            'Government Photo ID (live)',
          ],
          status: credentialStatus(doctor.verification_status),
          verificationStatus: doctor.verification_status,
          councilRegNo: doctor.council_reg_no,
          reviewedAt:
            doctor.verification_status === 'DOCUMENTS_REVIEWED_BY_ADMIN' ||
            doctor.verification_status === 'REJECTED'
              ? doctor.verification_status_display
              : undefined,
          certificateAvailable: doctor.certificate_available,
          certificateUrl: doctor.certificate_url,
          certificateMimeType: doctor.certificate_mime_type,
          certificateSha256: doctor.certificate_sha256,
          certificateUploadedAt: doctor.certificate_uploaded_at,
          certificatePurgedAt: doctor.certificate_purged_at,
          antiQuackeryDeclared: doctor.anti_quackery_declared,
          registryLinks: doctor.council_registry_links,
        }))
      )
    }

    if (grievances.status === 'fulfilled') {
      const tickets = unwrapList<ApiGrievance>(grievances.value)
      setLiveTicketIds(
        Object.fromEntries(tickets.map((ticket) => [ticket.ticket_code, ticket.id]))
      )
      setPatientComplaints(
        tickets
          .filter((ticket) => ticket.direction === 'PATIENT_TO_DOCTOR')
          .map((ticket) => ({
            id: ticket.ticket_code,
            patientName: ticket.patient_name,
            doctorName: ticket.doctor_name,
            doctorSpecialty: 'Live grievance ticket',
            category: ticket.category,
            description: ticket.description,
            timestamp: formatLiveTimestamp(ticket.created_at),
            status: patientComplaintStatus(ticket.status),
          }))
      )
      setGrievanceIssues(
        tickets
          .filter((ticket) => ticket.direction === 'DOCTOR_TO_PATIENT')
          .map((ticket) => ({
            ticketId: ticket.ticket_code,
            doctorName: ticket.doctor_name,
            patientName: ticket.patient_name,
            category: ticket.category,
            description: ticket.description,
            timestamp: formatLiveTimestamp(ticket.created_at),
            status: doctorGrievanceStatus(ticket.status),
          }))
      )
    }

    if (audit.status === 'fulfilled') {
      setLogs(
        unwrapList<ApiAuditLog>(audit.value).map((entry) => ({
          timestamp: formatLiveTimestamp(entry.timestamp),
          action: `${entry.action_type.replace(/_/g, ' ')} • ${entry.target_resource_type}`,
          role: auditRoleLabel(entry.actor_role),
          actorHash: entry.actor_hashed_id,
        }))
      )
    }

    if (refunds.status === 'fulfilled') {
      setRefundEscalations(unwrapList<ApiRefundSlot>(refunds.value))
    } else {
      setRefundEscalations([])
    }
  }

  const closeDocs = () => {
    setDocsDoctor(null)
    setCertificatePreviewUrl('')
    setCertificatePreviewIsPdf(false)
    setCertificatePreviewLoading(false)
    setCertificatePreviewError('')
  }

  const openDocs = async (doctor: DoctorRecord) => {
    setDocsDoctor(doctor)
    setCertificatePreviewError('')
    setCertificatePreviewUrl('')
    setCertificatePreviewIsPdf(false)
    setCertificatePreviewLoading(false)
    if (!doctor.certificateUrl) return
    setCertificatePreviewLoading(true)
    try {
      const url = await fetchProtectedBlob(doctor.certificateUrl, {
        role: 'SUPER_ADMIN',
      })
      setCertificatePreviewUrl(url)
      setCertificatePreviewIsPdf(
        (doctor.certificateMimeType || '').includes('pdf') ||
          /\.pdf(?:$|\?)/i.test(doctor.certificateUrl)
      )
    } catch (error) {
      setCertificatePreviewError(
        error instanceof ApiError
          ? error.message
          : t('Could not load certificate preview.')
      )
    } finally {
      setCertificatePreviewLoading(false)
    }
  }

  useEffect(
    () => () => {
      if (certificatePreviewUrl) URL.revokeObjectURL(certificatePreviewUrl)
    },
    [certificatePreviewUrl]
  )

  useEffect(() => {
    void loadLiveAdminData()
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const refreshGrievances = () => {
      setGrievanceIssues(loadDoctorIssues())
      setPatientComplaints(loadPatientComplaints())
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

  useEffect(() => {
    const mergeEmergencyAudit = () => {
      const entries = loadEmergencyAudit()
      if (entries.length === 0) return
      setLogs((prev) => {
        const existing = new Set(
          prev.map((log) => `${log.timestamp}|${log.action}|${log.actorHash}`)
        )
        const fresh = entries
          .filter((entry) => !existing.has(`${entry.timestamp}|${entry.event}|${entry.actorHash}`))
          .map((entry) => ({
            timestamp: entry.timestamp,
            action: entry.event,
            role: entry.role,
            actorHash: entry.actorHash,
          }))
        return fresh.length > 0 ? [...fresh, ...prev] : prev
      })
    }
    mergeEmergencyAudit()
    window.addEventListener(EMERGENCY_EVENT, mergeEmergencyAudit)
    window.addEventListener('storage', mergeEmergencyAudit)
    return () => {
      window.removeEventListener(EMERGENCY_EVENT, mergeEmergencyAudit)
      window.removeEventListener('storage', mergeEmergencyAudit)
    }
  }, [])

  const addLog = (action: string, role: AuditRole = 'Admin', actorHash = 'usr_adm1n001') => {
    setLogs((prev) => [{ timestamp: formatNow(), action, role, actorHash }, ...prev].slice(0, 30))
  }

  const exportMetadataAudit = () => {
    const header = 'timestamp,event_action,role,hashed_actor_id'
    const rows = logs.map(
      (log) =>
        `"${log.timestamp}","${log.action.replace(/"/g, '""')}","${log.role}","${log.actorHash}"`
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'gravix-super-admin-metadata-audit.csv'
    link.click()
    URL.revokeObjectURL(url)
    addLog('Metadata audit CSV exported by Super Admin', 'Admin', 'usr_adm1n001')
    setToast('Metadata audit exported — gravix-super-admin-metadata-audit.csv')
  }

  const decideDoctor = async (doctor: DoctorRecord, decision: 'Approved' | 'Rejected') => {
    if (liveCredentialIds.includes(doctor.id)) {
      try {
        await apiRequest(`/admin/credentialing/${doctor.id}/review/`, {
          method: 'PATCH',
          role: 'SUPER_ADMIN',
          body: {
            verification_status:
              decision === 'Approved' ? 'DOCUMENTS_REVIEWED_BY_ADMIN' : 'REJECTED',
          },
        })
        setLiveNotice(
          t(
            '{name} — credential review synced to the live backend: {decision}.',
            { name: doctor.name, decision: t(decision as TranslationKey) }
          )
        )
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) {
          setLiveNotice(
            error instanceof ApiError
              ? error.message
              : t('Could not sync the credential decision.')
          )
          return
        }
      }
    }
    setDoctors((prev) =>
      prev.map((item) =>
        item.id === doctor.id
          ? {
              ...item,
              status: decision,
              reviewedAt: t('Reviewed • {time}', { time: formatNow() }),
            }
          : item
      )
    )
    addLog(
      `${decision} credential documents for ${doctor.name} (platform review only)`,
      'Admin',
      'usr_adm1n001'
    )
    setToast(
      t('{name} — documents marked {decision} (platform review only).', {
        name: doctor.name,
        decision: t(decision as TranslationKey),
      })
    )
  }

  const toggleUser = (user: PlatformUser) => {
    const nextStatus = user.status === 'Active' ? 'Suspended' : 'Active'
    setUsers((prev) =>
      prev.map((item) => (item.id === user.id ? { ...item, status: nextStatus } : item))
    )
    addLog(
      `${nextStatus === 'Active' ? 'Activated' : 'Suspended'} account ${user.actorHash}`,
      'Admin',
      'usr_adm1n001'
    )
    setToast(
      t('{name} is now {status}.', {
        name: user.name,
        status: tStatus(nextStatus),
      })
    )
  }

  const reverifyControl = (control: ComplianceControl) => {
    setControls((prev) =>
      prev.map((item) =>
        item.id === control.id
          ? {
              ...item,
              lastVerified: t('Re-verified • {time}', { time: formatNow() }),
            }
          : item
      )
    )
    addLog(`Re-verified DPDP control: ${control.title}`, 'Admin', 'usr_adm1n001')
    setToast(
      t('Control re-verified: {title}', {
        title: t(control.title as TranslationKey),
      })
    )
  }

  const resolveLiveTicket = async (
    ticketCode: string,
    status: PatientComplaintStatus | GrievanceStatus,
    actionLabel: string
  ): Promise<boolean> => {
    const ticketId = liveTicketIds[ticketCode]
    if (!ticketId) return false
    try {
      await apiRequest(`/admin/grievances/${ticketId}/resolve/`, {
        method: 'PATCH',
        role: 'SUPER_ADMIN',
        body: {
          status: resolveStatus(status),
          admin_note: actionLabel,
        },
      })
      setLiveNotice(
        t('{ticket} resolved live as {status}.', {
          ticket: ticketCode,
          status: tStatus(status),
        })
      )
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) return false
      setLiveNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not resolve the live grievance.')
      )
      return false
    }
  }

  const applyGrievanceAction = async (
    issue: DoctorIssue,
    status: GrievanceStatus,
    actionLabel: string
  ) => {
    const isLive = Boolean(liveTicketIds[issue.ticketId])
    if (isLive) {
      const synced = await resolveLiveTicket(issue.ticketId, status, actionLabel)
      if (!synced) return
      setGrievanceIssues((prev) =>
        prev.map((item) =>
          item.ticketId === issue.ticketId ? { ...item, status } : item
        )
      )
    } else {
      setGrievanceIssues(updateDoctorIssueStatus(issue.ticketId, status))
    }
    addLog(
      `${actionLabel} — ticket ${issue.ticketId}, target patient ${issue.patientName}`,
      'Admin',
      'usr_adm1n001'
    )
    setToast(
      t('{ticket}: {status}', {
        ticket: issue.ticketId,
        status: tStatus(status),
      })
    )
  }

  const applyPatientComplaintAction = async (
    complaint: PatientComplaint,
    status: PatientComplaintStatus,
    actionLabel: string
  ) => {
    const isLive = Boolean(liveTicketIds[complaint.id])
    if (isLive) {
      const synced = await resolveLiveTicket(complaint.id, status, actionLabel)
      if (!synced) return
      setPatientComplaints((prev) =>
        prev.map((item) => (item.id === complaint.id ? { ...item, status } : item))
      )
    } else {
      setPatientComplaints(updatePatientComplaintStatus(complaint.id, status))
    }
    addLog(
      `${actionLabel} — ticket ${complaint.id}, doctor ${complaint.doctorName}`,
      'Admin',
      'usr_adm1n001'
    )
    setToast(
      t('{ticket}: {status}', {
        ticket: complaint.id,
        status: tStatus(status),
      })
    )
  }

  const resolveRefund = async (
    slot: ApiRefundSlot,
    decision: 'REFUNDED' | 'REJECTED'
  ) => {
    if (resolvingRefundId) return
    const refundUtr = (refundUtrDrafts[slot.id] || '').replace(/\s+/g, '')
    if (decision === 'REFUNDED' && !/^\d{12}$/.test(refundUtr)) {
      setRefundNotice(t('Enter the 12-digit refund UTR before marking it paid.'))
      return
    }
    const markRefundRow = (nextStatus: string) => {
      setRefundEscalations((current) =>
        current.map((item) =>
          item.id === slot.id
            ? { ...item, refund_status: nextStatus, refund_status_label: '' }
            : item
        )
      )
    }
    setResolvingRefundId(slot.id)
    setRefundNotice('')
    markRefundRow(decision)
    setToast(
      decision === 'REFUNDED'
        ? t('Refund settled for {name}.', { name: slot.patient_name })
        : t('Refund for {name} marked {status}.', {
            name: slot.patient_name,
            status: tStatus(decision),
          })
    )
    try {
      const resolved = await apiRequest<Partial<ApiRefundSlot>>(
        `/super-admin/refund-escalations/${slot.id}/resolve/`,
        {
          method: 'POST',
          role: 'SUPER_ADMIN',
          body: {
            action: decision,
            refund_utr: decision === 'REFUNDED' ? refundUtr : '',
            admin_note:
              decision === 'REFUNDED'
                ? 'Refund settled by Super Admin after 48-hour escalation.'
                : 'Refund rejected by Super Admin after review.',
          },
        }
      )
      if (resolved?.refund_status && resolved.refund_status !== decision) {
        markRefundRow(resolved.refund_status)
      }
      setRefundUtrDrafts((current) => {
        const next = { ...current }
        delete next[slot.id]
        return next
      })
      addLog(
        `Refund ${decision.toLowerCase()} for ${slot.patient_name} (${slot.id})`,
        'Admin',
        'usr_adm1n001'
      )
    } catch (error) {
      markRefundRow(slot.refund_status)
      setToast(null)
      setRefundNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not resolve the refund escalation.')
      )
    } finally {
      setResolvingRefundId('')
    }
  }

  const pendingReviews = doctors.filter((doctor) => doctor.status === 'Pending').length
  const verifiedDoctors = doctors.filter((doctor) => doctor.status === 'Approved').length
  const rejectedDoctors = doctors.filter((doctor) => doctor.status === 'Rejected').length
  const registeredPatients = users.filter((user) => user.role === 'Patient').length
  const suspendedUsers = users.filter((user) => user.status === 'Suspended').length
  const securityAlerts = suspendedUsers + rejectedDoctors

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase()
    return users.filter((user) => {
      const matchesFilter =
        userFilter === 'All' ||
        (userFilter === 'Patients' && user.role === 'Patient') ||
        (userFilter === 'Doctors' && user.role === 'Doctor')
      const matchesQuery =
        !query || `${user.name} ${user.role} ${user.actorHash}`.toLowerCase().includes(query)
      return matchesFilter && matchesQuery
    })
  }, [users, userFilter, userSearch])

  const filteredLogs = useMemo(() => {
    const query = auditSearch.trim().toLowerCase()
    return logs.filter((log) => {
      const matchesRole = auditRole === 'All' || log.role === auditRole
      const matchesQuery =
        !query ||
        `${log.action} ${log.actorHash} ${log.timestamp} ${log.role}`.toLowerCase().includes(query)
      return matchesRole && matchesQuery
    })
  }, [logs, auditRole, auditSearch])

  const pendingRefundCount = refundEscalations.filter(
    (slot) => slot.refund_status !== 'REFUNDED' && slot.refund_status !== 'REJECTED'
  ).length

  const pipeline = [
    { label: 'Pending', count: pendingReviews, barClass: 'bg-amber-400' },
    { label: 'Approved', count: verifiedDoctors, barClass: 'bg-[#16A6A1]' },
    { label: 'Rejected', count: rejectedDoctors, barClass: 'bg-red-400' },
  ]

  return (
    <PortalLayout activeTab={tab} setActiveTab={setTab} tabs={TABS} role="Super Admin">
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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-bold text-[#142D4E]">
              
              {t("Platform Owner — Super Admin Governance")}
            </p>
            <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
              
              {t("Restricted Access: Confidential Clinical Records Hidden")}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            
            {t("Governance console — metadata only. All identities and records are synthetic.")}
          </p>
        </div>
        <button
          onClick={exportMetadataAudit}
          className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
        >
          
          {t("Export Metadata Audit")}
        </button>
      </div>

      {tab === 'overview' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-5">
            <p className="text-sm font-semibold text-[#142D4E]">{t("What this function does:")}</p>
            <p className="mt-1 text-sm text-slate-600">
              This governance workspace lets the platform owner review doctor credential documents,
              manage patient and doctor accounts, inspect a privacy-safe metadata audit trail, and
              verify DPDP Act 2023 controls. Raw clinical records are never exposed at this access
              level, and every action is logged as metadata only.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Pending Doctor Reviews',
                value: String(pendingReviews),
                hint: 'Credential applications awaiting a decision',
              },
              {
                label: 'Verified Active Doctors',
                value: String(verifiedDoctors),
                hint: 'Documents reviewed by Platform Admin',
              },
              {
                label: 'Registered Patients',
                value: String(registeredPatients),
                hint: 'Synthetic patient accounts on the platform',
              },
              {
                label: 'Security & Consent Alerts',
                value: String(securityAlerts),
                hint: 'Suspended accounts + rejected credentials',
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

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("Credentialing Pipeline")}
                </h3>
                <button
                  onClick={() => setTab('credentialing')}
                  className="text-xs font-semibold text-[#16A6A1] hover:underline"
                >
                  
                  {t("Review pending")}
                </button>
              </div>
              <div className="mt-4 space-y-3">
                {pipeline.map((stage) => (
                  <div key={stage.label}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-[#142D4E]">
                        {t(stage.label as TranslationKey)}
                      </span>
                      <span className="text-slate-500">{stage.count}</span>
                    </div>
                    <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
                      <div
                        className={`h-2 rounded-full ${stage.barClass}`}
                        style={{ width: `${(stage.count / doctors.length) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-slate-400">
                {t(
                  '{count} multi-system doctor applications tracked • platform document review only.',
                  { count: doctors.length }
                )}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("DPDP Privacy Status")}
                </h3>
                <button
                  onClick={() => setTab('dpdp')}
                  className="text-xs font-semibold text-[#16A6A1] hover:underline"
                >
                  
                  {t("Open checklist")}
                </button>
              </div>
              <ul className="mt-4 space-y-2">
                {controls.map((control) => (
                  <li
                    key={control.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm"
                  >
                    <span className="font-medium text-[#142D4E]">
                      {t(control.title as TranslationKey)}
                    </span>
                    <span className="whitespace-nowrap rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 text-xs font-bold text-[#16A6A1]">
                      {tStatus(control.status)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-slate-400">
                
                {t("DPDP Act 2023 / Rules 2025 governance controls —")} {controls.length}/
                {controls.length}  {t("active in this synthetic environment.")}
              </p>
            </div>
          </div>
        </section>
      )}

      {tab === 'credentialing' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Doctor Credentialing")}</h2>
            <p className="text-sm text-slate-500">
              
              {t("Review synthetic documents across Allopathy, Homeopathy and Ayurveda systems.")}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[600px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-4">{t("Doctor")}</th>
                    <th className="py-2 pr-4">{t("System")}</th>
                    <th className="py-2 pr-4">{t("Registration")}</th>
                    <th className="py-2 pr-4">{t("Documents")}</th>
                    <th className="py-2 pr-4">{t("Status")}</th>
                    <th className="py-2">{t("Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {doctors.map((doctor) => (
                    <tr key={doctor.id} className="border-b border-slate-100 align-top">
                      <td className="py-3 pr-4">
                        <p className="flex flex-wrap items-center gap-1.5 font-medium text-[#142D4E]">
                          <span>
                            {doctor.name} • {t(doctor.system as TranslationKey)} • {doctor.degree}{' '}
                            • {doctor.regNo}
                          </span>
                          <CouncilVerifiedBadge
                            verificationStatus={doctor.verificationStatus}
                            councilRegNo={doctor.councilRegNo || doctor.regNo}
                          />
                        </p>
                        {doctor.reviewedAt && (
                          <p className="mt-1 text-xs text-slate-400">{doctor.reviewedAt}</p>
                        )}
                      </td>
                      <td className="py-3 pr-4">{t(doctor.system as TranslationKey)}</td>
                      <td className="py-3 pr-4">
                        <p className="font-mono text-xs">{doctor.regNo}</p>
                        {registryLinksFor(doctor).length > 0 && (
                          <div className="mt-2 space-y-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {t('Verify on Official Council Registry')}
                            </p>
                            {registryLinksFor(doctor).map((link) => (
                              <a
                                key={link.url}
                                href={link.url}
                                target="_blank"
                                rel="noreferrer"
                                className="block text-xs font-semibold text-[#16A6A1] hover:underline"
                              >
                                {link.name} ↗
                              </a>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="space-y-2">
                          <button
                            onClick={() => void openDocs(doctor)}
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-[#16A6A1] hover:text-[#16A6A1]"
                          >
                            {t('Secure Certificate Preview')}
                          </button>
                          <p className="text-[11px] text-slate-400">
                            {doctor.certificateAvailable
                              ? t('Certificate available')
                              : doctor.certificateSha256
                                ? t('Certificate copy purged')
                                : t('No certificate file uploaded.')}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        {doctor.status === 'Pending' ? (
                          <span className="whitespace-nowrap rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
                            
                            {t("Pending Review")}
                          </span>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-block whitespace-nowrap rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]">
                              
                              {t("Documents Reviewed by Platform Admin")}
                            </span>
                            <p
                              className={
                                doctor.status === 'Approved'
                                  ? 'text-xs font-semibold text-[#16A6A1]'
                                  : 'text-xs font-semibold text-red-600'
                              }
                            >
                              
                              {t("Decision:")} {tStatus(doctor.status)}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        {doctor.status === 'Pending' ? (
                          <div className="flex gap-2">
                            <button
                              onClick={() => decideDoctor(doctor, 'Approved')}
                              className="rounded-lg bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#128A86]"
                            >
                              
                              {t("Approve")}
                            </button>
                            <button
                              onClick={() => decideDoctor(doctor, 'Rejected')}
                              className="rounded-lg bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-200"
                            >
                              
                              {t("Reject")}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{t("Decision recorded")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 rounded-xl bg-[#F3F6FA] p-3 text-xs text-slate-500">
              Platform document review only — this is not external government registry
              certification. All documents and registrations shown are synthetic demo records.
            </p>
          </div>
        </section>
      )}

      {tab === 'users' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("User Management")}</h2>
            <p className="text-sm text-slate-500">
              Search synthetic accounts and suspend or reactivate access. Identities are hashed in
              the audit trail.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={userSearch}
                onChange={(event) => setUserSearch(event.target.value)}
                placeholder={t("Search name, role or hashed ID")}
                className="w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                {USER_FILTERS.map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setUserFilter(filter)}
                    className={
                      userFilter === filter
                        ? 'rounded-xl bg-[#16A6A1] px-4 py-2 text-xs font-semibold text-white'
                        : 'rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                    {t(filter as TranslationKey)}
                  </button>
                ))}
              </div>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={t("No accounts found")}
                  description={
                    userSearch.trim()
                      ? t(
                          'No accounts match "{query}". Reset the search and role filter to view all synthetic accounts.',
                          { query: userSearch }
                        )
                      : t('No synthetic accounts match the selected role filter.')
                  }
                  onAction={() => {
                    setUserFilter('All')
                    setUserSearch('')
                  }}
                />
              </div>
            ) : (
              <div className="mt-4 w-full overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Name")}</th>
                      <th className="py-2 pr-4">{t("Role")}</th>
                      <th className="py-2 pr-4">{t("Hashed Actor ID")}</th>
                      <th className="py-2 pr-4">{t("Status")}</th>
                      <th className="py-2">{t("Action")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((user) => (
                      <tr key={user.id} className="border-b border-slate-100">
                        <td className="py-3 pr-4 font-medium text-[#142D4E]">{user.name}</td>
                        <td className="py-3 pr-4">{t(user.role as TranslationKey)}</td>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                          {user.actorHash}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={
                              user.status === 'Active'
                                ? 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700'
                                : 'rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-600'
                            }
                          >
                            {tStatus(user.status)}
                          </span>
                        </td>
                        <td className="py-3">
                          <button
                            onClick={() => toggleUser(user)}
                            className={
                              user.status === 'Active'
                                ? 'rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50'
                                : 'rounded-lg border border-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10'
                            }
                          >
                            {user.status === 'Active' ? t("Suspend") : t("Activate")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-4 text-xs text-slate-400">
              {t('Showing {shown} of {total} synthetic accounts.', {
                shown: filteredUsers.length,
                total: users.length,
              })}
            </p>
          </div>
        </section>
      )}

      {tab === 'grievances' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("Grievances & Disputes")}</h2>
            <p className="text-sm text-slate-500">
              Two-way accountability desk. Patient complaints against doctors and doctor-raised
              issues against patients sync live from their portals. Every action appends to
              Privacy-Safe Audit Logs.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setGrievanceView('patient-doctor')}
              className={
                grievanceView === 'patient-doctor'
                  ? 'flex items-center gap-2 rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white'
                  : 'flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]'
              }
            >
              
              {t("Patient → Doctor Complaints")}
              <span
                className={
                  grievanceView === 'patient-doctor'
                    ? 'rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold'
                    : 'rounded-full bg-[#142D4E]/10 px-2 py-0.5 text-xs font-bold text-[#142D4E]'
                }
              >
                {patientComplaints.length}
              </span>
            </button>
            <button
              onClick={() => setGrievanceView('doctor-patient')}
              className={
                grievanceView === 'doctor-patient'
                  ? 'flex items-center gap-2 rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white'
                  : 'flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]'
              }
            >
              
              {t("Doctor → Patient Issues")}
              <span
                className={
                  grievanceView === 'doctor-patient'
                    ? 'rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold'
                    : 'rounded-full bg-[#142D4E]/10 px-2 py-0.5 text-xs font-bold text-[#142D4E]'
                }
              >
                {grievanceIssues.length}
              </span>
            </button>
          </div>

          {grievanceView === 'patient-doctor' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              {patientComplaints.length === 0 ? (
                <EmptyState
                  title={t("No patient complaints found")}
                  description="Patient-raised complaints appear here instantly. Reset the grievance desk to reload the live synthetic demo data."
                  onAction={() => {
                    setPatientComplaints(loadPatientComplaints())
                    setGrievanceIssues(loadDoctorIssues())
                  }}
                />
              ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Complaint ID")}</th>
                      <th className="py-2 pr-4">{t("Patient")}</th>
                      <th className="py-2 pr-4">{t("Doctor")}</th>
                      <th className="py-2 pr-4">{t("Category")}</th>
                      <th className="py-2 pr-4">{t("Exact Problem")}</th>
                      <th className="py-2 pr-4">{t("Timestamp")}</th>
                      <th className="py-2 pr-4">{t("Status")}</th>
                      <th className="py-2">{t("Admin Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patientComplaints.map((complaint) => (
                      <tr key={complaint.id} className="border-b border-slate-100 align-top">
                        <td className="py-3 pr-4 font-mono text-xs font-bold text-[#16A6A1]">
                          {complaint.id}
                        </td>
                        <td className="py-3 pr-4 font-medium text-[#142D4E]">
                          {complaint.patientName}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-[#142D4E]">{complaint.doctorName}</p>
                          <p className="text-xs text-slate-400">{complaint.doctorSpecialty}</p>
                        </td>
                        <td className="py-3 pr-4">
                          {t(complaint.category as TranslationKey)}
                        </td>
                        <td className="max-w-xs py-3 pr-4 text-slate-600">
                          {complaint.description}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-xs text-slate-500">
                          {complaint.timestamp}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${PATIENT_COMPLAINT_STATUS_STYLES[complaint.status]}`}
                          >
                            {tStatus(complaint.status)}
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-col gap-2">
                            <button
                              onClick={() =>
                                applyPatientComplaintAction(
                                  complaint,
                                  'Warning Issued',
                                  'Warning issued to doctor'
                                )
                              }
                              disabled={complaint.status === 'Warning Issued'}
                              className="whitespace-nowrap rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Issue Warning")}
                            </button>
                            <button
                              onClick={() =>
                                applyPatientComplaintAction(
                                  complaint,
                                  'Doctor Suspended',
                                  'Doctor suspended after complaint'
                                )
                              }
                              disabled={complaint.status === 'Doctor Suspended'}
                              className="whitespace-nowrap rounded-lg bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Suspend Doctor")}
                            </button>
                            <button
                              onClick={() =>
                                applyPatientComplaintAction(
                                  complaint,
                                  'Resolved',
                                  'Patient complaint marked resolved'
                                )
                              }
                              disabled={complaint.status === 'Resolved'}
                              className="whitespace-nowrap rounded-lg bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Mark Resolved")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
              <p className="mt-4 text-xs text-slate-400">
                Live patient-raised complaints from the patient portal. Status changes sync back to
                the patient instantly and append a metadata-only audit event.
              </p>
            </div>
          )}

          {grievanceView === 'doctor-patient' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              {grievanceIssues.length === 0 ? (
                <EmptyState
                  title={t("No doctor-raised issues found")}
                  description="Doctor-reported patient issues appear here instantly. Reset the grievance desk to reload the live synthetic demo data."
                  onAction={() => {
                    setGrievanceIssues(loadDoctorIssues())
                    setPatientComplaints(loadPatientComplaints())
                  }}
                />
              ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Ticket ID")}</th>
                      <th className="py-2 pr-4">{t("Reporting Doctor")}</th>
                      <th className="py-2 pr-4">{t("Target Patient")}</th>
                      <th className="py-2 pr-4">{t("Category")}</th>
                      <th className="py-2 pr-4">{t("Exact Problem")}</th>
                      <th className="py-2 pr-4">{t("Timestamp")}</th>
                      <th className="py-2 pr-4">{t("Status")}</th>
                      <th className="py-2">{t("Admin Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grievanceIssues.map((issue) => (
                      <tr key={issue.ticketId} className="border-b border-slate-100 align-top">
                        <td className="py-3 pr-4 font-mono text-xs font-bold text-[#16A6A1]">
                          {issue.ticketId}
                        </td>
                        <td className="py-3 pr-4 font-medium text-[#142D4E]">{issue.doctorName}</td>
                        <td className="py-3 pr-4">{issue.patientName}</td>
                        <td className="py-3 pr-4">
                          {t(issue.category as TranslationKey)}
                        </td>
                        <td className="max-w-xs py-3 pr-4 text-slate-600">{issue.description}</td>
                        <td className="whitespace-nowrap py-3 pr-4 text-xs text-slate-500">
                          {issue.timestamp}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${GRIEVANCE_STATUS_STYLES[issue.status]}`}
                          >
                            {tStatus(issue.status)}
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-col gap-2">
                            <button
                              onClick={() =>
                                applyGrievanceAction(
                                  issue,
                                  'Notice Sent to Patient',
                                  'Official notice sent to patient'
                                )
                              }
                              disabled={issue.status === 'Notice Sent to Patient'}
                              className="whitespace-nowrap rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Send Official Notice")}
                            </button>
                            <button
                              onClick={() =>
                                applyGrievanceAction(
                                  issue,
                                  'Booking Restricted',
                                  'Patient booking restricted'
                                )
                              }
                              disabled={issue.status === 'Booking Restricted'}
                              className="whitespace-nowrap rounded-lg bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Restrict Patient Booking")}
                            </button>
                            <button
                              onClick={() =>
                                applyGrievanceAction(issue, 'Resolved', 'Grievance marked resolved')
                              }
                              disabled={issue.status === 'Resolved'}
                              className="whitespace-nowrap rounded-lg bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              
                              {t("Mark Resolved")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
              <p className="mt-4 text-xs text-slate-400">
                Status changes sync instantly to the patient and doctor portals and append a
                metadata-only audit event.
              </p>
            </div>
          )}
        </section>
      )}

      {tab === 'refunds' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">
              {t('Refund Escalations')}
            </h2>
            <p className="text-sm text-slate-500">
              {t('Refunds unresolved by a clinic for 48 hours are escalated here for Super Admin action.')}
            </p>
          </div>

          {refundNotice && (
            <p
              role="status"
              className="rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3 text-sm font-medium text-[#142D4E]"
            >
              {refundNotice}
            </p>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#142D4E]">
                {t('48-hour escalated refunds')}
              </h3>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
                {pendingRefundCount} {t('pending')}
              </span>
            </div>

            {refundEscalations.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={t('No escalated refunds')}
                  description={t('Clinic refund requests that cross the 48-hour window will appear here automatically.')}
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {refundEscalations.map((slot) => {
                  const isResolved =
                    slot.refund_status === 'REFUNDED' || slot.refund_status === 'REJECTED'
                  return (
                  <div
                    key={slot.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/40 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#142D4E]">
                          {slot.patient_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {slot.doctor_name} | {slot.refund_reason || t('No reason provided')}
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
                        <span
                          className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            slot.refund_status === 'REFUNDED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : slot.refund_status === 'REJECTED'
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {isResolved
                            ? tStatus(slot.refund_status)
                            : slot.refund_status_label || tStatus(slot.refund_status)}
                        </span>
                      </div>
                      <div className="w-full sm:w-72">
                        {isResolved ? (
                          <p
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                              slot.refund_status === 'REFUNDED'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {t('Status:')} {tStatus(slot.refund_status)}
                          </p>
                        ) : (
                          <>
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
                                placeholder="123456789012"
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                              />
                            </label>
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                onClick={() => void resolveRefund(slot, 'REFUNDED')}
                                disabled={resolvingRefundId === slot.id}
                                className="flex-1 rounded-xl bg-[#16A6A1] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                              >
                                {t('Mark Refund Paid')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void resolveRefund(slot, 'REJECTED')}
                                disabled={resolvingRefundId === slot.id}
                                className="flex-1 rounded-xl bg-red-100 px-3 py-2 text-xs font-bold text-red-700 transition-colors hover:bg-red-200 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {t('Reject Refund')}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'audit-logs' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-[#142D4E]">{t("Privacy-Safe Audit Logs")}</h2>
              <p className="text-sm text-slate-500">
                Metadata-only events with hashed actor IDs. Zero raw medical records are stored or
                shown here.
              </p>
            </div>
            <button
              onClick={exportMetadataAudit}
              className="rounded-xl bg-[#142D4E] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0f233d]"
            >
              
              {t("Export Metadata CSV")}
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={auditSearch}
                onChange={(event) => setAuditSearch(event.target.value)}
                placeholder={t("Search events or hashed IDs")}
                className="w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                {AUDIT_ROLES.map((role) => (
                  <button
                    key={role}
                    onClick={() => setAuditRole(role)}
                    className={
                      auditRole === role
                        ? 'rounded-xl bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white'
                        : 'rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#16A6A1]'
                    }
                  >
                      {t(role as TranslationKey)}
                  </button>
                ))}
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={t("No audit events found")}
                  description={
                    auditSearch.trim() || auditRole !== 'All'
                      ? 'No metadata events match the current search and role filters. Reset both filters to view the complete privacy-safe audit trail.'
                      : 'Metadata-only events will appear here as platform activity is recorded.'
                  }
                  onAction={() => {
                    setAuditRole('All')
                    setAuditSearch('')
                  }}
                />
              </div>
            ) : (
              <div className="mt-4 w-full overflow-x-auto">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-4">{t("Timestamp")}</th>
                      <th className="py-2 pr-4">{t("Event Action")}</th>
                      <th className="py-2 pr-4">{t("Role")}</th>
                      <th className="py-2">{t("Hashed Actor ID")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((log, index) => (
                      <tr key={`${log.timestamp}-${index}`} className="border-b border-slate-100">
                        <td className="whitespace-nowrap py-3 pr-4 text-slate-500">
                          {log.timestamp}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {t(log.action as TranslationKey)}
                        </td>
                        <td className="py-3 pr-4">{t(log.role as TranslationKey)}</td>
                        <td className="py-3 font-mono text-xs text-slate-500">{log.actorHash}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-4 text-xs text-slate-400">
              {t(
                'Showing {shown} of {total} metadata events • patient identities are hashed, clinical content is never recorded.',
                { shown: filteredLogs.length, total: logs.length }
              )}
            </p>
          </div>
        </section>
      )}

      {tab === 'dpdp' && (
        <section className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#142D4E]">{t("DPDP Compliance")}</h2>
            <p className="text-sm text-slate-500">
              
              {t("DPDP Act 2023 / Rules 2025 governance checklist for this synthetic platform.")}
            </p>
          </div>

          <div className="rounded-2xl border border-[#16A6A1]/30 bg-[#16A6A1]/5 p-4 text-sm font-medium text-[#142D4E]">
            {controls.length}/{controls.length} governance controls active • zero clinical records
            exposed to Super Admin
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {controls.map((control) => (
              <div
                key={control.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#142D4E]">
                      {t(control.title as TranslationKey)}: {tStatus(control.status)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {t(control.detail as TranslationKey)}
                    </p>
                    <p className="mt-2 text-xs text-slate-400">
                      {t(control.lastVerified as TranslationKey)}
                    </p>
                  </div>
                  <button
                    onClick={() => reverifyControl(control)}
                    className="whitespace-nowrap rounded-lg border border-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-[#16A6A1] transition-colors hover:bg-[#16A6A1]/10"
                  >
                    
                    {t("Re-verify")}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-[#142D4E]">{t("Data Protection Officer:")}</span>{' '}
              dpo@gravix.health (synthetic demo contact) • Grievance response window: 7 working days
              • Audit exports contain metadata only.
            </p>
          </div>
        </section>
      )}

      {docsDoctor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t("Credential documents")}
        >
          <div className="mx-3 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-xl font-bold text-[#142D4E]">{t("Credential Documents")}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-600">
              <span>
                {docsDoctor.name} — {t(docsDoctor.system as TranslationKey)} •{' '}
                {docsDoctor.degree} • {docsDoctor.regNo}
              </span>
              <CouncilVerifiedBadge
                verificationStatus={docsDoctor.verificationStatus}
                councilRegNo={docsDoctor.councilRegNo || docsDoctor.regNo}
              />
            </p>
            <ul className="mt-4 space-y-2">
              {docsDoctor.docs.map((doc) => (
                <li
                  key={doc}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm"
                >
                  <span className="text-[#142D4E]">{t(doc as TranslationKey)}</span>
                  <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                    
                    {t("Synthetic PDF")}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[#142D4E]">
                  {t('Secure Certificate Preview')}
                </h4>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                  {t('Watermarked verification copy')}
                </span>
              </div>

              {docsDoctor.certificateUrl ? (
                certificatePreviewLoading ? (
                  <p className="mt-3 text-sm text-slate-500">
                    {t('Loading certificate preview...')}
                  </p>
                ) : certificatePreviewError ? (
                  <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {certificatePreviewError}
                  </p>
                ) : certificatePreviewUrl ? (
                  certificatePreviewIsPdf ? (
                    <iframe
                      src={certificatePreviewUrl}
                      title={t('Secure Certificate Preview')}
                      className="mt-3 h-80 w-full rounded-lg border border-slate-200"
                    />
                  ) : (
                    <img
                      src={certificatePreviewUrl}
                      alt={t('Secure Certificate Preview')}
                      className="mt-3 max-h-80 w-full rounded-lg border border-slate-200 object-contain"
                    />
                  )
                ) : null
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  {docsDoctor.certificateSha256
                    ? t('Certificate copy purged')
                    : t('No certificate file uploaded.')}
                </p>
              )}

              {(docsDoctor.certificateUploadedAt || docsDoctor.certificatePurgedAt) && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  {docsDoctor.certificateUploadedAt && (
                    <span>
                      {t('Uploaded')}: {formatLiveTimestamp(docsDoctor.certificateUploadedAt)}
                    </span>
                  )}
                  {docsDoctor.certificatePurgedAt && (
                    <span>
                      {t('Purged')}: {formatLiveTimestamp(docsDoctor.certificatePurgedAt)}
                    </span>
                  )}
                </div>
              )}

              {docsDoctor.certificateSha256 && (
                <div className="mt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t('Certificate SHA-256')}
                  </p>
                  <code className="mt-1 block break-all rounded-lg bg-slate-950 p-2.5 text-[11px] text-emerald-300">
                    {docsDoctor.certificateSha256}
                  </code>
                </div>
              )}

              {registryLinksFor(docsDoctor).length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t('Official Council Registry')}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {registryLinksFor(docsDoctor).map((link) => (
                      <a
                        key={link.url}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-[#16A6A1] hover:underline"
                      >
                        {link.name}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <p className="mt-4 rounded-xl bg-[#F3F6FA] p-3 text-xs text-slate-500">
              Platform document review only — not external government registry certification. All
              documents shown are synthetic demo records.
            </p>
            <div className="mt-5 flex justify-end">
              <button
                onClick={closeDocs}
                className="min-h-[40px] rounded-xl bg-[#142D4E] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0f233d]"
              >
                
                {t("Close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 max-w-sm rounded-xl bg-[#142D4E] px-4 py-3 text-sm font-medium text-white shadow-xl">
          {t(toast as TranslationKey)}
        </div>
      )}
    </PortalLayout>
  )
}

export default AdminPortal

export type GrievanceStatus = 'Open' | 'Notice Sent to Patient' | 'Booking Restricted' | 'Resolved'

export type PatientComplaintStatus = 'Open' | 'Warning Issued' | 'Doctor Suspended' | 'Resolved'

export type DoctorIssue = {
  ticketId: string
  doctorName: string
  patientName: string
  category: string
  description: string
  timestamp: string
  status: GrievanceStatus
}

export type PatientComplaint = {
  id: string
  patientName: string
  doctorName: string
  doctorSpecialty: string
  category: string
  description: string
  timestamp: string
  status: PatientComplaintStatus
}

export const GRIEVANCE_STORAGE_KEY = 'gravix-doctor-patient-issues'
export const GRIEVANCE_EVENT = 'gravix:grievances-updated'

export const PATIENT_ISSUE_STORAGE_KEY = 'gravix-patient-doctor-issues'
export const PATIENT_ISSUE_EVENT = 'gravix:patient-issues-updated'

export const ISSUE_PATIENTS = ['Aarav Kulkarni', 'Meera Joshi', 'Rohan Verma'] as const

export const ISSUE_CATEGORIES = [
  'Unpaid Consultation Fee',
  'Abusive / Unprofessional Behavior',
  'Repeated Slot No-Show',
  'Fake / Tampered Report',
  'Spam / Harassment',
] as const

export const DOCTOR_ISSUE_OPTIONS = [
  { name: 'Dr. R. Patil', specialty: 'MS Ortho (Allopathy)' },
  { name: 'Dr. S. Kulkarni', specialty: 'BHMS (Homeopathy)' },
  { name: 'Dr. A. Deshmukh', specialty: 'BAMS (Ayurveda)' },
  { name: 'Dr. N. Joshi', specialty: 'General Surgeon' },
] as const

export const DOCTOR_ISSUE_CATEGORIES = [
  'Overcharging / Fee Dispute',
  'Doctor No-Show',
  'Unprofessional Behavior',
  'Incomplete Prescription',
  'Audio / Technical Failure',
] as const

export const GRIEVANCE_STATUS_STYLES: Record<GrievanceStatus, string> = {
  Open: 'bg-amber-100 text-amber-700',
  'Notice Sent to Patient': 'bg-sky-100 text-sky-700',
  'Booking Restricted': 'bg-red-100 text-red-600',
  Resolved: 'bg-[#16A6A1]/10 text-[#16A6A1]',
}

export const PATIENT_COMPLAINT_STATUS_STYLES: Record<PatientComplaintStatus, string> = {
  Open: 'bg-amber-100 text-amber-700',
  'Warning Issued': 'bg-orange-100 text-orange-700',
  'Doctor Suspended': 'bg-red-100 text-red-600',
  Resolved: 'bg-[#16A6A1]/10 text-[#16A6A1]',
}

const SEED_ISSUES: DoctorIssue[] = [
  {
    ticketId: 'GRX-DOC-2026-01',
    doctorName: 'Dr. R. Patil',
    patientName: 'Meera Joshi',
    category: 'Unpaid Consultation Fee',
    description:
      'Consultation fee of ₹500 for the 12 Feb 2026 audio follow-up remains unpaid after two reminders. Invoice GRX-INV-2026-0318 is still open.',
    timestamp: '12 Feb 2026, 10:14 AM',
    status: 'Notice Sent to Patient',
  },
]

const SEED_PATIENT_COMPLAINTS: PatientComplaint[] = [
  {
    id: 'GRX-PAT-2026-01',
    patientName: 'Aisha R.',
    doctorName: 'Dr. S. Sharma',
    doctorSpecialty: 'BHMS (Homeopathy)',
    category: 'Incomplete Prescription',
    description:
      'The digital prescription from the 03 Feb 2026 consult listed only one of the two medicines agreed during the call, delaying the full treatment course.',
    timestamp: '03 Feb 2026, 06:40 PM',
    status: 'Warning Issued',
  },
  {
    id: 'GRX-PAT-2026-02',
    patientName: 'Aisha R.',
    doctorName: 'Dr. R. Patil',
    doctorSpecialty: 'MS Ortho (Allopathy)',
    category: 'Overcharging / Fee Dispute',
    description:
      'Charged ₹500 for a 15-minute audio follow-up on 28 Jan 2026 while the published consultation plan fee for that slot was ₹300.',
    timestamp: '28 Jan 2026, 05:10 PM',
    status: 'Resolved',
  },
]

export const formatIssueTimestamp = () =>
  new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export const loadDoctorIssues = (): DoctorIssue[] => {
  try {
    const raw = localStorage.getItem(GRIEVANCE_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(GRIEVANCE_STORAGE_KEY, JSON.stringify(SEED_ISSUES))
      return SEED_ISSUES
    }
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed as DoctorIssue[]
    }
    return SEED_ISSUES
  } catch {
    return SEED_ISSUES
  }
}

export const saveDoctorIssues = (issues: DoctorIssue[]) => {
  try {
    localStorage.setItem(GRIEVANCE_STORAGE_KEY, JSON.stringify(issues))
    window.dispatchEvent(new CustomEvent(GRIEVANCE_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const addDoctorIssue = (issue: DoctorIssue): DoctorIssue[] => {
  const next = [issue, ...loadDoctorIssues()]
  saveDoctorIssues(next)
  return next
}

export const updateDoctorIssueStatus = (
  ticketId: string,
  status: GrievanceStatus
): DoctorIssue[] => {
  const next = loadDoctorIssues().map((issue) =>
    issue.ticketId === ticketId ? { ...issue, status } : issue
  )
  saveDoctorIssues(next)
  return next
}

export const nextTicketId = (issues: DoctorIssue[]): string => {
  const highest = issues.reduce((max, issue) => {
    const match = issue.ticketId.match(/GRX-DOC-2026-(\d+)/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return `GRX-DOC-2026-${String(highest + 1).padStart(2, '0')}`
}

export const loadPatientComplaints = (): PatientComplaint[] => {
  try {
    const raw = localStorage.getItem(PATIENT_ISSUE_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(PATIENT_ISSUE_STORAGE_KEY, JSON.stringify(SEED_PATIENT_COMPLAINTS))
      return SEED_PATIENT_COMPLAINTS
    }
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed as PatientComplaint[]
    }
    return SEED_PATIENT_COMPLAINTS
  } catch {
    return SEED_PATIENT_COMPLAINTS
  }
}

export const savePatientComplaints = (complaints: PatientComplaint[]) => {
  try {
    localStorage.setItem(PATIENT_ISSUE_STORAGE_KEY, JSON.stringify(complaints))
    window.dispatchEvent(new CustomEvent(PATIENT_ISSUE_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const addPatientComplaint = (complaint: PatientComplaint): PatientComplaint[] => {
  const next = [complaint, ...loadPatientComplaints()]
  savePatientComplaints(next)
  return next
}

export const updatePatientComplaintStatus = (
  ticketId: string,
  status: PatientComplaintStatus
): PatientComplaint[] => {
  const next = loadPatientComplaints().map((complaint) =>
    complaint.id === ticketId ? { ...complaint, status } : complaint
  )
  savePatientComplaints(next)
  return next
}

export const nextPatientTicketId = (complaints: PatientComplaint[]): string => {
  const highest = complaints.reduce((max, complaint) => {
    const match = complaint.id.match(/GRX-PAT-2026-(\d+)/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return `GRX-PAT-2026-${String(highest + 1).padStart(2, '0')}`
}

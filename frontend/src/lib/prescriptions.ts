export type SharedRxMedicine = {
  name: string
  dosage: string
  potency: string
  timing: string
  days: string
  generic_salt?: string
  brand_name?: string
  dosage_form?: string
  strength?: string
  pediatric_dose?: string
  patient_instructions?: {
    en: string
    mr: string
    hi: string
  }
  is_schedule_x?: boolean
  is_pediatric_friendly?: boolean
}

export type SharedRx = {
  id: string
  patientName: string
  medicalSystem: string
  doctorName: string
  councilNo: string
  symptoms: string[]
  medicines: SharedRxMedicine[]
  advisedTest: string
  postOpOrDietNotes: string
  issuedAt: string
  locked: true
}

export type AdvisedTestStatus = 'PENDING' | 'COMPLETED'

export type AdvisedTest = {
  id: string
  rxId: string
  testName: string
  patientName: string
  doctorName: string
  status: AdvisedTestStatus
  advisedAt: string
  completedAt?: string
}

export type RxAuditEntry = {
  timestamp: string
  event: string
  role: 'Doctor'
  actorHash: string
}

export const SHARED_RX_STORAGE_KEY = 'gravix_shared_rx'
export const SHARED_ADVISED_TESTS_STORAGE_KEY = 'gravix_shared_advised_tests'
export const SHARED_RX_EVENT = 'gravix:shared-rx-updated'
export const SHARED_TESTS_EVENT = 'gravix:shared-tests-updated'
export const RX_AUDIT_STORAGE_KEY = 'gravix_shared_rx_audit'
export const RX_AUDIT_EVENT = 'gravix:rx-audit-updated'

const parseArray = <T,>(raw: string | null): T[] => {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

export const loadSharedRx = (): SharedRx[] => {
  try {
    return parseArray<SharedRx>(localStorage.getItem(SHARED_RX_STORAGE_KEY))
  } catch {
    return []
  }
}

export const saveSharedRx = (prescriptions: SharedRx[]) => {
  try {
    localStorage.setItem(SHARED_RX_STORAGE_KEY, JSON.stringify(prescriptions))
    window.dispatchEvent(new CustomEvent(SHARED_RX_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const addSharedRx = (prescription: SharedRx): SharedRx[] => {
  const next = [prescription, ...loadSharedRx()]
  saveSharedRx(next)
  return next
}

export const nextSharedRxId = (existing: SharedRx[]): string => {
  const highest = existing.reduce((max, prescription) => {
    const match = prescription.id.match(/GRX-RX-2026-(\d+)/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 143)
  const taken = new Set(existing.map((prescription) => prescription.id))
  let next = highest + 1
  while (taken.has(`GRX-RX-2026-${String(next).padStart(4, '0')}`)) {
    next += 1
  }
  return `GRX-RX-2026-${String(next).padStart(4, '0')}`
}

export const loadAdvisedTests = (): AdvisedTest[] => {
  try {
    return parseArray<AdvisedTest>(localStorage.getItem(SHARED_ADVISED_TESTS_STORAGE_KEY))
  } catch {
    return []
  }
}

export const saveAdvisedTests = (tests: AdvisedTest[]) => {
  try {
    localStorage.setItem(SHARED_ADVISED_TESTS_STORAGE_KEY, JSON.stringify(tests))
    window.dispatchEvent(new CustomEvent(SHARED_TESTS_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const addAdvisedTest = (test: AdvisedTest): AdvisedTest[] => {
  const next = [test, ...loadAdvisedTests()]
  saveAdvisedTests(next)
  return next
}

export const completeAdvisedTest = (testId: string): AdvisedTest[] => {
  const next = loadAdvisedTests().map((test) =>
    test.id === testId && test.status === 'PENDING'
      ? { ...test, status: 'COMPLETED' as const, completedAt: new Date().toISOString() }
      : test
  )
  saveAdvisedTests(next)
  return next
}

export const loadRxAudit = (): RxAuditEntry[] => {
  try {
    return parseArray<RxAuditEntry>(localStorage.getItem(RX_AUDIT_STORAGE_KEY))
  } catch {
    return []
  }
}

export const appendRxAudit = (entry: RxAuditEntry) => {
  try {
    const next = [entry, ...loadRxAudit()].slice(0, 50)
    localStorage.setItem(RX_AUDIT_STORAGE_KEY, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(RX_AUDIT_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const formatRxAuditTimestamp = () =>
  new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

export const formatSharedRxDate = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export const hashDoctorId = (value: string): string => {
  const normalized = value.trim().toLowerCase()
  let hash = 5381
  for (let index = 0; index < normalized.length; index += 1) {
    hash = ((hash << 5) + hash + normalized.charCodeAt(index)) >>> 0
  }
  return `usr_${hash.toString(16).padStart(8, '0')}`
}

export const formatMedicineDetails = (medicine: SharedRxMedicine): string => {
  const parts = [
    medicine.dosage,
    medicine.potency ? `Potency ${medicine.potency}` : '',
    medicine.timing,
    medicine.days,
  ].filter((part) => part.trim().length > 0)
  return parts.join(' • ')
}

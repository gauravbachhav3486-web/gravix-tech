export type EmergencyProfile = {
  bloodGroup: string
  allergies: string
  contact: string
  updatedAt: string
}

export type EmergencyAuditEntry = {
  timestamp: string
  event: string
  role: 'Emergency Responder'
  actorHash: string
  patientId?: string
}

export type EmergencyScanContext = {
  patientId: string
  token: string
  fullName?: string
}

export const EMERGENCY_PROFILE_STORAGE_PREFIX = 'gravix-emergency-profile-v2:'
export const EMERGENCY_SCAN_CONTEXT_STORAGE_KEY = 'gravix-emergency-scan-context-v1'
export const EMERGENCY_AUDIT_STORAGE_KEY = 'gravix-emergency-audit'
export const EMERGENCY_EVENT = 'gravix:emergency-updated'

export const EMERGENCY_PURPOSES = [
  'Ambulance / Road Accident',
  'Hospital ER Admission',
  'Unconscious Patient Care',
] as const

const storageAvailable = (kind: 'localStorage' | 'sessionStorage'): boolean => {
  try {
    return typeof window !== 'undefined' && Boolean(window[kind])
  } catch {
    return false
  }
}

const profileStorageKey = (patientId: string) =>
  `${EMERGENCY_PROFILE_STORAGE_PREFIX}${patientId.trim()}`

export const saveEmergencyProfile = (
  profile: Omit<EmergencyProfile, 'updatedAt'>,
  patientId?: string | null
) => {
  const scopedPatientId = (patientId ?? '').trim()
  if (!scopedPatientId || !storageAvailable('localStorage')) return
  try {
    localStorage.setItem(
      profileStorageKey(scopedPatientId),
      JSON.stringify({
        ...profile,
        updatedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      })
    )
    window.dispatchEvent(new CustomEvent(EMERGENCY_EVENT))
  } catch {
    // Local storage is unavailable - the live profile remains the source of truth.
  }
}

export const loadEmergencyProfile = (patientId?: string | null): EmergencyProfile | null => {
  const scopedPatientId = (patientId ?? '').trim()
  if (!scopedPatientId || !storageAvailable('localStorage')) return null
  try {
    const raw = localStorage.getItem(profileStorageKey(scopedPatientId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      return parsed as EmergencyProfile
    }
    return null
  } catch {
    return null
  }
}

export const saveEmergencyScanContext = (context: EmergencyScanContext) => {
  const patientId = context.patientId.trim()
  const token = context.token.trim()
  if (!patientId || !token) return
  if (!storageAvailable('sessionStorage')) return
  try {
    sessionStorage.setItem(
      EMERGENCY_SCAN_CONTEXT_STORAGE_KEY,
      JSON.stringify({
        patientId,
        token,
        fullName: context.fullName?.trim() || '',
      })
    )
  } catch {
    // Session storage is unavailable - the scan page will ask to reopen the QR card.
  }
}

export const loadEmergencyScanContext = (): EmergencyScanContext | null => {
  if (!storageAvailable('sessionStorage')) return null
  try {
    const raw = sessionStorage.getItem(EMERGENCY_SCAN_CONTEXT_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    const patientId = typeof record.patientId === 'string' ? record.patientId.trim() : ''
    const token = typeof record.token === 'string' ? record.token.trim() : ''
    if (!patientId || !token) return null
    return {
      patientId,
      token,
      fullName: typeof record.fullName === 'string' ? record.fullName : '',
    }
  } catch {
    return null
  }
}

export const loadEmergencyAudit = (): EmergencyAuditEntry[] => {
  if (!storageAvailable('localStorage')) return []
  try {
    const raw = localStorage.getItem(EMERGENCY_AUDIT_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed as EmergencyAuditEntry[]
    }
    return []
  } catch {
    return []
  }
}

export const appendEmergencyAudit = (entry: EmergencyAuditEntry) => {
  if (!storageAvailable('localStorage')) return
  try {
    const next = [entry, ...loadEmergencyAudit()].slice(0, 50)
    localStorage.setItem(EMERGENCY_AUDIT_STORAGE_KEY, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(EMERGENCY_EVENT))
  } catch {
    // Local storage is unavailable - audit stays in the live server trail.
  }
}

export const formatAuditTimestamp = () =>
  new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

export const hashResponder = (responder: string): string => {
  const value = responder.trim().toLowerCase()
  let hash = 5381
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0
  }
  return `usr_${hash.toString(16).padStart(8, '0')}`
}

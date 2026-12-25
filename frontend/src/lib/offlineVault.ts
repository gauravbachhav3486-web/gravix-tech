export type OfflineVaultPrescription = {
  rxCode: string
  patientName: string
  doctorName: string
  medicines: string
  advisedTests: string
}

export type OfflineVaultSnapshot = {
  patientId: string
  fullName: string
  relationshipLabel: string
  bloodGroup: string
  criticalAllergies: string
  emergencyToken: string
  emergencyContactName: string
  emergencyContactPhone: string
  prescriptions: OfflineVaultPrescription[]
  syncedAtISO: string
}

const OFFLINE_VAULT_PREFIX = 'grx_offline_vault_v1_'
const OFFLINE_VAULT_MAX_BYTES = 50_000

const isStorageAvailable = (): boolean =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'

const buildOfflineVaultKey = (patientId: string): string =>
  `${OFFLINE_VAULT_PREFIX}${patientId}`

const readSnapshot = (patientId: string): OfflineVaultSnapshot | null => {
  if (!isStorageAvailable()) return null

  try {
    const key = buildOfflineVaultKey(patientId)
    const raw = window.localStorage.getItem(key)
    if (!raw) return null

    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null

    const record = parsed as Record<string, unknown>
    if (record.patientId !== patientId) return null

    const prescriptionsRecord = Array.isArray(record.prescriptions)
      ? (record.prescriptions as OfflineVaultPrescription[])
      : []

    return {
      patientId,
      fullName: typeof record.fullName === 'string' ? record.fullName : '',
      relationshipLabel:
        typeof record.relationshipLabel === 'string' ? record.relationshipLabel : 'Self',
      bloodGroup: typeof record.bloodGroup === 'string' ? record.bloodGroup : '',
      criticalAllergies:
        typeof record.criticalAllergies === 'string' ? record.criticalAllergies : '',
      emergencyToken: typeof record.emergencyToken === 'string' ? record.emergencyToken : '',
      emergencyContactName:
        typeof record.emergencyContactName === 'string' ? record.emergencyContactName : '',
      emergencyContactPhone:
        typeof record.emergencyContactPhone === 'string' ? record.emergencyContactPhone : '',
      prescriptions: prescriptionsRecord,
      syncedAtISO: typeof record.syncedAtISO === 'string' ? record.syncedAtISO : '',
    }
  } catch {
    return null
  }
}

export const saveOfflineVault = (snapshot: OfflineVaultSnapshot): boolean => {
  if (!isStorageAvailable()) return false

  try {
    const serialized = JSON.stringify(snapshot)
    if (serialized.length > OFFLINE_VAULT_MAX_BYTES) return false

    window.localStorage.setItem(buildOfflineVaultKey(snapshot.patientId), serialized)
    return true
  } catch {
    return false
  }
}

export const loadOfflineVault = (patientId?: string | null): OfflineVaultSnapshot | null => {
  if (!patientId) return null
  return readSnapshot(patientId)
}

export const clearOfflineVault = (): void => {
  if (!isStorageAvailable()) return

  const keysToRemove: string[] = []
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index)
    if (key && key.startsWith(OFFLINE_VAULT_PREFIX)) keysToRemove.push(key)
  }

  keysToRemove.forEach((key) => {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Ignore storage failures during privacy cleanup.
    }
  })
}

export const hasOfflineVault = (patientId?: string | null): boolean => {
  if (!patientId) return false
  return window.localStorage.getItem(buildOfflineVaultKey(patientId)) !== null
}

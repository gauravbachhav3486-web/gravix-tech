import { normalizeSelectedLocation } from '../data/indiaLocations'

export type ClinicClaimDraft = {
  clinic_name: string
  address: string
  state: string
  district: string
  taluka: string
  city: string
  google_maps_url: string
}

export const CLINIC_CLAIM_STORAGE_KEY = 'gravix_clinic_claim_draft'

const cleanText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

export const normalizeClinicClaimDraft = (
  value: Partial<ClinicClaimDraft> | null | undefined
): ClinicClaimDraft | null => {
  if (!value || typeof value !== 'object') return null
  const clinicName = cleanText(value.clinic_name)
  const address = cleanText(value.address)
  if (!clinicName && !address) return null
  const location = normalizeSelectedLocation({
    state: cleanText(value.state) || 'Maharashtra',
    district: cleanText(value.district),
    taluka: cleanText(value.taluka),
    city: cleanText(value.city),
  })
  const rawMapsUrl = cleanText(value.google_maps_url)
  const googleMapsUrl = /^https?:\/\//i.test(rawMapsUrl) ? rawMapsUrl : ''
  return {
    clinic_name: clinicName,
    address,
    ...location,
    google_maps_url: googleMapsUrl,
  }
}

export const saveClinicClaimDraft = (
  draft: Partial<ClinicClaimDraft>
): ClinicClaimDraft | null => {
  const normalized = normalizeClinicClaimDraft(draft)
  if (!normalized || typeof window === 'undefined') return normalized
  try {
    localStorage.setItem(CLINIC_CLAIM_STORAGE_KEY, JSON.stringify(normalized))
  } catch {
    return normalized
  }
  return normalized
}

export const loadClinicClaimDraft = (): ClinicClaimDraft | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(CLINIC_CLAIM_STORAGE_KEY)
    if (!raw) return null
    return normalizeClinicClaimDraft(JSON.parse(raw) as Partial<ClinicClaimDraft>)
  } catch {
    return null
  }
}

export const clearClinicClaimDraft = (): void => {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(CLINIC_CLAIM_STORAGE_KEY)
  } catch {
  }
}

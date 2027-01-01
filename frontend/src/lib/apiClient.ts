import { useEffect, useState } from 'react'
import { clearOfflineVault } from './offlineVault'

export type DemoRole = 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST' | 'SUPER_ADMIN'

export type DemoPersona = {
  role: DemoRole
  email: string
  label: string
}

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api'
).replace(/\/+$/, '')
export const DEMO_PERSONA_EVENT = 'gravix:demo-persona-changed'

export const PERSONAS = {
  patient: {
    role: 'PATIENT',
    email: 'aarav.kulkarni@demo.gravix',
    label: 'Aarav Kulkarni (Patient)',
  },
  doctorPatil: {
    role: 'DOCTOR',
    email: 'dr.patil@demo.gravix',
    label: 'Dr. R. Patil (Consented)',
  },
  doctorKulkarni: {
    role: 'DOCTOR',
    email: 'dr.kulkarni@demo.gravix',
    label: 'Dr. S. Kulkarni (No Consent)',
  },
  receptionist: {
    role: 'RECEPTIONIST',
    email: 'reception.patil@demo.gravix',
    label: 'Sneha Patil (Receptionist)',
  },
  admin: {
    role: 'SUPER_ADMIN',
    email: 'admin@demo.gravix',
    label: 'Super Admin',
  },
} as const satisfies Record<string, DemoPersona>

export type PersonaKey = keyof typeof PERSONAS

const PERSONA_STORAGE_KEY = 'gravix_demo_personas_v4'

const DEFAULT_PERSONAS: Record<DemoRole, DemoPersona> = {
  PATIENT: PERSONAS.patient,
  DOCTOR: PERSONAS.doctorPatil,
  RECEPTIONIST: PERSONAS.receptionist,
  SUPER_ADMIN: PERSONAS.admin,
}

export const DEMO_ROLE_STORAGE_KEY = 'gravix_demo_role'

export const DEMO_ROLE_FALLBACK_EMAILS: Record<DemoRole, string> = {
  PATIENT: PERSONAS.patient.email,
  DOCTOR: PERSONAS.doctorPatil.email,
  RECEPTIONIST: PERSONAS.receptionist.email,
  SUPER_ADMIN: PERSONAS.admin.email,
}

export const normalizeDemoRole = (value: unknown): DemoRole | null => {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (normalized === 'PATIENT') return 'PATIENT'
  if (normalized === 'DOCTOR') return 'DOCTOR'
  if (normalized === 'RECEPTIONIST') return 'RECEPTIONIST'
  if (
    normalized === 'SUPER_ADMIN' ||
    normalized === 'SUPERADMIN' ||
    normalized === 'ADMIN'
  ) {
    return 'SUPER_ADMIN'
  }
  return null
}

export const getStoredDemoRole = (): DemoRole | null => {
  if (typeof window === 'undefined') return null
  try {
    return normalizeDemoRole(window.localStorage.getItem(DEMO_ROLE_STORAGE_KEY))
  } catch {
    return null
  }
}

export const persistDemoRole = (role: DemoRole | string): DemoRole | null => {
  const normalized = normalizeDemoRole(role)
  if (!normalized) return null
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEMO_ROLE_STORAGE_KEY, normalized)
    } catch {
      // Local storage is unavailable — the session cookie remains authoritative.
    }
  }
  return normalized
}

const isDemoRole = (value: unknown): value is DemoRole =>
  value === 'PATIENT' ||
  value === 'DOCTOR' ||
  value === 'RECEPTIONIST' ||
  value === 'SUPER_ADMIN'

const isPersona = (value: unknown): value is DemoPersona => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<DemoPersona>
  return (
    isDemoRole(candidate.role) &&
    typeof candidate.email === 'string' &&
    candidate.email.includes('@') &&
    typeof candidate.label === 'string'
  )
}

const readPersonaMap = (): Record<DemoRole, DemoPersona> => {
  if (typeof window === 'undefined') return { ...DEFAULT_PERSONAS }
  try {
    const raw = window.localStorage.getItem(PERSONA_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PERSONAS }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PERSONAS }
    const map = parsed as Partial<Record<DemoRole, unknown>>
    return {
      PATIENT: isPersona(map.PATIENT) ? map.PATIENT : DEFAULT_PERSONAS.PATIENT,
      DOCTOR: isPersona(map.DOCTOR) ? map.DOCTOR : DEFAULT_PERSONAS.DOCTOR,
      RECEPTIONIST: isPersona(map.RECEPTIONIST)
        ? map.RECEPTIONIST
        : DEFAULT_PERSONAS.RECEPTIONIST,
      SUPER_ADMIN: isPersona(map.SUPER_ADMIN)
        ? map.SUPER_ADMIN
        : DEFAULT_PERSONAS.SUPER_ADMIN,
    }
  } catch {
    return { ...DEFAULT_PERSONAS }
  }
}

export const getActivePersona = (role: DemoRole | string): DemoPersona => {
  const normalizedRole = normalizeDemoRole(role) ?? 'PATIENT'
  const persona = readPersonaMap()[normalizedRole]
  if (
    persona &&
    typeof persona.email === 'string' &&
    persona.email.includes('@')
  ) {
    return persona
  }
  return {
    ...DEFAULT_PERSONAS[normalizedRole],
    role: normalizedRole,
    email: DEMO_ROLE_FALLBACK_EMAILS[normalizedRole],
  }
}

export const setActivePersona = (persona: DemoPersona): void => {
  if (typeof window === 'undefined') return
  try {
    const map = readPersonaMap()
    map[persona.role] = persona
    window.localStorage.setItem(PERSONA_STORAGE_KEY, JSON.stringify(map))
    if (persona.role === 'DOCTOR') {
      window.localStorage.setItem('gravix_doctor_persona_email', persona.email)
    }
    window.dispatchEvent(new CustomEvent(DEMO_PERSONA_EVENT, { detail: persona }))
  } catch {
    // Local storage is unavailable — requests keep the default persona.
  }
}

export const getPersonaKeyForEmail = (email: string): PersonaKey => {
  const match = (Object.keys(PERSONAS) as PersonaKey[]).find(
    (key) => PERSONAS[key].email === email
  )
  return match ?? 'patient'
}

const buildAuthHeaders = (role: DemoRole): Record<string, string> => {
  const persona = getActivePersona(role)
  return {
    'X-Demo-Role': persona.role,
    'X-Demo-User-Email': persona.email,
  }
}

let backendConnected = true
const connectionListeners = new Set<(connected: boolean) => void>()

let activePatientId: string | null = null

export const getBackendConnected = (): boolean => backendConnected

const setBackendConnected = (next: boolean): void => {
  if (backendConnected === next) return
  backendConnected = next
  connectionListeners.forEach((listener) => listener(next))
}

export const subscribeBackendStatus = (
  listener: (connected: boolean) => void
): (() => void) => {
  connectionListeners.add(listener)
  return () => {
    connectionListeners.delete(listener)
  }
}

export function useBackendConnected(): boolean {
  const [connected, setConnected] = useState(getBackendConnected)
  useEffect(() => subscribeBackendStatus(setConnected), [])
  return connected
}

export class ApiError extends Error {
  status: number
  payload: unknown

  constructor(message: string, status: number, payload: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

export const isAbortError = (error: unknown, signal?: AbortSignal): boolean => {
  if (signal?.aborted) return true
  if (error instanceof DOMException) return error.name === 'AbortError'
  if (error instanceof Error) {
    return error.name === 'AbortError' || error.message.includes('AbortError')
  }
  return String(error).includes('AbortError')
}

const toAbortError = (): DOMException => new DOMException('Request aborted.', 'AbortError')

const normalizeErrorValue = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeErrorValue(item)).filter(Boolean).join(' ')
  }
  if (value && typeof value === 'object') {
    return parseApiError(value)
  }
  if (value === null || value === undefined) return ''
  return String(value)
}

export function parseApiError(payload: unknown, fallback = 'Request failed.'): string {
  if (payload === null || payload === undefined) return fallback

  if (typeof payload === 'string') {
    const trimmed = payload.trim()
    return trimmed || fallback
  }

  if (Array.isArray(payload)) {
    const message = payload
      .map((item) => normalizeErrorValue(item))
      .filter(Boolean)
      .join(' ')
    return message || fallback
  }

  if (typeof payload !== 'object') {
    return String(payload) || fallback
  }

  const record = payload as Record<string, unknown>
  if (typeof record.detail === 'string' && record.detail.trim()) {
    return record.detail.trim()
  }
  if (Array.isArray(record.detail)) {
    const detail = normalizeErrorValue(record.detail)
    if (detail) return detail
  }

  const fieldMessages = Object.entries(record)
    .filter(([field]) => field !== 'detail')
    .map(([field, value]) => {
      const message = normalizeErrorValue(value)
      if (!message) return ''
      return field === 'non_field_errors' ? message : `${field}: ${message}`
    })
    .filter(Boolean)

  return fieldMessages.length > 0 ? fieldMessages.join('\n') : fallback
}

const readErrorPayload = async (response: Response): Promise<string> => {
  const fallback = `Request failed (${response.status})`
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    try {
      return parseApiError(await response.json(), fallback)
    } catch {
      return fallback
    }
  }
  try {
    const text = await response.text()
    return parseApiError(text, fallback)
  } catch {
    return fallback
  }
}

export function unwrapList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[]
  if (payload && typeof payload === 'object') {
    const results = (payload as { results?: unknown }).results
    if (Array.isArray(results)) return results as T[]
  }
  return []
}

export function unwrapCount(payload: unknown): number {
  if (Array.isArray(payload)) return payload.length
  if (payload && typeof payload === 'object') {
    const count = (payload as { count?: unknown }).count
    if (typeof count === 'number') return count
  }
  return unwrapList(payload).length
}

export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  role?: DemoRole
  body?: unknown
  formData?: FormData
  signal?: AbortSignal
  patientId?: string
}

const buildUrl = (endpoint: string): string => {
  if (/^https?:\/\//i.test(endpoint)) return endpoint
  if (endpoint.startsWith('/api/')) {
    return `${API_BASE_URL.replace(/\/api$/, '')}${endpoint}`
  }
  return `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`
}

export async function apiRequest<T>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    role = 'PATIENT',
    body,
    formData,
    signal,
    patientId,
  } = options

  const effectivePatientId = patientId ?? (role === 'PATIENT' ? activePatientId : null)
  const headers = buildAuthHeaders(role)
  if (effectivePatientId) {
    headers['X-Active-Patient-Id'] = effectivePatientId
  }
  let payload: BodyInit | undefined

  if (formData) {
    payload = formData
  } else if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  const requestUrl = effectivePatientId
    ? `${buildUrl(endpoint)}${buildUrl(endpoint).includes('?') ? '&' : '?'}patient_id=${encodeURIComponent(effectivePatientId)}`
    : buildUrl(endpoint)

  let response: Response
  try {
    response = await fetch(requestUrl, {
      method,
      headers,
      body: payload,
      signal,
      credentials: 'include',
    })
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw toAbortError()
    }
    setBackendConnected(false)
    throw new ApiError(
      'Backend offline — showing last local demo data.',
      0,
      null
    )
  }

  setBackendConnected(true)

  if (!response.ok) {
    const errorClone = response.clone()
    const message = await readErrorPayload(response)
    let parsedPayload: unknown = null
    try {
      parsedPayload = await errorClone.json()
    } catch {
      parsedPayload = message
    }
    throw new ApiError(message, response.status, parsedPayload)
  }

  if (response.status === 204) return undefined as T

  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    return (await response.json()) as T
  }
  return (await response.text()) as T
}

export async function checkBackendHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(buildUrl('/health/'), {
      method: 'GET',
      signal,
      cache: 'no-store',
    })
    if (signal?.aborted) return false
    setBackendConnected(response.ok)
    return response.ok
  } catch (error) {
    if (isAbortError(error, signal)) return false
    setBackendConnected(false)
    return false
  }
}

const buildPatientRequest = (
  endpoint: string,
  role: DemoRole,
  patientId?: string
): { url: string; headers: Record<string, string> } => {
  const effectivePatientId = patientId ?? (role === 'PATIENT' ? activePatientId : null)
  const headers = buildAuthHeaders(role)
  if (!effectivePatientId) return { url: buildUrl(endpoint), headers }
  headers['X-Active-Patient-Id'] = effectivePatientId
  const baseUrl = buildUrl(endpoint)
  return {
    url: `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}patient_id=${encodeURIComponent(effectivePatientId)}`,
    headers,
  }
}

export async function fetchProtectedBlob(
  endpoint: string,
  options: Pick<ApiRequestOptions, 'role' | 'signal' | 'patientId'> = {}
): Promise<string> {
  const { role = 'PATIENT', signal, patientId } = options
  const { url, headers } = buildPatientRequest(endpoint, role, patientId)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers,
      signal,
      credentials: 'include',
    })
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw toAbortError()
    }
    setBackendConnected(false)
    throw new ApiError('Backend offline — protected file unavailable.', 0, null)
  }

  setBackendConnected(true)

  if (!response.ok) {
    throw new ApiError(
      await readErrorPayload(response),
      response.status,
      null
    )
  }

  const blob = await response.blob()
  return URL.createObjectURL(blob)
}

const filenameFromDisposition = (disposition: string | null): string => {
  if (!disposition) return ''

  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''))
    } catch {
      // Fall through to the plain filename parameter.
    }
  }

  const quotedMatch = disposition.match(/filename\s*=\s*"([^"]+)"/i)
  if (quotedMatch?.[1]) return quotedMatch[1].trim()

  const plainMatch = disposition.match(/filename\s*=\s*([^;]+)/i)
  return plainMatch?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''
}

export async function downloadProtectedFile(
  endpoint: string,
  fallbackFilename: string,
  options: Pick<ApiRequestOptions, 'role' | 'signal' | 'patientId'> = {}
): Promise<void> {
  const { role = 'PATIENT', signal, patientId } = options
  const { url, headers } = buildPatientRequest(endpoint, role, patientId)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers,
      signal,
      credentials: 'include',
    })
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw toAbortError()
    }
    setBackendConnected(false)
    throw new ApiError('Backend offline — protected file unavailable.', 0, null)
  }

  setBackendConnected(true)

  if (!response.ok) {
    throw new ApiError(await readErrorPayload(response), response.status, null)
  }

  const filename =
    filenameFromDisposition(response.headers.get('content-disposition')) ||
    fallbackFilename ||
    'download'
  const objectUrl = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(objectUrl)
  }
}

export const downloadProtectedBlob = downloadProtectedFile

export type CurrentUser = {
  authenticated: boolean
  email: string
  role: DemoRole
  display_name: string
  profile_id: string
  clinic_name?: string
  clinic_slug?: string
  staff_name?: string
}

export async function loginUser(credentials: { email: string; password: string }): Promise<CurrentUser> {
  return apiRequest<CurrentUser>('/auth/login/', {
    method: 'POST',
    body: credentials,
  })
}

export async function registerUser(payload: {
  email: string
  password: string
  role: 'PATIENT' | 'DOCTOR'
  full_name: string
  medical_system?: string
  specialty?: string
  council_reg_no?: string
  clinic_name?: string
  address?: string
  state?: string
  district?: string
  taluka?: string
  city?: string
  google_maps_url?: string
}): Promise<CurrentUser> {
  return apiRequest<CurrentUser>('/auth/register/', {
    method: 'POST',
    body: payload,
  })
}

export async function demoLogin(email: string): Promise<CurrentUser> {
  const user = await apiRequest<CurrentUser>('/auth/demo-login/', {
    method: 'POST',
    body: { email },
  })
  persistDemoRole(user.role)
  return user
}

export async function joinClinicStaff(payload: {
  invite_code: string
  phone: string
  password: string
}): Promise<CurrentUser> {
  const user = await apiRequest<CurrentUser>('/doctors/staff/join/', {
    method: 'POST',
    role: 'RECEPTIONIST',
    body: payload,
  })
  persistDemoRole('RECEPTIONIST')
  setActivePersona({
    role: 'RECEPTIONIST',
    email: user.email,
    label: `${user.staff_name || user.display_name || 'Clinic Staff'} (Receptionist)`,
  })
  return user
}

export const getActivePatientId = (): string | null => activePatientId

export const setActivePatientId = (value: string | null): void => {
  activePatientId = value
}

export async function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUser | null> {
  try {
    return await apiRequest<CurrentUser>('/auth/me/', {
      method: 'GET',
      role: getStoredDemoRole() ?? 'PATIENT',
      signal,
    })
  } catch {
    return null
  }
}

export async function logoutUser(): Promise<void> {
  setActivePatientId(null)
  clearOfflineVault()
  await apiRequest('/auth/logout/', {
    method: 'POST',
  })
}

export type MobileOtpResponse = {
  success: boolean
  expires_in: number
  phone_number?: string
  demo_otp_hint?: string
  dev_otp?: string
}

export async function requestMobileOtp(phoneNumber: string): Promise<MobileOtpResponse> {
  return apiRequest<MobileOtpResponse>('/auth/otp/request/', {
    method: 'POST',
    body: { phone_number: phoneNumber },
  })
}

export async function verifyMobileOtp(phoneNumber: string, otpCode: string): Promise<CurrentUser> {
  return apiRequest<CurrentUser>('/auth/otp/verify/', {
    method: 'POST',
    body: { phone_number: phoneNumber, otp: otpCode },
  })
}


import type { DemoRole } from './apiClient'
import type { TranslationKey } from '../i18n/translations'
import { translate, type Language } from '../i18n/translations'
import { EMERGENCY_EVENT, loadEmergencyAudit } from './emergency'
import { GRIEVANCE_EVENT, PATIENT_ISSUE_EVENT, loadDoctorIssues, loadPatientComplaints } from './grievances'
import {
  SHARED_RX_EVENT,
  SHARED_TESTS_EVENT,
  formatSharedRxDate,
  loadAdvisedTests,
  loadSharedRx,
} from './prescriptions'

export type NotificationEventType =
  | 'APPOINTMENT_BOOKED'
  | 'TOKEN_ISSUED'
  | 'RX_ISSUED'
  | 'REFUND_UPDATED'
  | 'EMERGENCY_QR_ACCESSED'
  | 'REPORT_UPLOADED'
  | 'DOCTOR_VERIFIED'
  | 'TRIAL_REMINDER'
  | 'UPI_PAYMENT_RECEIVED'
  | 'CERT_PENDING_REVIEW'
  | 'GRIEVANCE_UPDATED'
  | 'CONSULTATION_COMPLETED'
  | 'DAILY_CLOSING_SUMMARY'

export type NotificationParamKey =
  | 'doctor_name'
  | 'patient_name'
  | 'clinic_name'
  | 'token'
  | 'amount'
  | 'reason'
  | 'case_id'

export type NotificationParams = Partial<Record<NotificationParamKey, string>>

export type PortalNotification = {
  id: string
  role: DemoRole
  event_type: NotificationEventType
  params: NotificationParams
  target_tab: string
  is_read: boolean
  timestamp: string
  sortKey: number
  source: 'backend' | 'local'
}

export const NOTIFICATIONS_EVENT = 'gravix:notifications-updated'

export const NOTIFICATION_TITLE_KEYS: Record<NotificationEventType, TranslationKey> = {
  APPOINTMENT_BOOKED: 'notification.APPOINTMENT_BOOKED.title',
  TOKEN_ISSUED: 'notification.TOKEN_ISSUED.title',
  RX_ISSUED: 'notification.RX_ISSUED.title',
  REFUND_UPDATED: 'notification.REFUND_UPDATED.title',
  EMERGENCY_QR_ACCESSED: 'notification.EMERGENCY_QR_ACCESSED.title',
  REPORT_UPLOADED: 'notification.REPORT_UPLOADED.title',
  DOCTOR_VERIFIED: 'notification.DOCTOR_VERIFIED.title',
  TRIAL_REMINDER: 'notification.TRIAL_REMINDER.title',
  UPI_PAYMENT_RECEIVED: 'notification.UPI_PAYMENT_RECEIVED.title',
  CERT_PENDING_REVIEW: 'notification.CERT_PENDING_REVIEW.title',
  GRIEVANCE_UPDATED: 'notification.GRIEVANCE_UPDATED.title',
  CONSULTATION_COMPLETED: 'notification.CONSULTATION_COMPLETED.title',
  DAILY_CLOSING_SUMMARY: 'notification.DAILY_CLOSING_SUMMARY.title',
}

export const NOTIFICATION_DETAIL_KEYS: Record<NotificationEventType, TranslationKey> = {
  APPOINTMENT_BOOKED: 'notification.APPOINTMENT_BOOKED.detail',
  TOKEN_ISSUED: 'notification.TOKEN_ISSUED.detail',
  RX_ISSUED: 'notification.RX_ISSUED.detail',
  REFUND_UPDATED: 'notification.REFUND_UPDATED.detail',
  EMERGENCY_QR_ACCESSED: 'notification.EMERGENCY_QR_ACCESSED.detail',
  REPORT_UPLOADED: 'notification.REPORT_UPLOADED.detail',
  DOCTOR_VERIFIED: 'notification.DOCTOR_VERIFIED.detail',
  TRIAL_REMINDER: 'notification.TRIAL_REMINDER.detail',
  UPI_PAYMENT_RECEIVED: 'notification.UPI_PAYMENT_RECEIVED.detail',
  CERT_PENDING_REVIEW: 'notification.CERT_PENDING_REVIEW.detail',
  GRIEVANCE_UPDATED: 'notification.GRIEVANCE_UPDATED.detail',
  CONSULTATION_COMPLETED: 'notification.CONSULTATION_COMPLETED.detail',
  DAILY_CLOSING_SUMMARY: 'notification.DAILY_CLOSING_SUMMARY.detail',
}

export const ROLE_ALLOWED_EVENTS: Record<DemoRole, NotificationEventType[]> = {
  PATIENT: [
    'APPOINTMENT_BOOKED',
    'TOKEN_ISSUED',
    'RX_ISSUED',
    'REFUND_UPDATED',
    'EMERGENCY_QR_ACCESSED',
    'CONSULTATION_COMPLETED',
  ],
  DOCTOR: [
    'APPOINTMENT_BOOKED',
    'REPORT_UPLOADED',
    'DOCTOR_VERIFIED',
    'TRIAL_REMINDER',
    'UPI_PAYMENT_RECEIVED',
    'DAILY_CLOSING_SUMMARY',
  ],
  RECEPTIONIST: ['APPOINTMENT_BOOKED', 'TOKEN_ISSUED', 'UPI_PAYMENT_RECEIVED'],
  SUPER_ADMIN: ['CERT_PENDING_REVIEW', 'REFUND_UPDATED', 'GRIEVANCE_UPDATED'],
}

export const ROLE_EVENT_TABS: Record<DemoRole, Partial<Record<NotificationEventType, string>>> = {
  PATIENT: {
    APPOINTMENT_BOOKED: 'book',
    TOKEN_ISSUED: 'book',
    RX_ISSUED: 'health',
    REFUND_UPDATED: 'health',
    EMERGENCY_QR_ACCESSED: 'family',
    CONSULTATION_COMPLETED: 'health',
  },
  DOCTOR: {
    APPOINTMENT_BOOKED: 'opd',
    REPORT_UPLOADED: 'opd',
    DOCTOR_VERIFIED: 'clinic',
    TRIAL_REMINDER: 'subscription',
    UPI_PAYMENT_RECEIVED: 'accounts',
    DAILY_CLOSING_SUMMARY: 'accounts',
  },
  RECEPTIONIST: {
    APPOINTMENT_BOOKED: 'queue',
    TOKEN_ISSUED: 'queue',
    UPI_PAYMENT_RECEIVED: 'upi',
  },
  SUPER_ADMIN: {
    CERT_PENDING_REVIEW: 'credentialing',
    REFUND_UPDATED: 'refunds',
    GRIEVANCE_UPDATED: 'grievances',
  },
}

export const ROLE_DEFAULT_TAB: Record<DemoRole, string> = {
  PATIENT: 'health',
  DOCTOR: 'opd',
  RECEPTIONIST: 'queue',
  SUPER_ADMIN: 'overview',
}

export const EVENT_DOT_STYLES: Record<NotificationEventType, string> = {
  APPOINTMENT_BOOKED: 'bg-sky-500',
  TOKEN_ISSUED: 'bg-[#16A6A1]',
  RX_ISSUED: 'bg-emerald-500',
  REFUND_UPDATED: 'bg-amber-500',
  EMERGENCY_QR_ACCESSED: 'bg-red-500',
  REPORT_UPLOADED: 'bg-sky-600',
  DOCTOR_VERIFIED: 'bg-teal-600',
  TRIAL_REMINDER: 'bg-violet-500',
  UPI_PAYMENT_RECEIVED: 'bg-emerald-600',
  CERT_PENDING_REVIEW: 'bg-amber-600',
  GRIEVANCE_UPDATED: 'bg-orange-500',
  CONSULTATION_COMPLETED: 'bg-teal-500',
  DAILY_CLOSING_SUMMARY: 'bg-blue-600',
}

const PARAM_KEYS: NotificationParamKey[] = [
  'doctor_name',
  'patient_name',
  'clinic_name',
  'token',
  'amount',
  'reason',
  'case_id',
]

const LOCALIZABLE_REASONS = new Set([
  'Verified',
  'Pending Review',
  'Rejected',
  'Open',
  'Resolved',
  'Escalated to Admin',
  'Refund Requested',
])

export const loadAliasEntries = (key: string): Record<string, unknown>[] => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : []
  } catch {
    return []
  }
}

export const parseNotificationTime = (value: string): number => {
  if (!value) return 0
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

export const formatNotificationTimestamp = (value: string): string => {
  if (!value) return 'Just now'
  if (!value.includes('T')) return value
  return formatSharedRxDate(value)
}

const readString = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 200) : ''

const normalizeParams = (raw: unknown): NotificationParams => {
  if (!raw || typeof raw !== 'object') return {}
  const source = raw as Record<string, unknown>
  const params: NotificationParams = {}
  PARAM_KEYS.forEach((key) => {
    const value = readString(source[key])
    if (value) params[key] = value
  })
  return params
}

export const localizeNotificationParams = (
  lang: Language,
  params: NotificationParams
): Record<string, string | number> => {
  const localized: Record<string, string | number> = { ...params }
  if (params.reason && LOCALIZABLE_REASONS.has(params.reason)) {
    localized.reason = translate(lang, params.reason as TranslationKey)
  }
  return localized
}

const makeLocal = (
  role: DemoRole,
  event_type: NotificationEventType,
  id: string,
  params: NotificationParams,
  timestamp: string
): PortalNotification | null => {
  if (!ROLE_ALLOWED_EVENTS[role].includes(event_type)) return null
  return {
    id,
    role,
    event_type,
    params,
    target_tab: ROLE_EVENT_TABS[role][event_type] ?? ROLE_DEFAULT_TAB[role],
    is_read: false,
    timestamp: formatNotificationTimestamp(timestamp),
    sortKey: parseNotificationTime(timestamp),
    source: 'local',
  }
}

const aliasNotifications = (
  role: DemoRole,
  storageKey: string,
  event_type: NotificationEventType,
  prefix: string
): PortalNotification[] =>
  loadAliasEntries(storageKey)
    .map((entry, index) => {
      const timestamp = readString(entry.timestamp ?? entry.created_at)
      return makeLocal(
        role,
        event_type,
        `local:${prefix}:${index}:${timestamp}`,
        normalizeParams(entry),
        timestamp
      )
    })
    .filter((item): item is PortalNotification => item !== null)

export const buildLocalNotifications = (
  role: DemoRole,
  verificationStatus?: string | null
): PortalNotification[] => {
  const items: (PortalNotification | null)[] = []

  if (role === 'PATIENT') {
    loadSharedRx().forEach((prescription) => {
      items.push(
        makeLocal(
          role,
          'RX_ISSUED',
          `local:rx:${prescription.id}`,
          {
            doctor_name: prescription.doctorName,
            patient_name: prescription.patientName,
            case_id: prescription.id,
          },
          prescription.issuedAt
        )
      )
    })
    loadEmergencyAudit().forEach((entry, index) => {
      items.push(
        makeLocal(
          role,
          'EMERGENCY_QR_ACCESSED',
          `local:emergency:${index}:${entry.timestamp}`,
          { reason: entry.event },
          entry.timestamp
        )
      )
    })
    items.push(...aliasNotifications(role, 'gravix_refund_updates', 'REFUND_UPDATED', 'refund'))
    items.push(
      ...aliasNotifications(role, 'gravix_appointment_bookings', 'APPOINTMENT_BOOKED', 'booking')
    )
    items.push(...aliasNotifications(role, 'gravix_tokens', 'TOKEN_ISSUED', 'token'))
  }

  if (role === 'DOCTOR') {
    loadAdvisedTests().forEach((test) => {
      if (test.status !== 'COMPLETED') return
      const eventAt = test.completedAt ?? test.advisedAt
      items.push(
        makeLocal(
          role,
          'REPORT_UPLOADED',
          `local:report:${test.id}:${eventAt}`,
          {
            patient_name: test.patientName,
            reason: test.testName,
            case_id: test.rxId,
          },
          eventAt
        )
      )
    })
    if (verificationStatus) {
      const status =
        verificationStatus === 'VERIFIED'
          ? 'Verified'
          : verificationStatus === 'REJECTED'
            ? 'Rejected'
            : 'Pending Review'
      items.push(
        makeLocal(
          role,
          'DOCTOR_VERIFIED',
          `local:doctor:verification:${status}`,
          { reason: status },
          new Date().toISOString()
        )
      )
    }
    items.push(
      ...aliasNotifications(role, 'gravix_doctor_bookings', 'APPOINTMENT_BOOKED', 'doctor-booking')
    )
    items.push(
      ...aliasNotifications(role, 'gravix_subscription_alerts', 'TRIAL_REMINDER', 'subscription')
    )
    items.push(
      ...aliasNotifications(role, 'gravix_doctor_upi_payments', 'UPI_PAYMENT_RECEIVED', 'upi')
    )
  }

  if (role === 'RECEPTIONIST') {
    items.push(...aliasNotifications(role, 'gravix_reception_tokens', 'TOKEN_ISSUED', 'front-token'))
    items.push(
      ...aliasNotifications(role, 'gravix_clinic_upi_payments', 'UPI_PAYMENT_RECEIVED', 'front-upi')
    )
    items.push(
      ...aliasNotifications(role, 'gravix_appointment_changes', 'APPOINTMENT_BOOKED', 'schedule')
    )
  }

  if (role === 'SUPER_ADMIN') {
    loadDoctorIssues().forEach((issue) => {
      items.push(
        makeLocal(
          role,
          'GRIEVANCE_UPDATED',
          `local:grievance:doctor:${issue.ticketId}`,
          { case_id: issue.ticketId, reason: issue.status },
          issue.timestamp
        )
      )
    })
    loadPatientComplaints().forEach((complaint) => {
      items.push(
        makeLocal(
          role,
          'GRIEVANCE_UPDATED',
          `local:grievance:patient:${complaint.id}`,
          { case_id: complaint.id, reason: complaint.status },
          complaint.timestamp
        )
      )
    })
    items.push(...aliasNotifications(role, 'gravix_cert_reviews', 'CERT_PENDING_REVIEW', 'cert'))
    items.push(
      ...aliasNotifications(role, 'gravix_refund_escalations', 'REFUND_UPDATED', 'refund-sla')
    )
  }

  return items.filter((item): item is PortalNotification => item !== null)
}

export const normalizeBackendNotifications = (
  role: DemoRole,
  raw: unknown
): PortalNotification[] => {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { notifications?: unknown }).notifications)) {
    return []
  }
  const source = (raw as { notifications: unknown[] }).notifications
  const allowed = new Set(ROLE_ALLOWED_EVENTS[role])
  return source
    .map((entry, index): PortalNotification | null => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const notificationRole = item.role
      const eventType = item.event_type
      if (notificationRole !== role) return null
      if (typeof eventType !== 'string' || !allowed.has(eventType as NotificationEventType)) {
        return null
      }
      const typedEvent = eventType as NotificationEventType
      const timestamp = readString(item.timestamp ?? item.created_at)
      return {
        id: readString(item.id) || `backend:${role}:${index}:${timestamp}`,
        role,
        event_type: typedEvent,
        params: normalizeParams(item.params),
        target_tab:
          readString(item.target_tab) ||
          ROLE_EVENT_TABS[role][typedEvent] ||
          ROLE_DEFAULT_TAB[role],
        is_read: Boolean(item.is_read),
        timestamp: formatNotificationTimestamp(timestamp),
        sortKey: parseNotificationTime(timestamp),
        source: 'backend',
      }
    })
    .filter((item): item is PortalNotification => item !== null)
}

export const mergeNotifications = (
  backendItems: PortalNotification[],
  localItems: PortalNotification[]
): PortalNotification[] => {
  const byId = new Map<string, PortalNotification>()
  localItems.forEach((item) => byId.set(item.id, item))
  backendItems.forEach((item) => byId.set(item.id, item))
  return Array.from(byId.values())
    .sort((a, b) => b.sortKey - a.sortKey)
    .slice(0, 30)
}

export const NOTIFICATION_REFRESH_EVENTS = [
  SHARED_RX_EVENT,
  SHARED_TESTS_EVENT,
  GRIEVANCE_EVENT,
  PATIENT_ISSUE_EVENT,
  EMERGENCY_EVENT,
  NOTIFICATIONS_EVENT,
]

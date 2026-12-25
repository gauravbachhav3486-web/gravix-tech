import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  getStoredLanguage,
  persistLanguage,
  translate,
  type Language,
  type TranslationKey,
} from './translations'

type LanguageContextValue = {
  lang: Language
  setLang: (language: Language) => void
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  tStatus: (status: string) => string
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WAITING: 'Waiting',
  WAITING_FOR_DOCTOR: 'Waiting',
  IN_CONSULT: 'In Consult',
  IN_PROGRESS: 'In Consult',
  COMPLETED: 'Completed',
  NO_SHOW: 'No Show',
  GRANTED: 'Granted',
  REVOKED: 'Revoked',
  ENFORCED: 'Enforced',
  ACTIVE: 'Active',
  SUSPENDED: 'Doctor Suspended',
  VERIFIED: 'Verified',
  SETTLED: 'Settled',
  REFUNDED: 'Refunded',
  REQUESTED: 'Refund Requested',
  ESCALATED: 'Escalated to Admin',
  OPEN: 'Open',
  RESOLVED: 'Resolved',
  LOCKED: 'Locked',
  NOT_CONSENTED: 'Not Consented',
  PENDING_REVIEW: 'Pending Review',
  WARNING_ISSUED: 'Warning Issued',
  DOCTOR_SUSPENDED: 'Doctor Suspended',
  BOOKING_RESTRICTED: 'Booking Restricted',
  NOTICE_SENT_TO_PATIENT: 'Notice Sent to Patient',
  AWAITING_PATIENT_UPLOAD: 'Awaiting Patient Upload',
  DOCUMENTS_REVIEWED_BY_ADMIN: 'Documents Reviewed by Platform Admin',
  AI_READY: 'AI Ready',
  NEW_PATIENT: 'New Patient (No Report)',
  NEW_PATIENT_NO_REPORT: 'New Patient (No Report)',
  REPORT_UPLOADED: 'Report Uploaded — AI Ready',
  REPORT_UPLOADED_AI_READY: 'Report Uploaded — AI Ready',
  UPLOADED: 'Uploaded',
  REVIEWED: 'Reviewed',
  SIGNED: 'Signed',
  NO_REPORT: 'No Report Yet',
  AI_PENDING: 'AI Pending Review',
  OVERDUE: 'Overdue',
  UNPAID: 'Unpaid',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
  CANCELED: 'Cancelled',
  SCHEDULED: 'Scheduled',
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked In',
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

export const LanguageProvider = ({ children }: { children: ReactNode }) => {
  const [lang, setLangState] = useState<Language>(getStoredLanguage)

  const setLang = useCallback((next: Language) => {
    setLangState(next)
    persistLanguage(next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t: (key: TranslationKey, params?: Record<string, string | number>) =>
        translate(lang, key, params),
      tStatus: (status: string) => {
        if (!status) return '—'
        const normalized = status
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
        const key = STATUS_KEYS[normalized]
        if (!key) return status
        return translate(lang, key)
      },
    }),
    [lang, setLang]
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export const useLanguage = (): LanguageContextValue => {
  const context = useContext(LanguageContext)
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider')
  }
  return context
}

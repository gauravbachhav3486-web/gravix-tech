import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronUp,
  ExternalLink,
  Languages,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
  Bell,
  Menu,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react'
import GravixLogo from './GravixLogo'
import LocationPicker from './LocationPicker'
import { useSelectedLocation } from '../hooks/useSelectedLocation'
import { formatSelectedLocation } from '../data/indiaLocations'
import { DEMO_RESET_EVENT, resetDemoData } from '../lib/demo'
import {
  SHARED_RX_EVENT,
  SHARED_TESTS_EVENT,
  formatSharedRxDate,
  loadAdvisedTests,
  loadSharedRx,
} from '../lib/prescriptions'
import {
  GRIEVANCE_EVENT,
  PATIENT_ISSUE_EVENT,
  loadDoctorIssues,
  loadPatientComplaints,
} from '../lib/grievances'
import { EMERGENCY_EVENT, loadEmergencyAudit } from '../lib/emergency'
import { AI_REVIEWS_EVENT, loadAiReviews } from '../lib/aiReviews'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'
import { LANGUAGE_OPTIONS, getStoredLanguage, translate } from '../i18n/translations'
import {
  DEMO_PERSONA_EVENT,
  DEMO_ROLE_FALLBACK_EMAILS,
  apiRequest,
  checkBackendHealth,
  demoLogin,
  fetchCurrentUser,
  getActivePersona,
  logoutUser,
  normalizeDemoRole,
  persistDemoRole,
  useBackendConnected,
  type CurrentUser,
  type DemoRole,
} from '../lib/apiClient'
import {
  applyThemePreference,
  getStoredTheme,
  persistTheme,
  type ThemePreference,
} from '../lib/theme'

export type PortalTab = {
  key: string
  label: string
}

type PortalLayoutProps = {
  activeTab: string
  setActiveTab: (tab: string) => void
  tabs: PortalTab[]
  role: string
  headerExtra?: ReactNode
  profileSwitcher?: ReactNode
  children: ReactNode
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
}

type NotificationKind = 'rx' | 'test' | 'grievance' | 'emergency' | 'ai'

type PortalNotification = {
  id: string
  title: string
  detail: string
  timestamp: string
  sortKey: number
  kind: NotificationKind
}

type DemoPortalTarget = {
  role: DemoRole
  to: string
  labelKey: TranslationKey
}

const DEMO_PORTALS: DemoPortalTarget[] = [
  { role: 'PATIENT', to: '/patient', labelKey: 'portal.patient' },
  { role: 'DOCTOR', to: '/doctor', labelKey: 'portal.doctor' },
  { role: 'RECEPTIONIST', to: '/receptionist', labelKey: 'portal.receptionist' },
  { role: 'SUPER_ADMIN', to: '/admin', labelKey: 'portal.admin' },
]

const resolveDemoPortal = (
  value: string
): { role: DemoRole; to: string; email: string } | null => {
  const role = normalizeDemoRole(value)
  if (!role) return null
  const target = DEMO_PORTALS.find((portal) => portal.role === role)
  if (!target) return null
  const persona = getActivePersona(role)
  const email = persona?.email?.trim() || DEMO_ROLE_FALLBACK_EMAILS[role]
  if (!email) return null
  return { role, to: target.to, email }
}

const NOTIFICATION_READ_KEY = 'gravix_notification_read'
const FONT_SCALE_KEY = 'gravix_font_scale'

const KIND_DOT_STYLES: Record<NotificationKind, string> = {
  rx: 'bg-[#16A6A1]',
  test: 'bg-sky-500',
  grievance: 'bg-amber-500',
  emergency: 'bg-red-500',
  ai: 'bg-emerald-500',
}

const parseTime = (value: string): number => {
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

const formatNotificationTimestamp = (value: string): string => {
  if (!value) return 'Just now'
  if (!value.includes('T')) return value
  return formatSharedRxDate(value)
}

const loadAliasEntries = (key: string): Record<string, unknown>[] => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : []
  } catch {
    return []
  }
}

const buildNotifications = (): PortalNotification[] => {
  const notifications: PortalNotification[] = []
  const lang = getStoredLanguage()
  const tr = (key: TranslationKey, params?: Record<string, string | number>) =>
    translate(lang, key, params)

  loadSharedRx().forEach((prescription) => {
    const medicineCount = prescription.medicines.length
    notifications.push({
      id: `rx:${prescription.id}`,
      title: tr('{doctor} issued Prescription {id}', {
        doctor: prescription.doctorName,
        id: prescription.id,
      }),
      detail: tr(
        medicineCount === 1
          ? '{patient} • {system} • {count} medicine'
          : '{patient} • {system} • {count} medicines',
        {
          patient: prescription.patientName,
          system: prescription.medicalSystem,
          count: medicineCount,
        }
      ),
      timestamp: formatNotificationTimestamp(prescription.issuedAt),
      sortKey: parseTime(prescription.issuedAt),
      kind: 'rx',
    })
  })

  loadAdvisedTests().forEach((test) => {
    const completed = test.status === 'COMPLETED'
    const eventAt = test.completedAt ?? test.advisedAt
    notifications.push({
      id: `test:${test.id}`,
      title: completed ? 'Advised Lab Test completed' : 'Advised Lab Test pending',
      detail: `${test.testName} • ${test.patientName} • ${test.rxId}`,
      timestamp: formatNotificationTimestamp(eventAt),
      sortKey: parseTime(eventAt),
      kind: 'test',
    })
  })

  loadAiReviews().forEach((review) => {
    if (review.status !== 'APPROVED') return
    const eventAt = review.approvedAt ?? review.updatedAt
    notifications.push({
      id: `ai-review:${review.id}:${eventAt}`,
      title: tr('{doctor} approved AI Summary', {
        doctor: review.doctorName,
      }),
      detail: tr('{report} • Doctor-Reviewed & Signed', {
        report: review.reportName,
      }),
      timestamp: formatNotificationTimestamp(eventAt),
      sortKey: parseTime(eventAt),
      kind: 'ai',
    })
  })

  loadDoctorIssues().forEach((issue) => {
    notifications.push({
      id: `grievance:doctor:${issue.ticketId}`,
      title: 'Grievance status updated',
      detail: `${issue.ticketId} • ${issue.status} • ${issue.category}`,
      timestamp: formatNotificationTimestamp(issue.timestamp),
      sortKey: parseTime(issue.timestamp),
      kind: 'grievance',
    })
  })

  loadPatientComplaints().forEach((complaint) => {
    notifications.push({
      id: `grievance:patient:${complaint.id}`,
      title: 'Grievance status updated',
      detail: `${complaint.id} • ${complaint.status} • ${complaint.category}`,
      timestamp: formatNotificationTimestamp(complaint.timestamp),
      sortKey: parseTime(complaint.timestamp),
      kind: 'grievance',
    })
  })

  loadEmergencyAudit().forEach((entry, index) => {
    notifications.push({
      id: `emergency:${index}:${entry.timestamp}`,
      title: 'Emergency profile accessed',
      detail: entry.event,
      timestamp: formatNotificationTimestamp(entry.timestamp),
      sortKey: parseTime(entry.timestamp),
      kind: 'emergency',
    })
  })

  loadAliasEntries('gravix_grievances').forEach((entry, index) => {
    const id = String(entry.ticketId ?? entry.id ?? index)
    const timestamp = String(entry.timestamp ?? '')
    notifications.push({
      id: `grievance:alias:${id}`,
      title: 'Grievance status updated',
      detail: `${id} • ${String(entry.status ?? 'Open')} • ${String(entry.category ?? 'Grievance')}`,
      timestamp: formatNotificationTimestamp(timestamp),
      sortKey: parseTime(timestamp),
      kind: 'grievance',
    })
  })

  loadAliasEntries('gravix_emergency_logs').forEach((entry, index) => {
    const timestamp = String(entry.timestamp ?? '')
    notifications.push({
      id: `emergency:alias:${index}:${timestamp}`,
      title: 'Emergency profile accessed',
      detail: String(entry.event ?? entry.purpose ?? 'Emergency access logged'),
      timestamp: formatNotificationTimestamp(timestamp),
      sortKey: parseTime(timestamp),
      kind: 'emergency',
    })
  })

  return notifications.sort((a, b) => b.sortKey - a.sortKey).slice(0, 30)
}

const loadReadIds = (): string[] => {
  try {
    const raw = localStorage.getItem(NOTIFICATION_READ_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : []
  } catch {
    return []
  }
}

const saveReadIds = (ids: string[]) => {
  try {
    localStorage.setItem(NOTIFICATION_READ_KEY, JSON.stringify(ids))
  } catch {
    // Local storage is unavailable — unread state stays in memory.
  }
}

const ROLE_TO_DEMO_ROLE: Record<string, DemoRole> = {
  Patient: 'PATIENT',
  Doctor: 'DOCTOR',
  Receptionist: 'RECEPTIONIST',
  'Super Admin': 'SUPER_ADMIN',
}

const DEMO_ROLE_TO_PORTAL: Record<DemoRole, TranslationKey> = {
  PATIENT: 'portal.patient',
  DOCTOR: 'portal.doctor',
  RECEPTIONIST: 'portal.receptionist',
  SUPER_ADMIN: 'portal.admin',
}

const THEME_OPTIONS: {
  value: ThemePreference
  label: TranslationKey
  Icon: typeof Sun
}[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
]

const getProfileInitials = (name: string): string => {
  const normalized = name.replace(/^(dr|mr|mrs|ms|prof|smt|shri)\.?\s+/i, '').trim()
  const initials = normalized
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase()
  return initials || 'G'
}

const stripPersonaLabel = (label: string): string =>
  label.replace(/\s*\([^)]*\)\s*$/, '').trim()

const isCouncilVerified = (status: string | null): boolean =>
  status === 'APPROVED' || status === 'DOCUMENTS_REVIEWED_BY_ADMIN'

type ProfileMenuProps = {
  id: string
  displayName: string
  email: string
  role: DemoRole
  roleLabel: string
  activePortal: TranslationKey
  clinicName?: string
  clinicSlug?: string
  verificationStatus: string | null
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  fontScale: '16' | '18'
  onFontScaleChange: (scale: '16' | '18') => void
  installPrompt: BeforeInstallPromptEvent | null
  onInstall: () => void
  profileSwitcher?: ReactNode
  onResetDemo: () => void
  onSignOut: () => void
  onNavigate?: () => void
}

const ProfileMenu = ({
  id,
  displayName,
  email,
  role,
  roleLabel,
  activePortal,
  clinicName,
  clinicSlug,
  verificationStatus,
  theme,
  onThemeChange,
  fontScale,
  onFontScaleChange,
  installPrompt,
  onInstall,
  profileSwitcher,
  onResetDemo,
  onSignOut,
  onNavigate,
}: ProfileMenuProps) => {
  const { lang, setLang, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [selectedLocation, setSelectedLocation] = useSelectedLocation()
  const verified = isCouncilVerified(verificationStatus)
  const initial = getProfileInitials(displayName)
  const selectedLocationLabel =
    formatSelectedLocation(selectedLocation) || t('All Cities')

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const closeMenu = () => {
    setOpen(false)
    onNavigate?.()
  }

  const quickLink =
    role === 'DOCTOR'
      ? {
          to: `/c/${clinicSlug || 'patil-orthopedic-clinic'}`,
          label: t('Open Public Clinic Page'),
        }
      : role === 'PATIENT'
        ? { to: '/emergency-scan', label: t('Emergency Health Card') }
        : null

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        aria-label={`${displayName} — ${roleLabel}`}
        className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors ${
          open
            ? 'border-[#16A6A1]/60 bg-white/10'
            : 'border-white/10 bg-white/5 hover:bg-white/10'
        }`}
      >
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#16A6A1] text-sm font-bold text-white shadow-sm">
          {initial}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-tight text-white">
            {displayName}
          </span>
          <span className="mt-0.5 block truncate text-[11px] leading-tight text-slate-400">
            {roleLabel}
          </span>
        </span>
        <ChevronUp
          size={16}
          aria-hidden="true"
          className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={t('Account')}
          className="absolute bottom-full left-0 z-[80] mb-2 max-h-[78vh] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 text-slate-700 shadow-2xl"
        >
          <div className="rounded-xl bg-slate-50 p-2.5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#16A6A1] text-sm font-bold text-white shadow-sm">
                {initial}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-[#142D4E]">{displayName}</p>
                  {verified && (
                    <span
                      role="img"
                      aria-label={t('Council Verified')}
                      title={t('Council Verified')}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-slate-200"
                      style={{ backgroundColor: '#ffffff' }}
                    >
                      <img
                        src="/badges/council-verified.png"
                        alt=""
                        className="h-full w-full scale-[1.55] object-contain"
                      />
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">{email}</p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                  {roleLabel}
                  {clinicName ? ` • ${clinicName}` : ''}
                </p>
              </div>
            </div>
          </div>

          {quickLink && (
            <Link
              to={quickLink.to}
              onClick={closeMenu}
              className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-[#16A6A1]/25 bg-[#16A6A1]/5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] transition hover:bg-[#16A6A1]/10"
            >
              <span className="truncate">{quickLink.label}</span>
              <ExternalLink size={14} aria-hidden="true" className="shrink-0" />
            </Link>
          )}

          <div className="my-2 h-px bg-slate-100" />

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                <MapPin size={12} aria-hidden="true" className="shrink-0" />
                {t('Location')}
              </p>
              <span className="truncate text-[10px] font-semibold text-[#0F766E]">
                {selectedLocationLabel}
              </span>
            </div>
            <LocationPicker
              value={selectedLocation}
              onChange={setSelectedLocation}
              idPrefix={`${id}-location`}
              compact
            />
          </div>

          <div className="my-2 h-px bg-slate-100" />

          <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            {t('Appearance')}
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {THEME_OPTIONS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => onThemeChange(value)}
                aria-pressed={theme === value}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  theme === value
                    ? 'bg-white text-[#142D4E] shadow-sm'
                    : 'text-slate-500 hover:text-[#142D4E]'
                }`}
              >
                <Icon size={13} aria-hidden="true" />
                {t(label)}
              </button>
            ))}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-1.5">
            <span className="text-xs font-medium text-slate-500">{t('Font size')}</span>
            <div
              className="inline-flex overflow-hidden rounded-lg border border-slate-200"
              role="group"
              aria-label={t('Font size')}
            >
              <button
                type="button"
                onClick={() => onFontScaleChange('16')}
                aria-pressed={fontScale === '16'}
                title={t('Standard text size')}
                className={`inline-flex h-7 items-center justify-center px-2 text-[11px] font-bold transition-colors ${
                  fontScale === '16'
                    ? 'bg-[#142D4E] text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                A
              </button>
              <button
                type="button"
                onClick={() => onFontScaleChange('18')}
                aria-pressed={fontScale === '18'}
                title={t('Larger text size')}
                className={`inline-flex h-7 items-center justify-center px-2 text-xs font-bold transition-colors ${
                  fontScale === '18'
                    ? 'bg-[#142D4E] text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                A+
              </button>
            </div>
          </div>

          <p className="mb-1.5 mt-2 flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            <Languages size={12} aria-hidden="true" />
            {t('Language')}
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {LANGUAGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setLang(option.value)}
                aria-pressed={lang === option.value}
                className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  lang === option.value
                    ? 'bg-white text-[#142D4E] shadow-sm'
                    : 'text-slate-500 hover:text-[#142D4E]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {installPrompt && (
            <button
              type="button"
              onClick={() => {
                onInstall()
                setOpen(false)
              }}
              className="mt-1.5 inline-flex w-full items-center justify-center rounded-xl bg-[#16A6A1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#128A86]"
            >
              {t('Install App')}
            </button>
          )}

          {profileSwitcher && (
            <>
              <div className="my-2 h-px bg-slate-100" />
              <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                {t('Switch Profile')}
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                {profileSwitcher}
              </div>
            </>
          )}

          <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onResetDemo()
              }}
              className="flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-left text-[11px] font-medium text-slate-600 transition hover:bg-slate-50"
            >
              <RotateCcw size={13} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{t('Reset Demo')}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="flex min-w-0 items-center justify-end gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-right text-[11px] font-semibold text-red-600 transition hover:bg-red-50"
            >
              <LogOut size={13} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{t('Sign Out')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const PortalLayout = ({
  activeTab,
  setActiveTab,
  tabs,
  role,
  headerExtra,
  profileSwitcher,
  children,
}: PortalLayoutProps) => {
  const backendConnected = useBackendConnected()
  const { lang, t } = useLanguage()
  const demoRole = ROLE_TO_DEMO_ROLE[role] ?? 'PATIENT'
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [notifications, setNotifications] = useState<PortalNotification[]>(() =>
    buildNotifications()
  )
  const [readIds, setReadIds] = useState<string[]>(() => loadReadIds())
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme())
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [doctorClinicSlug, setDoctorClinicSlug] = useState<string | null>(null)
  const [doctorClinicName, setDoctorClinicName] = useState<string | null>(null)
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null)
  const [fontScale, setFontScale] = useState<'16' | '18'>(() => {
    try {
      return localStorage.getItem(FONT_SCALE_KEY) === '18' ? '18' : '16'
    } catch {
      return '16'
    }
  })
  const [toast, setToast] = useState<string | null>(null)
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine
  )
  const notificationsRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isMobileMenuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileMenuOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isMobileMenuOpen])

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  }, [])

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false)
      void checkBackendHealth()
    }
    const handleOffline = () => setIsOffline(true)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    const refresh = () => setNotifications(buildNotifications())
    const eventNames = [
      SHARED_RX_EVENT,
      SHARED_TESTS_EVENT,
      GRIEVANCE_EVENT,
      PATIENT_ISSUE_EVENT,
      EMERGENCY_EVENT,
      AI_REVIEWS_EVENT,
      DEMO_RESET_EVENT,
    ]
    eventNames.forEach((eventName) => window.addEventListener(eventName, refresh))
    window.addEventListener('storage', refresh)
    return () => {
      eventNames.forEach((eventName) => window.removeEventListener(eventName, refresh))
      window.removeEventListener('storage', refresh)
    }
  }, [])

  useEffect(() => {
    document.documentElement.style.fontSize = `${fontScale}px`
    try {
      localStorage.setItem(FONT_SCALE_KEY, fontScale)
    } catch {
      // Local storage is unavailable — the current session still scales.
    }
  }, [fontScale])

  useEffect(() => {
    applyThemePreference(theme)
    persistTheme(theme)
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => applyThemePreference('system')
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [theme])

  useEffect(() => {
    let cancelled = false
    const hydrateProfile = async () => {
      const user = await fetchCurrentUser()
      if (cancelled) return
      setCurrentUser(user)
      const resolvedRole = user?.role ?? demoRole
      if (resolvedRole !== 'DOCTOR') {
        setDoctorClinicSlug(null)
        setDoctorClinicName(null)
        setVerificationStatus(null)
        return
      }
      try {
        const [workspace, audit] = await Promise.all([
          apiRequest<{ slug?: string; clinic_name?: string }>('/doctors/me/workspace/', {
            role: 'DOCTOR',
          }),
          apiRequest<{ verification_status?: string }>('/doctors/me/credential-audit/', {
            role: 'DOCTOR',
          }),
        ])
        if (cancelled) return
        setDoctorClinicSlug(workspace.slug ?? user?.clinic_slug ?? null)
        setDoctorClinicName(workspace.clinic_name ?? user?.clinic_name ?? null)
        setVerificationStatus(audit.verification_status ?? null)
      } catch {
        if (cancelled) return
        setDoctorClinicSlug(user?.clinic_slug ?? null)
        setDoctorClinicName(user?.clinic_name ?? null)
        setVerificationStatus(null)
      }
    }
    void hydrateProfile()
    const syncProfile = () => {
      void hydrateProfile()
    }
    window.addEventListener(DEMO_PERSONA_EVENT, syncProfile)
    return () => {
      cancelled = true
      window.removeEventListener(DEMO_PERSONA_EVENT, syncProfile)
    }
  }, [demoRole])

  useEffect(() => {
    if (!isNotificationsOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsNotificationsOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isNotificationsOpen])

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(null), 3500)
    return () => window.clearTimeout(timeout)
  }, [toast])

  const handleInstall = () => {
    if (installPrompt) {
      void installPrompt.prompt()
      setInstallPrompt(null)
      return
    }
    setToast(t('To install: open browser menu and choose "Add to Home Screen".'))
  }

  const handleSelectTab = (key: string) => {
    setActiveTab(key)
    setIsMobileMenuOpen(false)
  }

  const handleResetDemo = () => {
    resetDemoData()
    setNotifications([])
    setReadIds([])
    setIsMobileMenuOpen(false)
    setIsNotificationsOpen(false)
    setToast(t('Demo data reset to clean state'))
    window.setTimeout(() => window.location.reload(), 900)
  }

  const unreadCount = notifications.filter(
    (notification) => !readIds.includes(notification.id)
  ).length

  const handleMarkAllRead = () => {
    const ids = notifications.map((notification) => notification.id)
    setReadIds(ids)
    saveReadIds(ids)
  }

  const handleDemoRoleChange = (value: string) => {
    const resolved = resolveDemoPortal(value)
    if (!resolved) return
    persistDemoRole(resolved.role)
    void demoLogin(resolved.email)
      .then((user) => {
        const signedInRole = normalizeDemoRole(user.role)
        const destination =
          DEMO_PORTALS.find((portal) => portal.role === signedInRole)?.to ??
          resolved.to
        window.location.assign(destination)
      })
      .catch(() => undefined)
  }

  const persona = getActivePersona(demoRole)
  const profileRole = currentUser?.role ?? demoRole
  const roleLabel = t(DEMO_ROLE_TO_PORTAL[profileRole])
  const displayName =
    currentUser?.display_name?.trim() || stripPersonaLabel(persona.label) || roleLabel
  const profileEmail = currentUser?.email || persona.email
  const profileClinicName =
    currentUser?.clinic_name?.trim() ||
    (profileRole === 'DOCTOR' ? doctorClinicName ?? 'Patil Orthopaedic Clinic' : '')
  const activePortal = DEMO_ROLE_TO_PORTAL[profileRole]

  const renderProfileMenu = (id: string, onNavigate?: () => void) => (
    <ProfileMenu
      id={id}
      displayName={displayName}
      email={profileEmail}
      role={profileRole}
      roleLabel={roleLabel}
      activePortal={activePortal}
      clinicName={profileClinicName}
      clinicSlug={doctorClinicSlug || 'patil-orthopedic-clinic'}
      verificationStatus={verificationStatus}
      theme={theme}
      onThemeChange={setTheme}
      fontScale={fontScale}
      onFontScaleChange={setFontScale}
      installPrompt={installPrompt}
      onInstall={handleInstall}
      profileSwitcher={profileSwitcher}
      onResetDemo={handleResetDemo}
      onSignOut={() => logoutUser()}
      onNavigate={onNavigate}
    />
  )

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-slate-800">
      {toast && (
        <aside
          aria-label={t('Notification')}
          className="fixed bottom-5 right-5 z-[100] max-w-sm rounded-2xl bg-[#142D4E] px-4 py-3 text-xs font-semibold text-white shadow-2xl"
        >
          {toast}
        </aside>
      )}

      <div className="flex min-h-screen flex-col md:flex-row">
        {/* Desktop Sidebar */}
        <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-64 md:flex-col md:shrink-0 md:border-r md:border-white/10 md:bg-[#142D4E] md:text-white">
          <div className="flex h-16 items-center gap-3 px-6 border-b border-white/10">
            <Link to="/" className="flex items-center gap-2.5">
              <GravixLogo variant="dark" size="md" />
              <div className="leading-none">
                <span className="block text-sm font-bold tracking-wider text-white">GRAVIX</span>
                <span className="block text-[10px] font-semibold tracking-widest text-[#16A6A1]">TECH</span>
              </div>
            </Link>
          </div>

          <nav className="flex-1 space-y-1 p-4 overflow-y-auto" aria-label={t('Portal navigation')}>
            {tabs.map((tab) => {
              const active = tab.key === activeTab
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSelectTab(tab.key)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#16A6A1] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="truncate">{t(tab.label as TranslationKey)}</span>
                  {active && <Check size={14} aria-hidden="true" className="shrink-0" />}
                </button>
              )
            })}
          </nav>

          <div className="p-4 border-t border-white/10">
            {renderProfileMenu('profile-menu-desktop')}
          </div>
        </aside>

        {/* Mobile Header & Drawer */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 md:hidden">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                aria-controls="mobile-drawer"
                aria-expanded={isMobileMenuOpen}
                aria-label={t('Open navigation menu')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Menu size={20} />
              </button>
              <Link to="/" className="flex items-center gap-2">
                    <GravixLogo variant="dark" size="sm" width={28} height={28} />
                <span className="text-sm font-bold tracking-wider text-[#142D4E]">GRAVIX TECH</span>
              </Link>
            </div>

            <div className="flex items-center gap-2">
              {headerExtra}
              <div className="relative">
                <label className="sr-only" htmlFor="demo-role-switcher-mobile">Demo role</label>
                <select
                  id="demo-role-switcher-mobile"
                  value={profileRole}
                  onChange={(e) => handleDemoRoleChange(e.target.value)}
                  className="h-9 max-w-[8.5rem] rounded-xl border border-slate-200 bg-white px-2 pr-7 text-[11px] font-semibold text-slate-700 outline-none transition hover:bg-slate-50 focus:border-[#16A6A1]"
                  aria-label="Demo role"
                >
                  {DEMO_PORTALS.map((portal) => (
                    <option key={portal.role} value={portal.role}>
                      {t(portal.labelKey)}
                    </option>
                  ))}
                </select>
              </div>
              <div ref={notificationsRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsNotificationsOpen((value) => !value)}
                  aria-expanded={isNotificationsOpen}
                  aria-controls="mobile-notifications"
                  aria-label={t('Notifications')}
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <Bell size={18} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white shadow-sm">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {isNotificationsOpen && (
                  <div
                    id="mobile-notifications"
                    role="dialog"
                    aria-label={t('Notifications')}
                    className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl sm:w-96"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#142D4E]">
                        {t('Notifications')}
                      </h3>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-[11px] font-semibold text-[#16A6A1] hover:underline"
                        >
                          {t('Mark all read')}
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                          {t('No notifications yet')}
                        </p>
                      ) : (
                        notifications.map((n) => {
                          const unread = !readIds.includes(n.id)
                          return (
                            <div key={n.id} className={`py-2.5 ${unread ? 'bg-teal-50/50 px-2 rounded-xl' : ''}`}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#142D4E]">
                                  <span className={`inline-block h-2 w-2 rounded-full ${KIND_DOT_STYLES[n.kind]}`} />
                                  {n.title}
                                </span>
                                <span className="text-[10px] text-slate-400">{n.timestamp}</span>
                              </div>
                              <p className="mt-1 text-[11px] text-slate-600">{n.detail}</p>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Mobile Drawer */}
          {isMobileMenuOpen && (
            <div className="fixed inset-0 z-50 flex md:hidden">
              <div
                className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
                onClick={() => setIsMobileMenuOpen(false)}
              />
              <div
                id="mobile-drawer"
                role="dialog"
                aria-modal="true"
                aria-label={t('Navigation menu')}
                className="relative flex w-80 max-w-[85vw] flex-col bg-[#142D4E] p-4 text-white shadow-2xl"
              >
                <div className="flex items-center justify-between pb-4 border-b border-white/10">
                  <div className="flex items-center gap-2.5">
                <GravixLogo variant="dark" size="sm" width={28} height={28} />
                    <span className="text-sm font-bold tracking-wider text-white">GRAVIX TECH</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileMenuOpen(false)}
                    aria-label={t('Close menu')}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
                  >
                    <X size={18} />
                  </button>
                </div>

                <nav className="flex-1 space-y-1 py-4 overflow-y-auto" aria-label={t('Mobile portal tabs')}>
                  {tabs.map((tab) => {
                    const active = tab.key === activeTab
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => handleSelectTab(tab.key)}
                        className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#16A6A1] text-white shadow-sm'
                            : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <span className="truncate">{tab.label}</span>
                        {active && <Check size={14} aria-hidden="true" className="shrink-0" />}
                      </button>
                    )
                  })}
                </nav>

                <div className="pt-4 border-t border-white/10">
                  {renderProfileMenu('profile-menu-mobile', () => setIsMobileMenuOpen(false))}
                </div>
              </div>
            </div>
          )}

          {/* Top Header for Desktop */}
          <div className="hidden border-b border-slate-200 bg-white px-8 py-4 md:flex md:items-center md:justify-between shadow-[0_2px_10px_rgba(20,45,78,0.02)]">
            <div className="flex items-center gap-4">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-[#142D4E]">
                  {t((tabs.find((tt) => tt.key === activeTab)?.label ?? role) as TranslationKey)}
                </h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t('Role')}: {role}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {headerExtra}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 rounded-full ${
                    isOffline
                      ? 'bg-amber-500'
                      : backendConnected
                        ? 'bg-emerald-500'
                        : 'bg-red-500'
                  }`}
                />
                <span>
                  {isOffline
                    ? t('Offline')
                    : backendConnected
                      ? t('Backend API: Live')
                      : t('Backend API: Offline')}
                </span>
              </div>

              <div className="relative">
                <label className="sr-only" htmlFor="demo-role-switcher">Demo role</label>
                <select
                  id="demo-role-switcher"
                  value={profileRole}
                  onChange={(e) => handleDemoRoleChange(e.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 pr-8 text-xs font-semibold text-slate-700 outline-none transition hover:bg-slate-50 focus:border-[#16A6A1]"
                  aria-label="Demo role"
                >
                  {DEMO_PORTALS.map((portal) => (
                    <option key={portal.role} value={portal.role}>
                      {t(portal.labelKey)}
                    </option>
                  ))}
                </select>
              </div>

              <div ref={notificationsRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsNotificationsOpen((value) => !value)}
                  aria-expanded={isNotificationsOpen}
                  aria-controls="desktop-notifications"
                  aria-label={t('Notifications')}
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 transition"
                >
                  <Bell size={18} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white shadow-sm">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {isNotificationsOpen && (
                  <div
                    id="desktop-notifications"
                    role="dialog"
                    aria-label={t('Notifications')}
                    className="absolute right-0 top-full mt-2 w-96 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#142D4E]">
                        {t('Notifications')}
                      </h3>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-[11px] font-semibold text-[#16A6A1] hover:underline"
                        >
                          {t('Mark all read')}
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                          {t('No notifications yet')}
                        </p>
                      ) : (
                        notifications.map((n) => {
                          const unread = !readIds.includes(n.id)
                          return (
                            <div key={n.id} className={`py-2.5 ${unread ? 'bg-teal-50/50 px-2 rounded-xl' : ''}`}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#142D4E]">
                                  <span className={`inline-block h-2 w-2 rounded-full ${KIND_DOT_STYLES[n.kind]}`} />
                                  {n.title}
                                </span>
                                <span className="text-[10px] text-slate-400">{n.timestamp}</span>
                              </div>
                              <p className="mt-1 text-[11px] text-slate-600">{n.detail}</p>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <main className="mt-4 flex-1 p-4 sm:p-6 md:p-8">{children}</main>
        </div>
      </div>
    </div>
  )
}

export default PortalLayout

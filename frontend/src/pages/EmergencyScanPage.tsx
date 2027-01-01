import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import GravixLogo from '../components/GravixLogo'
import {
  appendEmergencyAudit,
  EMERGENCY_PURPOSES,
  formatAuditTimestamp,
  hashResponder,
  loadEmergencyProfile,
  loadEmergencyScanContext,
  saveEmergencyScanContext,
} from '../lib/emergency'
import type { EmergencyProfile, EmergencyScanContext } from '../lib/emergency'
import { ApiError, apiRequest } from '../lib/apiClient'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'
import LanguageSwitcher from '../components/LanguageSwitcher'

const SESSION_SECONDS = 15 * 60
const EMERGENCY_REASONS = ['AMBULANCE_TRAUMA', 'ER_ADMISSION', 'UNCONSCIOUS_PATIENT'] as const

type EmergencyUnlockResponse = {
  blood_group: string
  critical_allergies: string
  emergency_contact_name: string
  emergency_contact_phone: string
  expires_at: string
}

const formatCountdown = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

const EmergencyScanPage = () => {
  const navigate = useNavigate()
  const { lang, setLang, t } = useLanguage()
  const [queryState] = useState<{
    context: EmergencyScanContext | null
    expired: boolean
    fromQuery: boolean
  }>(() => {
    if (typeof window === 'undefined') {
      return { context: null, expired: false, fromQuery: false }
    }
    const params = new URLSearchParams(window.location.search)
    const patientId = (params.get('patient') || '').trim()
    const token = (params.get('token') || '').trim()
    const fullName = (params.get('name') || '').trim()
    if (!patientId || !token) {
      return { context: null, expired: false, fromQuery: false }
    }
    const expires = Number(params.get('expires') || 0)
    const hasActiveExpiry = Number.isFinite(expires) && expires > Date.now()
    return {
      context: { patientId, token, fullName: fullName || undefined },
      expired: !hasActiveExpiry,
      fromQuery: true,
    }
  })
  const queryExpired = queryState.expired
  const [scanContext] = useState<EmergencyScanContext | null>(
    () => queryState.context ?? loadEmergencyScanContext()
  )
  useEffect(() => {
    if (queryState.fromQuery && !queryState.expired && queryState.context) {
      saveEmergencyScanContext(queryState.context)
    }
  }, [queryState])
  const [profile] = useState<EmergencyProfile | null>(() =>
    loadEmergencyProfile(scanContext?.patientId)
  )
  const [purpose, setPurpose] = useState('')
  const [responder, setResponder] = useState('')
  const [error, setError] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [expired, setExpired] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(SESSION_SECONDS)
  const [sessionHash, setSessionHash] = useState('')
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [liveProfile, setLiveProfile] = useState<EmergencyProfile | null>(null)
  const [unlocking, setUnlocking] = useState(false)

  useEffect(() => {
    if (!unlocked || !expiresAt) return
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
      setSecondsLeft(remaining)
      if (remaining === 0) {
        setUnlocked(false)
        setExpired(true)
      }
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [unlocked, expiresAt])

  const activeProfile = liveProfile ?? profile
  const updatedAtTime = expiresAt
    ? new Date(expiresAt).toLocaleTimeString(
        lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN',
        { hour: '2-digit', minute: '2-digit' }
      )
    : ''

  const unlockProfile = async () => {
    if (queryExpired) {
      setError(
        'This emergency QR has expired. Ask the patient to renew the 4-hour emergency card.'
      )
      return
    }
    if (!scanContext?.token || !scanContext.patientId) {
      setError('No emergency QR is active. Open the selected family member emergency card first.')
      return
    }
    if (!purpose) {
      setError('Select an emergency purpose before unlocking.')
      return
    }
    const responderName = responder.trim()
    if (!responderName) {
      setError('Enter your responder name and hospital ID.')
      return
    }
    const purposeIndex = EMERGENCY_PURPOSES.findIndex((option) => option === purpose)
    const reason = EMERGENCY_REASONS[purposeIndex] ?? 'ER_ADMISSION'
    const actorHash = hashResponder(responderName)
    setUnlocking(true)
    try {
      const session = await apiRequest<EmergencyUnlockResponse>(
        `/consultations/emergency/${encodeURIComponent(scanContext.token)}/unlock/`,
        {
          method: 'POST',
          role: 'PATIENT',
          body: {
            responder_name: responderName,
            emergency_reason: reason,
          },
        }
      )
      const serverExpiry = new Date(session.expires_at).getTime()
      setExpiresAt(Number.isNaN(serverExpiry) ? Date.now() + SESSION_SECONDS * 1000 : serverExpiry)
      setSecondsLeft(
        Math.max(0, Math.ceil((serverExpiry - Date.now()) / 1000)) || SESSION_SECONDS
      )
      setLiveProfile({
        bloodGroup: session.blood_group,
        allergies: session.critical_allergies,
        contact: session.emergency_contact_phone,
        updatedAt: 'Live server session • expires {time}',
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setError(
          'Emergency access is rate limited (10 unlocks/minute). Please wait and retry shortly.'
        )
        setUnlocking(false)
        return
      }
      if (error instanceof ApiError && error.status === 410) {
        setError('This emergency session has expired. Unlock the profile again to continue care.')
        setUnlocking(false)
        return
      }
      if (!(error instanceof ApiError && error.status === 0)) {
        setError(
          error instanceof ApiError ? error.message : 'Could not unlock the emergency profile.'
        )
        setUnlocking(false)
        return
      }
      setExpiresAt(Date.now() + SESSION_SECONDS * 1000)
      setSecondsLeft(SESSION_SECONDS)
    }
    appendEmergencyAudit({
      timestamp: formatAuditTimestamp(),
      event: `Emergency QR Unlocked — Reason: ${purpose}`,
      role: 'Emergency Responder',
      actorHash,
      patientId: scanContext.patientId,
    })
    setSessionHash(actorHash)
    setError('')
    setExpired(false)
    setUnlocked(true)
    setUnlocking(false)
  }

  const endSession = () => {
    setUnlocked(false)
    setLiveProfile(null)
    setExpiresAt(null)
    setSecondsLeft(SESSION_SECONDS)
    setExpired(false)
  }

  return (
    <div lang={lang} className="flex min-h-screen flex-col bg-[#F3F6FA]">
      <header>
        <div className="bg-[#142D4E]">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4">
            <div className="flex items-center gap-3">
              <GravixLogo variant="dark" size="md" />
              <div>
                <p className="text-lg font-bold tracking-wide text-white">{t("GRAVIX HEALTH")}</p>
                <p className="text-xs text-slate-300">{t("Emergency Responder Access")}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <LanguageSwitcher />
              <button
                type="button"
                onClick={() => navigate('/patient')}
                className="rounded-xl border border-white/30 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/10"
              >
                
                {t("Return to Patient Portal")}
              </button>
            </div>
          </div>
        </div>
        <div className="bg-[#16A6A1]">
          <p className="mx-auto max-w-5xl px-6 py-2 text-center text-xs font-semibold text-white sm:text-sm">
            
            {t("Controlled Emergency Access Gate • Free Forever (Never Paywalled)")}
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        {!unlocked ? (
          <section className="mx-auto max-w-2xl">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#16A6A1]">
                  
                  {t("STEP A • CONTROLLED GATE")}
                </span>
                <span className="text-xs text-slate-400">{t("Critical data locked until purpose is stated")}</span>
              </div>
              <h1 className="mt-3 text-2xl font-bold text-[#142D4E]">{t("Emergency Purpose Required")}</h1>
              <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800">
                
                {t("Unrestricted bypass is blocked. State emergency purpose to unlock time-limited critical profile.")}
              </p>
              {!scanContext && (
                <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                  {t("No emergency QR scan is active. Return to the Patient Portal, select the family member, and open their emergency QR card.")}
                </p>
              )}
              {queryExpired && (
                <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                  {t("This emergency QR has expired. Ask the patient to renew the 4-hour emergency card.")}
                </p>
              )}
              {expired && (
                <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                  {t("Emergency session expired. Critical data is locked again — unlock once more if care is still in progress.")}
                </p>
              )}

              <div className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Emergency Purpose / Reason")}
                  </label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {EMERGENCY_PURPOSES.map((option) => (
                      <button
                        key={option}
                        onClick={() => {
                          setPurpose(option)
                          setError('')
                        }}
                        className={
                          purpose === option
                            ? 'rounded-xl border-2 border-[#16A6A1] bg-[#16A6A1]/10 px-3 py-3 text-left text-xs font-semibold text-[#142D4E]'
                            : 'rounded-xl border border-slate-200 px-3 py-3 text-left text-xs font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]'
                        }
                      >
                        {t(option as TranslationKey)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                    
                    {t("Responder Name / Hospital ID")}
                  </label>
                  <input
                    value={responder}
                    onChange={(event) => {
                      setResponder(event.target.value)
                      setError('')
                    }}
                    placeholder={t("e.g., Dr. Verma • City Trauma ER")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
                  />
                </div>
                {error && (
                  <p className="text-xs font-semibold text-red-600">
                    {t(error as TranslationKey)}
                  </p>
                )}
                <button
                  onClick={() => {
                    void unlockProfile()
                  }}
                  disabled={unlocking || !scanContext || queryExpired}
                  className={
                    unlocking || !scanContext || queryExpired
                      ? 'w-full cursor-not-allowed rounded-xl bg-slate-300 py-3 text-sm font-bold text-white'
                      : 'w-full rounded-xl bg-[#16A6A1] py-3 text-sm font-bold text-white transition-colors hover:bg-[#128A86]'
                  }
                >
                  {unlocking ? t("Verifying responder gate…") : t("Unlock Time-Limited Emergency Profile")}
                </button>
                <p className="text-xs text-slate-400">
                  {t("Least-privilege access: only blood group, critical allergies and emergency contact are revealed. Every unlock is logged to the Super Admin privacy-safe audit trail with a hashed responder ID.")}
                </p>
              </div>
            </div>
          </section>
        ) : (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#16A6A1]/40 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#16A6A1]">
                  
                  {t("STEP B • TIME-LIMITED PROFILE")}
                </p>
                <h1 className="mt-1 text-xl font-bold text-[#142D4E]">{t("Critical Emergency Profile")}</h1>
                {scanContext?.fullName && (
                  <p className="mt-1 text-sm font-semibold text-[#142D4E]">
                    {scanContext.fullName}
                  </p>
                )}
                <p className="mt-1 text-xs text-slate-500">
                  
                  {t("Purpose:")} {t(purpose as TranslationKey)}  {t("• Responder:")} {responder.trim()}
                </p>
                <p className="mt-1 font-mono text-[10px] text-slate-400">
                  
                  {t("Hashed responder ID:")} {sessionHash}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  
                  {t("Access Expires in")}{' '}
                  <span className="text-3xl font-bold tabular-nums text-[#142D4E]">
                    {formatCountdown(secondsLeft)}
                  </span>
                </p>
                <button
                  onClick={endSession}
                  className="mt-2 rounded-xl bg-[#26364A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#142D4E]"
                >
                  
                  {t("End Emergency Session")}
                </button>
              </div>
            </div>

            {!activeProfile && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                {t("No emergency card is stored locally for this patient. Unlock above to load the live emergency profile.")}
              </p>
            )}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('emergency.bloodGroup')}
                </p>
                <p className="mt-2 inline-flex rounded-xl bg-[#16A6A1] px-4 py-2 text-2xl font-bold text-white">
                  {activeProfile?.bloodGroup || t('Not recorded')}
                </p>
              </div>

              <div className="rounded-2xl border border-red-200 bg-red-50 p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
                <p className="text-xs font-semibold uppercase tracking-wider text-red-600">
                  {t('emergency.allergies')}
                </p>
                <p className="mt-2 text-xl font-bold text-red-700">
                  {activeProfile?.allergies || t('None recorded')}
                </p>
                <p className="mt-1 text-xs text-red-600">{t("Verify before administering medication.")}</p>
              </div>

              <a
                href={
                  activeProfile?.contact
                    ? `tel:${activeProfile.contact.replace(/[^+\d]/g, '')}`
                    : undefined
                }
                className="rounded-2xl border border-[#16A6A1]/40 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)] transition-colors hover:bg-[#16A6A1]/5"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('emergency.contact')}
                </p>
                <p className="mt-2 text-lg font-bold text-[#16A6A1]">
                  {activeProfile?.contact || t('Not recorded')}
                </p>
                <p className="mt-1 text-xs text-slate-500">{t("Tap to call from this device")}</p>
              </a>
            </div>

            <div className="rounded-2xl bg-[#26364A] p-5 text-white">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#16A6A1"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  <div>
                    <p className="text-sm font-bold">{t("Full Clinical Vault Restricted")}</p>
                    <p className="mt-1 text-xs text-slate-300">
                      {t("Full medical reports, prescriptions and billing history stay hidden during emergency access.")}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                  
                  {t("Least-privilege mode")}
                </span>
              </div>
            </div>

            {activeProfile && (
              <p className="text-xs text-slate-400">
                {t("Synced from Patient Portal • Profile updated")}{' '}
                {t(activeProfile.updatedAt as TranslationKey, { time: updatedAtTime })}
              </p>
            )}
          </section>
        )}
      </main>

      <footer className="mx-auto w-full max-w-5xl px-6 pb-8">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-xs font-medium text-slate-600">
          <p>
            {t("GRAVIX HEALTH emergency profile supports first responders and does not replace local emergency ambulance services (108 / 112).")}
          </p>
          <p className="mt-2 font-semibold text-slate-500">
            {t('Powered by GRAVIX TECH • DPDP Act 2023 Compliant')}
          </p>
        </div>
      </footer>
    </div>
  )
}

export default EmergencyScanPage

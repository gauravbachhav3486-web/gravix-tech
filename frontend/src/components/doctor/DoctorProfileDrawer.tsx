import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  BadgeCheck,
  Camera,
  Check,
  ExternalLink,
  Lock,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { ApiError, apiRequest, fetchProtectedBlob } from '../../lib/apiClient'
import { useLanguage } from '../../i18n/LanguageContext'
import { LANGUAGE_OPTIONS } from '../../i18n/translations'

type LiveOpdStatus = 'AVAILABLE' | 'IN_CONSULT' | 'ON_BREAK' | 'CLOSED'

type DoctorSelfProfile = {
  id: string
  full_name: string
  email: string
  specialty: string
  qualification: string
  council_reg_no: string
  council_reg_number?: string
  consultation_fee: string | number
  verification_status: string
  verification_status_display?: string
  is_verified: boolean
  live_opd_status: LiveOpdStatus
  live_opd_status_display?: string
  clinic_name: string
  clinic_address: string
  upi_id: string
  clinic_upi_id?: string
  signature_text?: string
  stamp_text?: string
  avatar_url: string | null
  pending_qualification: string
  pending_council_reg_number: string
  pending_qualification_doc_available: boolean
  pending_qualification_doc_url: string | null
  pending_qualification_doc_mime_type?: string
  signature_available?: boolean
  stamp_available?: boolean
}

type DoctorPortalWorkspace = {
  clinic_name: string
  address: string
  consultation_fee: number
  clinic_upi_id: string
  signature_available?: boolean
  stamp_available?: boolean
}

export type DoctorProfileFallback = {
  qualification?: string
  councilRegNo?: string
  specialty?: string
}

export type DoctorProfileSummary = {
  full_name: string
  clinic_name: string
  verification_status: string
  is_verified: boolean
  live_opd_status: string
  qualification: string
  council_reg_no: string
}

type DoctorProfileDrawerProps = {
  open: boolean
  onClose: () => void
  displayName: string
  email: string
  clinicName: string
  clinicSlug?: string
  verificationStatus: string | null
  fallbackProfile?: DoctorProfileFallback
  onSignOut: () => void
  onProfileUpdated?: (profile: DoctorProfileSummary) => void
}

type NoticeState = {
  text: string
  error: boolean
}

const OPD_STATUS_OPTIONS: {
  value: LiveOpdStatus
  labelKey:
    | 'Available'
    | 'In Consultation'
    | 'On Break'
    | 'Closed'
  mobileLabelKey:
    | 'Available'
    | 'In-Consult'
    | 'On Break'
    | 'Clinic Closed'
  dotClass: string
  activeClass: string
}[] = [
  {
    value: 'AVAILABLE',
    labelKey: 'Available',
    mobileLabelKey: 'Available',
    dotClass: 'bg-emerald-500',
    activeClass: 'border-emerald-500 bg-emerald-50 text-emerald-800',
  },
  {
    value: 'IN_CONSULT',
    labelKey: 'In Consultation',
    mobileLabelKey: 'In-Consult',
    dotClass: 'bg-amber-500',
    activeClass: 'border-amber-500 bg-amber-50 text-amber-800',
  },
  {
    value: 'ON_BREAK',
    labelKey: 'On Break',
    mobileLabelKey: 'On Break',
    dotClass: 'bg-orange-500',
    activeClass: 'border-orange-500 bg-orange-50 text-orange-800',
  },
  {
    value: 'CLOSED',
    labelKey: 'Closed',
    mobileLabelKey: 'Clinic Closed',
    dotClass: 'bg-slate-500',
    activeClass: 'border-slate-500 bg-slate-100 text-slate-800',
  },
]

const isVerifiedStatus = (status: string | null | undefined, isVerified?: boolean) =>
  Boolean(isVerified) ||
  status === 'APPROVED' ||
  status === 'DOCUMENTS_REVIEWED_BY_ADMIN'

const getInitials = (name: string) => {
  const normalized = name.replace(/^(dr|mr|mrs|ms|prof|smt|shri)\.?\s+/i, '').trim()
  const initials = normalized
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase()
  return initials || 'D'
}

const readableError = (error: unknown, fallback: string) => {
  if (error instanceof ApiError) {
    const cleaned = error.message.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    return cleaned || fallback
  }
  return fallback
}

const DoctorProfileDrawer = ({
  open,
  onClose,
  displayName,
  email,
  clinicName,
  clinicSlug,
  verificationStatus,
  fallbackProfile,
  onSignOut,
  onProfileUpdated,
}: DoctorProfileDrawerProps) => {
  const { lang, setLang, t } = useLanguage()
  const [profile, setProfile] = useState<DoctorSelfProfile | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [statusSaving, setStatusSaving] = useState<LiveOpdStatus | ''>('')
  const [statusNotice, setStatusNotice] = useState<NoticeState | null>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarNotice, setAvatarNotice] = useState<NoticeState | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('')
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState('')
  const [stampPreviewUrl, setStampPreviewUrl] = useState('')
  const [clinicDraft, setClinicDraft] = useState({
    clinicName: '',
    clinicAddress: '',
    consultationFee: '',
    upiId: '',
  })
  const [signatureFile, setSignatureFile] = useState<File | null>(null)
  const [stampFile, setStampFile] = useState<File | null>(null)
  const [clinicSaving, setClinicSaving] = useState(false)
  const [clinicNotice, setClinicNotice] = useState<NoticeState | null>(null)
  const [credentialDraft, setCredentialDraft] = useState({
    qualification: '',
    councilReg: '',
  })
  const [credentialSaving, setCredentialSaving] = useState(false)
  const [credentialNotice, setCredentialNotice] = useState<NoticeState | null>(null)
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [upgradeDraft, setUpgradeDraft] = useState({
    qualification: '',
    councilReg: '',
  })
  const [upgradeFile, setUpgradeFile] = useState<File | null>(null)
  const [upgradeSubmitting, setUpgradeSubmitting] = useState(false)
  const [upgradeNotice, setUpgradeNotice] = useState<NoticeState | null>(null)
  const previewUrlsRef = useRef<string[]>([])
  const avatarInputRef = useRef<HTMLInputElement | null>(null)
  const signatureInputRef = useRef<HTMLInputElement | null>(null)
  const stampInputRef = useRef<HTMLInputElement | null>(null)
  const upgradeFileInputRef = useRef<HTMLInputElement | null>(null)
  const [signatureInputKey, setSignatureInputKey] = useState(0)
  const [stampInputKey, setStampInputKey] = useState(0)

  function trackPreview(url: string) {
    previewUrlsRef.current.push(url)
    return url
  }

  function applyProfileToDrafts(payload: DoctorSelfProfile) {
    setClinicDraft({
      clinicName: payload.clinic_name || clinicName || '',
      clinicAddress: payload.clinic_address || '',
      consultationFee: String(payload.consultation_fee ?? ''),
      upiId: payload.upi_id || '',
    })
    setCredentialDraft({
      qualification: payload.qualification || '',
      councilReg: payload.council_reg_no || '',
    })
  }

  async function loadPreview(
    kind: 'avatar' | 'signature' | 'stamp',
    endpoint: string | null
  ) {
    if (!endpoint) return
    try {
      const url = await fetchProtectedBlob(endpoint, { role: 'DOCTOR' })
      const tracked = trackPreview(url)
      if (kind === 'avatar') setAvatarPreviewUrl(tracked)
      else if (kind === 'signature') setSignaturePreviewUrl(tracked)
      else setStampPreviewUrl(tracked)
    } catch {
      // Protected previews are optional; uploads remain available.
    }
  }

  useEffect(
    () => () => {
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      previewUrlsRef.current = []
    },
    []
  )

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (upgradeOpen) {
        setUpgradeOpen(false)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, upgradeOpen, onClose])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const loadProfile = async () => {
      setLoading(true)
      setLoadError('')
      setStatusNotice(null)
      setAvatarNotice(null)
      setClinicNotice(null)
      setCredentialNotice(null)
      try {
        const payload = await apiRequest<DoctorSelfProfile>('/doctors/me/profile/', {
          role: 'DOCTOR',
        })
        if (cancelled) return
        setProfile(payload)
        applyProfileToDrafts(payload)
        let workspace: DoctorPortalWorkspace | null = null
        try {
          workspace = await apiRequest<DoctorPortalWorkspace>('/doctors/me/workspace/', {
            role: 'DOCTOR',
          })
        } catch {
          workspace = null
        }
        if (cancelled) return
        if (workspace) {
          setClinicDraft({
            clinicName: workspace.clinic_name || payload.clinic_name || clinicName || '',
            clinicAddress: workspace.address ?? payload.clinic_address ?? '',
            consultationFee: String(workspace.consultation_fee ?? payload.consultation_fee ?? ''),
            upiId: workspace.clinic_upi_id ?? payload.upi_id ?? '',
          })
        }
        void loadPreview('avatar', payload.avatar_url)
        if (workspace?.signature_available ?? payload.signature_available) {
          void loadPreview('signature', '/doctors/me/workspace/assets/signature/')
        } else {
          setSignaturePreviewUrl('')
        }
        if (workspace?.stamp_available ?? payload.stamp_available) {
          void loadPreview('stamp', '/doctors/me/workspace/assets/stamp/')
        } else {
          setStampPreviewUrl('')
        }
      } catch (error) {
        if (cancelled) return
        setProfile(null)
        setLoadError(
          readableError(error, t('Could not load doctor profile.'))
        )
        setClinicDraft({
          clinicName: clinicName || '',
          clinicAddress: '',
          consultationFee: '',
          upiId: '',
        })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadProfile()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const notifyUpdated = (updated: DoctorSelfProfile) => {
    onProfileUpdated?.({
      full_name: updated.full_name,
      clinic_name: updated.clinic_name,
      verification_status: updated.verification_status,
      is_verified: updated.is_verified,
      live_opd_status: updated.live_opd_status,
      qualification: updated.qualification,
      council_reg_no: updated.council_reg_no,
    })
  }

  const updateOpdStatus = async (next: LiveOpdStatus) => {
    if (!profile || statusSaving || profile.live_opd_status === next) return
    const previous = profile.live_opd_status
    setStatusSaving(next)
    setStatusNotice(null)
    setProfile((current) =>
      current ? { ...current, live_opd_status: next } : current
    )
    try {
      const updated = await apiRequest<DoctorSelfProfile>('/doctors/me/profile/', {
        method: 'PATCH',
        role: 'DOCTOR',
        body: { live_opd_status: next },
      })
      setProfile(updated)
      setStatusNotice({ text: t('OPD status updated'), error: false })
      notifyUpdated(updated)
      window.dispatchEvent(new CustomEvent('gravix:doctor-profile-updated'))
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        setStatusNotice({
          text: t('Offline demo mode - status saved on this device.'),
          error: false,
        })
        return
      }
      setProfile((current) =>
        current ? { ...current, live_opd_status: previous } : current
      )
      setStatusNotice({
        text: readableError(error, t('Could not update OPD status')),
        error: true,
      })
    } finally {
      setStatusSaving('')
    }
  }

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || avatarUploading) return
    setAvatarUploading(true)
    setAvatarNotice(null)
    setAvatarPreviewUrl(trackPreview(URL.createObjectURL(file)))
    try {
      const form = new FormData()
      form.append('avatar', file)
      const updated = await apiRequest<DoctorSelfProfile>('/doctors/me/profile/', {
        method: 'PATCH',
        role: 'DOCTOR',
        formData: form,
      })
      setProfile(updated)
      setAvatarNotice({ text: t('Profile photo updated'), error: false })
      notifyUpdated(updated)
      window.dispatchEvent(new CustomEvent('gravix:doctor-profile-updated'))
    } catch (error) {
      setAvatarNotice({
        text: readableError(error, t('Could not update profile photo')),
        error: true,
      })
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleSignatureChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setSignatureFile(file)
    if (file) {
      setSignaturePreviewUrl(trackPreview(URL.createObjectURL(file)))
    }
  }

  const handleStampChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setStampFile(file)
    if (file) {
      setStampPreviewUrl(trackPreview(URL.createObjectURL(file)))
    }
  }

  const saveClinicSettings = async () => {
    if (clinicSaving) return
    if (!clinicDraft.clinicName.trim()) {
      setClinicNotice({ text: t('Clinic Name is required'), error: true })
      return
    }
    setClinicSaving(true)
    setClinicNotice(null)
    try {
      const form = new FormData()
      form.append('clinic_name', clinicDraft.clinicName.trim())
      form.append('clinic_address', clinicDraft.clinicAddress.trim())
      form.append('consultation_fee', String(Number(clinicDraft.consultationFee) || 0))
      form.append('upi_id', clinicDraft.upiId.trim())
      if (signatureFile) form.append('signature_file', signatureFile)
      if (stampFile) form.append('stamp_file', stampFile)
      const updated = await apiRequest<DoctorSelfProfile>('/doctors/me/profile/', {
        method: 'PATCH',
        role: 'DOCTOR',
        formData: form,
      })
      setProfile(updated)
      setCredentialDraft({
        qualification: updated.qualification || '',
        councilReg: updated.council_reg_no || '',
      })
      setSignatureFile(null)
      setStampFile(null)
      setSignatureInputKey((value) => value + 1)
      setStampInputKey((value) => value + 1)
      setClinicNotice({ text: t('Clinic settings saved'), error: false })
      notifyUpdated(updated)
      window.dispatchEvent(new CustomEvent('gravix:doctor-workspace-updated'))
    } catch (error) {
      setClinicNotice({
        text: readableError(error, t('Could not save clinic settings')),
        error: true,
      })
    } finally {
      setClinicSaving(false)
    }
  }

  const saveUnverifiedCredentials = async () => {
    if (credentialSaving) return
    if (!credentialDraft.qualification.trim()) {
      setCredentialNotice({
        text: t('Enter the new qualification.'),
        error: true,
      })
      return
    }
    if (!credentialDraft.councilReg.trim()) {
      setCredentialNotice({
        text: t('Enter the new council registration number.'),
        error: true,
      })
      return
    }
    setCredentialSaving(true)
    setCredentialNotice(null)
    try {
      const updated = await apiRequest<DoctorSelfProfile>('/doctors/me/profile/', {
        method: 'PATCH',
        role: 'DOCTOR',
        body: {
          qualification: credentialDraft.qualification.trim(),
          council_reg_no: credentialDraft.councilReg.trim(),
        },
      })
      setProfile(updated)
      applyProfileToDrafts(updated)
      setCredentialNotice({ text: t('Credentials updated'), error: false })
      notifyUpdated(updated)
      window.dispatchEvent(new CustomEvent('gravix:doctor-profile-updated'))
    } catch (error) {
      setCredentialNotice({
        text: readableError(error, t('Could not update credentials')),
        error: true,
      })
    } finally {
      setCredentialSaving(false)
    }
  }

  const openUpgradeModal = () => {
    setUpgradeDraft({
      qualification: profile?.pending_qualification || '',
      councilReg: profile?.pending_council_reg_number || '',
    })
    setUpgradeFile(null)
    setUpgradeNotice(null)
    setUpgradeOpen(true)
  }

  const submitUpgrade = async () => {
    if (upgradeSubmitting) return
    if (!upgradeDraft.qualification.trim()) {
      setUpgradeNotice({ text: t('Enter the new qualification.'), error: true })
      return
    }
    if (!upgradeDraft.councilReg.trim()) {
      setUpgradeNotice({
        text: t('Enter the new council registration number.'),
        error: true,
      })
      return
    }
    if (!upgradeFile) {
      setUpgradeNotice({
        text: t('Select a certificate file (PDF, JPG, PNG)'),
        error: true,
      })
      return
    }
    setUpgradeSubmitting(true)
    setUpgradeNotice(null)
    try {
      const form = new FormData()
      form.append('new_qualification', upgradeDraft.qualification.trim())
      form.append('new_council_reg', upgradeDraft.councilReg.trim())
      form.append('certificate_file', upgradeFile)
      const updated = await apiRequest<DoctorSelfProfile>(
        '/doctors/me/qualification-upgrade/',
        {
          method: 'POST',
          role: 'DOCTOR',
          formData: form,
        }
      )
      setProfile(updated)
      setUpgradeOpen(false)
      setUpgradeFile(null)
      setUpgradeNotice(null)
      setCredentialNotice({
        text: t('Upgrade request submitted for Super Admin review'),
        error: false,
      })
      notifyUpdated(updated)
      window.dispatchEvent(new CustomEvent('gravix:doctor-profile-updated'))
    } catch (error) {
      setUpgradeNotice({
        text: readableError(error, t('Could not submit upgrade request')),
        error: true,
      })
    } finally {
      setUpgradeSubmitting(false)
    }
  }

  if (!open) return null

  const verified = isVerifiedStatus(
    profile?.verification_status ?? verificationStatus,
    profile?.is_verified
  )
  const fullName = profile?.full_name || displayName
  const displayQualification =
    profile?.qualification ||
    fallbackProfile?.qualification ||
    profile?.specialty ||
    fallbackProfile?.specialty ||
    t('Not updated')
  const displayCouncil =
    profile?.council_reg_no || fallbackProfile?.councilRegNo || '-'
  const displaySpecialty = profile?.specialty || fallbackProfile?.specialty || ''
  const activeStatus = profile?.live_opd_status ?? 'AVAILABLE'
  const pendingUpgrade = Boolean(
    profile?.pending_qualification ||
      profile?.pending_council_reg_number ||
      profile?.pending_qualification_doc_available
  )

  return (
    <>
      <div className="fixed inset-0 z-[90] flex justify-end">
        <button
          type="button"
          aria-label={t('Close')}
          onClick={onClose}
          className="absolute inset-0 h-full w-full cursor-default bg-slate-950/50 backdrop-blur-[2px]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={t('Doctor Profile')}
          className="relative flex h-full w-full max-w-md flex-col overflow-y-auto bg-slate-50 shadow-2xl"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#142D4E]">
                <span className="md:hidden">{t('Doctor Profile & Clinic Controls')}</span>
                <span className="hidden md:inline">{t('Doctor Profile')}</span>
              </p>
              <p className="truncate text-[11px] text-slate-500">{clinicName || email}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close')}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-4 p-4 pb-8">
            {loading && !profile && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-500">
                {t('Loading profile...')}
              </div>
            )}
            {loadError && !profile && (
              <div
                role="alert"
                className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-800"
              >
                {loadError}
              </div>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex items-start gap-3">
                <div className="relative shrink-0">
                  {avatarPreviewUrl ? (
                    <img
                      src={avatarPreviewUrl}
                      alt={fullName}
                      className="h-16 w-16 rounded-full border border-slate-200 object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#16A6A1] text-xl font-bold text-white">
                      {getInitials(fullName)}
                    </span>
                  )}
                  {verified && (
                    <span
                      title={t('Council Verified')}
                      className="absolute -bottom-1 -right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white shadow ring-1 ring-slate-200"
                    >
                      <img
                        src="/badges/council-verified.png"
                        alt={t('Council Verified')}
                        className="h-full w-full scale-[1.45] object-contain"
                      />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-base font-bold text-[#142D4E]">{fullName}</p>
                    {verified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                        <ShieldCheck size={12} />
                        {t('Verified')}
                      </span>
                    )}
                  </div>
                  {displaySpecialty && (
                    <p className="mt-0.5 text-xs text-slate-500">{displaySpecialty}</p>
                  )}
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">{email}</p>
                  <button
                    type="button"
                    disabled={avatarUploading}
                    onClick={() => avatarInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[#16A6A1] hover:text-[#0F766E] disabled:opacity-60"
                  >
                    <Camera size={13} />
                    {avatarUploading ? t('Saving...') : t('Change Photo')}
                  </button>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    onChange={(event) => void handleAvatarChange(event)}
                  />
                  {avatarNotice && (
                    <p
                      role="status"
                      className={`mt-1.5 text-[11px] font-medium ${
                        avatarNotice.error ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {avatarNotice.text}
                    </p>
                  )}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#142D4E]">{t('Live OPD Status')}</h3>
                {clinicSlug && (
                  <Link
                    to={`/c/${clinicSlug}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline"
                  >
                    {t('Open Public Clinic Page')}
                    <ExternalLink size={12} />
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {OPD_STATUS_OPTIONS.map((option) => {
                  const active = activeStatus === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={!profile || Boolean(statusSaving)}
                      onClick={() => void updateOpdStatus(option.value)}
                      aria-pressed={active}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition disabled:opacity-60 ${
                        active
                          ? option.activeClass
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${option.dotClass}`} />
                        <span className="md:hidden">{t(option.mobileLabelKey)}</span>
                        <span className="hidden md:inline">{t(option.labelKey)}</span>
                      </span>
                      {active && <Check size={14} aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                {t('Appears on your public clinic page')}
              </p>
              {statusNotice && (
                <p
                  role="status"
                  className={`mt-1.5 text-[11px] font-medium ${
                    statusNotice.error ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {statusNotice.text}
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#142D4E]">
                  {verified && <Lock size={14} className="text-[#0F766E]" />}
                  {t('Verified Degree')}
                </h3>
                {verified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                    <BadgeCheck size={12} />
                    {t('Council Verified')}
                  </span>
                )}
              </div>

              {verified ? (
                <>
                  <p className="mb-2 text-[11px] font-medium text-[#0F766E]">
                    {t(
                      'Verified degree is locked. Submit a Qualification Upgrade Request with certificate proof.'
                    )}
                  </p>
                  <label className="block text-[11px] font-semibold text-slate-500">
                    {t('Degree / Qualification')}
                  </label>
                  <div className="relative mt-1">
                    <input
                      type="text"
                      readOnly
                      value={displayQualification}
                      aria-label={t('Degree / Qualification')}
                      className="w-full rounded-xl border border-slate-200 bg-slate-100 py-2 pl-8 pr-3 text-xs font-semibold text-slate-700 focus:outline-none"
                    />
                    <Lock
                      size={13}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </div>
                  <label className="mt-3 block text-[11px] font-semibold text-slate-500">
                    {t('Council Registration Number')}
                  </label>
                  <div className="relative mt-1">
                    <input
                      type="text"
                      readOnly
                      value={displayCouncil}
                      aria-label={t('Council Registration Number')}
                      className="w-full rounded-xl border border-slate-200 bg-slate-100 py-2 pl-8 pr-3 font-mono text-xs font-semibold text-slate-700 focus:outline-none"
                    />
                    <Lock
                      size={13}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </div>
                  {pendingUpgrade && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                      <p className="font-bold">{t('Pending Admin Review')}</p>
                      {profile?.pending_qualification && (
                        <p className="mt-1">
                          {t('Pending qualification')}: {profile.pending_qualification}
                        </p>
                      )}
                      {profile?.pending_council_reg_number && (
                        <p className="mt-0.5">
                          {t('Pending council registration')}:{' '}
                          {profile.pending_council_reg_number}
                        </p>
                      )}
                      <p className="mt-1 text-amber-700">
                        {t('Old records remain active until Super Admin approves.')}
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={openUpgradeModal}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0B5F59]"
                  >
                    <Upload size={14} />
                    <span className="md:hidden">{t('Request Degree Upgrade')}</span>
                    <span className="hidden md:inline">{t('Upgrade My Degree')}</span>
                  </button>
                  {credentialNotice && (
                    <p
                      role="status"
                      className={`mt-2 text-[11px] font-medium ${
                        credentialNotice.error ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {credentialNotice.text}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <label className="block text-[11px] font-semibold text-slate-500">
                    {t('Degree / Qualification')}
                  </label>
                  <input
                    type="text"
                    value={credentialDraft.qualification}
                    onChange={(event) =>
                      setCredentialDraft((current) => ({
                        ...current,
                        qualification: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#16A6A1] focus:outline-none"
                  />
                  <label className="mt-3 block text-[11px] font-semibold text-slate-500">
                    {t('Council Registration Number')}
                  </label>
                  <input
                    type="text"
                    value={credentialDraft.councilReg}
                    onChange={(event) =>
                      setCredentialDraft((current) => ({
                        ...current,
                        councilReg: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs font-semibold text-slate-700 focus:border-[#16A6A1] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={credentialSaving}
                    onClick={() => void saveUnverifiedCredentials()}
                    className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-[#142D4E] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0F223D] disabled:opacity-60"
                  >
                    {credentialSaving ? t('Saving...') : t('Save Credentials')}
                  </button>
                  {credentialNotice && (
                    <p
                      role="status"
                      className={`mt-2 text-[11px] font-medium ${
                        credentialNotice.error ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {credentialNotice.text}
                    </p>
                  )}
                </>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <h3 className="mb-2 text-sm font-bold text-[#142D4E]">{t('Clinic Settings')}</h3>
              <label className="block text-[11px] font-semibold text-slate-500">
                {t('Clinic Name')}
              </label>
              <input
                type="text"
                value={clinicDraft.clinicName}
                onChange={(event) =>
                  setClinicDraft((current) => ({
                    ...current,
                    clinicName: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#16A6A1] focus:outline-none"
              />
              <label className="mt-3 block text-[11px] font-semibold text-slate-500">
                {t('Clinic address')}
              </label>
              <textarea
                rows={2}
                value={clinicDraft.clinicAddress}
                onChange={(event) =>
                  setClinicDraft((current) => ({
                    ...current,
                    clinicAddress: event.target.value,
                  }))
                }
                className="mt-1 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 focus:border-[#16A6A1] focus:outline-none"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">
                    {t('Consultation Fee')} (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={clinicDraft.consultationFee}
                    onChange={(event) =>
                      setClinicDraft((current) => ({
                        ...current,
                        consultationFee: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#16A6A1] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">
                    {t('UPI Payment ID')}
                  </label>
                  <input
                    type="text"
                    value={clinicDraft.upiId}
                    onChange={(event) =>
                      setClinicDraft((current) => ({
                        ...current,
                        upiId: event.target.value,
                      }))
                    }
                    placeholder="clinic@okicici"
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#16A6A1] focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-bold text-[#142D4E]">{t('Signature & Stamp')}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">{t('Signature')}</p>
                    <div className="mt-1 flex h-16 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white">
                      {signaturePreviewUrl ? (
                        <img
                          src={signaturePreviewUrl}
                          alt={t('Signature')}
                          className="max-h-14 max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] text-slate-400">{t('Not uploaded')}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => signatureInputRef.current?.click()}
                      className="mt-1.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#16A6A1]"
                    >
                      <Upload size={12} />
                      {signatureFile ? signatureFile.name.slice(0, 18) : t('Upload')}
                    </button>
                    <input
                      key={signatureInputKey}
                      ref={signatureInputRef}
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={handleSignatureChange}
                    />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">{t('Stamp')}</p>
                    <div className="mt-1 flex h-16 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white">
                      {stampPreviewUrl ? (
                        <img
                          src={stampPreviewUrl}
                          alt={t('Stamp')}
                          className="max-h-14 max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] text-slate-400">{t('Not uploaded')}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => stampInputRef.current?.click()}
                      className="mt-1.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#16A6A1]"
                    >
                      <Upload size={12} />
                      {stampFile ? stampFile.name.slice(0, 18) : t('Upload')}
                    </button>
                    <input
                      key={stampInputKey}
                      ref={stampInputRef}
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={handleStampChange}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={clinicSaving}
                onClick={() => void saveClinicSettings()}
                className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-[#0D9488] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0B7F75] disabled:opacity-60"
              >
                {clinicSaving ? t('Saving...') : t('Save Clinic Settings')}
              </button>
              {clinicNotice && (
                <p
                  role="status"
                  className={`mt-2 text-[11px] font-medium ${
                    clinicNotice.error ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {clinicNotice.text}
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                {t('Language')}
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
                {LANGUAGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setLang(option.value)}
                    aria-pressed={lang === option.value}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                      lang === option.value
                        ? 'bg-white text-[#142D4E] shadow-sm'
                        : 'text-slate-500 hover:text-[#142D4E]'
                    }`}
                  >
                    {option.nativeLabel}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
              >
                {t('Sign Out')}
              </button>
            </section>
          </div>
        </aside>
      </div>

      {upgradeOpen && (
        <div className="fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/60 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('Qualification Upgrade Request')}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#142D4E]">
                  {t('Qualification Upgrade Request')}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {t(
                    'Current verified degree stays active while Super Admin reviews the new certificate.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeOpen(false)}
                aria-label={t('Close')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <label className="mt-4 block text-[11px] font-semibold text-slate-500">
              {t('New Qualification / Degree')}
            </label>
            <input
              type="text"
              value={upgradeDraft.qualification}
              onChange={(event) =>
                setUpgradeDraft((current) => ({
                  ...current,
                  qualification: event.target.value,
                }))
              }
              placeholder="e.g. MD Orthopaedics"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-[#16A6A1] focus:outline-none"
            />

            <label className="mt-3 block text-[11px] font-semibold text-slate-500">
              {t('New Council Registration Number')}
            </label>
            <input
              type="text"
              value={upgradeDraft.councilReg}
              onChange={(event) =>
                setUpgradeDraft((current) => ({
                  ...current,
                  councilReg: event.target.value,
                }))
              }
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm text-slate-700 focus:border-[#16A6A1] focus:outline-none"
            />

            <label className="mt-3 block text-[11px] font-semibold text-slate-500">
              {t('Certificate File (PDF, JPG, PNG)')}
            </label>
            <button
              type="button"
              onClick={() => upgradeFileInputRef.current?.click()}
              className="mt-1 flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold text-slate-600 hover:border-[#16A6A1]"
            >
              <span className="truncate">{upgradeFile ? upgradeFile.name : t('Choose file')}</span>
              <Upload size={14} className="shrink-0 text-[#0F766E]" />
            </button>
            <input
              ref={upgradeFileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="hidden"
              onChange={(event) => setUpgradeFile(event.target.files?.[0] ?? null)}
            />

            {upgradeNotice && (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {upgradeNotice.text}
              </p>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setUpgradeOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={upgradeSubmitting}
                onClick={() => void submitUpgrade()}
                className="flex-1 rounded-xl bg-[#0F766E] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0B5F59] disabled:opacity-60"
              >
                {upgradeSubmitting ? t('Submitting...') : t('Submit Upgrade Request')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default DoctorProfileDrawer

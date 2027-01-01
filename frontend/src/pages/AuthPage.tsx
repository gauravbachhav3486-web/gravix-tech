import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import GravixLogo from '../components/GravixLogo'
import LocationPicker from '../components/LocationPicker'
import SearchableSpecialtySelect from '../components/SearchableSpecialtySelect'
import { FILTER_MEDICAL_SYSTEMS } from '../data/medicalSpecialties'
import { loadSelectedLocation, type SelectedLocation } from '../data/indiaLocations'
import {
  clearClinicClaimDraft,
  loadClinicClaimDraft,
} from '../lib/clinicClaims'
import {
  demoLogin,
  joinClinicStaff,
  loginUser,
  registerUser,
  requestMobileOtp,
  verifyMobileOtp,
  type CurrentUser,
} from '../lib/apiClient'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'
import LanguageSwitcher from '../components/LanguageSwitcher'

type AuthPageProps = {
  onAuthenticated: (user: CurrentUser) => void
}

const DEMO_PERSONAS = [
  { label: 'Aarav Kulkarni (Patient)', email: 'aarav.kulkarni@demo.gravix', role: 'PATIENT' },
  { label: 'Dr. R. Patil (Consented Doctor)', email: 'dr.patil@demo.gravix', role: 'DOCTOR' },
  { label: 'Dr. S. Kulkarni (No Consent Doctor)', email: 'dr.kulkarni@demo.gravix', role: 'DOCTOR' },
  { label: 'Sneha Patil (Receptionist)', email: 'reception.patil@demo.gravix', role: 'RECEPTIONIST' },
  { label: 'Super Admin', email: 'admin@demo.gravix', role: 'SUPER_ADMIN' },
]

type AuthRole = 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST'

const normalizeInviteCodeInput = (raw: string): string => {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!cleaned) return ''
  if (/^\d{1,6}$/.test(cleaned)) return `GRX-${cleaned}`
  if (cleaned.startsWith('GRX')) {
    return `GRX-${cleaned.slice(3).replace(/\D/g, '').slice(0, 6)}`
  }
  return cleaned.slice(0, 12)
}

const AuthPage = ({ onAuthenticated }: AuthPageProps) => {
  const routerLocation = useLocation()
  const authParams = new URLSearchParams(routerLocation.search)
  const inviteLinkCode = authParams.get('code')?.trim() || ''
  const inviteLinkRole = (authParams.get('role') || '').trim().toUpperCase()
  const isInviteEntry =
    inviteLinkRole === 'RECEPTIONIST' ||
    inviteLinkRole === 'CLINIC_STAFF' ||
    Boolean(inviteLinkCode)
  const [claimDraft] = useState(() => loadClinicClaimDraft())
  const isClaimFlow =
    routerLocation.pathname === '/doctor-signup' ||
    authParams.get('claim') === '1'
  const activeClaim = isClaimFlow ? claimDraft : null
  const [mode, setMode] = useState<'login' | 'register' | 'otp'>(() =>
    isClaimFlow ? 'register' : 'otp'
  )
  const [role, setRole] = useState<AuthRole>(() =>
    isClaimFlow ? 'DOCTOR' : isInviteEntry ? 'RECEPTIONIST' : 'PATIENT'
  )
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [medicalSystem, setMedicalSystem] = useState('ALLOPATHY')
  const [specialty, setSpecialty] = useState('General Physician')
  const [councilRegNo, setCouncilRegNo] = useState('MMC-2026-0042')
  const [clinicName, setClinicName] = useState(() => activeClaim?.clinic_name ?? '')
  const [clinicAddress, setClinicAddress] = useState(() => activeClaim?.address ?? '')
  const [clinicLocation, setClinicLocation] = useState<SelectedLocation>(() => {
    if (activeClaim) {
      return {
        state: activeClaim.state,
        district: activeClaim.district,
        taluka: activeClaim.taluka,
        city: activeClaim.city,
      }
    }
    return loadSelectedLocation()
  })
  const [clinicGoogleMapsUrl, setClinicGoogleMapsUrl] = useState(
    () => activeClaim?.google_maps_url ?? ''
  )
  const [otpPhone, setOtpPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [inviteCode, setInviteCode] = useState(() =>
    inviteLinkCode ? normalizeInviteCodeInput(inviteLinkCode) : ''
  )
  const [staffPhone, setStaffPhone] = useState('')
  const [staffPassword, setStaffPassword] = useState('')
  const [demoOtpHint, setDemoOtpHint] = useState<string | null>(null)
  const [otpSent, setOtpSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { lang, setLang, t } = useLanguage()

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  useEffect(() => {
    if (!isInviteEntry) return
    setRole('RECEPTIONIST')
    setMode('login')
    if (inviteLinkCode) {
      setInviteCode(normalizeInviteCodeInput(inviteLinkCode))
    }
  }, [inviteLinkCode, inviteLinkRole, isInviteEntry])

  const resetAuthState = () => {
    setError('')
    setOtpSent(false)
    setOtpCode('')
    setDemoOtpHint(null)
    setCooldown(0)
  }

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setError('')
    setSubmitting(true)
    try {
      const user = await loginUser({ email, password })
      onAuthenticated(user)
    } catch (err: any) {
      setError(err?.message || 'Sign in failed. Check your credentials.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting || role === 'RECEPTIONIST') return
    const registrationRole = role
    setError('')
    setSubmitting(true)
    try {
      const user = await registerUser({
        email,
        password,
        role: registrationRole,
        full_name: fullName,
        medical_system: registrationRole === 'DOCTOR' ? medicalSystem : undefined,
        specialty: registrationRole === 'DOCTOR' ? specialty : undefined,
        council_reg_no: registrationRole === 'DOCTOR' ? councilRegNo : undefined,
        clinic_name:
          registrationRole === 'DOCTOR' ? clinicName.trim() || undefined : undefined,
        address:
          registrationRole === 'DOCTOR' ? clinicAddress.trim() || undefined : undefined,
        state:
          registrationRole === 'DOCTOR' ? clinicLocation.state || undefined : undefined,
        district:
          registrationRole === 'DOCTOR'
            ? clinicLocation.district.trim() || undefined
            : undefined,
        taluka:
          registrationRole === 'DOCTOR'
            ? clinicLocation.taluka.trim() || undefined
            : undefined,
        city:
          registrationRole === 'DOCTOR' ? clinicLocation.city.trim() || undefined : undefined,
        google_maps_url:
          registrationRole === 'DOCTOR'
            ? clinicGoogleMapsUrl.trim() || undefined
            : undefined,
      })
      if (isClaimFlow && registrationRole === 'DOCTOR') clearClinicClaimDraft()
      onAuthenticated(user)
    } catch (err: any) {
      setError(err?.message || 'Registration failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDemoSignIn = async (demoEmail: string) => {
    if (submitting) return
    setError('')
    setSubmitting(true)
    try {
      const user = await demoLogin(demoEmail)
      onAuthenticated(user)
    } catch (err: any) {
      setError(err?.message || 'Demo sign-in failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSendOtp = async () => {
    if (!otpPhone) {
      setError('Enter your 10-digit mobile number to receive the OTP.')
      return
    }
    if (!/^[6-9]\d{9}$/.test(otpPhone)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (submitting || cooldown > 0) return
    setError('')
    setSubmitting(true)
    try {
      const response = await requestMobileOtp(otpPhone)
      setDemoOtpHint(response.demo_otp_hint ?? response.dev_otp ?? null)
      setOtpSent(true)
      setOtpCode('')
      setCooldown(30)
    } catch (err: any) {
      setError(err?.message || 'Could not send the OTP right now.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleOtpVerify = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const code = otpCode.trim()
    if (!otpPhone) {
      setError('Enter your 10-digit mobile number to receive the OTP.')
      return
    }
    if (!/^[6-9]\d{9}$/.test(otpPhone)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit OTP sent to your mobile.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const user = await verifyMobileOtp(otpPhone, code)
      onAuthenticated(user)
    } catch (err: any) {
      setError(err?.message || 'OTP verification failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const switchMode = (next: 'login' | 'register' | 'otp') => {
    setMode(next)
    resetAuthState()
  }

  const selectRole = (next: AuthRole) => {
    setRole(next)
    setError('')
    resetAuthState()
    if (next === 'RECEPTIONIST') {
      setMode('login')
    } else if (next === 'DOCTOR' && mode === 'otp') {
      setMode('login')
    }
  }

  const handleStaffJoin = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const normalizedCode = normalizeInviteCodeInput(inviteCode)
    if (!/^GRX-\d{4,6}$/.test(normalizedCode)) {
      setError('Enter a valid clinic invite code, e.g. GRX-8492.')
      return
    }
    if (!/^[6-9]\d{9}$/.test(staffPhone)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (staffPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const user = await joinClinicStaff({
        invite_code: normalizedCode,
        phone: staffPhone,
        password: staffPassword,
      })
      onAuthenticated(user)
    } catch (err: any) {
      setError(err?.message || 'Could not join the clinic front desk.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      lang={lang}
      className="min-h-screen w-full bg-[#F3F6FA] flex flex-col justify-center items-center p-4 sm:p-6"
    >
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-[0_4px_24px_rgba(20,45,78,0.08)] p-8">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <GravixLogo variant="light" size="md" width={36} height={36} />
            <div>
              <h1 className="text-xl font-bold text-[#142D4E]">{t("GRAVIX HEALTH")}</h1>
              <p className="text-xs text-slate-500">{t("Privacy-First Connected Care")}</p>
            </div>
          </div>
          <LanguageSwitcher />
        </div>

        <div className="mb-4">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('Account Role')}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => selectRole('PATIENT')}
              className={`rounded-xl border px-2 py-2 text-xs font-semibold transition-all ${
                role === 'PATIENT'
                  ? 'border-[#16A6A1] bg-[#16A6A1]/10 text-[#142D4E]'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {t('Patient')}
            </button>
            <button
              type="button"
              onClick={() => selectRole('DOCTOR')}
              className={`rounded-xl border px-2 py-2 text-xs font-semibold transition-all ${
                role === 'DOCTOR'
                  ? 'border-[#16A6A1] bg-[#16A6A1]/10 text-[#142D4E]'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {t('Doctor')}
            </button>
            <button
              type="button"
              onClick={() => selectRole('RECEPTIONIST')}
              className={`rounded-xl border px-2 py-2 text-xs font-semibold leading-tight transition-all ${
                role === 'RECEPTIONIST'
                  ? 'border-[#16A6A1] bg-[#16A6A1]/10 text-[#142D4E]'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {t('Clinic Staff / Receptionist')}
            </button>
          </div>
        </div>

        {role !== 'RECEPTIONIST' && (
          <div
            className={`grid gap-1 rounded-2xl bg-[#F3F6FA] p-1 mb-6 ${
              role === 'PATIENT' ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            {role === 'PATIENT' && (
              <button
                type="button"
                onClick={() => switchMode('otp')}
                className={`py-2.5 text-xs font-semibold rounded-xl transition-all ${
                  mode === 'otp' ? 'bg-[#142D4E] text-white shadow-sm' : 'text-slate-600 hover:text-[#142D4E]'
                }`}
              >
                {t("Mobile + OTP")}
              </button>
            )}
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2.5 text-xs font-semibold rounded-xl transition-all ${
                mode === 'login' ? 'bg-[#142D4E] text-white shadow-sm' : 'text-slate-600 hover:text-[#142D4E]'
              }`}
            >
              {t('auth.signIn')}
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2.5 text-xs font-semibold rounded-xl transition-all ${
                mode === 'register' ? 'bg-[#142D4E] text-white shadow-sm' : 'text-slate-600 hover:text-[#142D4E]'
              }`}
            >
              {t('auth.createAccount')}
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
            {t(error as TranslationKey)}
          </div>
        )}

        {role === 'RECEPTIONIST' ? (
          <form onSubmit={handleStaffJoin} className="space-y-4">
            <div className="rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3">
              <p className="text-xs font-bold text-[#0F766E]">
                {t('Join with Clinic Invite')}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                {t('Enter the invite code shared by your doctor, verify your mobile number, and create a password.')}
              </p>
            </div>
            <div>
              <label
                htmlFor="staff-invite-code"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
              >
                {t('Clinic Invite Code')}
              </label>
              <input
                id="staff-invite-code"
                type="text"
                required
                autoComplete="off"
                maxLength={12}
                value={inviteCode}
                onChange={(event) =>
                  setInviteCode(normalizeInviteCodeInput(event.target.value))
                }
                placeholder={t('GRX-8492')}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold tracking-[0.18em] focus:border-[#16A6A1] focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                {t('Ask your doctor for the 6-digit Clinic Invite Code from Clinic & Hospital.')}
              </p>
            </div>
            <div>
              <label
                htmlFor="staff-mobile-number"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
              >
                {t('Mobile Number')}
              </label>
              <div className="flex items-stretch overflow-hidden rounded-xl border border-slate-200 focus-within:border-[#16A6A1]">
                <span className="flex items-center border-r border-slate-200 bg-[#F3F6FA] px-3 text-sm font-semibold text-[#142D4E]">
                  +91
                </span>
                <input
                  id="staff-mobile-number"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  required
                  value={staffPhone}
                  onChange={(event) =>
                    setStaffPhone(
                      event.target.value.replace(/\D/g, '').slice(0, 10)
                    )
                  }
                  placeholder={t('10-digit mobile number')}
                  className="w-full px-3.5 py-2.5 text-sm tracking-[0.15em] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="staff-password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
              >
                {t('Password')}
              </label>
              <input
                id="staff-password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={staffPassword}
                onChange={(event) => setStaffPassword(event.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                {t('Use this mobile number and password to sign in on future visits.')}
              </p>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#16A6A1] py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {submitting
                ? t('Joining clinic…')
                : t('Join Clinic Front Desk')}
            </button>
          </form>
        ) : mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                
                {t("Email Address")}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("e.g. aarav.kulkarni@demo.gravix")}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                
                {t("Password")}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#16A6A1] py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {submitting ? t("Signing in…") : t('auth.signIn')}
            </button>
          </form>
        ) : mode === 'register' ? (
          <form onSubmit={handleRegister} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                
                {t("Full Name")}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={
                  role === 'PATIENT'
                    ? t('e.g. Priya Sharma')
                    : t('e.g. Dr. Rajesh Verma')
                }
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                
                {t("Email Address")}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("e.g. priya@demo.gravix")}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                
                {t("Password")}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
              />
            </div>

            {role === 'DOCTOR' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="doctor-medical-system-select"
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                    >
                      {t("Medical System")}
                    </label>
                    <select
                      id="doctor-medical-system-select"
                      value={medicalSystem}
                      onChange={(event) => setMedicalSystem(event.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                    >
                      {FILTER_MEDICAL_SYSTEMS.map((system) => (
                        <option key={system.code} value={system.code}>
                          {t(system.label as TranslationKey)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      
                      {t("Council Reg No")}
                    </label>
                    <input
                      type="text"
                      value={councilRegNo}
                      onChange={(e) => setCouncilRegNo(e.target.value)}
                      placeholder={t("MMC-2026-XXXX")}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#16A6A1] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="doctor-specialty-search"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                  >
                    
                    {t("Specialty / Profession")}
                  </label>
                  <SearchableSpecialtySelect
                    value={specialty}
                    inputId="doctor-specialty-search"
                    onSelect={(entry) => {
                      setSpecialty(entry.name)
                      setMedicalSystem(entry.medicalSystem ?? 'ALLOPATHY')
                    }}
                    onClear={() => setSpecialty('')}
                  />
                </div>

                <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F3F6FA]/60 p-3">
                  {activeClaim && (
                    <div className="rounded-lg border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-3 py-2">
                      <p className="text-xs font-bold text-[#0F766E]">
                        {t('Claim & Get Verified Shield')}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                        {t('Clinic onboarding')}
                      </p>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="doctor-clinic-name"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                    >
                      {t('Clinic Name')}
                    </label>
                    <input
                      id="doctor-clinic-name"
                      type="text"
                      value={clinicName}
                      onChange={(event) => setClinicName(event.target.value)}
                      placeholder={t('Clinic Name')}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="doctor-clinic-address"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                    >
                      {t('Clinic address')}
                    </label>
                    <textarea
                      id="doctor-clinic-address"
                      rows={2}
                      value={clinicAddress}
                      onChange={(event) => setClinicAddress(event.target.value)}
                      placeholder={t('Clinic address')}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t('Location')}
                    </p>
                    <LocationPicker
                      value={clinicLocation}
                      onChange={setClinicLocation}
                      idPrefix="auth-clinic-location"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="doctor-clinic-maps-url"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500"
                    >
                      {t('Google Maps Link')}
                    </label>
                    <input
                      id="doctor-clinic-maps-url"
                      type="url"
                      value={clinicGoogleMapsUrl}
                      onChange={(event) => setClinicGoogleMapsUrl(event.target.value)}
                      placeholder="https://maps.google.com/..."
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#16A6A1] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#16A6A1] py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {submitting ? t("Creating account…") : t('auth.createAccount')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleOtpVerify} className="space-y-4">
            <div>
              <label
                htmlFor="patient-mobile-number"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
              >
                {t("Mobile Number")}
              </label>
              <div className="flex items-stretch overflow-hidden rounded-xl border border-slate-200 focus-within:border-[#16A6A1]">
                <span className="flex items-center border-r border-slate-200 bg-[#F3F6FA] px-3 text-sm font-semibold text-[#142D4E]">
                  +91
                </span>
                <input
                  id="patient-mobile-number"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  required
                  value={otpPhone}
                  onChange={(event) =>
                    setOtpPhone(event.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder={t("10-digit mobile number")}
                  className="w-full px-3.5 py-2.5 text-sm tracking-[0.15em] focus:outline-none"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {t("We never share your mobile number.")}
              </p>
            </div>
            {otpSent && demoOtpHint && (
              <div className="rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3 text-xs font-medium text-[#142D4E]">
                {t("Demo OTP (local only): {otp}", { otp: demoOtpHint })}
              </div>
            )}
            {otpSent && (
              <div>
                <label
                  htmlFor="patient-otp-code"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  {t("OTP Code")}
                </label>
                <input
                  id="patient-otp-code"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(event) =>
                    setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder={t("6-digit OTP")}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tracking-[0.4em] focus:border-[#16A6A1] focus:outline-none"
                />
              </div>
            )}
            <button
              type="button"
              onClick={handleSendOtp}
              disabled={submitting || cooldown > 0}
              className="w-full rounded-xl border border-[#142D4E] py-3 text-sm font-semibold text-[#142D4E] transition-colors hover:bg-[#142D4E] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? t("Sending OTP…")
                : cooldown > 0
                  ? t("Resend OTP in {seconds}s", { seconds: cooldown })
                  : otpSent
                    ? t("Resend OTP")
                    : t("Send OTP")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#16A6A1] py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {submitting ? t("Verifying…") : t("Verify & Sign In")}
            </button>
            <p className="text-center text-[11px] leading-relaxed text-slate-500">
              {t("Doctors must sign in with their Council Registration Number and password.")}
            </p>
          </form>
        )}

        <div className="mt-8 pt-6 border-t border-slate-100">
          <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-3 text-center">
            {t('auth.demoSignIn')}
          </p>
          <div className="space-y-2">
            {DEMO_PERSONAS.map((persona) => (
              <button
                key={persona.email}
                type="button"
                onClick={() => handleDemoSignIn(persona.email)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-200 bg-[#F3F6FA] px-3.5 py-2 text-left text-xs font-semibold text-[#142D4E] transition-colors hover:border-[#16A6A1] hover:bg-[#16A6A1]/10 disabled:opacity-50"
              >
                {t(persona.label as TranslationKey)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-6 max-w-md text-center text-[11px] font-medium text-slate-500">
        {t('Powered by GRAVIX TECH • DPDP Act 2023 Compliant')}
      </p>
    </div>
  )
}

export default AuthPage

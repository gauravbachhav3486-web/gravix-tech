import { useEffect, useState, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building,
  Check,
  Clock3,
  Database,
  FileCheck,
  Fingerprint,
  HeartPulse,
  IndianRupee,
  LockKeyhole,
  Menu,
  Pill,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  UsersRound,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react'
import { resetDemoData } from '../lib/demo'
import { useLanguage } from '../i18n/LanguageContext'
import { LANGUAGE_OPTIONS, type TranslationKey } from '../i18n/translations'

const CURRENT_YEAR = new Date().getFullYear()

type PortalId = 'doctor' | 'patient' | 'receptionist' | 'admin'

type PortalPreview = {
  id: PortalId
  label: TranslationKey
  route: string
  icon: LucideIcon
  tagline: TranslationKey
  capabilities: TranslationKey[]
  boundary: TranslationKey
}

const NAV_LINKS: ReadonlyArray<{ id: string; label: TranslationKey }> = [
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'features', label: 'Features' },
  { id: 'portals', label: 'Portals' },
  { id: 'pricing', label: 'Pricing' },
]

const TRUST_ITEMS: ReadonlyArray<{ label: TranslationKey; icon: LucideIcon }> = [
  { label: 'DPDP Act 2023 Data Fiduciary', icon: ShieldCheck },
  { label: 'NMC / MMC / NCISM Council Verified', icon: BadgeCheck },
  { label: '₹0 Commission Direct UPI', icon: IndianRupee },
  { label: '48-Hr Refund Protection', icon: Clock3 },
  { label: 'Offline Clinic Vault (PWA)', icon: WifiOff },
]

const STEPS: ReadonlyArray<{
  index: string
  title: TranslationKey
  body: TranslationKey
  icon: LucideIcon
}> = [
  {
    index: '01',
    title: 'Claim your branded clinic',
    body: 'Create your own clinic URL at /c/your-clinic and upload council credentials to the auto-watermarked, privately stored vault.',
    icon: Building,
  },
  {
    index: '02',
    title: 'Prescribe in 10 seconds',
    body: 'Use one-word medicine autocomplete, pediatric weight and syrup mode, allergy alerts, digital signature, and round stamp.',
    icon: Pill,
  },
  {
    index: '03',
    title: 'Run your OPD and get paid directly',
    body: 'Accept ₹0-commission Direct Clinic UPI and manage tokens from a privacy-isolated Receptionist desk.',
    icon: IndianRupee,
  },
]

const PORTALS: PortalPreview[] = [
  {
    id: 'doctor',
    label: 'Doctor Portal',
    route: '/doctor',
    icon: Stethoscope,
    tagline: 'Own the clinical workflow end to end.',
    capabilities: [
      'Live OPD queue and audio or async consults',
      'Smart Rx with signature, stamp, and QR verification',
      'Direct UPI, refunds, and daily ledger',
    ],
    boundary: 'Sees only patients who booked with this doctor.',
  },
  {
    id: 'patient',
    label: 'Patient Portal',
    route: '/patient',
    icon: HeartPulse,
    tagline: 'A private health record the patient controls.',
    capabilities: [
      'Health vault for reports and prescriptions',
      'Plain-language AI summaries and emergency QR',
      'Consent, family profiles, and refund status',
    ],
    boundary: "Can never see another patient's records.",
  },
  {
    id: 'receptionist',
    label: 'Receptionist Desk',
    route: '/receptionist',
    icon: UsersRound,
    tagline: 'A focused counter desk, not a clinical back door.',
    capabilities: [
      'Token check-in, queue status, and payment confirmation',
      'Refund requests routed to the doctor',
      'Clinic-scoped patient coordination',
    ],
    boundary: 'No diagnosis, prescription, or full clinical history.',
  },
  {
    id: 'admin',
    label: 'Super Admin',
    route: '/admin',
    icon: ShieldCheck,
    tagline: 'Platform governance with metadata, not medical records.',
    capabilities: [
      'Doctor credentialing and certificate review',
      'Privacy-safe audit logs and DPDP controls',
      'Refund escalation and grievance resolution',
    ],
    boundary: 'No patient clinical notes or prescription contents.',
  },
]

type BillingCycleKey = 'MONTHLY' | 'HALF_YEARLY' | 'ANNUAL'

type SubscriptionTierKey = 'STARTER' | 'PRO' | 'HOSPITAL'

const BILLING_CYCLES: {
  cycle: BillingCycleKey
  label: TranslationKey
  suffix: TranslationKey
}[] = [
  { cycle: 'MONTHLY', label: 'Monthly', suffix: '/mo' },
  { cycle: 'HALF_YEARLY', label: '6 Months', suffix: '/ 6 mo' },
  { cycle: 'ANNUAL', label: '1 Year', suffix: '/ yr' },
]

const LAUNCH_TIERS: {
  tier: SubscriptionTierKey
  name: TranslationKey
  description: TranslationKey
  features: TranslationKey[]
  prices: Record<BillingCycleKey, number>
  popular?: boolean
}[] = [
  {
    tier: 'STARTER',
    name: 'Clinic Starter',
    description: 'Clinic Starter for independent doctors',
    features: [
      'Branded /c/:slug clinic page',
      '10-Second Smart Rx Pad',
      'Digital signature and round stamp',
      'Direct Clinic UPI (0% Commission)',
      'Offline PWA',
    ],
    prices: { MONTHLY: 199, HALF_YEARLY: 499, ANNUAL: 799 },
  },
  {
    tier: 'PRO',
    name: 'Clinic Pro',
    description: 'Clinic Pro for growing practices',
    features: [
      'Everything in Clinic Starter',
      'Priority support and custom domain setup',
      'Privacy-safe audit logs and DPDP controls',
      'Refund escalation and grievance resolution',
      'Hospital-grade role and privacy controls',
    ],
    prices: { MONTHLY: 299, HALF_YEARLY: 699, ANNUAL: 999 },
    popular: true,
  },
  {
    tier: 'HOSPITAL',
    name: 'Hospital Hub',
    description: 'Hospital Hub for multi-doctor hospitals',
    features: [
      'Everything in Clinic Pro',
      'Dedicated RECEPTIONIST desk accounts',
      'Multi-doctor OPD queue',
      'Priority support and custom domain setup',
      'Hospital-grade role and privacy controls',
    ],
    prices: { MONTHLY: 499, HALF_YEARLY: 799, ANNUAL: 999 },
  },
]

const BrandMark = ({ className = 'h-10 w-10' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <rect width="40" height="40" rx="12" fill="#0F766E" />
    <path d="M17 8h6v9h9v6h-9v9h-6v-9H8v-6h9V8z" fill="#FFFFFF" />
    <path
      d="M7 21h6l2.6-5 4.6 10 3.2-6.2H33"
      stroke="#99F6E4"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const LandingLanguageSwitcher = ({ className = '' }: { className?: string }) => {
  const { lang, setLang, t } = useLanguage()

  return (
    <div
      className={`flex items-center gap-0.5 text-xs ${className}`}
      role="group"
      aria-label={t('Language')}
    >
      {LANGUAGE_OPTIONS.map((option, index) => (
        <span key={option.value} className="inline-flex items-center">
          {index > 0 && (
            <span aria-hidden="true" className="mx-0.5 text-slate-300">
              |
            </span>
          )}
          <button
            type="button"
            lang={option.value}
            aria-pressed={lang === option.value}
            onClick={() => setLang(option.value)}
            className={
              lang === option.value
                ? 'min-h-[34px] whitespace-nowrap rounded-lg bg-[#0F766E]/10 px-2 py-1 font-bold text-[#0F766E]'
                : 'min-h-[34px] whitespace-nowrap rounded-lg px-2 py-1 font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#0F172A]'
            }
          >
            {option.label}
          </button>
        </span>
      ))}
    </div>
  )
}

const CheckLine = ({
  label,
  dark = false,
}: {
  label: TranslationKey
  dark?: boolean
}) => {
  const { t } = useLanguage()

  return (
    <li className="flex items-start gap-2.5">
      <span
        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          dark
            ? 'bg-emerald-400/15 text-emerald-300'
            : 'bg-[#0F766E]/10 text-[#0F766E]'
        }`}
      >
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
      <span
        className={`text-sm leading-6 ${dark ? 'text-slate-300' : 'text-slate-600'}`}
      >
        {t(label)}
      </span>
    </li>
  )
}

const LandingPage = () => {
  const { t } = useLanguage()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activePortalId, setActivePortalId] = useState<PortalId>('doctor')
  const [resetNotice, setResetNotice] = useState(false)
  const [selectedCycles, setSelectedCycles] = useState<
    Record<SubscriptionTierKey, BillingCycleKey>
  >({
    STARTER: 'ANNUAL',
    PRO: 'ANNUAL',
    HOSPITAL: 'ANNUAL',
  })

  const selectPlanCycle = (tier: SubscriptionTierKey, cycle: BillingCycleKey) => {
    setSelectedCycles((current) => ({ ...current, [tier]: cycle }))
  }

  const rememberPlanCheckout = (
    tier: SubscriptionTierKey,
    cycle: BillingCycleKey
  ) => {
    try {
      sessionStorage.setItem(
        'gravix_pending_plan',
        JSON.stringify({ tier, cycle })
      )
    } catch {
      return
    }
  }

  const activePortal = PORTALS.find((portal) => portal.id === activePortalId) ?? PORTALS[0]
  const ActivePortalIcon = activePortal.icon
  const demoRxUrl = `${window.location.origin}/verify-rx/demo`

  useEffect(() => {
    if (!resetNotice) return
    const timer = window.setTimeout(() => setResetNotice(false), 3500)
    return () => window.clearTimeout(timer)
  }, [resetNotice])

  const scrollToSection =
    (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      setMobileOpen(false)
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

  const handleResetDemo = () => {
    resetDemoData()
    setResetNotice(true)
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F8FAFC] text-[#0F172A] antialiased selection:bg-[#0F766E]/15">
      <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex min-w-0 items-center gap-3"
          >
            <BrandMark className="h-10 w-10 shrink-0" />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-extrabold tracking-[-0.02em] text-[#0F172A] sm:text-base">
                GRAVIX TECH
              </span>
              <span className="hidden text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:block">
                {t('HealthTech SaaS Infrastructure')}
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <a
                key={link.id}
                href={`#${link.id}`}
                onClick={scrollToSection(link.id)}
                className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F766E]"
              >
                {t(link.label)}
              </a>
            ))}
            <Link
              to="/verify-rx/demo"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0F766E]/20 bg-[#0F766E]/5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] transition-colors hover:border-[#0F766E]/40 hover:bg-[#0F766E]/10"
            >
              <ScanLine className="h-3.5 w-3.5" />
              {t('Verify Rx QR')}
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <LandingLanguageSwitcher className="hidden md:flex" />
            <Link
              to="/doctor"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-[#0F766E]/20 transition-colors hover:bg-[#115E59] sm:px-4 sm:text-sm"
            >
              {t('Sign In / Portal')}
              <ArrowUpRight className="hidden h-4 w-4 sm:block" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              aria-expanded={mobileOpen}
              aria-controls="landing-mobile-menu"
              aria-label={t(mobileOpen ? 'Close navigation menu' : 'Open navigation menu')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0F172A] transition-colors hover:border-[#0F766E]/30 hover:text-[#0F766E] lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div
            id="landing-mobile-menu"
            className="border-t border-slate-200/70 bg-white/95 px-4 pb-5 pt-4 shadow-xl backdrop-blur-xl lg:hidden"
          >
            <div className="mx-auto max-w-7xl">
              <LandingLanguageSwitcher className="flex-wrap pb-3 md:hidden" />
              <nav className="grid gap-1">
                {NAV_LINKS.map((link) => (
                  <a
                    key={link.id}
                    href={`#${link.id}`}
                    onClick={scrollToSection(link.id)}
                    className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-[#F8FAFC] hover:text-[#0F766E]"
                  >
                    {t(link.label)}
                  </a>
                ))}
              </nav>
              <div className="mt-3 grid gap-2">
                <Link
                  to="/verify-rx/demo"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#0F766E]/20 bg-[#0F766E]/5 px-4 text-sm font-semibold text-[#0F766E]"
                >
                  <ScanLine className="h-4 w-4" />
                  {t('Verify Rx QR')}
                </Link>
                <Link
                  to="/doctor"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white"
                >
                  {t('Sign In / Portal')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main>
        <section className="relative overflow-hidden pb-16 pt-12 sm:pb-20 sm:pt-16 lg:pb-28 lg:pt-24">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
            <div className="absolute -right-24 top-4 h-80 w-80 rounded-full bg-[#0F766E]/10 blur-3xl" />
            <div className="absolute -left-28 bottom-0 h-72 w-72 rounded-full bg-sky-100/80 blur-3xl" />
            <div className="absolute left-1/2 top-1/2 h-[30rem] w-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70 blur-3xl" />
          </div>

          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.02fr_0.98fr] lg:gap-10 lg:px-8">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#0F766E]/20 bg-white/85 px-3 py-1.5 text-[11px] font-semibold leading-5 text-[#0F766E] shadow-sm sm:text-xs">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                {t('DPDP Act 2023 Compliant • Built for Indian Clinics & Hospitals')}
              </span>

              <h1 className="mt-6 text-[2.65rem] font-semibold leading-[1.03] tracking-[-0.045em] text-[#0F172A] sm:text-5xl lg:text-6xl">
                {t('Your Clinic. Your Brand.')}{' '}
                <span className="block bg-gradient-to-r from-[#0F766E] to-[#0D9488] bg-clip-text text-transparent">
                  {t('Powered by GRAVIX TECH.')}
                </span>
              </h1>

              <p className="mt-6 max-w-xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
                {t(
                  'Give every doctor a branded clinic page at /c/your-clinic, a 10-second Smart Rx Pad with digital signature and round stamp, a privacy-isolated Receptionist desk, and ₹0-commission Direct Clinic UPI — all in one clinical-grade SaaS.'
                )}
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Link
                  to="/doctor"
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-[#0F766E] px-6 text-sm font-semibold text-white shadow-lg shadow-[#0F766E]/20 transition-all hover:-translate-y-0.5 hover:bg-[#115E59]"
                >
                  {t('Launch Your White-Label Clinic')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/c/patil-orthopedic-clinic"
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 text-sm font-semibold text-[#0F172A] shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#0F766E]/30 hover:text-[#0F766E]"
                >
                  <Building className="h-4 w-4" />
                  {t('Explore Live Demo Clinic')}
                </Link>
              </div>

              <p className="mt-5 flex items-center gap-2 text-xs font-medium text-slate-500">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0F766E]/10 text-[#0F766E]">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                {t('No credit card • Early partner onboarding')}
              </p>
            </div>

            <div className="relative mx-auto w-full max-w-[560px]">
              <div
                aria-hidden="true"
                className="absolute -inset-4 -z-10 rounded-[2.75rem] bg-gradient-to-br from-[#0F766E]/10 via-white to-slate-200/80 blur-2xl"
              />
              <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0F766E] opacity-50" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0F766E]" />
                  </span>
                  {t('Live clinic preview')}
                </p>
                <p className="hidden font-mono text-[10px] text-slate-400 sm:block">
                  /c/patil-orthopedic-clinic
                </p>
              </div>

              <div className="rounded-[2rem] border border-slate-200/90 bg-white p-2.5 shadow-[0_28px_80px_-28px_rgba(15,23,42,0.35)] sm:p-3">
                <div className="rounded-[1.55rem] border border-slate-100 bg-[#F8FAFC] p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0F172A] text-sm font-bold text-white">
                        P
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#0F172A] sm:text-base">
                          Patil Orthopedic Clinic
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                          Pune, Maharashtra
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#0F766E]/20 bg-white px-2.5 py-1 text-[10px] font-semibold text-[#0F766E] shadow-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#0F766E]" />
                      {t('Live OPD')}
                    </span>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <img
                        src="/badges/council-verified.png"
                        alt={t('Council Verified')}
                        className="h-11 w-11 shrink-0 object-contain"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#0F172A]">
                          Dr. R. Patil
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          MS Ortho • MMC-2019-4821
                        </p>
                      </div>
                    </div>
                    <span className="hidden items-center gap-1 rounded-full bg-[#0F766E]/10 px-2.5 py-1 text-[10px] font-semibold text-[#0F766E] sm:inline-flex">
                      <BadgeCheck className="h-3.5 w-3.5" />
                      {t('Council Verified')}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-[#0F172A] p-3.5 text-white">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        {t('Now serving')}
                      </p>
                      <div className="mt-1.5 flex items-end justify-between gap-2">
                        <span className="text-3xl font-semibold leading-none">#12</span>
                        <HeartPulse className="h-4 w-4 text-emerald-300" />
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        {t('Next token')}
                      </p>
                      <p className="mt-1.5 text-3xl font-semibold leading-none text-[#0F172A]">
                        #13
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        {t('Smart Rx preview')}
                      </p>
                      <span className="rounded-full bg-[#0F766E]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                        Smart Rx
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F766E]/10 text-sm font-bold italic text-[#0F766E]">
                          Rx
                        </span>
                        <p className="truncate text-sm font-semibold text-[#0F172A]">
                          Dolo 650 • {t('1-0-1 • After Food')}
                        </p>
                      </div>
                      <Pill className="h-4 w-4 shrink-0 text-slate-400" />
                    </div>

                    <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[#0F766E]/30 bg-white">
                          <span className="absolute inset-1 rounded-full border border-dashed border-[#0F766E]/25" />
                          <span className="text-[7px] font-bold uppercase leading-[1.15] text-[#0F766E]">
                            GRAVIX
                            <br />
                            STAMP
                          </span>
                        </div>
                        <div>
                          <p className="font-serif text-sm italic text-[#0F172A]">
                            Dr. R. Patil
                          </p>
                          <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                            {t('Digital signature + round stamp')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
                        <div className="rounded-md bg-white p-1" aria-hidden="true">
                          <QRCodeSVG
                            value={demoRxUrl}
                            size={38}
                            level="M"
                            fgColor="#0F172A"
                            bgColor="#FFFFFF"
                          />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#0F172A]">
                            {t('HMAC QR')}
                          </p>
                          <p className="mt-0.5 text-[9px] text-slate-500">
                            {t('Scan to verify')}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="trust" className="scroll-mt-24 border-y border-slate-200/80 bg-white">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px overflow-hidden bg-slate-200/70 sm:grid-cols-3 lg:grid-cols-5">
            {TRUST_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.label}
                  className="flex min-h-[86px] items-center gap-3 bg-white px-4 py-4 last:col-span-2 sm:px-5 sm:last:col-span-1"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 text-[#0F766E]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <p className="text-[11px] font-semibold leading-4 text-[#0F172A] sm:text-xs">
                    {t(item.label)}
                  </p>
                </div>
              )
            })}
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-24 py-20 sm:py-24 lg:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Clinic onboarding')}
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.035em] text-[#0F172A] sm:text-4xl lg:text-[2.75rem]">
                {t('From your first patient to a full hospital, in three clear steps')}
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                {t(
                  'GRAVIX TECH gives every doctor an owned digital clinic — without hiring a developer, buying servers, or paying marketplace commission.'
                )}
              </p>
            </div>

            <div className="mt-12 grid gap-5 lg:grid-cols-3">
              {STEPS.map((step) => {
                const Icon = step.icon
                return (
                  <article
                    key={step.index}
                    className="group relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_16px_50px_-30px_rgba(15,23,42,0.28)] transition-transform duration-300 hover:-translate-y-1 sm:p-7"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F766E]/10 text-[#0F766E]">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-4xl font-semibold tracking-[-0.04em] text-slate-100 transition-colors group-hover:text-[#0F766E]/20">
                        {step.index}
                      </span>
                    </div>
                    <h3 className="mt-5 text-lg font-semibold tracking-[-0.015em] text-[#0F172A]">
                      {t(step.title)}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{t(step.body)}</p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        <section
          id="features"
          className="scroll-mt-24 border-y border-slate-200/70 bg-white py-20 sm:py-24 lg:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Clinic infrastructure')}
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.035em] text-[#0F172A] sm:text-4xl lg:text-[2.75rem]">
                {t('A calm, clinical operating system for everyday practice')}
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                {t('Built to protect patient privacy while making the busiest OPD faster.')}
              </p>
            </div>

            <div className="mt-12 grid gap-5 lg:grid-cols-12">
              <article className="relative overflow-hidden rounded-3xl border border-slate-200 bg-[#F8FAFC] p-6 sm:p-8 lg:col-span-7">
                <div className="flex items-center justify-between gap-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F766E]/10 text-[#0F766E]">
                    <FileCheck className="h-5 w-5" />
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                    Smart Rx
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-semibold tracking-[-0.02em] text-[#0F172A] sm:text-2xl">
                  {t('10-Second Smart Rx Pad')}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t('Prescription speed without unsafe shortcuts.')}
                </p>
                <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  <CheckLine label="Cross-Pathy interaction lock" />
                  <CheckLine label="Allergy and duplicate-salt warnings" />
                  <CheckLine label="Marathi and Hindi dose instructions" />
                  <CheckLine label="No-login chemist QR verification" />
                </ul>
                <div className="mt-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">Dolo 650</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t('1-0-1 • After Food')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0F766E]">
                      <span className="rounded-full bg-[#0F766E]/10 px-2.5 py-1">10s</span>
                      <span className="rounded-full bg-[#0F766E]/10 px-2.5 py-1">QR</span>
                    </div>
                  </div>
                </div>
              </article>

              <article className="relative overflow-hidden rounded-3xl bg-[#0F172A] p-6 text-white shadow-xl shadow-slate-900/10 sm:p-8 lg:col-span-5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-[#0F766E]/30 blur-3xl"
                />
                <div className="relative">
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-emerald-200">
                      <IndianRupee className="h-5 w-5" />
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300">
                      UPI
                    </span>
                  </div>
                  <div className="mt-5 flex items-end gap-2">
                    <span className="text-5xl font-semibold tracking-[-0.05em]">₹0</span>
                    <span className="pb-1 text-sm font-medium text-slate-300">
                      {t('commission')}
                    </span>
                  </div>
                  <h3 className="mt-3 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
                    {t('₹0-Commission Direct UPI + 48-Hr Refund Shield')}
                  </h3>
                  <p className="mt-3 text-sm leading-6 text-slate-300">
                    {t(
                      "Payments land in the clinic's own UPI account, never in a marketplace float."
                    )}
                  </p>
                  <ul className="mt-6 space-y-2.5">
                    <CheckLine dark label="Unique 12-digit UTR lock" />
                    <CheckLine dark label="Daily cash and UPI ledger" />
                    <CheckLine dark label="Automatic 48-hour refund escalation" />
                  </ul>
                </div>
              </article>

              <article className="relative overflow-hidden rounded-3xl border border-slate-200 bg-[#F8FAFC] p-6 sm:p-8 lg:col-span-5">
                <div className="flex items-center justify-between gap-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F766E]/10 text-[#0F766E]">
                    <Database className="h-5 w-5" />
                  </span>
                  <span className="rounded-full border border-[#0F766E]/15 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#0F766E]">
                    SHA-256
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-semibold tracking-[-0.02em] text-[#0F172A] sm:text-2xl">
                  {t('4-Layer Doctor Certificate Vault')}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t('Anti-quackery credentialing with verifiable proof, not screenshots.')}
                </p>
                <ul className="mt-6 space-y-2.5">
                  <CheckLine label="Auto-watermarked verification copy" />
                  <CheckLine label="Duplicate registration blocking" />
                  <CheckLine label="SHA-256 credential audit trail" />
                </ul>
                <div className="mt-7 rounded-2xl border border-[#0F766E]/15 bg-[#F0FDFA] p-4">
                  <div className="flex items-center gap-2 text-[#0F766E]">
                    <Fingerprint className="h-4 w-4" />
                    <span className="text-xs font-semibold">SHA-256</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
                    <div className="h-full w-2/3 rounded-full bg-[#0F766E]" />
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {t('SHA-256 credential audit trail')}
                  </p>
                </div>
              </article>

              <article className="relative overflow-hidden rounded-3xl border border-[#0F766E]/15 bg-[#F0FDFA] p-6 sm:p-8 lg:col-span-7">
                <div className="flex items-center justify-between gap-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#0F766E] shadow-sm">
                    <WifiOff className="h-5 w-5" />
                  </span>
                  <span className="rounded-full border border-[#0F766E]/15 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#0F766E]">
                    PWA
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-semibold tracking-[-0.02em] text-[#0F172A] sm:text-2xl">
                  {t('Offline Clinic Mode (PWA)')}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t('The clinic keeps moving even when the network does not.')}
                </p>
                <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  <CheckLine label="Zero-network Emergency QR card" />
                  <CheckLine label="Latest 3 prescriptions available offline" />
                  <CheckLine label="Shared-phone auto-wipe protection" />
                </ul>
                <div className="mt-7 flex items-center gap-3 rounded-2xl border border-white bg-white/85 p-4 shadow-sm">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E]/10 text-[#0F766E]">
                    <Smartphone className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0F172A]">
                      {t('Offline Clinic Vault (PWA)')}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {t('Zero-network Emergency QR card')}
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section id="portals" className="scroll-mt-24 py-20 sm:py-24 lg:py-28">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('One platform, four boundaries')}
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.035em] text-[#0F172A] sm:text-4xl lg:text-[2.75rem]">
                {t('Every role sees exactly what it should')}
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                {t(
                  'Switch portals to see the capabilities and privacy limits built into each workspace.'
                )}
              </p>
            </div>

            <div
              className="mt-9 grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:inline-flex sm:flex-wrap"
              role="tablist"
              aria-label={t('Portals')}
            >
              {PORTALS.map((portal) => {
                const Icon = portal.icon
                const active = portal.id === activePortalId
                return (
                  <button
                    key={portal.id}
                    id={`portal-tab-${portal.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="portal-preview-panel"
                    onClick={() => setActivePortalId(portal.id)}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-all sm:px-4 sm:text-sm ${
                      active
                        ? 'bg-[#0F766E] text-white shadow-sm shadow-[#0F766E]/20'
                        : 'text-slate-600 hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {t(portal.label)}
                  </button>
                )
              })}
            </div>

            <div
              id="portal-preview-panel"
              role="tabpanel"
              aria-labelledby={`portal-tab-${activePortal.id}`}
              className="mt-6 overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_24px_70px_-38px_rgba(15,23,42,0.35)]"
            >
              <div className="grid lg:grid-cols-[1.1fr_0.9fr]">
                <div className="p-6 sm:p-9 lg:p-10">
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0F766E]/10 text-[#0F766E]">
                      <ActivePortalIcon className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-xl font-semibold tracking-[-0.02em] text-[#0F172A] sm:text-2xl">
                        {t(activePortal.label)}
                      </h3>
                      <p className="mt-0.5 text-sm text-slate-500">
                        {t(activePortal.tagline)}
                      </p>
                    </div>
                  </div>

                  <p className="mt-7 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    {t('Key capabilities')}
                  </p>
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                    {activePortal.capabilities.map((capability) => (
                      <li
                        key={capability}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-[#F8FAFC] p-3"
                      >
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F766E]/10 text-[#0F766E]">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        <span className="text-sm leading-6 text-slate-600">
                          {t(capability)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <Link
                    to={activePortal.route}
                    className="mt-7 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-5 text-sm font-semibold text-white shadow-sm shadow-[#0F766E]/20 transition-colors hover:bg-[#115E59]"
                  >
                    {t('Open portal')}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>

                <div className="relative overflow-hidden bg-[#0F172A] p-6 text-white sm:p-9 lg:p-10">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#0F766E]/30 blur-3xl"
                  />
                  <div className="relative flex h-full flex-col justify-between gap-8">
                    <div>
                      <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-200">
                        <LockKeyhole className="h-3.5 w-3.5" />
                        {t('Privacy boundary')}
                      </span>
                      <p className="mt-6 text-xl font-medium leading-8 text-white sm:text-2xl sm:leading-9">
                        {t(activePortal.boundary)}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                      <p className="font-mono text-[11px] text-emerald-300">
                        {activePortal.route}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-400">
                        {t(activePortal.tagline)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="pricing"
          className="scroll-mt-24 border-t border-slate-200/70 bg-white py-20 sm:py-24 lg:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0F766E]">
                {t('Launch Pricing')}
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.035em] text-[#0F172A] sm:text-4xl lg:text-[2.75rem]">
                {t('Transparent pricing. No commission on care.')}
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                {t('30-Day Free Trial included on every plan')}
              </p>
            </div>

            <div className="mx-auto mt-12 grid max-w-7xl gap-6 lg:grid-cols-3">
              {LAUNCH_TIERS.map((plan) => {
                const selectedCycle = selectedCycles[plan.tier]
                const selectedOption = BILLING_CYCLES.find(
                  (option) => option.cycle === selectedCycle
                )
                return (
                <article
                  key={plan.tier}
                  className={`flex h-full flex-col rounded-[2rem] p-6 sm:p-8 ${
                    plan.popular
                      ? 'border-2 border-[#0F766E] bg-white shadow-[0_24px_70px_-38px_rgba(15,118,110,0.55)]'
                      : 'border border-slate-200 bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p
                      className={`text-sm font-semibold ${
                        plan.popular ? 'text-[#0F766E]' : 'text-[#0F172A]'
                      }`}
                    >
                      {t(plan.name)}
                    </p>
                    <span className="rounded-full bg-[#0F766E]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#0F766E]">
                      {t('30-Day Free Trial')}
                    </span>
                  </div>
                  {plan.popular && (
                    <span className="mt-3 inline-flex w-fit rounded-full bg-[#0F766E] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
                      {t('Most Popular')}
                    </span>
                  )}
                  <div
                    className="mt-5 grid gap-2.5"
                    role="radiogroup"
                    aria-label={t('Billing cycle')}
                  >
                    {BILLING_CYCLES.map((option) => {
                      const selected = selectedCycles[plan.tier] === option.cycle
                      return (
                        <button
                          key={option.cycle}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => selectPlanCycle(plan.tier, option.cycle)}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                            selected
                              ? 'border-teal-600 bg-teal-50/60 shadow-sm'
                              : 'border-slate-200 bg-white hover:border-teal-600/50'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                selected
                                  ? 'border-teal-600 bg-teal-600'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {selected && (
                                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                              )}
                            </span>
                            <span
                              className={`text-xs font-bold uppercase tracking-[0.08em] ${
                                selected ? 'text-teal-700' : 'text-slate-500'
                              }`}
                            >
                              {t(option.label)}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            {selected && (
                              <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-white">
                                {t('Selected')}
                              </span>
                            )}
                            <span className="whitespace-nowrap text-xl font-semibold tracking-[-0.04em] text-[#0F172A] sm:text-2xl">
                              ₹{plan.prices[option.cycle]}
                              {t(option.suffix)}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <p className="mt-4 text-sm leading-6 text-slate-600">
                    {t(plan.description)}
                  </p>
                  <ul className="mt-6 flex-1 space-y-3">
                    {plan.features.map((feature) => (
                      <CheckLine key={feature} label={feature} />
                    ))}
                  </ul>
                  <div className="mt-8 space-y-2.5">
                    <Link
                      to={`/doctor?plan=${plan.tier}&cycle=${selectedCycle}`}
                      onClick={() => rememberPlanCheckout(plan.tier, selectedCycle)}
                      className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition-colors ${
                        plan.popular
                          ? 'bg-[#0F766E] text-white shadow-sm shadow-[#0F766E]/20 hover:bg-[#115E59]'
                          : 'border border-[#0F172A] bg-white text-[#0F172A] hover:bg-[#0F172A] hover:text-white'
                      }`}
                    >
                      {t('Subscribe — ₹{price}{suffix}', {
                        price: plan.prices[selectedCycle],
                        suffix: t(selectedOption?.suffix ?? '/mo'),
                      })}
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to={`/doctor-signup?trial=1&plan=${plan.tier}`}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#0F172A] hover:bg-slate-50"
                    >
                      {t('Start 30-Day Free Trial')}
                    </Link>
                  </div>
                </article>
                )
              })}
            </div>

            <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-5 text-slate-500">
              {t('No hidden fees. Cancel anytime.')}
            </p>
          </div>
        </section>
      </main>

      <footer className="bg-[#0F172A] text-slate-300">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid gap-10 lg:grid-cols-[1.4fr_0.8fr_0.8fr]">
            <div className="max-w-md">
              <div className="flex items-center gap-3">
                <BrandMark className="h-10 w-10" />
                <div>
                  <p className="text-base font-extrabold tracking-[-0.02em] text-white">
                    GRAVIX TECH
                  </p>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    {t('HealthTech SaaS Infrastructure')}
                  </p>
                </div>
              </div>
              <p className="mt-5 text-sm leading-6 text-slate-400">
                {t("Trust infrastructure for India's independent doctors.")}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                {t('Product')}
              </p>
              <nav className="mt-4 grid gap-2.5 text-sm">
                {NAV_LINKS.map((link) => (
                  <a
                    key={link.id}
                    href={`#${link.id}`}
                    onClick={scrollToSection(link.id)}
                    className="text-slate-300 transition-colors hover:text-emerald-300"
                  >
                    {t(link.label)}
                  </a>
                ))}
                <Link
                  to="/verify-rx/demo"
                  className="text-slate-300 transition-colors hover:text-emerald-300"
                >
                  {t('Verify Prescription QR')}
                </Link>
                <Link
                  to="/c/patil-orthopedic-clinic"
                  className="text-slate-300 transition-colors hover:text-emerald-300"
                >
                  {t('Sample Clinic Page')}
                </Link>
                <a
                  href="#trust"
                  onClick={scrollToSection('trust')}
                  className="text-slate-300 transition-colors hover:text-emerald-300"
                >
                  {t('DPDP Privacy Pledge')}
                </a>
              </nav>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                {t('Portals')}
              </p>
              <nav className="mt-4 grid gap-2.5 text-sm">
                {PORTALS.map((portal) => (
                  <Link
                    key={portal.id}
                    to={portal.route}
                    className="text-slate-300 transition-colors hover:text-emerald-300"
                  >
                    {t(portal.label)}
                  </Link>
                ))}
              </nav>
            </div>
          </div>

          <div className="mt-12 flex flex-col gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-400">
              {t('Powered by GRAVIX TECH • Privacy-First HealthTech Infrastructure')}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <span>{t('Synthetic demo data only. Not for emergency care.')}</span>
              <button
                type="button"
                onClick={handleResetDemo}
                className="rounded-lg border border-white/10 px-2.5 py-1.5 font-semibold text-slate-300 transition-colors hover:border-white/25 hover:text-white"
              >
                {t('Reset Demo')}
              </button>
            </div>
          </div>
          <p className="mt-4 text-[11px] text-slate-600">
            © {CURRENT_YEAR} GRAVIX TECH
          </p>
        </div>
      </footer>

      {resetNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-[60] max-w-[calc(100vw-2rem)] rounded-xl bg-[#0F172A] px-4 py-3 text-sm font-medium text-white shadow-2xl"
        >
          {t('Demo data reset to clean state')}
        </div>
      )}
    </div>
  )
}

export default LandingPage

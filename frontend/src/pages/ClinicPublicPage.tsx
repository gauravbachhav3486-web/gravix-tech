import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Link, useParams } from 'react-router-dom'
import CouncilVerifiedBadge from '../components/CouncilVerifiedBadge'
import GravixLogo from '../components/GravixLogo'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'
import { ApiError, apiRequest } from '../lib/apiClient'

type ClinicDoctor = {
  id: string
  full_name: string
  medical_system_display: string
  specialty: string
  council_reg_no: string
  consultation_fee: string
  verification_status: string
  verification_status_display: string
}

type LiveQueue = {
  date: string
  waiting_count: number
  in_consult_count: number
  completed_count: number
  next_token: number
  next_token_label: string
  estimated_wait_mins: number
}

type PublicClinic = {
  clinic_name: string
  slug: string
  tagline: string
  address: string
  city: string
  opd_timings: string
  consultation_fee: number
  theme_color: string
  google_maps_url: string
  clinic_upi_id: string
  doctor: ClinicDoctor
  live_queue: LiveQueue
}

type ConsultationMode = 'IN_CLINIC' | 'TELE_CONSULT'

type CreatedSlot = {
  id: string
  token_number: string
  doctor_name: string
  booking_mode: string
  booking_mode_label: string
  consultation_mode: string
  consultation_mode_label: string
  queue_status: string
  queue_status_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  amount_inr: string
  slot_time: string
  clinic_name: string | null
  clinic_upi_id: string
  utr_number: string | null
}

const queueStatusKeys: Record<string, TranslationKey> = {
  WAITING: 'Queue Waiting',
  IN_CONSULT: 'Queue In Consult',
  COMPLETED: 'Queue Completed',
  NO_SHOW: 'Queue No Show',
}

const paymentStatusKeys: Record<string, TranslationKey> = {
  PENDING: 'Payment Pending',
  UPI_VERIFICATION_PENDING: 'UPI Verification Pending',
  PAID: 'Payment Paid',
  CREATED: 'Created',
  SIMULATED_PAID: 'Simulated Paid',
  CONSULT_COMPLETED: 'Consult Completed',
  SETTLED: 'Payment Settled',
  REFUNDED: 'Payment Refunded',
}

const ClinicPublicPage = () => {
  const { slug } = useParams<{ slug: string }>()
  const { lang, t } = useLanguage()
  const [clinic, setClinic] = useState<PublicClinic | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'missing' | 'not-found' | 'load' | ''>('')
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'CASH'>('UPI')
  const [consultationMode, setConsultationMode] = useState<ConsultationMode>('IN_CLINIC')
  const [booking, setBooking] = useState(false)
  const [bookedSlot, setBookedSlot] = useState<CreatedSlot | null>(null)
  const [bookingError, setBookingError] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [utr, setUtr] = useState('')
  const [submittingUtr, setSubmittingUtr] = useState(false)
  const [utrFeedback, setUtrFeedback] = useState<{
    error: boolean
    message: string
  } | null>(null)

  useEffect(() => {
    if (!slug) {
      setError('missing')
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError('')
    setBookedSlot(null)
    setBookingError('')
    setNeedsSignIn(false)
    setUtr('')
    setUtrFeedback(null)
    setPaymentMode('UPI')
    setConsultationMode('IN_CLINIC')
    apiRequest<PublicClinic>(`/doctors/clinic/${encodeURIComponent(slug)}/`, {
      role: 'PATIENT',
    })
      .then((payload) => {
        if (!active) return
        setClinic(payload)
        setPaymentMode(payload.clinic_upi_id ? 'UPI' : 'CASH')
      })
      .catch((err: unknown) => {
        if (!active) return
        if (err instanceof ApiError && err.status === 404) {
          setError('not-found')
        } else {
          setError('load')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug])

  const refreshClinic = async () => {
    if (!slug) return
    try {
      const payload = await apiRequest<PublicClinic>(
        `/doctors/clinic/${encodeURIComponent(slug)}/`,
        { role: 'PATIENT' }
      )
      setClinic(payload)
    } catch {
      // The live queue refreshes on the next visit; booking feedback stays visible.
    }
  }

  const bookWalkIn = async () => {
    if (!clinic || booking) return
    setBooking(true)
    setBookingError('')
    setNeedsSignIn(false)
    setUtrFeedback(null)
    try {
      const slot = await apiRequest<CreatedSlot>('/consultations/book/', {
        method: 'POST',
        role: 'PATIENT',
        body: {
          doctor_id: clinic.doctor.id,
          booking_mode: 'CLINIC_QR_WALKIN',
          consultation_mode: consultationMode,
          duration_mins: 15,
          payment_mode: paymentMode,
          amount_inr: clinic.consultation_fee,
        },
      })
      setBookedSlot(slot)
      setUtr('')
      void refreshClinic()
    } catch (err: unknown) {
      const signIn =
        err instanceof ApiError && (err.status === 401 || err.status === 403)
      setNeedsSignIn(signIn)
      setBookingError(
        signIn
          ? t('Patient sign-in is required to book. Open Patient Portal.')
          : t('Could not book this appointment. Please try again.')
      )
    } finally {
      setBooking(false)
    }
  }

  const submitUtr = async () => {
    if (!bookedSlot || submittingUtr) return
    const cleanUtr = utr.replace(/\s+/g, '')
    if (!/^\d{12}$/.test(cleanUtr)) {
      setUtrFeedback({
        error: true,
        message: t('Enter the 12-digit UTR from your UPI app.'),
      })
      return
    }
    setSubmittingUtr(true)
    setUtrFeedback(null)
    try {
      const updated = await apiRequest<CreatedSlot>(
        `/consultations/${bookedSlot.id}/submit-upi/`,
        {
          method: 'POST',
          role: 'PATIENT',
          body: { utr_number: cleanUtr },
        }
      )
      setBookedSlot(updated)
      setUtr('')
      setUtrFeedback({
        error: false,
        message: t('UPI payment submitted. Clinic verification is pending.'),
      })
      void refreshClinic()
    } catch (err: unknown) {
      const signIn =
        err instanceof ApiError && (err.status === 401 || err.status === 403)
      setUtrFeedback({
        error: true,
        message: signIn
          ? t('Patient sign-in is required to book. Open Patient Portal.')
          : err instanceof ApiError
            ? err.message
            : t('Could not submit UTR.'),
      })
    } finally {
      setSubmittingUtr(false)
    }
  }

  const accent = clinic?.theme_color || '#0F766E'
  const consultationModeLabel = (mode?: string) =>
    mode === 'TELE_CONSULT' ? t('Tele-Consult') : t('In-Clinic Visit')
  const upiPaymentUri = clinic?.clinic_upi_id
    ? `upi://pay?pa=${encodeURIComponent(clinic.clinic_upi_id)}&pn=${encodeURIComponent(clinic.clinic_name)}&am=${clinic.consultation_fee}&cu=INR`
    : ''
  const bookingUpiUri =
    clinic && bookedSlot?.clinic_upi_id
      ? `upi://pay?pa=${encodeURIComponent(bookedSlot.clinic_upi_id)}&pn=${encodeURIComponent(clinic.clinic_name)}&am=${bookedSlot.fee_amount}&cu=INR`
      : ''
  const errorMessage =
    error === 'missing' || error === 'not-found'
      ? t('This clinic page was not found.')
      : error === 'load'
        ? t('Could not load this clinic.')
        : ''

  return (
    <div lang={lang} className="flex min-h-screen flex-col bg-[#F3F6FA]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <GravixLogo variant="light" size="md" width={34} height={34} />
            <div>
              <p className="text-base font-bold leading-tight text-[#142D4E]">
                {t('GRAVIX HEALTH')}
              </p>
              <p className="text-[11px] text-slate-500">
                {t('Privacy-First Connected Care')}
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <a
              href="#book-appointment"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-[#16A6A1] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
            >
              {t('Book an appointment')}
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-medium text-slate-500">
            {t('Loading clinic profile...')}
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm font-semibold text-red-700"
          >
            {errorMessage}
          </div>
        )}

        {!loading && clinic && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#16A6A1]">
                    {t('Live OPD')}
                  </p>
                  <p className="mt-1 text-sm font-bold text-[#142D4E]">
                    {clinic.clinic_name} |{' '}
                    {clinic.doctor.specialty || t('Specialty')}
                  </p>
                </div>
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#0F766E]">
                  {clinic.doctor.medical_system_display}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-center">
                  <p className="text-2xl font-extrabold text-[#142D4E]">
                    {clinic.live_queue.waiting_count}
                  </p>
                  <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t('Waiting')}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-center">
                  <p className="text-2xl font-extrabold text-[#142D4E]">
                    {clinic.live_queue.in_consult_count}
                  </p>
                  <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t('In Consult')}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-center">
                  <p className="text-2xl font-extrabold text-[#142D4E]">
                    {clinic.live_queue.completed_count}
                  </p>
                  <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t('Completed')}
                  </p>
                </div>
                <div className="rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/5 p-3 text-center">
                  <p className="font-mono text-2xl font-extrabold text-[#0F766E]">
                    {clinic.live_queue.next_token_label}
                  </p>
                  <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t('Next token')}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-center">
                  <p className="text-2xl font-extrabold text-[#142D4E]">
                    {clinic.live_queue.estimated_wait_mins}{' '}
                    <span className="text-sm">{t('min')}</span>
                  </p>
                  <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t('Approx. wait')}
                  </p>
                </div>
              </div>
            </section>

            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_10px_30px_rgba(20,45,78,0.06)]">
              <div className="h-2 w-full" style={{ backgroundColor: accent }} />
              <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.4fr_0.8fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-full px-3 py-1 text-xs font-bold text-white"
                      style={{ backgroundColor: accent }}
                    >
                      {clinic.doctor.specialty || t('Specialty')}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-slate-600">
                      {clinic.doctor.medical_system_display}
                    </span>
                  </div>
                  <p className="mt-4 text-xs font-bold uppercase tracking-[0.22em] text-[#16A6A1]">
                    {t('Verified clinic on GRAVIX TECH')}
                  </p>
                  <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#142D4E] sm:text-4xl">
                    {clinic.clinic_name}
                  </h1>
                  {clinic.tagline && (
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                      {clinic.tagline}
                    </p>
                  )}

                  <div className="mt-6 rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-bold text-[#142D4E]">
                        {clinic.doctor.full_name}
                      </p>
                      <CouncilVerifiedBadge
                        verificationStatus={clinic.doctor.verification_status}
                        councilRegNo={clinic.doctor.council_reg_no}
                      />
                    </div>
                    <p className="mt-1 text-sm text-slate-500">
                      {clinic.doctor.specialty} |{' '}
                      {clinic.doctor.medical_system_display}
                    </p>
                    <p className="mt-2 text-xs font-medium text-slate-500">
                      {clinic.doctor.verification_status_display} |{' '}
                      {t('Council Reg No')}:{' '}
                      <span className="font-mono text-[#142D4E]">
                        {clinic.doctor.council_reg_no}
                      </span>
                    </p>
                  </div>

                  <div className="mt-6 flex flex-wrap gap-3">
                    <a
                      href="#book-appointment"
                      className="inline-flex min-h-[44px] items-center rounded-xl px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                      style={{ backgroundColor: accent }}
                    >
                      {t('Book an appointment')}
                    </a>
                    {clinic.google_maps_url && (
                      <a
                        href={clinic.google_maps_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 px-5 text-sm font-semibold text-[#142D4E] transition-colors hover:border-[#16A6A1]"
                      >
                        {t('Open directions')}
                      </a>
                    )}
                    <Link
                      to="/patient"
                      className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 px-5 text-sm font-semibold text-slate-600 transition-colors hover:border-[#16A6A1]"
                    >
                      {t('Patient Portal')}
                    </Link>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {t('Clinic address')}
                    </p>
                    <p className="mt-1 text-sm font-medium leading-relaxed text-[#142D4E]">
                      {clinic.address || t('Address available on request.')}
                      {clinic.city ? `, ${clinic.city}` : ''}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {t('OPD timings')}
                    </p>
                    <p className="mt-1 text-sm font-medium leading-relaxed text-[#142D4E]">
                      {clinic.opd_timings || t('Contact the clinic for timings.')}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {t('Consultation Fee')}
                    </p>
                    <p className="mt-1 text-2xl font-bold text-[#142D4E]">
                      ₹{clinic.consultation_fee}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {t('Synthetic demo fee. Confirm at the front desk.')}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#16A6A1]/40 bg-[#16A6A1]/5 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {t('Direct Clinic UPI')}
                    </p>
                    {upiPaymentUri ? (
                      <div className="mt-3 flex items-center gap-4">
                        <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200">
                          <QRCodeSVG value={upiPaymentUri} size={104} level="M" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#142D4E]">
                            ₹{clinic.consultation_fee}
                          </p>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                            {t('Scan this QR in any UPI app')}
                          </p>
                          <p className="mt-1 break-all font-mono text-[11px] font-semibold text-[#142D4E]">
                            {clinic.clinic_upi_id}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs font-medium text-slate-500">
                        {t('Clinic UPI QR is not configured yet.')}
                      </p>
                    )}
                    <p className="mt-3 text-[11px] font-semibold text-[#16A6A1]">
                      {t('0% commission • Paid directly to the clinic')}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section
              id="book-appointment"
              className="scroll-mt-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_10px_30px_rgba(20,45,78,0.06)] sm:p-8"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#16A6A1]">
                    {t('Walk-in token')}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-[#142D4E]">
                    {t('Book Walk-in Token')}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {t('Book a walk-in token now. Pay by UPI or cash at the clinic.')}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-right">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {t('Consultation Fee')}
                  </p>
                  <p className="text-2xl font-extrabold text-[#142D4E]">
                    ₹{clinic.consultation_fee}
                  </p>
                </div>
              </div>

              <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t('Choose consultation mode')}
                  </p>
                  <div
                    className="mt-3 grid gap-3 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label={t('Consultation mode')}
                  >
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                        consultationMode === 'IN_CLINIC'
                          ? 'border-[#16A6A1] bg-[#16A6A1]/5'
                          : 'border-slate-200 bg-white'
                      } ${
                        booking || Boolean(bookedSlot)
                          ? 'cursor-not-allowed opacity-60'
                          : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="consultation-mode"
                        value="IN_CLINIC"
                        checked={consultationMode === 'IN_CLINIC'}
                        disabled={booking || Boolean(bookedSlot)}
                        onChange={() => setConsultationMode('IN_CLINIC')}
                        className="mt-1 h-4 w-4 accent-[#16A6A1]"
                      />
                      <span>
                        <span className="block text-sm font-bold text-[#142D4E]">
                          {t('In-Clinic Visit')}
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                          {t('Visit the clinic in person')}
                        </span>
                      </span>
                    </label>
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                        consultationMode === 'TELE_CONSULT'
                          ? 'border-[#16A6A1] bg-[#16A6A1]/5'
                          : 'border-slate-200 bg-white'
                      } ${
                        booking || Boolean(bookedSlot)
                          ? 'cursor-not-allowed opacity-60'
                          : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="consultation-mode"
                        value="TELE_CONSULT"
                        checked={consultationMode === 'TELE_CONSULT'}
                        disabled={booking || Boolean(bookedSlot)}
                        onChange={() => setConsultationMode('TELE_CONSULT')}
                        className="mt-1 h-4 w-4 accent-[#16A6A1]"
                      />
                      <span>
                        <span className="block text-sm font-bold text-[#142D4E]">
                          {t('Online Tele-Consult (Ghar Baithe)')}
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                          {t('Consult from home')}
                        </span>
                      </span>
                    </label>
                  </div>

                  <p className="mt-5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t('Payment mode')}
                  </p>
                  <div
                    className="mt-3 grid gap-3 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label={t('Payment mode')}
                  >
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                        paymentMode === 'UPI'
                          ? 'border-[#16A6A1] bg-[#16A6A1]/5'
                          : 'border-slate-200 bg-white'
                      } ${
                        !clinic.clinic_upi_id || booking || Boolean(bookedSlot)
                          ? 'cursor-not-allowed opacity-60'
                          : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment-mode"
                        value="UPI"
                        checked={paymentMode === 'UPI'}
                        disabled={
                          !clinic.clinic_upi_id || booking || Boolean(bookedSlot)
                        }
                        onChange={() => setPaymentMode('UPI')}
                        className="mt-1 h-4 w-4 accent-[#16A6A1]"
                      />
                      <span>
                        <span className="block text-sm font-bold text-[#142D4E]">
                          {t('Pay via UPI')}
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                          {t('Direct Clinic UPI')}
                        </span>
                      </span>
                    </label>
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                        paymentMode === 'CASH'
                          ? 'border-[#16A6A1] bg-[#16A6A1]/5'
                          : 'border-slate-200 bg-white'
                      } ${
                        booking || Boolean(bookedSlot)
                          ? 'cursor-not-allowed opacity-60'
                          : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment-mode"
                        value="CASH"
                        checked={paymentMode === 'CASH'}
                        disabled={booking || Boolean(bookedSlot)}
                        onChange={() => setPaymentMode('CASH')}
                        className="mt-1 h-4 w-4 accent-[#16A6A1]"
                      />
                      <span>
                        <span className="block text-sm font-bold text-[#142D4E]">
                          {t('Pay at the front desk')}
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                          {t('Cash')}
                        </span>
                      </span>
                    </label>
                  </div>

                  {!clinic.clinic_upi_id && (
                    <p className="mt-3 text-xs font-medium text-amber-700">
                      {t('Clinic UPI QR is not configured yet.')}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => void bookWalkIn()}
                    disabled={booking || Boolean(bookedSlot)}
                    className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl px-5 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                    style={{ backgroundColor: accent }}
                  >
                    {booking
                      ? t('Booking...')
                      : bookedSlot
                        ? t('Walk-in token booked')
                        : t('Book Walk-in Token')}
                  </button>

                  {bookingError && (
                    <div
                      role="alert"
                      className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
                    >
                      <p>{bookingError}</p>
                      {needsSignIn && (
                        <Link
                          to="/patient"
                          className="mt-2 inline-flex font-bold text-red-800 underline"
                        >
                          {t('Open Patient Portal')}
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4">
                  {!bookedSlot ? (
                    <div className="flex h-full flex-col justify-center">
                      <p className="text-sm font-bold text-[#142D4E]">
                        {t('Your token joins the live OPD queue instantly.')}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-slate-500">
                        {t('Choose UPI or cash, then book your walk-in token. No app or laptop is needed at the clinic.')}
                      </p>
                      <p className="mt-4 text-xs font-semibold text-[#0F766E]">
                        {t('0% commission • Paid directly to the clinic')}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-extrabold text-[#142D4E]">
                          {t('Walk-in token created')}
                        </p>
                        <span className="rounded-full bg-white px-3 py-1 font-mono text-xs font-bold text-[#142D4E] ring-1 ring-slate-200">
                          {bookedSlot.token_number}
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-medium text-slate-600">
                        {t('Queue status')}:{' '}
                        {t(
                          queueStatusKeys[bookedSlot.queue_status] ??
                            'Queue Waiting'
                        )}{' '}
                        | {t('Payment status')}:{' '}
                        {t(
                          paymentStatusKeys[bookedSlot.payment_status] ??
                            'Payment Pending'
                        )}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t('Doctor')}: {bookedSlot.doctor_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t('Consultation mode')}:{' '}
                        <span
                          className={
                            bookedSlot.consultation_mode === 'TELE_CONSULT'
                              ? 'font-semibold text-indigo-700'
                              : 'font-semibold text-emerald-700'
                          }
                        >
                          {consultationModeLabel(bookedSlot.consultation_mode)}
                        </span>
                      </p>

                      {bookedSlot.payment_mode === 'CASH' && (
                        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-800">
                          {t('Token booked. Pay at the clinic front desk.')}
                        </div>
                      )}

                      {bookedSlot.payment_mode === 'UPI' &&
                        bookedSlot.payment_status === 'PENDING' && (
                          <div className="mt-4 rounded-xl border border-[#16A6A1]/40 bg-white p-3">
                            <p className="text-sm font-bold text-[#142D4E]">
                              {t('Pay now via UPI')}
                            </p>
                            {bookingUpiUri ? (
                              <div className="mt-3 flex flex-wrap items-center gap-3">
                                <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200">
                                  <QRCodeSVG
                                    value={bookingUpiUri}
                                    size={108}
                                    level="M"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-[#142D4E]">
                                    ₹{bookedSlot.fee_amount}
                                  </p>
                                  <p className="mt-1 text-[11px] text-slate-500">
                                    {t('Scan this QR in any UPI app')}
                                  </p>
                                  <p className="mt-1 break-all font-mono text-[11px] font-semibold text-[#142D4E]">
                                    {bookedSlot.clinic_upi_id}
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <p className="mt-2 text-xs font-medium text-amber-700">
                                {t('UPI QR is not configured for this clinic. Please pay at the clinic.')}
                              </p>
                            )}

                            <label className="mt-4 block text-xs font-semibold text-slate-600">
                              {t('Enter the 12-digit UTR from your UPI app.')}
                              <input
                                value={utr}
                                onChange={(event) =>
                                  setUtr(
                                    event.target.value.replace(/\s+/g, '').slice(0, 12)
                                  )
                                }
                                inputMode="numeric"
                                placeholder={t('Enter 12-digit UTR')}
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-[#142D4E] outline-none focus:border-[#16A6A1]"
                              />
                            </label>
                            <p
                              aria-live="polite"
                              className={`mt-1 text-right text-[11px] font-medium ${
                                /^\d{12}$/.test(utr) ? 'text-emerald-600' : 'text-slate-500'
                              }`}
                            >
                              {utr.length}/12 digits
                            </p>
                            <button
                              type="button"
                              onClick={() => void submitUtr()}
                              disabled={submittingUtr}
                              className="mt-3 inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-[#142D4E] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0F243B] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {submittingUtr
                                ? t('Submitting...')
                                : t('Submit UTR')}
                            </button>
                            {utrFeedback && (
                              <p
                                role={utrFeedback.error ? 'alert' : 'status'}
                                className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${
                                  utrFeedback.error
                                    ? 'bg-red-50 text-red-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {utrFeedback.message}
                              </p>
                            )}
                          </div>
                        )}

                      {bookedSlot.payment_mode === 'UPI' &&
                        bookedSlot.payment_status !== 'PENDING' && (
                          <div
                            role="status"
                            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800"
                          >
                            <p className="font-bold">
                              {utrFeedback?.message ||
                                t('UPI payment submitted. Clinic verification is pending.')}
                            </p>
                            <p className="mt-1">
                              {t('UPI payment pending. Show your UTR at the clinic front desk.')}
                            </p>
                            {bookedSlot.utr_number && (
                              <p className="mt-1 font-mono font-semibold">
                                UTR: ••••{bookedSlot.utr_number.slice(-4)}
                              </p>
                            )}
                          </div>
                        )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="grid gap-4 md:grid-cols-3">
              {[
                {
                  title: t('Consent-first records'),
                  text: t(
                    'Your health records stay private until you explicitly grant doctor access.'
                  ),
                },
                {
                  title: t('Digital prescriptions'),
                  text: t(
                    'Signed and QR-verifiable prescriptions after an eligible consultation.'
                  ),
                },
                {
                  title: t('DPDP-aligned controls'),
                  text: t(
                    'Audit trails, consent revocation, and privacy-safe access logs.'
                  ),
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <p className="text-sm font-bold text-[#142D4E]">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {item.text}
                  </p>
                </div>
              ))}
            </section>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-[11px] font-medium text-slate-500">
        {t('Powered by GRAVIX TECH • DPDP Act 2023 Compliant')}
      </footer>
    </div>
  )
}

export default ClinicPublicPage

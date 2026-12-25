import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CouncilVerifiedBadge from '../components/CouncilVerifiedBadge'
import GravixLogo from '../components/GravixLogo'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'
import { ApiError, apiRequest } from '../lib/apiClient'

type LiveQueue = {
  date: string
  waiting_count: number
  in_consult_count: number
  completed_count: number
  next_token: number
  estimated_wait_mins: number
}

type HospitalPublicDoctor = {
  id: string
  doctor_id: string
  doctor_name: string
  doctor_specialty: string
  medical_system: string
  medical_system_display: string
  council_reg_no: string
  consultation_fee: string
  verification_status: string
  verification_status_display: string
  department: string
  status: string
  status_label: string
  clinic_slug: string
  live_queue: LiveQueue
}

type PublicHospital = {
  id: string
  name: string
  slug: string
  city: string
  address: string
  hospital_upi_id: string
  md_doctor: {
    id: string
    full_name: string
    specialty: string
    medical_system_display: string
    council_reg_no: string
    consultation_fee: string
    verification_status: string
    verification_status_display: string
  }
  specialties: string[]
  associates: HospitalPublicDoctor[]
  live_queue: LiveQueue
}

type CreatedSlot = {
  id: string
  doctor_name: string
  booking_mode_label: string
  queue_status: string
  queue_status_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: string
  payment_mode_label: string
  fee_amount: number
  clinic_upi_id: string
}

type BookingFeedback = {
  doctorId: string
  doctorName: string
  error: boolean
  needsSignIn: boolean
  message: string
  slot: CreatedSlot | null
}

const queueStatusKeys: Record<string, TranslationKey> = {
  WAITING: 'Queue Waiting',
  IN_CONSULT: 'Queue In Consult',
  COMPLETED: 'Queue Completed',
  NO_SHOW: 'Queue No Show',
}

const HospitalPublicPage = () => {
  const { slug } = useParams<{ slug: string }>()
  const { lang, t } = useLanguage()
  const [hospital, setHospital] = useState<PublicHospital | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'missing' | 'not-found' | 'load' | ''>('')
  const [bookingDoctorId, setBookingDoctorId] = useState('')
  const [bookingFeedback, setBookingFeedback] = useState<BookingFeedback | null>(null)

  useEffect(() => {
    if (!slug) {
      setError('missing')
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError('')
    setBookingFeedback(null)
    apiRequest<PublicHospital>(
      `/doctors/hospitals/public/${encodeURIComponent(slug)}/`,
      { role: 'PATIENT' }
    )
      .then((payload) => {
        if (active) setHospital(payload)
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

  const refreshHospital = async () => {
    if (!slug) return
    try {
      const payload = await apiRequest<PublicHospital>(
        `/doctors/hospitals/public/${encodeURIComponent(slug)}/`,
        { role: 'PATIENT' }
      )
      setHospital(payload)
    } catch {
      // The live queue refreshes on the next visit; booking feedback stays visible.
    }
  }

  const bookAppointment = async (doctor: HospitalPublicDoctor) => {
    if (bookingDoctorId) return
    setBookingDoctorId(doctor.doctor_id)
    setBookingFeedback(null)
    try {
      const slot = await apiRequest<CreatedSlot>('/consultations/book/', {
        method: 'POST',
        role: 'PATIENT',
        body: {
          doctor_id: doctor.doctor_id,
          booking_mode: 'CLINIC_QR_WALKIN',
          duration_mins: 15,
          payment_mode: 'CASH',
          amount_inr: Number(doctor.consultation_fee) || 300,
        },
      })
      setBookingFeedback({
        doctorId: doctor.doctor_id,
        doctorName: doctor.doctor_name,
        error: false,
        needsSignIn: false,
        message: t('Walk-in token created. Pay at the hospital front desk.'),
        slot,
      })
      void refreshHospital()
    } catch (err: unknown) {
      const needsSignIn =
        err instanceof ApiError && (err.status === 401 || err.status === 403)
      setBookingFeedback({
        doctorId: doctor.doctor_id,
        doctorName: doctor.doctor_name,
        error: true,
        needsSignIn,
        message: needsSignIn
          ? t('Patient sign-in is required to book. Open Patient Portal.')
          : t('Could not book this appointment. Please try again.'),
        slot: null,
      })
    } finally {
      setBookingDoctorId('')
    }
  }

  const errorMessage =
    error === 'missing' || error === 'not-found'
      ? t('This hospital page was not found.')
      : error === 'load'
        ? t('Could not load this hospital.')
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
            <Link
              to="/patient"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-[#16A6A1] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
            >
              {t('Patient Portal')}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-medium text-slate-500">
            {t('Loading hospital directory...')}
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

        {!loading && hospital && (
          <div className="space-y-6">
            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_10px_30px_rgba(20,45,78,0.06)]">
              <div className="h-2 w-full bg-[#142D4E]" />
              <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.35fr_0.85fr]">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#16A6A1]">
                    {t('Verified multi-doctor hospital')}
                  </p>
                  <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#142D4E] sm:text-4xl">
                    {hospital.name}
                  </h1>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
                    {hospital.address || t('Hospital address')}
                    {hospital.city ? `, ${hospital.city}` : ''}
                  </p>

                  {hospital.specialties.length > 0 && (
                    <div className="mt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        {t('Specialties')}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {hospital.specialties.map((specialty) => (
                          <span
                            key={specialty}
                            className="rounded-full border border-[#16A6A1]/30 bg-[#16A6A1]/10 px-3 py-1 text-xs font-bold text-[#0F766E]"
                          >
                            {specialty}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-6 rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {t('Live OPD')}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-[#142D4E]">
                      <span>
                        {hospital.live_queue.waiting_count} {t('Waiting')}
                      </span>
                      <span>
                        {hospital.live_queue.in_consult_count} {t('In Consult')}
                      </span>
                      <span>
                        {t('Next token')} #{hospital.live_queue.next_token}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {hospital.md_doctor && (
                    <div className="rounded-2xl border border-slate-200 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        {t('Hospital MD')}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <p className="text-base font-bold text-[#142D4E]">
                          {hospital.md_doctor.full_name}
                        </p>
                        <CouncilVerifiedBadge
                          verificationStatus={hospital.md_doctor.verification_status}
                          councilRegNo={hospital.md_doctor.council_reg_no}
                        />
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        {hospital.md_doctor.specialty} | {hospital.md_doctor.medical_system_display}
                      </p>
                      <p className="mt-2 text-xs font-medium text-slate-500">
                        {hospital.md_doctor.verification_status_display} | {t('Council Reg No')}:{' '}
                        <span className="font-mono text-[#142D4E]">
                          {hospital.md_doctor.council_reg_no}
                        </span>
                      </p>
                    </div>
                  )}
                  {hospital.hospital_upi_id && (
                    <div className="rounded-2xl border border-[#16A6A1]/40 bg-[#16A6A1]/5 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        {t('Hospital UPI ID')}
                      </p>
                      <p className="mt-1 break-all font-mono text-sm font-semibold text-[#142D4E]">
                        {hospital.hospital_upi_id}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-[#16A6A1]">
                        {t('Pay at the hospital front desk after booking.')}
                      </p>
                    </div>
                  )}
                  {!hospital.hospital_upi_id && (
                    <div className="rounded-2xl border border-slate-200 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        {t('Hospital Reception')}
                      </p>
                      <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
                        {t('Pay at the hospital front desk after booking.')}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-2xl font-bold text-[#142D4E]">
                    {t('Active Associate Doctors')}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {t('Book a walk-in token in one tap with any active associate doctor.')}
                  </p>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#142D4E] ring-1 ring-slate-200">
                  {hospital.associates.length} {t('Doctors')}
                </span>
              </div>

              {hospital.associates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm font-medium text-slate-500">
                  {t('No active associate doctors listed yet.')}
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {hospital.associates.map((doctor) => {
                    const isBooking = bookingDoctorId === doctor.doctor_id
                    const feedback =
                      bookingFeedback?.doctorId === doctor.doctor_id
                        ? bookingFeedback
                        : null
                    return (
                      <article
                        key={doctor.id}
                        className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#142D4E] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                            {doctor.department || t('Specialty')}
                          </span>
                          <span className="text-xs font-medium text-slate-500">
                            {doctor.doctor_specialty} | {doctor.medical_system_display}
                          </span>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-bold text-[#142D4E]">
                            {doctor.doctor_name}
                          </h3>
                          <CouncilVerifiedBadge
                            verificationStatus={doctor.verification_status}
                            councilRegNo={doctor.council_reg_no}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {t('Council Reg No')}:{' '}
                          <span className="font-mono text-[#142D4E]">
                            {doctor.council_reg_no}
                          </span>
                        </p>

                        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-center sm:grid-cols-4">
                          <div>
                            <p className="text-lg font-bold text-[#142D4E]">
                              {doctor.live_queue.waiting_count}
                            </p>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {t('Waiting')}
                            </p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-[#142D4E]">
                              {doctor.live_queue.in_consult_count}
                            </p>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {t('In Consult')}
                            </p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-[#142D4E]">
                              #{doctor.live_queue.next_token}
                            </p>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {t('Next token')}
                            </p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-[#142D4E]">
                              {doctor.live_queue.estimated_wait_mins} {t('min')}
                            </p>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              {t('Approx. wait')}
                            </p>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-sm font-bold text-[#142D4E]">
                            {t('Consultation Fee')}:{' '}
                            <span className="text-[#16A6A1]">
                              {'\u20B9'}
                              {doctor.consultation_fee}
                            </span>
                          </p>
                          <button
                            type="button"
                            disabled={Boolean(bookingDoctorId)}
                            onClick={() => void bookAppointment(doctor)}
                            className="min-h-[44px] rounded-xl bg-[#16A6A1] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {isBooking ? t('Booking...') : t('Book Appointment')}
                          </button>
                        </div>

                        {feedback && (
                          <div
                            role={feedback.error ? 'alert' : 'status'}
                            aria-live="polite"
                            className={`mt-3 rounded-xl border px-3 py-2 text-xs font-medium ${
                              feedback.error
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            <p>{feedback.message}</p>
                            {!feedback.error && feedback.slot && (
                              <p className="mt-1 font-semibold text-emerald-800">
                                {feedback.doctorName} | {t('Consultation Fee')} {'\u20B9'}
                                {feedback.slot.fee_amount} |{' '}
                                {t(
                                  queueStatusKeys[feedback.slot.queue_status] ??
                                    'Queue Waiting'
                                )}
                              </p>
                            )}
                            {feedback.needsSignIn && (
                              <Link
                                to="/patient"
                                className="mt-2 inline-flex font-bold text-red-800 underline"
                              >
                                {t('Open Patient Portal')}
                              </Link>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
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

export default HospitalPublicPage

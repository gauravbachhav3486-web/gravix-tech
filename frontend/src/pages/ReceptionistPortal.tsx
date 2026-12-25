import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import CouncilVerifiedBadge from '../components/CouncilVerifiedBadge'
import PortalLayout from '../components/PortalLayout'
import type { PortalTab } from '../components/PortalLayout'
import { useLanguage } from '../i18n/LanguageContext'
import { ApiError, apiRequest } from '../lib/apiClient'

type ClinicStaff = {
  id: string
  staff_name: string
  email: string
  is_active: boolean
}

type ClinicDoctor = {
  id: string
  full_name: string
  medical_system_display: string
  specialty: string
  council_reg_no: string
  verification_status: string
}

type ReceptionClinic = {
  clinic_name: string
  slug: string
  tagline: string
  address: string
  city: string
  opd_timings: string
  consultation_fee: number
  theme_color: string
  google_maps_url: string
  is_active: boolean
  doctor: ClinicDoctor
  staff: ClinicStaff[]
}

type QueueSlot = {
  id: string
  token_number: string
  patient_name: string
  slot_time: string
  duration_mins: number
  queue_status: string
  queue_status_label: string
  booking_mode_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  utr_number: string | null
  amount_inr: string
  has_uploaded_report: boolean
  refund_status: string
  refund_status_label: string
  refund_reason: string
  patient_refund_upi: string
  refund_utr: string | null
  refund_requested_at: string | null
  refund_elapsed_hours: number | null
}

type DailyLedger = {
  date: string
  total_appointments: number
  cash_collected: number
  upi_collected: number
  refunded_amount: number
  net_collection: number
  pending_amount: number
  upi_pending_count: number
}

const TABS: PortalTab[] = [
  { key: 'queue', label: 'Front Desk Queue' },
  { key: 'clinic', label: 'Clinic Profile' },
]

const formatSlotTime = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const statusStyles: Record<string, string> = {
  WAITING: 'bg-amber-100 text-amber-800',
  IN_CONSULT: 'bg-sky-100 text-sky-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  NO_SHOW: 'bg-slate-200 text-slate-700',
}

const ReceptionistPortal = () => {
  const { t } = useLanguage()
  const [tab, setTab] = useState('queue')
  const [workspace, setWorkspace] = useState<ReceptionClinic | null>(null)
  const [slots, setSlots] = useState<QueueSlot[]>([])
  const [loading, setLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [clinicError, setClinicError] = useState('')
  const [notice, setNotice] = useState('')
  const [updatingId, setUpdatingId] = useState('')
  const [confirmingId, setConfirmingId] = useState('')
  const [ledger, setLedger] = useState<DailyLedger | null>(null)
  const [refunds, setRefunds] = useState<QueueSlot[]>([])
  const [refundUtrDrafts, setRefundUtrDrafts] = useState<Record<string, string>>({})
  const [refundSettlingId, setRefundSettlingId] = useState('')

  const loadReceptionData = async () => {
    setLoading(true)
    const [clinicResult, queueResult, ledgerResult, refundResult] =
      await Promise.allSettled([
        apiRequest<ReceptionClinic>('/doctors/me/workspace/', { role: 'RECEPTIONIST' }),
        apiRequest<unknown>('/consultations/queue/', { role: 'RECEPTIONIST' }),
        apiRequest<DailyLedger>('/consultations/daily-ledger/', { role: 'RECEPTIONIST' }),
        apiRequest<unknown>('/consultations/refunds/', { role: 'RECEPTIONIST' }),
      ])

    if (clinicResult.status === 'fulfilled') {
      setWorkspace(clinicResult.value)
      setClinicError('')
    } else {
      const reason = clinicResult.reason
      setClinicError(
        reason instanceof ApiError ? reason.message : 'Could not load the assigned clinic.'
      )
    }

    if (queueResult.status === 'fulfilled') {
      const payload = queueResult.value
      const rows = Array.isArray(payload)
        ? (payload as QueueSlot[])
        : Array.isArray((payload as { results?: unknown }).results)
          ? ((payload as { results: QueueSlot[] }).results)
          : []
      setSlots(rows)
      setQueueError('')
    } else {
      const reason = queueResult.reason
      setQueueError(
        reason instanceof ApiError
          ? reason.message
          : 'Could not load the clinic queue.'
      )
    }
    if (ledgerResult.status === 'fulfilled') {
      setLedger(ledgerResult.value)
    } else {
      setLedger(null)
    }
    if (refundResult.status === 'fulfilled') {
      const payload = refundResult.value
      const rows = Array.isArray(payload)
        ? (payload as QueueSlot[])
        : Array.isArray((payload as { results?: unknown }).results)
          ? ((payload as { results: QueueSlot[] }).results)
          : []
      setRefunds(rows)
    } else {
      setRefunds([])
    }
    setLoading(false)
  }

  useEffect(() => {
    void loadReceptionData()
  }, [])

  const updateSlotStatus = async (slot: QueueSlot, status: string) => {
    if (updatingId) return
    setUpdatingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(`/consultations/${slot.id}/status/`, {
        method: 'PATCH',
        role: 'RECEPTIONIST',
        body: { status },
      })
      setSlots((current) => current.map((row) => (row.id === updated.id ? updated : row)))
      setNotice(`${updated.patient_name} updated to ${updated.queue_status_label}.`)
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : 'Could not update the consultation status.'
      )
    } finally {
      setUpdatingId('')
    }
  }

  const confirmPayment = async (slot: QueueSlot) => {
    if (confirmingId) return
    setConfirmingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(
        `/consultations/${slot.id}/confirm-payment/`,
        {
          method: 'POST',
          role: 'RECEPTIONIST',
          body: { payment_mode: slot.payment_mode },
        }
      )
      setSlots((current) =>
        current.map((row) => (row.id === updated.id ? updated : row))
      )
      setNotice(
        t('Payment confirmed for {name}.', { name: updated.patient_name })
      )
      await loadReceptionData()
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not confirm the payment.')
      )
    } finally {
      setConfirmingId('')
    }
  }

  const settleRefund = async (slot: QueueSlot) => {
    if (refundSettlingId) return
    const refundUtr = (refundUtrDrafts[slot.id] || '').trim()
    if (!/^\d{12}$/.test(refundUtr)) {
      setNotice(t('Enter the 12-digit refund UTR.'))
      return
    }
    setRefundSettlingId(slot.id)
    setNotice('')
    try {
      const updated = await apiRequest<QueueSlot>(
        `/consultations/${slot.id}/settle-refund/`,
        {
          method: 'POST',
          role: 'RECEPTIONIST',
          body: { refund_utr: refundUtr },
        }
      )
      setRefunds((current) => current.filter((row) => row.id !== updated.id))
      setRefundUtrDrafts((current) => {
        const next = { ...current }
        delete next[slot.id]
        return next
      })
      setNotice(
        t('Refund settled for {name}.', { name: updated.patient_name })
      )
      await loadReceptionData()
    } catch (error) {
      setNotice(
        error instanceof ApiError
          ? error.message
          : t('Could not settle the refund.')
      )
    } finally {
      setRefundSettlingId('')
    }
  }

  const activeQueue = useMemo(
    () =>
      slots.filter(
        (slot) => slot.queue_status !== 'COMPLETED' && slot.queue_status !== 'NO_SHOW'
      ),
    [slots]
  )
  const completedCount = slots.filter((slot) => slot.queue_status === 'COMPLETED').length
  const inConsult = slots.filter((slot) => slot.queue_status === 'IN_CONSULT').length

  return (
    <PortalLayout
      activeTab={tab}
      setActiveTab={setTab}
      tabs={TABS}
      role="Receptionist"
      headerExtra={
        workspace ? (
          <span
            className="hidden rounded-full px-3 py-1 text-xs font-semibold text-white sm:inline-flex"
            style={{ backgroundColor: workspace.theme_color }}
          >
            {workspace.clinic_name}
          </span>
        ) : null
      }
    >
      {notice && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-[#16A6A1]/40 bg-[#16A6A1]/10 px-4 py-3 text-sm text-[#142D4E]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="shrink-0 text-xs font-bold text-[#16A6A1]"
          >
            {t('Dismiss')}
          </button>
        </div>
      )}

      {clinicError && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {clinicError}
        </div>
      )}

      {workspace && (
        <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
          <div className="h-1.5 w-full" style={{ backgroundColor: workspace.theme_color }} />
          <div className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#16A6A1]">
                Front desk workspace
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#142D4E]">{workspace.clinic_name}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <span>{workspace.doctor.full_name}</span>
                <CouncilVerifiedBadge
                  verificationStatus={workspace.doctor.verification_status}
                  councilRegNo={workspace.doctor.council_reg_no}
                />
                <span>• {workspace.doctor.specialty}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                to={`/c/${workspace.slug}`}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#142D4E] transition-colors hover:border-[#16A6A1]"
              >
                View public clinic page
              </Link>
              <button
                type="button"
                onClick={() => void loadReceptionData()}
                disabled={loading}
                className="inline-flex min-h-[40px] items-center rounded-xl bg-[#142D4E] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {loading ? 'Refreshing…' : 'Refresh queue'}
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === 'queue' && (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: 'Active queue', value: activeQueue.length },
              { label: 'In consult', value: inConsult },
              { label: 'Completed today', value: completedCount },
            ].map((card) => (
              <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {card.label}
                </p>
                <p className="mt-1 text-2xl font-bold text-[#142D4E]">{card.value}</p>
              </div>
            ))}
          </div>

          {ledger && (
            <div className="rounded-2xl border border-[#16A6A1]/40 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t("Today's Collections")}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t('Direct clinic UPI and cash payments for today.')}
                  </p>
                </div>
                <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-[11px] font-bold text-[#16A6A1]">
                  0% {t('commission')}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                {[
                  { label: t('Cash collected'), value: `\u20B9${ledger.cash_collected}` },
                  { label: t('UPI collected'), value: `\u20B9${ledger.upi_collected}` },
                  { label: t('Refunded'), value: `\u20B9${ledger.refunded_amount}` },
                  { label: t('Net collection'), value: `\u20B9${ledger.net_collection}` },
                  { label: t('Pending'), value: `\u20B9${ledger.pending_amount}` },
                  { label: t('UPI pending'), value: String(ledger.upi_pending_count) },
                  { label: t('Appointments'), value: String(ledger.total_appointments) },
                ].map((card) => (
                  <div key={card.label} className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {card.label}
                    </p>
                    <p className="mt-1 text-xl font-bold text-[#142D4E]">{card.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {refunds.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#142D4E]">
                    {t('Pending Refunds')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t('Settle within 48 hours or the request is escalated to Super Admin.')}
                  </p>
                </div>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-700">
                  {refunds.length} {t('pending')}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {refunds.map((slot) => (
                  <div key={slot.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {slot.token_number && (
                            <span
                              title={t('Token')}
                              className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]"
                            >
                              {slot.token_number}
                            </span>
                          )}
                          <p className="font-semibold text-[#142D4E]">{slot.patient_name}</p>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {slot.refund_reason || t('No reason provided')}
                        </p>
                        <p className="mt-2 text-xs text-slate-600">
                          <span className="text-slate-400">{t('Original UTR:')}</span>{' '}
                          <span className="font-mono">{slot.utr_number || 'Cash'}</span>
                          {' | '}
                          <span className="text-slate-400">{t('Refund UPI:')}</span>{' '}
                          <span className="font-mono">{slot.patient_refund_upi}</span>
                        </p>
                        <p className="mt-1 text-xs text-amber-700">
                          {t('Requested:')} {t('{hours}h ago', {
                            hours: slot.refund_elapsed_hours ?? 0,
                          })}{' '}
                          | {slot.refund_status_label || slot.refund_status} | {'\u20B9'}
                          {slot.fee_amount}
                        </p>
                      </div>
                      <div className="w-full sm:w-64">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          {t('Refund UTR')}
                          <input
                            value={refundUtrDrafts[slot.id] || ''}
                            onChange={(event) =>
                              setRefundUtrDrafts((current) => ({
                                ...current,
                                [slot.id]: event.target.value
                                  .replace(/\D/g, '')
                                  .slice(0, 12),
                              }))
                            }
                            inputMode="numeric"
                            maxLength={12}
                            placeholder="123456789012"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void settleRefund(slot)}
                          disabled={refundSettlingId === slot.id}
                          className="mt-2 w-full rounded-xl bg-[#16A6A1] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          {refundSettlingId === slot.id
                            ? t('Settling...')
                            : t('Mark Refund Paid')}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#142D4E]">Today&apos;s clinic queue</h2>
                <p className="text-xs text-slate-500">
                  Only appointments assigned to this clinic are shown. Clinical records remain locked.
                </p>
              </div>
              <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800">
                Front desk access: queue status only
              </span>
            </div>

            {queueError && (
              <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                {queueError}
              </p>
            )}

            {!queueError && slots.length === 0 && !loading && (
              <p className="mt-6 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No appointments are booked at this clinic today.
              </p>
            )}

            <div className="mt-4 space-y-3">
              {slots.map((slot) => {
                const isTerminal =
                  slot.queue_status === 'COMPLETED' || slot.queue_status === 'NO_SHOW'
                const paymentFinal = ['PAID', 'SETTLED', 'REFUNDED'].includes(
                  slot.payment_status
                )
                const canConfirm =
                  !paymentFinal &&
                  (slot.payment_mode === 'CASH' || Boolean(slot.utr_number))
                return (
                  <article
                    key={slot.id}
                    className="rounded-2xl border border-slate-200 p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {slot.token_number && (
                            <span
                              title={t('Token')}
                              className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E]"
                            >
                              {slot.token_number}
                            </span>
                          )}
                          <p className="text-base font-bold text-[#142D4E]">{slot.patient_name}</p>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              statusStyles[slot.queue_status] ?? 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {slot.queue_status_label}
                          </span>
                          {slot.has_uploaded_report && (
                            <span className="rounded-full bg-[#16A6A1]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#16A6A1]">
                              Report uploaded
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatSlotTime(slot.slot_time)} • {slot.duration_mins} min •{' '}
                          {slot.booking_mode_label}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {slot.payment_mode_label || slot.payment_mode} •{' '}
                          {slot.payment_status_label || slot.payment_status} • ₹
                          {slot.fee_amount ?? slot.amount_inr}
                          {slot.utr_number ? ` • UTR ${slot.utr_number}` : ''}
                        </p>
                        {!paymentFinal &&
                          slot.payment_mode === 'UPI' &&
                          !slot.utr_number && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-700">
                              {t('Awaiting patient UTR')}
                            </p>
                          )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canConfirm && (
                          <button
                            type="button"
                            onClick={() => void confirmPayment(slot)}
                            disabled={Boolean(confirmingId)}
                            className="min-h-[36px] rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {confirmingId === slot.id
                              ? t('Confirming…')
                              : slot.payment_mode === 'UPI'
                                ? t('Confirm UPI Payment')
                                : t('Confirm Payment')}
                          </button>
                        )}
                        {slot.queue_status === 'WAITING' && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'IN_CONSULT')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg bg-[#16A6A1] px-3 text-xs font-bold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            Start consult
                          </button>
                        )}
                        {slot.queue_status === 'IN_CONSULT' && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'COMPLETED')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg bg-[#142D4E] px-3 text-xs font-bold text-white transition-colors hover:bg-[#0f233d] disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            Complete
                          </button>
                        )}
                        {!isTerminal && (
                          <button
                            type="button"
                            onClick={() => void updateSlotStatus(slot, 'NO_SHOW')}
                            disabled={Boolean(updatingId)}
                            className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 transition-colors hover:border-red-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            No show
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium leading-relaxed text-amber-900">
            Receptionist access is restricted to the assigned clinic queue. Clinical reports, AI
            summaries, and prescriptions return <strong>403 Forbidden</strong>.
          </div>
        </section>
      )}

      {tab === 'clinic' && workspace && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-[#142D4E]">Clinic profile</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Address</dt>
                <dd className="mt-0.5 text-slate-700">
                  {workspace.address || 'Not set'}
                  {workspace.city ? `, ${workspace.city}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">OPD timings</dt>
                <dd className="mt-0.5 text-slate-700">{workspace.opd_timings || 'Not set'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Consultation fee</dt>
                <dd className="mt-0.5 text-slate-700">₹{workspace.consultation_fee}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Public link</dt>
                <dd className="mt-0.5">
                  <Link to={`/c/${workspace.slug}`} className="font-semibold text-[#16A6A1] hover:underline">
                    /c/{workspace.slug}
                  </Link>
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-[#142D4E]">Clinic team</h2>
            <p className="mt-1 text-xs text-slate-500">
              The doctor manages branding and staff from the Doctor Portal.
            </p>
            <div className="mt-4 space-y-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#142D4E]">
                  {workspace.doctor.full_name}
                  <CouncilVerifiedBadge
                    verificationStatus={workspace.doctor.verification_status}
                    councilRegNo={workspace.doctor.council_reg_no}
                  />
                </p>
                <p className="text-xs text-slate-500">
                  {workspace.doctor.specialty} • {workspace.doctor.medical_system_display}
                </p>
              </div>
              {workspace.staff.map((member) => (
                <div key={member.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#142D4E]">{member.staff_name}</p>
                    <span className="rounded-full bg-[#16A6A1]/10 px-2 py-0.5 text-[10px] font-bold text-[#16A6A1]">
                      Receptionist
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{member.email}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

    </PortalLayout>
  )
}

export default ReceptionistPortal

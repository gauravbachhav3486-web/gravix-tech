import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, apiRequest } from '../lib/apiClient'
import type { PublicRxVerification } from '../lib/smartRx'
import { useLanguage } from '../i18n/LanguageContext'

const STATUS_STYLES: Record<
  PublicRxVerification['status'],
  { wrap: string; badge: string; icon: string }
> = {
  VALID: {
    wrap: 'border-emerald-200 bg-emerald-50',
    badge: 'bg-emerald-600 text-white',
    icon: '',
  },
  VOIDED: {
    wrap: 'border-amber-200 bg-amber-50',
    badge: 'bg-amber-600 text-white',
    icon: '!',
  },
  TAMPERED: {
    wrap: 'border-red-200 bg-red-50',
    badge: 'bg-red-700 text-white',
    icon: '×',
  },
  NOT_FOUND: {
    wrap: 'border-slate-200 bg-white',
    badge: 'bg-slate-600 text-white',
    icon: '?',
  },
}

const VerifyRxPage = () => {
  const { rxCode = '' } = useParams<{ rxCode: string }>()
  const { t } = useLanguage()
  const [verification, setVerification] = useState<PublicRxVerification | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState(rxCode)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setVerification(null)
    void apiRequest<PublicRxVerification>(
      `/consultations/verify-rx/${encodeURIComponent(rxCode)}/`
    )
      .then((payload) => {
        if (!cancelled) setVerification(payload)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : t('Could not verify this prescription right now.')
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [rxCode, t])

  const status = verification?.status ?? 'NOT_FOUND'
  const styles = STATUS_STYLES[status]

  return (
    <div className="min-h-screen bg-[#F3F6FA] px-4 py-10">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link to="/" className="text-sm font-bold text-[#142D4E]">
            GRAVIX TECH
          </Link>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-500 shadow-sm">
            {t('Public Rx Verification')}
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
          <h1 className="text-2xl font-bold text-[#142D4E]">
            {t('Verify Prescription')}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t('Scan the QR or enter the Rx code printed on the prescription.')}
          </p>

          <form
            className="mt-4 flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              const code = query.trim()
              if (code) {
                window.location.assign(`/verify-rx/${encodeURIComponent(code)}`)
              }
            }}
          >
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('e.g., GRX-RX-2026-0001')}
              className="min-w-[220px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#16A6A1] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#128A86]"
            >
              {t('Verify')}
            </button>
          </form>

          {loading ? (
            <div className="mt-6 flex items-center gap-3 rounded-xl border border-slate-200 p-4">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#16A6A1]/20 border-t-[#16A6A1]" />
              <p className="text-sm font-semibold text-[#142D4E]">
                {t('Checking prescription status…')}
              </p>
            </div>
          ) : error ? (
            <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
              {error}
            </p>
          ) : verification ? (
            <div className={`mt-6 rounded-xl border p-5 ${styles.wrap}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Status')}
                  </p>
                  <p className="mt-1 text-lg font-bold text-[#142D4E]">
                    {verification.status === 'VALID'
                      ? t('Valid & Signed')
                      : verification.status === 'VOIDED'
                        ? t('Voided Prescription')
                        : verification.status === 'TAMPERED'
                          ? t('Tamper Detected')
                          : t('Prescription Not Found')}
                  </p>
                </div>
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-xl font-bold ${styles.badge}`}
                >
                  {styles.icon}
                </span>
              </div>

              <p className="mt-3 font-mono text-sm font-bold text-[#142D4E]">
                {verification.rx_code}
              </p>

              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Doctor')}
                  </dt>
                  <dd className="font-semibold text-[#142D4E]">
                    {verification.doctor_name || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Council Registration')}
                  </dt>
                  <dd className="font-semibold text-[#142D4E]">
                    {verification.council_reg_no || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Clinic')}
                  </dt>
                  <dd className="font-semibold text-[#142D4E]">
                    {verification.clinic_name || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('Issued at')}
                  </dt>
                  <dd className="font-semibold text-[#142D4E]">
                    {verification.issued_at
                      ? new Date(verification.issued_at).toLocaleString()
                      : '—'}
                  </dd>
                </div>
              </dl>

              {verification.status === 'VOIDED' && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-white/70 p-3 text-sm text-amber-900">
                  <p className="font-bold">{t('Void reason')}</p>
                  <p className="mt-1">{verification.void_reason || '—'}</p>
                  {verification.voided_at && (
                    <p className="mt-1 text-xs text-amber-700">
                      {t('Voided at')}:{' '}
                      {new Date(verification.voided_at).toLocaleString()}
                    </p>
                  )}
                </div>
              )}

              {verification.status === 'TAMPERED' && (
                <p className="mt-4 rounded-lg border border-red-300 bg-white/70 p-3 text-sm font-semibold text-red-800">
                  {t(
                    'The prescription signature does not match the stored record. Do not dispense.'
                  )}
                </p>
              )}

              {verification.status === 'NOT_FOUND' && (
                <p className="mt-4 text-sm text-slate-600">
                  {t(
                    'No prescription matches this Rx code. Check the code printed on the document.'
                  )}
                </p>
              )}

              <p className="mt-4 border-t border-black/5 pt-3 text-xs text-slate-500">
                {t(
                  'This public check shows status and prescriber identity only. It never exposes clinical notes or patient records.'
                )}
              </p>
            </div>
          ) : null}
        </div>

        <p className="mt-5 text-center text-xs text-slate-400">
          {t('GRAVIX TECH synthetic demonstration. Not a real medical document.')}
        </p>
      </div>
    </div>
  )
}

export default VerifyRxPage

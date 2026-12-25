import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../lib/apiClient'
import { useLanguage } from '../../i18n/LanguageContext'
import type { TranslationKey } from '../../i18n/translations'
import TableQrStandee from '../TableQrStandee'

type Notice = {
  text: string
  error: boolean
}

type HospitalMembership = {
  id: string
  hospital_id: string
  hospital_name: string
  hospital_slug: string
  hospital_city: string
  md_doctor_id: string
  md_doctor_name: string
  doctor_id: string
  doctor_name: string
  doctor_specialty: string
  doctor_council_reg_no: string
  department: string
  status: 'INVITED' | 'ACTIVE' | 'REVOKED'
  status_label: string
  invited_at: string
  accepted_at: string | null
}

type Hospital = {
  id: string
  name: string
  slug: string
  md_doctor_id: string
  md_doctor?: {
    full_name: string
  }
  city: string
  address: string
  hospital_upi_id: string
  stamp_available: boolean
  created_at: string
  associates: HospitalMembership[]
}

type HospitalDirectory = {
  led_hospitals: Hospital[]
  memberships: HospitalMembership[]
  invitations: HospitalMembership[]
}

type RevenueBucket = {
  consultations: number
  cash_collected: number
  upi_collected: number
  pending: number
  total_collected: number
}

type HospitalRevenue = {
  doctor_id: string
  doctor_name: string
  department: string
  status: string
  daily: RevenueBucket
  total: RevenueBucket
}

type HospitalConsultation = {
  id: string
  patient_id: string
  patient_name: string
  patient_age: number | null
  doctor_id: string
  doctor_name: string
  department: string
  slot_time: string
  queue_status: string
  queue_status_label: string
  payment_status: string
  payment_status_label: string
  payment_mode: 'CASH' | 'UPI'
  payment_mode_label: string
  fee_amount: number
  amount_inr: string
  rx_id: string | null
  rx_code: string | null
  rx_status: 'SIGNED' | 'VOIDED' | 'NONE'
  rx_status_label: string
  symptoms: string[]
  clinical_notes: string
  medicines: Array<Record<string, unknown>>
}

type HospitalOversight = {
  hospital: {
    id: string
    name: string
    slug: string
    city: string
    address: string
    hospital_upi_id: string
  }
  md_doctor: {
    id: string
    full_name: string
    specialty: string
    council_reg_no: string
  }
  associates: HospitalMembership[]
  selected_doctor_id: string | null
  date: string
  consultations: HospitalConsultation[]
  prescriptions: Array<{
    id: string
    rx_code: string
    consultation_id: string
    patient_name: string
    doctor_name: string
    status: string
    status_label: string
    symptoms: string[]
    issued_at: string
  }>
  revenue: HospitalRevenue[]
}

const emptyHospitalDraft = {
  name: '',
  city: '',
  address: '',
  hospital_upi_id: '',
}

const emptyInviteDraft = {
  council_reg_no: '',
  department: 'General Medicine',
}

const formatHospitalDate = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

const statusClasses = (status: string) => {
  if (status === 'ACTIVE') return 'bg-emerald-50 text-emerald-700'
  if (status === 'INVITED') return 'bg-amber-50 text-amber-700'
  return 'bg-slate-100 text-slate-500'
}

const money = (value: number) => `\u20B9${value.toLocaleString('en-IN')}`

const associationStatusKeys: Record<string, TranslationKey> = {
  ACTIVE: 'Association Active',
  INVITED: 'Invited',
  REVOKED: 'Association Revoked',
}

const queueLabelKeys: Record<string, TranslationKey> = {
  WAITING: 'Queue Waiting',
  IN_CONSULT: 'Queue In Consult',
  COMPLETED: 'Queue Completed',
  NO_SHOW: 'Queue No Show',
}

const paymentStatusLabelKeys: Record<string, TranslationKey> = {
  PENDING: 'Payment Pending',
  UPI_VERIFICATION_PENDING: 'UPI Verification Pending',
  PAID: 'Payment Paid',
  CREATED: 'Created',
  SIMULATED_PAID: 'Simulated Paid',
  CONSULT_COMPLETED: 'Consult Completed',
  SETTLED: 'Payment Settled',
  REFUNDED: 'Payment Refunded',
}

export default function HospitalWorkspace() {
  const { t } = useLanguage()
  const [directory, setDirectory] = useState<HospitalDirectory | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [hospitalDraft, setHospitalDraft] = useState(emptyHospitalDraft)
  const [creating, setCreating] = useState(false)
  const [selectedHospitalId, setSelectedHospitalId] = useState('')
  const [inviteDraft, setInviteDraft] = useState(emptyInviteDraft)
  const [inviting, setInviting] = useState(false)
  const [acceptingId, setAcceptingId] = useState('')
  const [oversight, setOversight] = useState<HospitalOversight | null>(null)
  const [oversightDoctorId, setOversightDoctorId] = useState('')
  const [oversightLoading, setOversightLoading] = useState(false)
  const [oversightNotice, setOversightNotice] = useState<Notice | null>(null)

  const loadDirectory = async () => {
    setLoading(true)
    try {
      const payload = await apiRequest<HospitalDirectory>('/doctors/hospitals/', {
        role: 'DOCTOR',
      })
      setDirectory(payload)
      setSelectedHospitalId((current) => current || payload.led_hospitals[0]?.id || '')
      setNotice(null)
    } catch (error) {
      setDirectory(null)
      setNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not load hospital associations.',
        error: true,
      })
    } finally {
      setLoading(false)
    }
  }

  const loadOversight = async (hospitalId: string, doctorId: string) => {
    setOversightLoading(true)
    setOversightNotice(null)
    try {
      const query = doctorId
        ? `?doctor_id=${encodeURIComponent(doctorId)}`
        : ''
      const payload = await apiRequest<HospitalOversight>(
        `/doctors/hospitals/${hospitalId}/md-oversight/${query}`,
        { role: 'DOCTOR' }
      )
      setOversight(payload)
    } catch (error) {
      setOversight(null)
      setOversightNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not load hospital oversight.',
        error: true,
      })
    } finally {
      setOversightLoading(false)
    }
  }

  useEffect(() => {
    void loadDirectory()
  }, [])

  useEffect(() => {
    if (!selectedHospitalId) {
      setOversight(null)
      return
    }
    void loadOversight(selectedHospitalId, oversightDoctorId)
  }, [selectedHospitalId, oversightDoctorId])

  const selectedHospital = useMemo(
    () =>
      directory?.led_hospitals.find((hospital) => hospital.id === selectedHospitalId) ??
      directory?.led_hospitals[0] ??
      null,
    [directory, selectedHospitalId]
  )

  const activeAssociates = selectedHospital?.associates.filter(
    (member) => member.status !== 'REVOKED'
  ) ?? []

  const createHospital = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (creating) return
    setCreating(true)
    setNotice(null)
    try {
      const payload = await apiRequest<Hospital>('/doctors/hospitals/', {
        method: 'POST',
        role: 'DOCTOR',
        body: hospitalDraft,
      })
      setHospitalDraft(emptyHospitalDraft)
      await loadDirectory()
      setSelectedHospitalId(payload.id)
      setNotice({ text: t('Hospital created.'), error: false })
    } catch (error) {
      setNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not create the hospital workspace.',
        error: true,
      })
    } finally {
      setCreating(false)
    }
  }

  const inviteAssociate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedHospital || inviting) return
    setInviting(true)
    setNotice(null)
    try {
      await apiRequest<HospitalMembership>(
        `/doctors/hospitals/${selectedHospital.id}/invite/`,
        {
          method: 'POST',
          role: 'DOCTOR',
          body: inviteDraft,
        }
      )
      setInviteDraft(emptyInviteDraft)
      await loadDirectory()
      await loadOversight(selectedHospital.id, oversightDoctorId)
      setNotice({ text: t('Invitation sent.'), error: false })
    } catch (error) {
      setNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not send the hospital invitation.',
        error: true,
      })
    } finally {
      setInviting(false)
    }
  }

  const acceptInvitation = async (hospitalId: string) => {
    if (acceptingId) return
    setAcceptingId(hospitalId)
    setNotice(null)
    try {
      await apiRequest<HospitalMembership>(
        `/doctors/hospitals/${hospitalId}/accept/`,
        { method: 'POST', role: 'DOCTOR' }
      )
      await loadDirectory()
      setNotice({ text: t('Association accepted.'), error: false })
    } catch (error) {
      setNotice({
        text:
          error instanceof ApiError
            ? error.message
            : 'Could not accept the hospital association.',
        error: true,
      })
    } finally {
      setAcceptingId('')
    }
  }

  const updateHospitalDraft = (patch: Partial<typeof emptyHospitalDraft>) => {
    setHospitalDraft((current) => ({ ...current, ...patch }))
  }

  const updateInviteDraft = (patch: Partial<typeof emptyInviteDraft>) => {
    setInviteDraft((current) => ({ ...current, ...patch }))
  }

  return (
    <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#142D4E]">
            {t('Hospital & Associate Doctors')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            {t(
              'Create a hospital profile, invite verified associate doctors, and review hospital-only patient visits and revenue.'
            )}
          </p>
        </div>
        {directory && directory.memberships.length > 0 && (
          <span className="rounded-full bg-[#16A6A1]/10 px-3 py-1 text-xs font-semibold text-[#16A6A1]">
            {directory.memberships.length} {t('Hospital')}
          </span>
        )}
      </div>

      {notice && (
        <p
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.error
              ? 'border-red-300 bg-red-50 text-red-700'
              : 'border-emerald-300 bg-emerald-50 text-emerald-700'
          }`}
        >
          {notice.text}
        </p>
      )}

      {(directory?.invitations ?? []).map((invitation) => (
        <div
          key={invitation.id}
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-[#142D4E]">
                {t('Accept Hospital Association')}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {invitation.hospital_name} · {invitation.md_doctor_name}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {t('Department')}: {invitation.department || t('General Medicine')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void acceptInvitation(invitation.hospital_id)}
              disabled={Boolean(acceptingId)}
              className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {acceptingId === invitation.hospital_id
                ? t('Saving.')
                : t('Accept Invitation')}
            </button>
          </div>
        </div>
      ))}

      <div className="grid gap-6 xl:grid-cols-2">
        <form
          onSubmit={createHospital}
          className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5"
        >
          <h3 className="text-base font-bold text-[#142D4E]">
            {t('Create Hospital')}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {t('You become the Hospital MD for this workspace.')}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:col-span-2">
              {t('Hospital name')}
              <input
                required
                value={hospitalDraft.name}
                onChange={(event) => updateHospitalDraft({ name: event.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('City')}
              <input
                value={hospitalDraft.city}
                onChange={(event) => updateHospitalDraft({ city: event.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('Hospital UPI ID')}
              <input
                value={hospitalDraft.hospital_upi_id}
                onChange={(event) =>
                  updateHospitalDraft({ hospital_upi_id: event.target.value })
                }
                placeholder="hospital@okicici"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:col-span-2">
              {t('Address')}
              <textarea
                value={hospitalDraft.address}
                onChange={(event) => updateHospitalDraft({ address: event.target.value })}
                rows={2}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="mt-4 rounded-xl bg-[#16A6A1] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {creating ? t('Saving.') : t('Create Hospital')}
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5">
          <h3 className="text-base font-bold text-[#142D4E]">
            {t('Invite Associate Doctor')}
          </h3>
          {loading ? (
            <p className="mt-3 text-sm text-slate-500">{t('Loading.')}</p>
          ) : selectedHospital ? (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                {(directory?.led_hospitals ?? []).map((hospital) => (
                  <button
                    key={hospital.id}
                    type="button"
                    onClick={() => {
                      setSelectedHospitalId(hospital.id)
                      setOversightDoctorId('')
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedHospital.id === hospital.id
                        ? 'bg-[#142D4E] text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {hospital.name}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                {selectedHospital.name} · {selectedHospital.city || t('City')}
              </p>
              <form onSubmit={inviteAssociate} className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Council Reg No')}
                  <input
                    required
                    value={inviteDraft.council_reg_no}
                    onChange={(event) =>
                      updateInviteDraft({ council_reg_no: event.target.value })
                    }
                    placeholder="MMC-2019-4821"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                  />
                </label>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('Department')}
                  <input
                    value={inviteDraft.department}
                    onChange={(event) =>
                      updateInviteDraft({ department: event.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={inviting}
                  className="rounded-xl bg-[#142D4E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F223B] disabled:cursor-not-allowed disabled:opacity-60 sm:col-span-2"
                >
                  {inviting ? t('Saving.') : t('Send Invitation')}
                </button>
              </form>
              <ul className="mt-4 space-y-2">
                {activeAssociates.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#142D4E]">
                        {member.doctor_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {member.department || t('General Medicine')} ·{' '}
                        {member.doctor_council_reg_no}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClasses(
                        member.status
                      )}`}
                    >
                      {t(associationStatusKeys[member.status] ?? 'Invited')}
                    </span>
                  </li>
                ))}
                {activeAssociates.length === 0 && (
                  <li className="rounded-xl border border-dashed border-slate-300 px-3 py-5 text-center text-xs text-slate-500">
                    {t('No hospital associations yet.')}
                  </li>
                )}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              {t('Create a hospital to invite associate doctors.')}
            </p>
          )}
        </div>
      </div>

      {selectedHospital && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#142D4E]">
                {t('Hospital MD Oversight')}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {selectedHospital.name} · {selectedHospital.hospital_upi_id || t('UPI')}
              </p>
            </div>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('Doctor')}
              <select
                value={oversightDoctorId}
                onChange={(event) => setOversightDoctorId(event.target.value)}
                className="mt-1 block min-w-[220px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#142D4E] outline-none focus:border-[#16A6A1]"
              >
                <option value="">{t('All Associate Doctors')}</option>
                {activeAssociates.map((member) => (
                  <option key={member.id} value={member.doctor_id}>
                    {member.doctor_name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4">
            <TableQrStandee
              title={selectedHospital.name}
              kicker={t('Hospital Reception')}
              specialty={
                Array.from(
                  new Set(
                    selectedHospital.associates
                      .filter((member) => member.status === 'ACTIVE')
                      .map((member) => member.department)
                      .filter(Boolean)
                  )
                ).join(' | ') || t('Multi-Specialty Hospital')
              }
              doctorLabel={t('Hospital MD')}
              doctorName={selectedHospital.md_doctor?.full_name ?? oversight?.md_doctor.full_name}
              showVerifiedBadge
              address={[selectedHospital.address, selectedHospital.city]
                .filter(Boolean)
                .join(', ')}
              url={`${window.location.origin}/h/${selectedHospital.slug}`}
              cta={t('Scan to View Specialties, Doctors & Book Appointment')}
              filename={`gravix-hospital-qr-${selectedHospital.slug}.png`}
              printTitle={`${selectedHospital.name} - Reception QR`}
              accentColor="#142D4E"
            />
          </div>

          {oversightNotice && (
            <p className="mt-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {oversightNotice.text}
            </p>
          )}

          {oversightLoading ? (
            <p className="mt-4 text-sm text-slate-500">{t('Loading.')}</p>
          ) : oversight ? (
            <div className="mt-5 space-y-5">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {oversight.revenue.map((row) => (
                  <div
                    key={row.doctor_id}
                    className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#142D4E]">
                          {row.doctor_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {row.department || t('General Medicine')}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClasses(
                          row.status
                        )}`}
                      >
                        {t(associationStatusKeys[row.status] ?? 'Invited')}
                      </span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-slate-400">{t('Daily')}</dt>
                        <dd className="font-semibold text-[#142D4E]">
                          {money(row.daily.total_collected)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">{t('Total')}</dt>
                        <dd className="font-semibold text-[#142D4E]">
                          {money(row.total.total_collected)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">{t('Cash')}</dt>
                        <dd className="font-semibold text-[#142D4E]">
                          {money(row.daily.cash_collected)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">{t('UPI')}</dt>
                        <dd className="font-semibold text-[#142D4E]">
                          {money(row.daily.upi_collected)}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-400">{t('Pending Amount')}</dt>
                        <dd className="font-semibold text-amber-700">
                          {money(row.daily.pending)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[#142D4E]">
                  {t('Hospital Patients')}
                </h4>
                <span className="text-xs text-slate-500">
                  {oversight.consultations.length} {t('Hospital')}
                </span>
              </div>

              {oversight.consultations.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                  {t('No hospital consultations yet.')}
                </p>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[980px] text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wider text-slate-400">
                        <th className="py-2 pr-4">{t('Patient')}</th>
                        <th className="py-2 pr-4">{t('Doctor')}</th>
                        <th className="py-2 pr-4">{t('Visit Date')}</th>
                        <th className="py-2 pr-4">{t('Diagnoses / Rx Status')}</th>
                        <th className="py-2 pr-4">{t('Status')}</th>
                        <th className="py-2 pr-4">{t('Payment Status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {oversight.consultations.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-slate-100 align-top"
                        >
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#142D4E]">
                              {row.patient_name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {row.patient_age
                                ? t('{age} years', { age: row.patient_age })
                                : t('Patient')}
                            </p>
                          </td>
                          <td className="py-3 pr-4">
                            <p className="font-medium text-[#142D4E]">
                              {row.doctor_name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {row.department || t('General Medicine')}
                            </p>
                          </td>
                          <td className="py-3 pr-4 text-xs text-slate-500">
                            {formatHospitalDate(row.slot_time)}
                          </td>
                          <td className="py-3 pr-4">
                            <p className="text-xs font-semibold text-[#142D4E]">
                              {row.symptoms.length > 0
                                ? row.symptoms.join(', ')
                                : t('No diagnosis recorded')}
                            </p>
                            {row.clinical_notes && (
                              <p className="mt-1 max-w-xs text-xs text-slate-500">
                                {row.clinical_notes}
                              </p>
                            )}
                            <p className="mt-1 text-xs font-semibold text-[#16A6A1]">
                              {row.rx_code
                                ? `${row.rx_code} · ${
                                    row.rx_status === 'SIGNED'
                                      ? t('Rx Signed')
                                      : t('Rx Voided')
                                  }`
                                : t('No Rx issued')}
                            </p>
                          </td>
                          <td className="py-3 pr-4">
                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                              {t(queueLabelKeys[row.queue_status] ?? 'Queue Waiting')}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-xs text-slate-600">
                            <p className="font-semibold">
                              {row.payment_mode === 'CASH' ? t('Cash') : t('UPI')} ·{' '}
                              {t(
                                paymentStatusLabelKeys[row.payment_status] ??
                                  'Payment Pending'
                              )}
                            </p>
                            <p className="text-slate-500">
                              {money(row.fee_amount)}
                            </p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              {t('Select a hospital to view MD oversight.')}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

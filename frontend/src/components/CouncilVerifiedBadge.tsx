import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'

type CouncilVerifiedBadgeProps = {
  councilRegNo?: string
  verificationStatus?: string
}

const BADGE_SRC = '/badges/council-verified.png'
const FALLBACK_BADGE_SRC = '/favicon.svg'

const CouncilVerifiedBadge = ({
  councilRegNo,
  verificationStatus,
}: CouncilVerifiedBadgeProps) => {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [badgeSrc, setBadgeSrc] = useState(BADGE_SRC)
  const isApproved =
    verificationStatus === 'APPROVED' ||
    verificationStatus === 'DOCUMENTS_REVIEWED_BY_ADMIN'

  if (!isApproved) return null

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <img
        src={badgeSrc}
        alt="Council Verified"
        className="w-5 h-5 inline-block object-contain mix-blend-multiply shrink-0"
        onClick={() => setOpen((prev) => !prev)}
        onError={() => {
          if (badgeSrc !== FALLBACK_BADGE_SRC) setBadgeSrc(FALLBACK_BADGE_SRC)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen((prev) => !prev)
          }
        }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-haspopup="dialog"
      />
      {open && (
        <span
          role="dialog"
          className="absolute bottom-full left-1/2 z-20 mb-2 w-64 -translate-x-1/2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg"
        >
          <span className="block text-xs font-bold text-[#142D4E]">
            {t('Council Verified')}
          </span>
          <span className="mt-1 block text-xs text-slate-600">
            {t('NMC / State Board Approved')}
          </span>
          <span className="mt-2 block rounded-md bg-[#F3F6FA] px-2 py-1 text-xs font-mono text-[#142D4E]">
            {t('Council Reg No')}: {councilRegNo || '—'}
          </span>
          <span className="mt-2 block text-[11px] font-semibold text-[#16A6A1]">
            {t('Verified by GRAVIX TECH')}
          </span>
        </span>
      )}
    </span>
  )
}

export default CouncilVerifiedBadge

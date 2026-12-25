import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'

type EmptyStateProps = {
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}

const EmptyState = ({
  title,
  description,
  actionLabel = 'Reset Filters',
  onAction,
}: EmptyStateProps) => {
  const { t } = useLanguage()
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <svg
        width="88"
        height="88"
        viewBox="0 0 88 88"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="18"
          y="14"
          width="44"
          height="56"
          rx="8"
          fill="#F3F6FA"
          stroke="#CBD5E1"
          strokeWidth="2"
        />
        <path
          d="M28 28h24M28 38h18M28 48h14"
          stroke="#94A3B8"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="60" cy="58" r="13" fill="#FFFFFF" stroke="#16A6A1" strokeWidth="3" />
        <path d="M69.5 67.5L78 76" stroke="#16A6A1" strokeWidth="3" strokeLinecap="round" />
        <circle cx="60" cy="58" r="5" fill="#16A6A1" opacity="0.25" />
      </svg>
      <p className="mt-4 text-base font-bold text-[#142D4E]">{t(title as TranslationKey)}</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">
        {t(description as TranslationKey)}
      </p>
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#16A6A1] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
        >
          {t(actionLabel as TranslationKey)}
        </button>
      )}
    </div>
  )
}

export default EmptyState

import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'

type DosageTimingProps = {
  instruction: string
  timing?: string
  compact?: boolean
}

const SunIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
  </svg>
)

const AfternoonIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M2 12h2M4.93 4.93l1.42 1.42M20 12h2M12 20v2" />
  </svg>
)

const MoonIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 14.5A8 8 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5Z" />
  </svg>
)

const SLOTS = [
  { label: 'Morning', Icon: SunIcon },
  { label: 'Afternoon', Icon: AfternoonIcon },
  { label: 'Night', Icon: MoonIcon },
] as const

const parseDosage = (value: string): [number, number, number] | null => {
  const match = value.match(/(\d)-(\d)-(\d)/)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

const getFoodTiming = (instruction: string, timing?: string): string => {
  const text = `${instruction} ${timing ?? ''}`.toLowerCase()
  if (text.includes('after food') || text.includes('after meal')) return 'After Food'
  if (text.includes('before food') || text.includes('before meal')) return 'Before Food'
  return ''
}

const DosageTiming = ({ instruction, timing, compact = false }: DosageTimingProps) => {
  const { t } = useLanguage()
  const dosage = parseDosage(instruction)
  const foodTiming = getFoodTiming(instruction, timing)
  if (!dosage && !foodTiming) return null

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? '' : 'mt-2'}`}>
      {dosage &&
        SLOTS.map((slot, index) => {
          const count = dosage[index]
          const active = count > 0
          return (
            <span
              key={slot.label}
              title={`${t(slot.label)}: ${count}`}
              className={
                active
                  ? 'inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-[#16A6A1]/10 px-2.5 py-1 text-[11px] font-bold text-[#16A6A1]'
                  : 'inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-400'
              }
            >
              <slot.Icon />
              {t(slot.label)}
              <span
                className={
                  active
                    ? 'rounded-full bg-[#16A6A1] px-1.5 text-[10px] font-bold text-white'
                    : 'rounded-full bg-slate-200 px-1.5 text-[10px] font-bold text-slate-500'
                }
              >
                {count}
              </span>
            </span>
          )
        })}
      {foodTiming && (
        <span className="inline-flex min-h-[32px] items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
          {t(foodTiming as TranslationKey)}
        </span>
      )}
    </div>
  )
}

export default DosageTiming

import { LANGUAGE_OPTIONS } from '../i18n/translations'
import { useLanguage } from '../i18n/LanguageContext'

const LanguageSwitcher = () => {
  const { lang, setLang, t } = useLanguage()

  return (
    <div
      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1"
      role="group"
      aria-label={t('Language')}
    >
      {LANGUAGE_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => setLang(option.value)}
          aria-pressed={lang === option.value}
          lang={option.value}
          className={
            lang === option.value
              ? 'min-h-[32px] whitespace-nowrap rounded-full bg-[#16A6A1] px-3 py-1 text-xs font-semibold leading-normal text-white'
              : 'min-h-[32px] whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold leading-normal text-slate-600 hover:bg-slate-50'
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export default LanguageSwitcher

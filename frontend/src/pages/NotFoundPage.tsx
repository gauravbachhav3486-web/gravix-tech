import { useNavigate } from 'react-router-dom'
import GravixLogo from '../components/GravixLogo'
import { useLanguage } from "./../i18n/LanguageContext";

const NotFoundPage = () => {
  const { t } = useLanguage();
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-[0_10px_30px_rgba(20,45,78,0.08)]">
        <div className="flex justify-center">
          <GravixLogo variant="light" size="lg" width={56} height={56} />
        </div>
        <h1 className="mt-6 text-2xl font-bold text-[#142D4E]">{t("404 — Page Not Found")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          {t(
            'The page you requested does not exist in this synthetic demo. Check the address or return to the GRAVIX HEALTH home screen to choose a portal.'
          )}
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-6 inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#16A6A1] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
        >
          
          {t("Return to GRAVIX HEALTH Home")}
        </button>
      </div>
    </div>
  )
}

export default NotFoundPage

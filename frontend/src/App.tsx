import React, { useEffect, useState } from 'react'
import { Navigate, Routes, Route, useNavigate } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary.tsx'
import LandingPage from './pages/LandingPage.tsx'
import PatientPortal from './components/patient/PatientPortal.tsx'
import DoctorPortal from './components/doctor/DoctorPortal.tsx'
import AdminPortal from './components/admin/AdminPortal.tsx'
import EmergencyScanPage from './pages/EmergencyScanPage.tsx'
import ClinicPublicPage from './pages/ClinicPublicPage.tsx'
import HospitalPublicPage from './pages/HospitalPublicPage.tsx'
import VerifyRxPage from './pages/VerifyRxPage.tsx'
import ReceptionistPortal from './pages/ReceptionistPortal.tsx'
import AuthPage from './pages/AuthPage.tsx'
import NotFoundPage from './pages/NotFoundPage.tsx'
import { fetchCurrentUser, type CurrentUser } from './lib/apiClient'
import { useLanguage } from "./i18n/LanguageContext";

const ROLE_HOME: Record<CurrentUser['role'], string> = {
  PATIENT: '/patient',
  DOCTOR: '/doctor',
  RECEPTIONIST: '/receptionist',
  SUPER_ADMIN: '/admin',
}

const App: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate()
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [loadingUser, setLoadingUser] = useState(true)

  useEffect(() => {
    try {
      const savedScale = localStorage.getItem('gravix_font_scale')
      document.documentElement.style.fontSize = savedScale === '18' ? '18px' : '16px'
    } catch {
      document.documentElement.style.fontSize = '16px'
    }

    let isMounted = true
    void fetchCurrentUser().then((user) => {
      if (isMounted) {
        setCurrentUser(user)
        setLoadingUser(false)
      }
    })
    return () => {
      isMounted = false
    }
  }, [])

  if (loadingUser) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 rounded-full border-4 border-[#16A6A1]/20 border-t-[#16A6A1] animate-spin" />
          <p className="text-sm font-semibold text-[#142D4E]">{t("Loading Gravix Health Session…")}</p>
        </div>
      </div>
    )
  }

  const portalRoute = (role: CurrentUser['role'], element: React.ReactNode) => {
    if (!currentUser) {
      return <AuthPage onAuthenticated={setCurrentUser} />
    }
    if (currentUser.role !== role) {
      return <Navigate to={ROLE_HOME[currentUser.role] ?? '/'} replace />
    }
    return element
  }

  const handleClaimAuthenticated = (user: CurrentUser) => {
    setCurrentUser(user)
    navigate(ROLE_HOME[user.role] ?? '/', { replace: true })
  }

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route
          path="/login"
          element={<AuthPage onAuthenticated={handleClaimAuthenticated} />}
        />
        <Route
          path="/doctor-signup"
          element={<AuthPage onAuthenticated={handleClaimAuthenticated} />}
        />
        <Route path="/patient" element={portalRoute('PATIENT', <PatientPortal />)} />
        <Route path="/doctor" element={portalRoute('DOCTOR', <DoctorPortal />)} />
        <Route
          path="/receptionist"
          element={portalRoute('RECEPTIONIST', <ReceptionistPortal />)}
        />
        <Route path="/admin" element={portalRoute('SUPER_ADMIN', <AdminPortal />)} />
        <Route path="/c/:slug" element={<ClinicPublicPage />} />
        <Route path="/h/:slug" element={<HospitalPublicPage />} />
        <Route path="/verify-rx/:rxCode" element={<VerifyRxPage />} />
        <Route path="/emergency" element={<EmergencyScanPage />} />
        <Route path="/emergency-scan" element={<EmergencyScanPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </ErrorBoundary>
  )
}

export default App

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { LanguageProvider } from './i18n/LanguageContext'
import { getStoredLanguage, translate } from './i18n/translations'
import { initializeTheme } from './lib/theme'

initializeTheme()

if (
  'serviceWorker' in navigator &&
  (import.meta.env.PROD || import.meta.env.MODE === 'preview')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Offline clinic mode stays dormant when service workers are unsupported.
    })
  })
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const showFatal = (title: string, detail: string) => {
  if (document.getElementById('gravix-fatal')) return
  const lang = getStoredLanguage()
  const overlay = document.createElement('div')
  overlay.id = 'gravix-fatal'
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:99999;background:#F3F6FA;padding:24px;font-family:system-ui,sans-serif;overflow:auto'
  overlay.innerHTML = `<div style="max-width:680px;margin:40px auto;background:#ffffff;border:1px solid #fecaca;border-radius:16px;padding:24px;box-shadow:0 10px 30px rgba(20,45,78,0.12)">
    <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#dc2626">${escapeHtml(translate(lang, 'BOOT ERROR'))}</p>
    <h1 style="margin:8px 0 0;font-size:20px;color:#142D4E">${escapeHtml(title)}</h1>
    <pre style="margin-top:12px;background:#0B1523;color:#fca5a5;padding:12px;border-radius:12px;white-space:pre-wrap;word-break:break-word;font-size:12px">${escapeHtml(detail)}</pre>
    <button onclick="location.reload()" style="margin-top:16px;padding:10px 16px;border:0;border-radius:10px;background:#16A6A1;color:#ffffff;font-weight:600;cursor:pointer">${escapeHtml(translate(lang, 'Reload Page'))}</button>
  </div>`
  document.body.appendChild(overlay)
}

window.addEventListener('error', (event) => {
  const detail =
    event.error instanceof Error
      ? `${event.error.message}\n\n${event.error.stack ?? ''}`
      : event.message
  showFatal(
    translate(getStoredLanguage(), 'A runtime error stopped the app from rendering.'),
    detail
  )
})

window.addEventListener('unhandledrejection', (event) => {
  if (event.reason?.name === 'AbortError' || String(event.reason).includes('AbortError')) {
    event.preventDefault()
    return
  }
  const reason: unknown = event.reason
  const detail =
    reason instanceof Error ? `${reason.message}\n\n${reason.stack ?? ''}` : String(reason)
  showFatal(
    translate(getStoredLanguage(), 'An unhandled promise rejection stopped the app.'),
    detail
  )
})

const rootElement = document.getElementById('root')

if (!rootElement) {
  showFatal(
    translate(getStoredLanguage(), 'Root element #root was not found in index.html.'),
    translate(
      getStoredLanguage(),
      'The application entry point is missing, so React has nowhere to mount.'
    )
  )
} else {
  createRoot(rootElement).render(
    <BrowserRouter>
      <StrictMode>
        <LanguageProvider>
          <App />
        </LanguageProvider>
      </StrictMode>
    </BrowserRouter>
  )
}

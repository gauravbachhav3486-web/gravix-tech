import React, { Component } from 'react'
import type { ErrorInfo } from 'react'
import { getStoredLanguage, translate } from '../i18n/translations'

type ErrorBoundaryProps = {
  fallback?: React.ReactNode
  children?: React.ReactNode
}

type ErrorBoundaryState = {
  hasError: boolean
  error: Error | null
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('GRAVIX ErrorBoundary caught a runtime error:', error)
    console.error('Component stack:', info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }
      const lang = getStoredLanguage()
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] p-6">
          <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-6 shadow-xl">
            <p className="text-xs font-bold uppercase tracking-wider text-red-600">
              {translate(lang, 'GRAVIX HEALTH — Runtime Error')}
            </p>
            <h1 className="mt-2 text-xl font-bold text-[#142D4E]">
              {translate(lang, 'Something went wrong in this view.')}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {translate(lang, 'The portal crashed, but the app shell is protected. Error details:')}
            </p>
            <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#0B1523] p-3 text-xs text-red-300">
              {this.state.error?.message ?? translate(lang, 'Unknown error')}
            </pre>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
              >
                {translate(lang, 'Reload Page')}
              </button>
              <button
                onClick={() => this.setState({ hasError: false, error: null })}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-slate-300"
              >
                {translate(lang, 'Try Again')}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              {translate(
                lang,
                'Open the browser console for the full component stack. This is a synthetic demo — no patient data is affected.'
              )}
            </p>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default ErrorBoundary

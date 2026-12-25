export type ThemePreference = 'light' | 'dark' | 'system'

const THEME_STORAGE_KEY = 'gravix_theme'
const DARK_THEME_COLOR = '#0B1220'
const LIGHT_THEME_COLOR = '#0F766E'

export const isThemePreference = (value: unknown): value is ThemePreference =>
  value === 'light' || value === 'dark' || value === 'system'

export const getStoredTheme = (): ThemePreference => {
  if (typeof window === 'undefined') return 'system'
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemePreference(stored)) return stored
  } catch {
    // Fall back to the OS preference when storage is unavailable.
  }
  return 'system'
}

const prefersDark = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const resolveTheme = (preference: ThemePreference): 'light' | 'dark' => {
  if (preference === 'system') return prefersDark() ? 'dark' : 'light'
  return preference
}

export const applyThemePreference = (preference: ThemePreference): void => {
  if (typeof document === 'undefined') return
  const resolved = resolveTheme(preference)
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.dataset.theme = preference
  root.style.colorScheme = resolved
  root.classList.add('theme-ready')

  const themeMeta = document.querySelector('meta[name="theme-color"]')
  if (themeMeta) {
    themeMeta.setAttribute(
      'content',
      resolved === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR
    )
  }
}

export const persistTheme = (preference: ThemePreference): void => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // The active theme still applies for the current session.
  }
}

export const initializeTheme = (): void => {
  applyThemePreference(getStoredTheme())
}

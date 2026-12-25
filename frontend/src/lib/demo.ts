export const DEMO_RESET_EVENT = 'gravix:demo-reset'

export const resetDemoData = () => {
  try {
    const keysToRemove: string[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && (key.startsWith('gravix_') || key.startsWith('gravix-'))) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key))
  } catch {
    // Local storage is unavailable — nothing to reset.
  }
  window.dispatchEvent(new CustomEvent(DEMO_RESET_EVENT))
}

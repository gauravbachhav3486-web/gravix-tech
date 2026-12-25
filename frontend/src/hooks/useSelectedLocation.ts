import { useCallback, useEffect, useState } from 'react'
import {
  LOCATION_CHANGE_EVENT,
  SELECTED_LOCATION_STORAGE_KEY,
  loadSelectedLocation,
  normalizeSelectedLocation,
  saveSelectedLocation,
  type SelectedLocation,
} from '../data/indiaLocations'

export const useSelectedLocation = () => {
  const [location, setLocationState] = useState<SelectedLocation>(() =>
    loadSelectedLocation()
  )

  useEffect(() => {
    const syncFromStorage = () => setLocationState(loadSelectedLocation())
    const handleLocationChange = (event: Event) => {
      const detail = (event as CustomEvent<SelectedLocation>).detail
      setLocationState(
        detail ? normalizeSelectedLocation(detail) : loadSelectedLocation()
      )
    }
    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SELECTED_LOCATION_STORAGE_KEY) {
        syncFromStorage()
      }
    }
    window.addEventListener(LOCATION_CHANGE_EVENT, handleLocationChange)
    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener(LOCATION_CHANGE_EVENT, handleLocationChange)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  const setLocation = useCallback((next: SelectedLocation) => {
    const saved = saveSelectedLocation(next)
    setLocationState(saved)
  }, [])

  return [location, setLocation] as const
}

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ApiError, apiRequest } from '../lib/apiClient'
import { useLanguage } from '../i18n/LanguageContext'
import {
  INDIA_STATES_AND_UTS,
  formatSelectedLocation,
  getCitySuggestions,
  getDistrictSuggestions,
  getTalukaSuggestions,
  type SelectedLocation,
} from '../data/indiaLocations'

type ApiIndiaPlace = {
  label: string
  locality: string
  taluka: string
  district: string
  state: string
  lat: number | null
  lon: number | null
}

type ApiIndiaPlacesResponse =
  | ApiIndiaPlace[]
  | {
      results?: ApiIndiaPlace[]
    }

type LocationPickerProps = {
  value: SelectedLocation
  onChange: (next: SelectedLocation) => void
  onSubmit?: (query: string) => void
  idPrefix: string
  compact?: boolean
}

const parsePlaces = (
  payload: ApiIndiaPlacesResponse | null | undefined
): ApiIndiaPlace[] => {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.results)
      ? payload.results
      : []
  return rows.filter(
    (row): row is ApiIndiaPlace =>
      Boolean(row) && typeof row === 'object' && typeof row.label === 'string'
  )
}

const LocationPicker = ({
  value,
  onChange,
  onSubmit,
  idPrefix,
  compact = false,
}: LocationPickerProps) => {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<ApiIndiaPlace[]>([])
  const [placesLoading, setPlacesLoading] = useState(false)
  const [placesError, setPlacesError] = useState('')
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [refinementOpen, setRefinementOpen] = useState(false)

  const stateOptions = useMemo(
    () => INDIA_STATES_AND_UTS.map((item) => item.name),
    []
  )
  const districtOptions = getDistrictSuggestions(value.state)
  const talukaOptions = getTalukaSuggestions(value.state, value.district)
  const cityOptions = getCitySuggestions(value.state, value.district, value.taluka)
  const selectedLabel = formatSelectedLocation(value)

  useEffect(() => {
    const trimmedQuery = query.trim()
    if (trimmedQuery.length < 2) {
      setSuggestions([])
      setPlacesLoading(false)
      setPlacesError('')
      setSuggestionsOpen(false)
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setPlacesLoading(true)
      setPlacesError('')
      const params = new URLSearchParams({ q: trimmedQuery })
      apiRequest<ApiIndiaPlacesResponse>(
        `/doctors/india-places/?${params.toString()}`,
        { role: 'PATIENT', signal: controller.signal }
      )
        .then((payload) => {
          if (controller.signal.aborted) return
          setSuggestions(parsePlaces(payload))
          setSuggestionsOpen(true)
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setSuggestions([])
          setSuggestionsOpen(true)
          setPlacesError(
            error instanceof ApiError && error.status !== 0
              ? error.message
              : t('Could not load location suggestions.')
          )
        })
        .finally(() => {
          if (!controller.signal.aborted) setPlacesLoading(false)
        })
    }, 300)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, t])

  const labelClass = compact
    ? 'block text-[10px] font-semibold uppercase tracking-wider text-slate-500'
    : 'block text-xs font-semibold uppercase tracking-wider text-slate-500'
  const fieldClass = compact
    ? 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-[#142D4E] outline-none transition focus:border-[#16A6A1]'
    : 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#142D4E] outline-none transition focus:border-[#16A6A1]'

  const handleSelectPlace = (place: ApiIndiaPlace) => {
    const rawQuery = query.trim()
    const lat =
      typeof place.lat === 'number' && Number.isFinite(place.lat)
        ? place.lat
        : null
    const lon =
      typeof place.lon === 'number' && Number.isFinite(place.lon)
        ? place.lon
        : null
    onChange({
      state: place.state || '',
      district: place.district || '',
      taluka: place.taluka || '',
      city: place.locality || place.taluka || place.district || '',
      ...(lat !== null && lon !== null ? { lat, lon } : {}),
    })
    setQuery('')
    setSuggestions([])
    setSuggestionsOpen(false)
    setPlacesError('')
    if (rawQuery) onSubmit?.(rawQuery)
  }

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (suggestionsOpen && suggestions.length > 0) {
        handleSelectPlace(suggestions[0])
        return
      }
      setSuggestionsOpen(false)
      onSubmit?.(query.trim())
    }
    if (event.key === 'Escape') {
      setSuggestionsOpen(false)
    }
  }

  const handleFindClinics = () => {
    setSuggestionsOpen(false)
    onSubmit?.(query.trim())
  }

  const updateField = (
    field: 'state' | 'district' | 'taluka' | 'city',
    nextValue: string
  ) => {
    if (field === 'state') {
      onChange({
        state: nextValue,
        district: '',
        taluka: '',
        city: '',
      })
      return
    }
    if (field === 'district') {
      onChange({
        ...value,
        district: nextValue,
        taluka: '',
        city: '',
        lat: null,
        lon: null,
      })
      return
    }
    if (field === 'taluka') {
      onChange({
        ...value,
        taluka: nextValue,
        city: '',
        lat: null,
        lon: null,
      })
      return
    }
    onChange({
      ...value,
      city: nextValue,
      lat: null,
      lon: null,
    })
  }

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="relative">
        <label
          htmlFor={`${idPrefix}-place-search`}
          className={labelClass}
        >
          {t('Search any Indian location or PIN Code')}
        </label>
        <input
          id={`${idPrefix}-place-search`}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSuggestionsOpen(false)
          }}
          onKeyDown={handleSearchKeyDown}
          placeholder={t(
            'Enter any Village, Town, Taluka, District, State, or 6-digit PIN Code across India...'
          )}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={suggestionsOpen}
          aria-controls={`${idPrefix}-place-suggestions`}
          className={fieldClass}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {onSubmit && (
            <button
              type="button"
              onClick={handleFindClinics}
              className={
                compact
                  ? 'rounded-lg bg-[#16A6A1] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#128A86]'
                  : 'rounded-xl bg-[#16A6A1] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]'
              }
            >
              {t('Find Clinics')}
            </button>
          )}
          {placesLoading && (
            <p className="text-[11px] font-medium text-slate-500" role="status">
              {t('Searching places...')}
            </p>
          )}
        </div>
        {suggestionsOpen && !placesLoading && (
          <div
            id={`${idPrefix}-place-suggestions`}
            role="listbox"
            className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
          >
            {placesError ? (
              <p role="alert" className="px-3 py-2.5 text-xs font-medium text-red-600">
                {placesError}
              </p>
            ) : suggestions.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-slate-500">
                {t(
                  'No matching places found. Try a nearby town, district, or 6-digit PIN Code.'
                )}
              </p>
            ) : (
              suggestions.map((place, index) => (
                <button
                  key={`${place.label}-${place.lat ?? 'na'}-${place.lon ?? 'na'}-${index}`}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => handleSelectPlace(place)}
                  className="block w-full border-b border-slate-100 px-3 py-2 text-left transition last:border-b-0 hover:bg-[#16A6A1]/10"
                >
                  <span className="block text-sm font-semibold text-[#142D4E]">
                    {place.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    {Array.from(
                      new Set(
                        [
                          place.locality,
                          place.taluka,
                          place.district,
                          place.state,
                        ].filter(Boolean)
                      )
                    ).join(' · ')}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {selectedLabel && (
        <p className="text-[11px] font-medium text-slate-500">
          <span className="uppercase tracking-wider">{t('Location')}:</span>{' '}
          <span className="text-[#142D4E]">{selectedLabel}</span>
        </p>
      )}

      <button
        type="button"
        onClick={() => setRefinementOpen((open) => !open)}
        aria-expanded={refinementOpen}
        className={
          compact
            ? 'text-[10px] font-semibold text-[#0F766E] underline-offset-2 hover:underline'
            : 'text-xs font-semibold text-[#0F766E] underline-offset-2 hover:underline'
        }
      >
        {t('Refine State / District / Taluka / Village')}
      </button>

      {refinementOpen && (
        <div className={compact ? 'grid gap-2' : 'grid gap-3 sm:grid-cols-2'}>
          <label className="block">
            <span className={labelClass}>{t('State')}</span>
            <input
              id={`${idPrefix}-state`}
              type="text"
              list={`${idPrefix}-state-options`}
              value={value.state}
              onChange={(event) => updateField('state', event.target.value)}
              placeholder={t('State')}
              autoComplete="off"
              className={fieldClass}
            />
            <datalist id={`${idPrefix}-state-options`}>
              {stateOptions.map((state) => (
                <option key={state} value={state} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className={labelClass}>{t('District')}</span>
            <input
              id={`${idPrefix}-district`}
              type="text"
              list={`${idPrefix}-district-options`}
              value={value.district}
              onChange={(event) => updateField('district', event.target.value)}
              placeholder={t('All Districts')}
              autoComplete="off"
              className={fieldClass}
            />
            <datalist id={`${idPrefix}-district-options`}>
              {districtOptions.map((district) => (
                <option key={district} value={district} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className={labelClass}>{t('Taluka')}</span>
            <input
              id={`${idPrefix}-taluka`}
              type="text"
              list={`${idPrefix}-taluka-options`}
              value={value.taluka}
              onChange={(event) => updateField('taluka', event.target.value)}
              placeholder={t('All Talukas')}
              autoComplete="off"
              className={fieldClass}
            />
            <datalist id={`${idPrefix}-taluka-options`}>
              {talukaOptions.map((taluka) => (
                <option key={taluka} value={taluka} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className={labelClass}>{t('City / Village')}</span>
            <input
              id={`${idPrefix}-city`}
              type="text"
              list={`${idPrefix}-city-options`}
              value={value.city}
              onChange={(event) => updateField('city', event.target.value)}
              placeholder={t('Search city or village')}
              autoComplete="off"
              className={fieldClass}
            />
            <datalist id={`${idPrefix}-city-options`}>
              {cityOptions.map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>
          </label>
        </div>
      )}
    </div>
  )
}

export default LocationPicker

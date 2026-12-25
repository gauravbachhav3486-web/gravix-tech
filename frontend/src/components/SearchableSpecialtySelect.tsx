import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import {
  getMedicalSystemLabel,
  groupSpecialtiesByCategory,
  searchSpecialties,
} from '../data/medicalSpecialties'
import type { MedicalSpecialty } from '../data/medicalSpecialties'
import { useLanguage } from '../i18n/LanguageContext'
import type { TranslationKey } from '../i18n/translations'

type SearchableSpecialtySelectProps = {
  value: string
  inputId?: string
  onSelect: (specialty: MedicalSpecialty) => void
  onClear?: () => void
  placeholder?: string
  disabled?: boolean
  medicalSystem?: string
}

const SearchableSpecialtySelect = ({
  value,
  inputId,
  onSelect,
  onClear,
  placeholder,
  disabled = false,
  medicalSystem,
}: SearchableSpecialtySelectProps) => {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()

  const results = useMemo(() => searchSpecialties(query, medicalSystem), [query, medicalSystem])
  const groups = useMemo(() => groupSpecialtiesByCategory(results), [results])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, open])

  useEffect(() => {
    if (!open) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [open])

  const openDropdown = () => {
    if (disabled) return
    setOpen(true)
    setQuery('')
  }

  const chooseSpecialty = (specialty: MedicalSpecialty) => {
    onSelect(specialty)
    setOpen(false)
    setQuery('')
    inputRef.current?.blur()
  }

  const clearSelection = () => {
    onClear?.()
    setQuery('')
    setOpen(false)
    inputRef.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      setQuery('')
      inputRef.current?.blur()
      return
    }
    if (!open && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      event.preventDefault()
      openDropdown()
      return
    }
    if (!open) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(index + 1, Math.max(results.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const specialty = results[activeIndex]
      if (specialty) chooseSpecialty(specialty)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={open ? query : value}
          placeholder={placeholder ?? t('Search profession or specialty…')}
          onChange={(event) => {
            setOpen(true)
            setQuery(event.target.value)
          }}
          onFocus={() => {
            if (!open) openDropdown()
          }}
          onKeyDown={handleKeyDown}
          className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-16 text-sm focus:border-[#16A6A1] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50"
        />
        {value && (
          <button
            type="button"
            aria-label={t('Clear selection')}
            onClick={clearSelection}
            className="absolute right-9 top-1/2 -translate-y-1/2 rounded-full px-1.5 text-base leading-none text-slate-400 transition-colors hover:text-[#142D4E]"
          >
            ×
          </button>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400"
        >
          ▾
        </span>
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_30px_rgba(20,45,78,0.14)]"
        >
          {groups.length === 0 && (
            <p className="px-3 py-3 text-xs text-slate-500">
              {t('No matching profession or specialty')}
            </p>
          )}
          {groups.map((group) => (
            <div key={group.category.id} className="py-1">
              <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t(group.category.label as TranslationKey)}
              </p>
              {group.specialties.map((specialty) => {
                const index = results.indexOf(specialty)
                const selected = specialty.name === value
                const active = index === activeIndex
                return (
                  <button
                    key={specialty.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => chooseSpecialty(specialty)}
                    className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left transition-colors ${
                      active ? 'bg-[#16A6A1]/10' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`text-xs font-semibold ${
                        selected ? 'text-[#16A6A1]' : 'text-[#142D4E]'
                      }`}
                    >
                      {specialty.name}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {specialty.degrees?.join(', ')} •{' '}
                      {t(getMedicalSystemLabel(specialty.medicalSystem) as TranslationKey)}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default SearchableSpecialtySelect

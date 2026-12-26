import type { Language } from '../i18n/translations'

export type MedicineDosageForm =
  | 'TABLET'
  | 'SYRUP'
  | 'SUSPENSION'
  | 'DROPS'
  | 'CAPSULE'
  | 'INJECTION'
  | 'OINTMENT'
  | 'INHALER'

export type MedicineCatalogItem = {
  id: string
  brand_name: string
  generic_salt: string
  dosage_form: MedicineDosageForm
  dosage_form_label: string
  default_strength: string
  strength?: string
  default_dosage?: string
  default_duration?: string
  default_instructions?: string
  medical_system: string
  system?: string
  medical_system_label: string
  regulatory_authority?: string
  registration_code?: string
  is_registered?: boolean
  is_schedule_x: boolean
  is_pediatric_friendly: boolean
}

export type MedicineSearchResult = MedicineCatalogItem & {
  online_blocked: boolean
  warning: string
}

export type PrescriptionStatus = 'SIGNED' | 'VOIDED'

export type ApiPrescription = {
  id: string
  rx_code: string
  patient_id: string
  patient_name: string
  doctor_id: string
  doctor_name: string
  medical_system: string
  medical_system_label: string
  symptoms: string[]
  medicines: Array<Record<string, unknown>>
  advised_tests: unknown[]
  clinical_notes: string
  patient_weight_kg: string | null
  status: PrescriptionStatus
  status_label: string
  void_reason: string
  voided_at: string | null
  superseded_by: string | null
  issued_at: string
  is_locked: boolean
  is_signature_valid: boolean
  hmac_signature?: string
}

export type PublicRxVerification = {
  valid: boolean
  status: 'VALID' | 'VOIDED' | 'TAMPERED' | 'NOT_FOUND'
  rx_code: string
  doctor_name: string | null
  council_reg_no: string | null
  clinic_name: string | null
  issued_at: string | null
  void_reason: string | null
  voided_at: string | null
}

export type PatientInstructions = {
  en: string
  mr: string
  hi: string
}

const ALLERGY_ALIASES: Record<string, string[]> = {
  penicillin: [
    'penicillin',
    'amoxicillin',
    'amoxycillin',
    'ampicillin',
    'cloxacillin',
    'piperacillin',
    'augmentin',
  ],
  sulfa: ['sulfa', 'sulfamethoxazole', 'sulfasalazine', 'sulfadiazine'],
  sulfonamide: ['sulfonamide', 'sulfamethoxazole', 'sulfasalazine', 'sulfadiazine'],
  nsaid: ['nsaid', 'ibuprofen', 'diclofenac', 'aceclofenac', 'naproxen', 'aspirin', 'ketorolac'],
  aspirin: ['aspirin', 'ecosprin'],
  paracetamol: ['paracetamol', 'acetaminophen', 'dolo', 'crocin'],
  acetaminophen: ['paracetamol', 'acetaminophen'],
  cephalosporin: ['cephalosporin', 'cefixime', 'ceftriaxone', 'cefuroxime', 'cephalexin'],
  macrolide: ['macrolide', 'azithromycin', 'clarithromycin', 'erythromycin'],
  metronidazole: ['metronidazole', 'metrogyl'],
  tramadol: ['tramadol'],
  codeine: ['codeine'],
}

const normalize = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const allergyTerms = (criticalAllergies: string): string[] => {
  const rawTerms = criticalAllergies
    .split(/[,;\n/]+/)
    .map(normalize)
    .filter((term) => term.length > 0)
  const terms = new Set<string>()
  for (const rawTerm of rawTerms) {
    if (['none', 'no known', 'nil', 'na', 'not known'].includes(rawTerm)) continue
    rawTerm.split(/\s+/).forEach((token) => {
      if (token.length >= 3) terms.add(token)
    })
    terms.add(rawTerm)
  }
  return [...terms]
}

export const medicineAllergyMatch = (
  medicine: Pick<MedicineCatalogItem, 'brand_name' | 'generic_salt'> | {
    brand_name?: string
    generic_salt?: string
    name?: string
  },
  criticalAllergies: string
): string | null => {
  const terms = allergyTerms(criticalAllergies)
  if (terms.length === 0) return null
  const brand = 'brand_name' in medicine ? medicine.brand_name ?? '' : ''
  const salt = 'generic_salt' in medicine ? medicine.generic_salt ?? '' : ''
  const name = 'name' in medicine ? medicine.name ?? '' : ''
  const haystack = normalize(`${brand} ${salt} ${name}`)
  for (const term of terms) {
    const directTokens = term.split(/\s+/).filter((token) => token.length >= 4)
    for (const token of directTokens) {
      if (haystack.includes(token)) return term
    }
    for (const [allergen, aliases] of Object.entries(ALLERGY_ALIASES)) {
      if (term.includes(allergen)) {
        for (const alias of aliases) {
          if (haystack.includes(alias)) return allergen
        }
      }
    }
  }
  return null
}

const localizeDigits = (value: string, lang: Language) => {
  if (lang === 'en') return value
  const devanagari = '०१२३४५६७८९'
  return value.replace(/[0-9]/g, (digit) => devanagari[Number(digit)])
}

const doseWord = (count: string, lang: Language) => {
  const localized = localizeDigits(count, lang)
  if (lang === 'mr') return localized
  if (lang === 'hi') return localized
  return localized
}

export const buildPatientInstructions = (
  instruction: string,
  timing: string,
  days: string,
  lang: Language,
  pediatricDose = ''
): string => {
  const labels =
    lang === 'mr'
      ? ['सकाळी', 'दुपारी', 'रात्री']
      : lang === 'hi'
        ? ['सुबह', 'दोपहर', 'रात']
        : ['Morning', 'Afternoon', 'Night']
  const parts: string[] = []
  const match = /^(\d+)-(\d+)-(\d+)$/.exec(instruction.trim())
  if (match) {
    const doses = match.slice(1)
    const spoken = doses
      .map((dose, index) => (dose === '0' ? '' : `${labels[index]} ${doseWord(dose, lang)}`))
      .filter(Boolean)
    if (spoken.length > 0) parts.push(spoken.join(' - '))
  } else if (instruction.trim()) {
    parts.push(instruction.trim())
  }

  if (pediatricDose) parts.push(pediatricDose)

  const normalizedTiming = normalize(timing || instruction)
  if (normalizedTiming.includes('after food') || normalizedTiming.includes('after meal')) {
    parts.push(lang === 'mr' ? 'जेवणानंतर' : lang === 'hi' ? 'भोजन के बाद' : 'After food')
  } else if (
    normalizedTiming.includes('before food') ||
    normalizedTiming.includes('empty stomach')
  ) {
    parts.push(lang === 'mr' ? 'जेवणापूर्वी' : lang === 'hi' ? 'भोजन से पहले' : 'Before food')
  } else if (timing.trim()) {
    parts.push(timing.trim())
  }

  const dayMatch = /(\d+)/.exec(days)
  if (dayMatch) {
    const count = localizeDigits(dayMatch[1], lang)
    parts.push(
      lang === 'mr'
        ? `${count} दिवस`
        : lang === 'hi'
          ? `${count} दिन`
          : `${count} days`
    )
  } else if (days.trim()) {
    parts.push(days.trim())
  }

  return parts.join(' • ')
}

export const buildAllPatientInstructions = (
  instruction: string,
  timing: string,
  days: string,
  pediatricDose = ''
): PatientInstructions => ({
  en: buildPatientInstructions(instruction, timing, days, 'en', pediatricDose),
  mr: buildPatientInstructions(instruction, timing, days, 'mr', pediatricDose),
  hi: buildPatientInstructions(instruction, timing, days, 'hi', pediatricDose),
})

export const isPediatricAge = (age: number | null | undefined) =>
  typeof age === 'number' && age > 0 && age < 14

export const formatCatalogMedicine = (medicine: MedicineCatalogItem): string => {
  const prefix =
    medicine.dosage_form === 'SYRUP'
      ? 'Syp.'
      : medicine.dosage_form === 'SUSPENSION'
        ? 'Susp.'
        : medicine.dosage_form === 'DROPS'
          ? 'Drops'
          : medicine.dosage_form === 'INJECTION'
            ? 'Inj.'
            : medicine.dosage_form === 'CAPSULE'
              ? 'Cap.'
              : medicine.dosage_form === 'OINTMENT'
                ? 'Oint.'
                : medicine.dosage_form === 'INHALER'
                  ? 'Inh.'
                  : 'Tab.'
  const strength = medicine.default_strength ? ` ${medicine.default_strength}` : ''
  return `${prefix} ${medicine.brand_name}${strength}`
}

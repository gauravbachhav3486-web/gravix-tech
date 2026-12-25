export type AiReviewStatus = 'PENDING' | 'APPROVED'

export type AiReview = {
  id: string
  patientName: string
  doctorName: string
  reportName: string
  summary: string
  doctorNote: string
  status: AiReviewStatus
  updatedAt: string
  approvedAt?: string
}

export const AI_REVIEWS_STORAGE_KEY = 'gravix_ai_reviews'
export const AI_REVIEWS_EVENT = 'gravix:ai-reviews-updated'

export const DEFAULT_AI_SUMMARY =
  'Your recent blood pressure readings (150/95 mmHg) are higher than the usual range of about 120/80 mmHg. The report notes morning headaches but no chest pain or breathlessness. Your care team suggests checking your blood pressure twice a day, reducing salt, and reviewing these numbers at your next visit.'

export const REGENERATED_AI_SUMMARY =
  'Regenerated summary: across three days your blood pressure stayed elevated at roughly 150/95 mmHg. Morning headaches were reported each day, with no chest pain or breathing difficulty. Recommended next steps are twice-daily home readings, lower sodium intake, and a follow-up review with Dr. R. Patil.'

const SEED_REVIEW: AiReview = {
  id: 'GRX-AI-2026-01',
  patientName: 'Aisha R.',
  doctorName: 'Dr. R. Patil',
  reportName: 'Blood_Test_Nov2026.pdf',
  summary: DEFAULT_AI_SUMMARY,
  doctorNote: '',
  status: 'PENDING',
  updatedAt: '2026-02-12T09:05:00.000Z',
}

const isAiReview = (value: unknown): value is AiReview => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<AiReview>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.patientName === 'string' &&
    typeof candidate.doctorName === 'string' &&
    typeof candidate.reportName === 'string' &&
    typeof candidate.summary === 'string' &&
    typeof candidate.doctorNote === 'string' &&
    (candidate.status === 'PENDING' || candidate.status === 'APPROVED') &&
    typeof candidate.updatedAt === 'string'
  )
}

const parseReviews = (raw: string | null): AiReview[] => {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isAiReview)
  } catch {
    return []
  }
}

export const loadAiReviews = (): AiReview[] => {
  try {
    const parsed = parseReviews(localStorage.getItem(AI_REVIEWS_STORAGE_KEY))
    return parsed.length > 0 ? parsed : [SEED_REVIEW]
  } catch {
    return [SEED_REVIEW]
  }
}

export const getAiReview = (id: string = SEED_REVIEW.id): AiReview =>
  loadAiReviews().find((review) => review.id === id) ?? SEED_REVIEW

export const saveAiReviews = (reviews: AiReview[]) => {
  try {
    localStorage.setItem(AI_REVIEWS_STORAGE_KEY, JSON.stringify(reviews))
    window.dispatchEvent(new CustomEvent(AI_REVIEWS_EVENT))
  } catch {
    // Local storage is unavailable — keep the in-memory demo working.
  }
}

export const upsertAiReview = (review: AiReview): AiReview[] => {
  const existing = loadAiReviews()
  const found = existing.some((item) => item.id === review.id)
  const next = found
    ? existing.map((item) => (item.id === review.id ? review : item))
    : [review, ...existing]
  saveAiReviews(next)
  return next
}

export const formatAiReviewDate = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

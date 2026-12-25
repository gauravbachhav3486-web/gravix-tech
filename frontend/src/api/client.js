const BASE_URL = 'http://127.0.0.1:8000';

export const DEMO_HEADER_ROLE = 'X-Demo-Role';
export const DEMO_HEADER_EMAIL = 'X-Demo-User-Email';
export const DEMO_ACTOR_STORAGE_KEY = 'gravix_demo_actor';

export const DEMO_ACTORS = {
  PATIENT_AARAV: {
    role: 'PATIENT',
    email: 'aarav.kulkarni@gravixhealth.demo',
    label: 'Patient (Aarav Kulkarni)',
  },
  DOCTOR_PATIL: {
    role: 'DOCTOR',
    email: 'dr.patil@gravixhealth.demo',
    label: 'Doctor (Dr. R. Patil)',
  },
  DOCTOR_KULKARNI: {
    role: 'DOCTOR',
    email: 'dr.kulkarni@gravixhealth.demo',
    label: 'Doctor (Dr. S. Kulkarni)',
  },
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    email: 'admin@gravixhealth.demo',
    label: 'Super Admin',
  },
};

const DEFAULT_ACTOR = DEMO_ACTORS.PATIENT_AARAV;

function isValidActor(actor) {
  return Boolean(
    actor &&
      typeof actor === 'object' &&
      typeof actor.role === 'string' &&
      typeof actor.email === 'string' &&
      actor.role &&
      actor.email
  );
}

export function getActiveDemoActor() {
  if (typeof window === 'undefined') return { ...DEFAULT_ACTOR };

  try {
    const raw = window.localStorage.getItem(DEMO_ACTOR_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ACTOR };
    const parsed = JSON.parse(raw);
    if (isValidActor(parsed)) {
      return {
        role: parsed.role,
        email: parsed.email,
        label: parsed.label || `${parsed.role} (${parsed.email})`,
      };
    }
  } catch {
    // fall through to default
  }

  return { ...DEFAULT_ACTOR };
}

export function setActiveDemoActor(actor) {
  const next = isValidActor(actor)
    ? {
        role: actor.role,
        email: actor.email,
        label: actor.label || `${actor.role} (${actor.email})`,
      }
    : { ...DEFAULT_ACTOR };

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(DEMO_ACTOR_STORAGE_KEY, JSON.stringify(next));
  }

  return next;
}

export function getDemoAuthHeaders(actor = getActiveDemoActor()) {
  const active = isValidActor(actor) ? actor : getActiveDemoActor();
  return {
    [DEMO_HEADER_ROLE]: active.role,
    [DEMO_HEADER_EMAIL]: active.email,
  };
}

function normalizeErrorValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeErrorValue(item)).filter(Boolean).join(' ');
  }
  if (value && typeof value === 'object') {
    return parseDrfError(value);
  }
  if (value == null) return '';
  return String(value);
}

export function parseDrfError(payload, fallback = 'Request failed.') {
  if (payload == null) return fallback;

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    return trimmed || fallback;
  }

  if (Array.isArray(payload)) {
    const message = payload.map((item) => normalizeErrorValue(item)).filter(Boolean).join(' ');
    return message || fallback;
  }

  if (typeof payload !== 'object') {
    return String(payload) || fallback;
  }

  if (typeof payload.detail === 'string' && payload.detail.trim()) {
    return payload.detail.trim();
  }
  if (Array.isArray(payload.detail)) {
    const detail = payload.detail.map((item) => normalizeErrorValue(item)).filter(Boolean).join(' ');
    if (detail) return detail;
  }

  const fieldMessages = Object.entries(payload)
    .filter(([key]) => key !== 'detail')
    .map(([field, value]) => {
      const message = normalizeErrorValue(value);
      if (!message) return '';
      return field === 'non_field_errors' ? message : `${field}: ${message}`;
    })
    .filter(Boolean);

  if (fieldMessages.length > 0) {
    return fieldMessages.join('\n');
  }

  return fallback;
}

export async function parseResponseError(response) {
  const fallback = `Request failed (${response.status})`;
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      const data = await response.json();
      return parseDrfError(data, fallback);
    } catch {
      return fallback;
    }
  }

  try {
    const text = await response.text();
    return parseDrfError(text, fallback);
  } catch {
    return fallback;
  }
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_URL}${normalizedPath}`;
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    actor = getActiveDemoActor(),
    signal,
  } = options;

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const finalHeaders = {
    ...getDemoAuthHeaders(actor),
    ...headers,
  };

  if (body !== undefined && !isFormData && !finalHeaders['Content-Type']) {
    finalHeaders['Content-Type'] = 'application/json';
  }

  const response = await fetch(buildApiUrl(path), {
    method,
    headers: finalHeaders,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const message = await parseResponseError(response);
    const error = new Error(message);
    error.status = response.status;
    error.response = response;
    throw error;
  }

  if (response.status === 204) return null;

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }

  return response.text();
}

export async function fetchProtectedBlob(path, options = {}) {
  const { actor = getActiveDemoActor(), signal, headers = {} } = options;
  const response = await fetch(buildApiUrl(path), {
    method: 'GET',
    headers: {
      ...getDemoAuthHeaders(actor),
      ...headers,
    },
    signal,
  });

  if (!response.ok) {
    const message = await parseResponseError(response);
    const error = new Error(message);
    error.status = response.status;
    error.response = response;
    throw error;
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export { BASE_URL };

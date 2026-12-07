const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:8000/api').replace(/\/+$/, '')
export const API = apiBase.endsWith('/api') ? apiBase : `${apiBase}/api`

const TOKEN_KEY = 'sr_token'
export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

function readableDetail(detail) {
  if (!detail) return 'Something went wrong. Please try again.'
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((d) => (d.msg || '').replace(/^Value error, /, '')).filter(Boolean).join('. ') || 'Please check the form and try again.'
  return 'Something went wrong. Please try again.'
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const token = auth ? getToken() : null
  let res
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
  } catch {
    throw new ApiError("Can't reach the SurplusReach server. Check that the backend is running.", 0)
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    throw new ApiError(readableDetail(data.detail), res.status)
  }
  return data
}

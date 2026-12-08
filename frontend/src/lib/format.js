// All times in the app are shown in India Standard Time, whatever the device clock says. The server stores UTC.
export const TZ = 'Asia/Kolkata'
const IST_OFFSET = 330 * 60000
export const istDayKey = (d) => new Date(new Date(d).getTime() + IST_OFFSET).toISOString().slice(0, 10)
export const istInputToISO = (v) => new Date(`${v}:00+05:30`).toISOString()

export const pretty = (v) => (v ? String(v).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '')
export const initials = (name = '?') => name.split(/\s+/).filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?'
export const firstName = (name = '') => name.split(/\s+/)[0] || 'there'

export const FOOD_EMOJI = { 'cooked meal': '🍲', 'raw produce': '🥬', bakery: '🥐', packaged: '🥫' }
export const FOOD_TONE = { 'cooked meal': 'tone-amber', 'raw produce': 'tone-green', bakery: 'tone-sand', packaged: 'tone-sky' }
export const foodEmoji = (t) => FOOD_EMOJI[t] || '🍽️'
export const foodTone = (t) => FOOD_TONE[t] || 'tone-green'
export const DIET = { veg: 'Vegetarian', vegan: 'Vegan', 'non-veg': 'Non-veg' }

export const STATUS_LABEL = {
  available: 'Available', claimed: 'Reserved', assigned: 'Volunteer assigned', in_transit: 'On the way',
  completed: 'Delivered', expired: 'Expired', cancelled: 'Cancelled',
}
export const statusLabel = (s) => STATUS_LABEL[s] || pretty(s)

export function msLeft(iso) { return new Date(iso).getTime() - Date.now() }
export function timeLeft(iso) {
  const ms = msLeft(iso)
  if (ms <= 0) return 'Expired'
  const mins = Math.floor(ms / 60000)
  if (mins < 60) return `${mins}m left`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h ${mins % 60}m left`
  return `${Math.floor(h / 24)}d ${h % 24}h left`
}
export const isUrgent = (iso, hours = 2) => { const ms = msLeft(iso); return ms > 0 && ms < hours * 3600000 }

export function relTime(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`
  return new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: TZ })
}

export const greeting = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }).format(new Date())) % 24; return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
export const todayLabel = () => new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })
export const shortDate = (iso) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })
export const dateTime = (iso) => `${new Date(iso).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ })} IST`

/** Value for a datetime-local input showing the given moment as IST wall-clock time. */
export function toLocalInput(date) {
  return new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 16)
}

export function haversine(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null
  const R = 6371, rad = (x) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
export const formatKm = (km) => (km == null ? '' : km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`)
export const num = (n) => Number(n || 0).toLocaleString('en')
export const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null)

// OpenStreetMap directions deep link; route calculation is handled by OSRM in-app.
export const mapsDirections = ({ from, to }) => {
  if (from && typeof from !== 'string' && to && typeof to !== 'string') {
    const route = `${from.lat},${from.lng};${to.lat},${to.lng}`
    return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${encodeURIComponent(route)}`
  }
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(typeof to === 'string' ? to : `${to.lat},${to.lng}`)}`
}
export const placeOf = (o) => (o?.lat != null && o?.lng != null ? { lat: Number(o.lat), lng: Number(o.lng) } : null)

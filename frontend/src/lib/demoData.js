import { TZ, istDayKey } from './format'

// Sample data for the "preview workspace" so the whole product can be explored without a backend.
const H = 3600000
const ago = (ms) => new Date(Date.now() - ms).toISOString()
const ahead = (ms) => new Date(Date.now() + ms).toISOString()

export const DEMO_USERS = {
  donor: { id: 11, name: 'Meera Rao', email: 'meera@juniperco.in', role: 'donor', organization_name: 'Juniper & Co.', is_verified: true, address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, demo: true },
  ngo: { id: 21, name: 'Asha Menon', email: 'asha@secondharvest.org', role: 'ngo', organization_name: 'Second Harvest Collective', is_verified: true, address: '22 Brigade Road, Bengaluru', lat: 12.9719, lng: 77.6077, demo: true },
  volunteer: { id: 31, name: 'Jordan Davis', email: 'jordan@volunteers.org', role: 'volunteer', is_verified: true, address: 'Koramangala, Bengaluru', lat: 12.9352, lng: 77.6245, demo: true },
  admin: { id: 41, name: 'Platform Admin', email: 'admin@surplusreach.org', role: 'admin', is_verified: true, demo: true },
}

const base = { preparation_time: null, created_at: ago(5 * H) }
const don = (o) => ({ ...base, ...o })

export function demoDonations() {
  return [
    don({ id: 1, donor_id: 11, donor_name: 'Juniper & Co.', food_name: 'Harvest table lunch', food_type: 'cooked meal', quantity: 42, unit: 'meals', dietary_info: 'veg', expiry_time: ahead(1.5 * H), pickup_address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, storage_notes: 'Kept hot in insulated trays. Collect within 90 minutes.', status: 'available' }),
    don({ id: 2, donor_id: 12, donor_name: 'Green Basket Market', food_name: 'Seasonal produce boxes', food_type: 'raw produce', quantity: 28, unit: 'kg', dietary_info: 'vegan', expiry_time: ahead(9 * H), pickup_address: '88 Indiranagar 100 Ft Rd, Bengaluru', lat: 12.9784, lng: 77.6408, storage_notes: 'Cool, dry storage. Bring crates.', status: 'available' }),
    don({ id: 3, donor_id: 13, donor_name: 'Daily Loaf Bakery', food_name: 'Fresh sourdough and pastries', food_type: 'bakery', quantity: 36, unit: 'items', dietary_info: 'veg', expiry_time: ahead(7 * H), pickup_address: '5 Residency Road, Bengaluru', lat: 12.9667, lng: 77.6002, storage_notes: 'Room temperature. Contains gluten, dairy and nuts.', status: 'available' }),
    don({ id: 4, donor_id: 14, donor_name: 'Common Ground Grocers', food_name: 'Sealed pantry essentials', food_type: 'packaged', quantity: 18, unit: 'boxes', dietary_info: 'vegan', expiry_time: ahead(26 * H), pickup_address: '22 MG Road, Bengaluru', lat: 12.9746, lng: 77.6101, storage_notes: 'Unopened. Best-before labels attached.', status: 'available' }),
    don({ id: 5, donor_id: 11, donor_name: 'Juniper & Co.', food_name: 'Veg biryani trays', food_type: 'cooked meal', quantity: 60, unit: 'meals', dietary_info: 'veg', expiry_time: ahead(3 * H), pickup_address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, storage_notes: 'Sealed trays.', status: 'claimed', pickup_code: '482913' }),
    don({ id: 6, donor_id: 11, donor_name: 'Juniper & Co.', food_name: 'Evening snack boxes', food_type: 'packaged', quantity: 30, unit: 'boxes', dietary_info: 'veg', expiry_time: ahead(20 * H), pickup_address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, storage_notes: '', status: 'in_transit', pickup_code: '730216', created_at: ago(8 * H) }),
    don({ id: 7, donor_id: 11, donor_name: 'Juniper & Co.', food_name: 'Wedding dinner surplus', food_type: 'cooked meal', quantity: 120, unit: 'meals', dietary_info: 'non-veg', expiry_time: ago(20 * H), pickup_address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, storage_notes: '', status: 'completed', created_at: ago(30 * H) }),
    don({ id: 8, donor_id: 11, donor_name: 'Juniper & Co.', food_name: 'Breakfast idlis', food_type: 'cooked meal', quantity: 80, unit: 'meals', dietary_info: 'vegan', expiry_time: ago(70 * H), pickup_address: '14 Church Street, Bengaluru', lat: 12.9753, lng: 77.6068, storage_notes: '', status: 'completed', created_at: ago(76 * H) }),
    don({ id: 9, donor_id: 12, donor_name: 'Green Basket Market', food_name: 'Leafy greens crates', food_type: 'raw produce', quantity: 35, unit: 'kg', dietary_info: 'vegan', expiry_time: ago(45 * H), pickup_address: '88 Indiranagar 100 Ft Rd, Bengaluru', lat: 12.9784, lng: 77.6408, storage_notes: '', status: 'completed', created_at: ago(52 * H) }),
    don({ id: 10, donor_id: 13, donor_name: 'Daily Loaf Bakery', food_name: 'Day-old bread', food_type: 'bakery', quantity: 50, unit: 'items', dietary_info: 'veg', expiry_time: ago(110 * H), pickup_address: '5 Residency Road, Bengaluru', lat: 12.9667, lng: 77.6002, storage_notes: '', status: 'completed', created_at: ago(120 * H) }),
    don({ id: 11, donor_id: 14, donor_name: 'Common Ground Grocers', food_name: 'Rice and lentil packs', food_type: 'packaged', quantity: 20, unit: 'boxes', dietary_info: 'vegan', expiry_time: ahead(30 * H), pickup_address: '22 MG Road, Bengaluru', lat: 12.9746, lng: 77.6101, storage_notes: '', status: 'claimed', pickup_code: '115902' }),
  ]
}

export function demoClaims(donations) {
  const d = (id) => donations.find((x) => x.id === id)
  const ngo = { ngo_id: 21, ngo_name: 'Second Harvest Collective', ngo_address: '22 Brigade Road, Bengaluru', ngo_lat: 12.9719, ngo_lng: 77.6077 }
  const other = { ngo_id: 22, ngo_name: 'Community Table', ngo_address: '9 Richmond Road, Bengaluru', ngo_lat: 12.9663, ngo_lng: 77.5985 }
  const vol = { volunteer_id: 31, volunteer_name: 'Jordan Davis' }
  const mk = (id, donation_id, who, v, status, claimedAgo, deliveredAgo) => ({ id, donation_id, ...who, ...(v || { volunteer_id: null, volunteer_name: null }), status, notes: null, claimed_at: ago(claimedAgo), delivered_at: deliveredAgo ? ago(deliveredAgo) : null, donation: d(donation_id) })
  return [
    mk(101, 5, ngo, null, 'claimed', 0.5 * H),
    mk(102, 6, ngo, vol, 'in_transit', 2 * H),
    mk(103, 7, ngo, vol, 'completed', 26 * H, 20 * H),
    mk(104, 8, ngo, vol, 'completed', 78 * H, 71 * H),
    mk(105, 9, ngo, vol, 'completed', 50 * H, 45 * H),
    mk(106, 10, ngo, vol, 'completed', 118 * H, 110 * H),
    mk(107, 11, other, null, 'claimed', 1 * H),
  ]
}

export function demoUsersList() {
  const u = (id, name, email, role, extra = {}) => ({ id, name, email, role, is_verified: role !== 'ngo', organization_name: null, created_at: ago((id % 9 + 1) * 24 * H), ...extra })
  return [
    u(21, 'Asha Menon', 'asha@secondharvest.org', 'ngo', { organization_name: 'Second Harvest Collective', is_verified: true }),
    u(22, 'Daniel Thomas', 'daniel@communitytable.org', 'ngo', { organization_name: 'Community Table', is_verified: false }),
    u(23, 'Fatima Khan', 'fatima@ashafoundation.org', 'ngo', { organization_name: 'Asha Foundation', is_verified: false }),
    u(11, 'Meera Rao', 'meera@juniperco.in', 'donor', { organization_name: 'Juniper & Co.' }),
    u(12, 'Rohan Shetty', 'rohan@greenbasket.in', 'donor', { organization_name: 'Green Basket Market' }),
    u(13, 'Lena Fernandes', 'lena@dailyloaf.in', 'donor', { organization_name: 'Daily Loaf Bakery' }),
    u(14, 'Kiran Patel', 'kiran@commonground.in', 'donor', { organization_name: 'Common Ground Grocers' }),
    u(31, 'Jordan Davis', 'jordan@volunteers.org', 'volunteer'),
    u(32, 'Sneha Iyer', 'sneha@volunteers.org', 'volunteer'),
    u(41, 'Platform Admin', 'admin@surplusreach.org', 'admin'),
  ]
}

export const demoAudit = () => [
  { id: 1, actor_name: 'Jordan Davis', action: 'claim.pickup_verified', entity_type: 'claim', entity_id: 102, created_at: ago(0.4 * H) },
  { id: 2, actor_name: 'Second Harvest Collective', action: 'claim.created', entity_type: 'claim', entity_id: 101, created_at: ago(0.5 * H) },
  { id: 3, actor_name: 'Community Table', action: 'claim.created', entity_type: 'claim', entity_id: 107, created_at: ago(1 * H) },
  { id: 4, actor_name: 'Meera Rao', action: 'donation.created', entity_type: 'donation', entity_id: 1, created_at: ago(5 * H) },
  { id: 5, actor_name: 'Platform Admin', action: 'ngo.verified', entity_type: 'user', entity_id: 21, created_at: ago(30 * H) },
]

export function demoNotifications(role) {
  const n = (id, kind, message, mins, read = false) => ({ id, kind, message, read_status: read, created_at: ago(mins * 60000) })
  if (role === 'donor') return [n(1, 'claim', 'Second Harvest Collective reserved "Veg biryani trays". Share the handover code with the volunteer at pickup.', 30), n(2, 'pickup', 'Jordan Davis collected "Evening snack boxes".', 24), n(3, 'delivery', 'Your donation "Wedding dinner surplus" reached Second Harvest Collective. Thank you!', 1200, true)]
  if (role === 'ngo') return [n(1, 'pickup', 'Evening snack boxes was collected and is on its way.', 24), n(2, 'delivery', 'Wedding dinner surplus was delivered. Thank you!', 1200, true)]
  if (role === 'volunteer') return [n(1, 'pickup', 'Second Harvest Collective assigned you a pickup: "Evening snack boxes".', 120), n(2, 'delivery', 'Thank you for delivering "Wedding dinner surplus".', 1200, true)]
  return [n(1, 'verification', 'Community Table registered and is waiting for verification.', 90), n(2, 'verification', 'Asha Foundation registered and is waiting for verification.', 300)]
}

const KG = { kg: 1, g: 0.001, meal: 0.35, meals: 0.35, portion: 0.35, portions: 0.35, item: 0.15, items: 0.15, box: 4, boxes: 4 }
const kgOf = (q, u) => Number(q) * (KG[(u || '').toLowerCase()] || 0)
const mealsOf = (q, u) => (['meal', 'meals', 'portion', 'portions'].includes((u || '').toLowerCase()) ? Math.floor(Number(q)) : Math.floor(kgOf(q, u) / 0.4))

/** Mirrors /api/analytics/summary so dashboards render the same way in preview mode. */
export function demoStats(role, user, donations, claims, users) {
  const mine = claims.filter((c) => role === 'ngo' ? c.ngo_id === user.id : role === 'volunteer' ? c.volunteer_id === user.id : role === 'donor' ? c.donation.donor_id === user.id : true)
  const done = mine.filter((c) => c.status === 'completed' && c.delivered_at)
  const days = Array.from({ length: 14 }, (_, i) => istDayKey(Date.now() - (13 - i) * 86400000))
  const series = days.map((key) => {
    const same = done.filter((c) => istDayKey(c.delivered_at) === key)
    return { date: key, label: new Date(`${key}T00:00:00+05:30`).toLocaleDateString('en', { weekday: 'short', timeZone: TZ }), kg: Math.round(same.reduce((s, c) => s + kgOf(c.donation.quantity, c.donation.unit), 0) * 10) / 10, meals: same.reduce((s, c) => s + mealsOf(c.donation.quantity, c.donation.unit), 0) }
  })
  const week = series.slice(7), prev = series.slice(0, 7)
  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0)
  const scoped = role === 'donor' ? donations.filter((d) => d.donor_id === user.id) : donations
  const dCounts = { available: 0, claimed: 0, in_transit: 0, completed: 0, expired: 0 }
  scoped.forEach((d) => { dCounts[d.status] += 1 })
  const cCounts = { claimed: 0, assigned: 0, in_transit: 0, completed: 0, cancelled: 0 }
  mine.forEach((c) => { cCounts[c.status] += 1 })
  const out = {
    kg_rescued: Math.round(done.reduce((s, c) => s + kgOf(c.donation.quantity, c.donation.unit), 0) * 10) / 10,
    meals: done.reduce((s, c) => s + mealsOf(c.donation.quantity, c.donation.unit), 0),
    completed: done.length, active_pickups: mine.filter((c) => ['claimed', 'assigned', 'in_transit'].includes(c.status)).length,
    active_listings: dCounts.available, partners: role === 'admin' ? users.filter((u) => u.role !== 'admin').length : new Set(mine.map((c) => (role === 'donor' ? c.ngo_id : c.donation.donor_id))).size,
    week_kg: Math.round(sum(week, 'kg') * 10) / 10, week_meals: sum(week, 'meals'), prev_week_kg: Math.round(sum(prev, 'kg') * 10) / 10, prev_week_meals: sum(prev, 'meals'),
    series: week, donations: dCounts, claims: cCounts,
  }
  if (role === 'admin') { out.users = users.reduce((m, u) => ({ ...m, [u.role]: (m[u.role] || 0) + 1 }), {}); out.pending_ngos = users.filter((u) => u.role === 'ngo' && !u.is_verified).length }
  return out
}

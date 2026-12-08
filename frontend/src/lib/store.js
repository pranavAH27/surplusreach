import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { demoAudit, demoClaims, demoDonations, demoNotifications, demoStats, demoUsersList } from './demoData'

const EMPTY = { donations: [], claims: [], openTasks: [], volunteers: [], notifications: [], stats: null, users: [], audit: [] }
const POLL_MS = 30000
const NOTIFICATION_POLL_MS = 5000

function seedDemo(user) {
  const donations = demoDonations()
  return { donations, claims: demoClaims(donations), users: demoUsersList(), audit: demoAudit(), notifications: demoNotifications(user.role) }
}

/** Pick the parts of the demo data this role would be allowed to see (mirrors the API's permissions). */
function deriveDemo(raw, user) {
  const { role, id } = user
  const donations = role === 'donor' ? raw.donations.filter((d) => d.donor_id === id) : role === 'admin' ? raw.donations : raw.donations.filter((d) => d.status === 'available')
  const claims = raw.claims.filter((c) => (role === 'ngo' ? c.ngo_id === id : role === 'volunteer' ? c.volunteer_id === id : role === 'donor' ? c.donation.donor_id === id : true))
  return {
    donations, claims,
    openTasks: raw.claims.filter((c) => c.status === 'claimed' && !c.volunteer_id),
    volunteers: raw.users.filter((u) => u.role === 'volunteer'),
    notifications: raw.notifications, users: raw.users, audit: raw.audit,
    stats: demoStats(role, user, raw.donations, raw.claims, raw.users),
  }
}

export function useStore({ user, notify }) {
  const demo = Boolean(user.demo)
  const role = user.role
  const [raw, setRaw] = useState(() => (demo ? seedDemo(user) : null))
  const [live, setLive] = useState(EMPTY)
  const [state, setState] = useState({ loading: !demo, error: '', connected: demo ? false : null })
  const knownNotificationIds = useRef(null)

  const refreshNotifications = useCallback(async () => {
    if (demo) return
    try {
      const notifications = await api('/notifications')
      const known = knownNotificationIds.current
      if (known) {
        const newestDonation = notifications.find((n) => n.kind === 'donation' && !known.has(n.id))
        if (newestDonation) notify(newestDonation.message)
      }
      knownNotificationIds.current = new Set(notifications.map((n) => n.id))
      setLive((prev) => ({ ...prev, notifications }))
    } catch { /* The regular refresh will surface connection errors if the API is down. */ }
  }, [demo, notify])

  const refresh = useCallback(async () => {
    if (demo) return
    const jobs = {
      claims: api('/claims'), stats: api('/analytics/summary'),
      ...(role !== 'volunteer' ? { donations: api('/donations') } : {}),
      ...(role === 'volunteer' ? { openTasks: api('/pickups/available') } : {}),
      ...(role === 'ngo' ? { volunteers: api('/volunteers') } : {}),
      ...(role === 'admin' ? { users: api('/admin/users'), audit: api('/admin/audit') } : {}),
    }
    const keys = Object.keys(jobs)
    const results = await Promise.allSettled(Object.values(jobs))
    const next = {}
    results.forEach((r, i) => { if (r.status === 'fulfilled') next[keys[i]] = r.value })
    setLive((prev) => ({ ...prev, ...next }))
    const failed = results.find((r) => r.status === 'rejected')
    setState({ loading: false, error: Object.keys(next).length === 0 ? failed?.reason?.message || '' : '', connected: Object.keys(next).length > 0 })
    await refreshNotifications()
  }, [demo, role, refreshNotifications])

  useEffect(() => {
    if (demo) return
    refresh()
    refreshNotifications()
    const tick = () => { if (document.visibilityState === 'visible') refresh() }
    const notificationTick = () => { if (document.visibilityState === 'visible') refreshNotifications() }
    const timer = setInterval(tick, POLL_MS)
    const notificationTimer = setInterval(notificationTick, NOTIFICATION_POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); clearInterval(notificationTimer); document.removeEventListener('visibilitychange', tick) }
  }, [demo, refresh, refreshNotifications])

  const view = useMemo(() => (demo ? deriveDemo(raw, user) : live), [demo, raw, live, user])

  // Run an API call, refresh, and report success or the server's message
  const run = async (fn, success) => {
    try { const out = await fn(); await refresh(); if (success) notify(success); return out ?? true } catch (e) { notify(e.message, 'error'); return false }
  }
  const patchDemo = (fn, success) => { setRaw((r) => fn(r)); if (success) notify(success); return true }
  const setClaim = (r, id, patch, donationPatch) => {
    const claims = r.claims.map((c) => (c.id === id ? { ...c, ...patch, donation: donationPatch ? { ...c.donation, ...donationPatch } : c.donation } : c))
    const target = claims.find((c) => c.id === id)
    return { ...r, claims, donations: donationPatch ? r.donations.map((d) => (d.id === target.donation_id ? { ...d, ...donationPatch } : d)) : r.donations }
  }
  const addNote = (r, message, kind = 'info') => ({ ...r, notifications: [{ id: Date.now() + Math.random(), kind, message, read_status: false, created_at: new Date().toISOString() }, ...r.notifications] })
  const claimOf = (id) => (demo ? raw.claims : view.claims).find((c) => c.id === id)

  const actions = {
    refresh,
    createDonation: (data) => demo
      ? patchDemo((r) => ({ ...r, donations: [{ ...data, id: Date.now(), donor_id: user.id, donor_name: user.organization_name || user.name, status: 'available', created_at: new Date().toISOString() }, ...r.donations] }), 'Your donation is live. NGOs nearby can see it now.')
      : run(() => api('/donations', { method: 'POST', body: data }), 'Your donation is live. NGOs nearby can see it now.'),
    updateDonation: (id, data) => demo
      ? patchDemo((r) => ({ ...r, donations: r.donations.map((d) => (d.id === id ? { ...d, ...data } : d)) }), 'Donation updated.')
      : run(() => api(`/donations/${id}`, { method: 'PUT', body: data }), 'Donation updated.'),
    deleteDonation: (id) => demo
      ? patchDemo((r) => ({ ...r, donations: r.donations.filter((d) => d.id !== id) }), 'Donation removed.')
      : run(() => api(`/donations/${id}`, { method: 'DELETE' }), 'Donation removed.'),

    reserve: (item) => {
      if (!demo) return run(() => api(`/claims?donation_id=${item.id}`, { method: 'POST' }), `Reserved "${item.food_name}". Volunteers can now pick it up.`)
      return patchDemo((r) => {
        const claim = { id: Date.now(), donation_id: item.id, ngo_id: user.id, ngo_name: user.organization_name, ngo_address: user.address, ngo_lat: user.lat, ngo_lng: user.lng, volunteer_id: null, volunteer_name: null, status: 'claimed', notes: null, claimed_at: new Date().toISOString(), delivered_at: null, donation: { ...item, status: 'claimed', pickup_code: String(Math.floor(100000 + Math.random() * 900000)) } }
        return { ...r, claims: [claim, ...r.claims], donations: r.donations.map((d) => (d.id === item.id ? claim.donation : d)) }
      }, `Reserved "${item.food_name}". Volunteers can now pick it up.`)
    },
    assignVolunteer: (claim, volunteerId) => demo
      ? patchDemo((r) => setClaim(r, claim.id, { volunteer_id: volunteerId, volunteer_name: r.users.find((u) => u.id === volunteerId)?.name, status: 'assigned' }), 'Volunteer assigned.')
      : run(() => api(`/claims/${claim.id}/assign`, { method: 'PATCH', body: { volunteer_id: volunteerId } }), 'Volunteer assigned.'),
    acceptTask: (claim) => demo
      ? patchDemo((r) => setClaim(r, claim.id, { volunteer_id: user.id, volunteer_name: user.name, status: 'assigned' }), 'Pickup accepted. It is now in your pickups.')
      : run(() => api(`/claims/${claim.id}/accept`, { method: 'POST' }), 'Pickup accepted. It is now in your pickups.'),
    cancelClaim: (claim) => demo
      ? patchDemo((r) => { const next = setClaim(r, claim.id, { status: 'cancelled' }, { status: 'available', pickup_code: null }); return next }, 'Reservation cancelled. The food is available again.')
      : run(() => api(`/claims/${claim.id}`, { method: 'DELETE' }), 'Reservation cancelled. The food is available again.'),
    revealCode: async (claim) => {
      if (demo) return claimOf(claim.id)?.donation.pickup_code || '000000'
      try { return (await api(`/donations/${claim.donation_id}/pickup-code`, { method: 'POST' })).pickup_code } catch (e) { notify(e.message, 'error'); return null }
    },
    verifyPickup: (claim, code) => {
      if (!demo) return run(() => api(`/claims/${claim.id}/pickup`, { method: 'POST', body: { code } }), 'Code verified. Safe travels!')
      if (code.trim() !== claimOf(claim.id)?.donation.pickup_code) { notify("That code doesn't match. Check it with the donor.", 'error'); return false }
      return patchDemo((r) => setClaim(r, claim.id, { status: 'in_transit' }, { status: 'in_transit' }), 'Code verified. Safe travels!')
    },
    confirmDelivery: (claim) => demo
      ? patchDemo((r) => addNote(setClaim(r, claim.id, { status: 'completed', delivered_at: new Date().toISOString() }, { status: 'completed' }), 'Delivery confirmed. Thank you!', 'delivery'), 'Delivery confirmed. Thank you for making it count.')
      : run(() => api(`/claims/${claim.id}/deliver`, { method: 'POST' }), 'Delivery confirmed. Thank you for making it count.'),

    markAllRead: async () => {
      if (demo) return patchDemo((r) => ({ ...r, notifications: r.notifications.map((n) => ({ ...n, read_status: true })) }))
      setLive((l) => ({ ...l, notifications: l.notifications.map((n) => ({ ...n, read_status: true })) }))
      try { await api('/notifications/read-all', { method: 'POST' }) } catch { /* next poll restores the truth */ }
    },
    createAdmin: (data) => demo
      ? patchDemo((r) => ({ ...r, users: [{ id: Date.now(), name: data.name, email: data.email, role: 'admin', is_verified: true, organization_name: null, created_at: new Date().toISOString() }, ...r.users] }), 'Administrator added.')
      : run(() => api('/admin/admins', { method: 'POST', body: data }), 'Administrator added.'),
    deleteUser: (u) => demo
      ? patchDemo((r) => ({ ...r, users: r.users.filter((x) => x.id !== u.id), donations: r.donations.filter((d) => d.donor_id !== u.id), claims: r.claims.filter((c) => c.ngo_id !== u.id && c.donation.donor_id !== u.id).map((c) => (c.volunteer_id === u.id ? { ...c, volunteer_id: null, volunteer_name: null, status: 'claimed' } : c)) }), 'Account deleted.')
      : run(() => api(`/admin/users/${u.id}`, { method: 'DELETE' }), 'Account deleted.'),
    setNgoVerified: (id, verified) => demo
      ? patchDemo((r) => ({ ...r, users: r.users.map((u) => (u.id === id ? { ...u, is_verified: verified } : u)) }), verified ? 'Organisation verified.' : 'Verification removed.')
      : run(() => api(`/admin/users/${id}/${verified ? 'verify' : 'unverify'}`, { method: 'PATCH' }), verified ? 'Organisation verified.' : 'Verification removed.'),
  }

  return { ...view, ...state, demo, actions }
}

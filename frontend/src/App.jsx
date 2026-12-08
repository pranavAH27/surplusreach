import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Building2, CheckCheck, ClipboardList, Compass, Inbox, LayoutDashboard, LogOut, Menu, MessageCircle, Package, ScrollText, Search, Sparkles, Truck, UserRound, Users, WifiOff, X } from 'lucide-react'
import Auth from './components/Auth'
import Brand from './components/Brand'
import Overview from './components/Overview'
import Discover from './components/Discover'
import Listings from './components/Listings'
import ListingModal from './components/ListingModal'
import Pickups, { Tasks } from './components/Pickups'
import { Audit, UsersPage, Verification } from './components/Admin'
import Chat from './components/Chat'
import Profile from './components/Profile'
import PushAlerts from './components/PushAlerts'
import { Avatar, Notice, Toasts } from './components/ui'
import { api, setToken, setUnauthorizedHandler } from './lib/api'
import { fbSignOut } from './lib/firebase'
import { relTime, pretty } from './lib/format'
import { useOpenStreetMap, useUserLocation } from './lib/maps'
import { useStore } from './lib/store'

const NAV = {
  donor: [['overview', 'Overview', LayoutDashboard], ['listings', 'My listings', Package], ['pickups', 'Pickups', Truck]],
  ngo: [['overview', 'Overview', LayoutDashboard], ['find', 'Find food', Search], ['pickups', 'Pickups', Truck]],
  volunteer: [['overview', 'Overview', LayoutDashboard], ['tasks', 'Open tasks', Inbox], ['pickups', 'My pickups', Compass]],
  admin: [['overview', 'Overview', LayoutDashboard], ['verification', 'NGO verification', Building2], ['donations', 'Donations', ClipboardList], ['users', 'Members', Users], ['audit', 'Audit trail', ScrollText]],
}
const ROLE_LABEL = { donor: 'Donor', ngo: 'NGO', volunteer: 'Volunteer', admin: 'Administrator' }

function loadUser() { try { const u = JSON.parse(localStorage.getItem('sr_user')); return u && !u.demo ? u : null } catch { return null } }

function Bell_({ store }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const unread = store.notifications.filter((n) => !n.read_status).length
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn bell-btn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}><Bell size={20} />{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}</button>
      {open && (
        <div className="bell-panel">
          <div className="bell-head"><b>Notifications</b>{unread > 0 && <button className="link-btn inline" onClick={store.actions.markAllRead}><CheckCheck size={15} />Mark all read</button>}</div>
          {store.notifications.length === 0 ? <p className="bell-empty">You are all caught up.</p> : (
            <ul>{store.notifications.slice(0, 12).map((n) => <li key={n.id} className={n.read_status ? '' : 'unread'}><i /><span>{n.message}<small>{relTime(n.created_at)}</small></span></li>)}</ul>
          )}
        </div>
      )}
    </div>
  )
}

function Workspace({ user, setUser, signOut, notify }) {
  const [tab, setTab] = useState('overview')
  const [menu, setMenu] = useState(false)
  const [chat, setChat] = useState(false)
  const [profile, setProfile] = useState(false)
  const [listing, setListing] = useState(null) // null | 'new' | donation
  const maps = useOpenStreetMap()
  const geo = useUserLocation(user)
  const store = useStore({ user, notify })
  const nav = NAV[user.role]
  const go = (id) => { setTab(id); setMenu(false); window.scrollTo({ top: 0 }); store.actions.refresh() }

  const badge = { pickups: store.claims.filter((c) => ['claimed', 'assigned', 'in_transit'].includes(c.status)).length, tasks: store.openTasks.length, verification: store.users.filter((u) => u.role === 'ngo' && !u.is_verified).length }

  const saveProfile = async (body) => {
    try {
      const next = user.demo ? { ...user, ...body } : await api('/auth/me', { method: 'PATCH', body })
      setUser(next); notify('Profile saved.'); return true
    } catch (e) { notify(e.message, 'error'); return false }
  }
  const saveListing = (body) => (listing && listing !== 'new' ? store.actions.updateDonation(listing.id, body) : store.actions.createDonation(body))

  const page = {
    overview: <Overview user={user} store={store} setTab={go} openListing={() => setListing('new')} openProfile={() => setProfile(true)} />,
    listings: <Listings user={user} store={store} onCreate={() => setListing('new')} onEdit={setListing} />,
    donations: <Listings user={user} store={store} admin />,
    find: <Discover user={user} store={store} maps={maps} loc={geo.loc} geo={geo} notify={notify} />,
    pickups: <Pickups user={user} store={store} loc={geo.loc} />,
    tasks: <Tasks user={user} store={store} loc={geo.loc} />,
    verification: <Verification store={store} />,
    users: <UsersPage store={store} user={user} />,
    audit: <Audit store={store} />,
  }[tab]
  const unreadProfile = user.role !== 'admin'

  return (
    <div className="shell">
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="sidebar-top"><Brand light /><button className="icon-btn menu-close" aria-label="Close menu" onClick={() => setMenu(false)}><X size={20} /></button></div>
        <div className="workspace"><span className={`role-dot role-${user.role}`} /><div><b>{user.organization_name || user.name}</b><small>{ROLE_LABEL[user.role]}{user.demo ? ' · preview' : ''}</small></div></div>
        <nav aria-label="Main">
          {nav.map(([id, label, Icon]) => (
            <button key={id} className={`nav-item ${tab === id ? 'active' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
              <Icon size={20} /><span>{label}</span>{badge[id] > 0 && <em>{badge[id]}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-item" onClick={() => { setChat(true); setMenu(false) }}><Sparkles size={20} /><span>Ask the assistant</span></button>
          {unreadProfile && <button className="nav-item" onClick={() => { setProfile(true); setMenu(false) }}><UserRound size={20} /><span>Profile</span></button>}
          <button className="nav-item" onClick={signOut}><LogOut size={20} /><span>Sign out</span></button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-open" aria-label="Open menu" onClick={() => setMenu(true)}><Menu size={22} /></button>
          <div className="topbar-title">{nav.find((n) => n[0] === tab)?.[1]}</div>
          <div className="topbar-right">
            {user.demo && <span className="demo-pill">Preview mode</span>}
            {user.role === 'ngo' && user.is_verified && !user.demo && <PushAlerts notify={notify} />}
            <Bell_ store={store} />
            <button className="me" onClick={() => (unreadProfile ? setProfile(true) : null)} aria-label="Your profile"><Avatar name={user.name} size={36} /><span><b>{user.name}</b><small>{ROLE_LABEL[user.role]}</small></span></button>
          </div>
        </header>
        <main className="page" id="content">
          {store.error && <Notice tone="warn" icon={WifiOff} action={<button className="btn btn-soft btn-sm" onClick={store.actions.refresh}>Retry</button>}>{store.error}</Notice>}
          {page}
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {nav.slice(0, 5).map(([id, label, Icon]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => go(id)}><Icon size={22} /><span>{label.replace('NGO ', '').replace('My ', '')}</span>{badge[id] > 0 && <em>{badge[id]}</em>}</button>
        ))}
      </nav>

      <button className="chat-fab" onClick={() => setChat(true)} aria-label="Ask the assistant"><MessageCircle size={22} /><span>Ask assistant</span></button>
      {chat && <Chat user={user} onClose={() => setChat(false)} />}
      {profile && <Profile user={user} maps={maps} onSave={saveProfile} onClose={() => setProfile(false)} />}
      {listing && <ListingModal initial={listing === 'new' ? null : listing} user={user} maps={maps} notify={notify} onSave={saveListing} onClose={() => setListing(null)} />}
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(loadUser)
  const [toasts, setToasts] = useState([])
  const [checking, setChecking] = useState(Boolean(loadUser()))

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const notify = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, message, type }])
    setTimeout(() => dismiss(id), type === 'error' ? 6000 : 3500)
  }, [dismiss])

  const session = useCallback((u, token) => {
    setToken(token)
    if (u.demo) localStorage.removeItem('sr_user'); else localStorage.setItem('sr_user', JSON.stringify(u))
    setUser(u)
  }, [])
  const signOut = useCallback(async () => {
    setToken(null); localStorage.removeItem('sr_user'); sessionStorage.removeItem('sr_loc'); setUser(null)
    try { await fbSignOut() } catch { /* already signed out */ }
  }, [])
  const update = useCallback((u) => { if (!u.demo) localStorage.setItem('sr_user', JSON.stringify(u)); setUser(u) }, [])

  useEffect(() => { setUnauthorizedHandler(() => { signOut(); notify('Your session ended. Please sign in again.', 'error') }) }, [signOut, notify])
  useEffect(() => {
    if (!loadUser()) return
    api('/auth/me').then((u) => { update(u) }).catch(() => {}).finally(() => setChecking(false))
  }, [update])

  if (checking) return <div className="splash"><Brand /></div>
  return (
    <>
      {user ? <Workspace key={`${user.id}-${user.demo ? 'd' : 'l'}`} user={user} setUser={update} signOut={signOut} notify={notify} /> : <Auth onSession={session} notify={notify} />}
      <Toasts items={toasts} dismiss={dismiss} />
    </>
  )
}

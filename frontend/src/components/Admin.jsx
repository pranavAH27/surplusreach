import React, { useState } from 'react'
import { BadgeCheck, Building2, ScrollText, Search, ShieldPlus, Trash2, Users, X } from 'lucide-react'
import { Avatar, Empty, Modal, PageHead, Segmented } from './ui'
import { dateTime, pretty, shortDate } from '../lib/format'

const SearchBox = ({ value, onChange, placeholder }) => (
  <label className="search"><Search size={18} /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />{value && <button className="icon-btn" aria-label="Clear search" onClick={() => onChange('')}><X size={16} /></button>}</label>
)
const match = (u, q) => !q || `${u.name} ${u.email} ${u.organization_name || ''}`.toLowerCase().includes(q.toLowerCase())

export function Verification({ store }) {
  const [tab, setTab] = useState('pending')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(null)
  const ngos = store.users.filter((u) => u.role === 'ngo')
  const pending = ngos.filter((u) => !u.is_verified)
  const shown = (tab === 'pending' ? pending : tab === 'verified' ? ngos.filter((u) => u.is_verified) : ngos).filter((u) => match(u, q))
  const toggle = async (u, verified) => { setBusy(u.id); await store.actions.setNgoVerified(u.id, verified); setBusy(null) }
  return (
    <>
      <PageHead title="NGO verification" text="Verified organisations can reserve donations. Check each one before approving." />
      <div className="toolbar-line">
        <Segmented label="Filter organisations" value={tab} onChange={setTab} options={[['pending', 'Waiting', pending.length], ['verified', 'Verified', ngos.length - pending.length], ['all', 'All', ngos.length]]} />
        <SearchBox value={q} onChange={setQ} placeholder="Search organisations" />
      </div>
      {shown.length === 0 ? <div className="card"><Empty icon={Building2} title={tab === 'pending' ? 'No organisations are waiting' : 'No organisations found'} text={tab === 'pending' ? 'New NGO sign-ups will appear here for review.' : 'Try a different search.'} /></div> : (
        <ul className="rows">
          {shown.map((u) => (
            <li key={u.id} className="row-card">
              <Avatar name={u.organization_name || u.name} size={44} />
              <div className="row-main"><b>{u.organization_name || u.name}</b><small>{u.name} · {u.email}</small><small className="row-addr">Joined {shortDate(u.created_at || new Date())}{u.address ? ` · ${u.address}` : ''}</small></div>
              <div className="row-side"><span className={`tag ${u.is_verified ? 'tag-completed' : 'tag-claimed'}`}>{u.is_verified ? 'Verified' : 'Waiting for review'}</span></div>
              <div className="row-actions">
                {u.is_verified
                  ? <button className="btn btn-quiet btn-sm" disabled={busy === u.id} onClick={() => toggle(u, false)}>Remove verification</button>
                  : <button className="btn btn-primary btn-sm" disabled={busy === u.id} onClick={() => toggle(u, true)}><BadgeCheck size={16} />Verify</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function AddAdmin({ store, onClose }) {
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => { e.preventDefault(); setBusy(true); const ok = await store.actions.createAdmin({ ...f, email: f.email.trim() }); setBusy(false); if (ok) onClose() }
  return (
    <Modal title="Add an administrator" subtitle="They can sign in straight away with this email and password." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="field-label">Full name</span><input required minLength={2} value={f.name} onChange={set('name')} autoFocus /></label>
        <label className="field"><span className="field-label">Email address</span><input type="email" required value={f.email} onChange={set('email')} placeholder="name@surplusreach.com" /></label>
        <label className="field"><span className="field-label">Password <button type="button" className="link-btn inline" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></span><input type={show ? 'text' : 'password'} required minLength={8} maxLength={72} value={f.password} onChange={set('password')} placeholder="At least 8 characters" autoComplete="new-password" /></label>
        <div className="modal-actions"><button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}><ShieldPlus size={17} />{busy ? 'Adding…' : 'Add administrator'}</button></div>
      </form>
    </Modal>
  )
}

const MAX_ADMINS = 2

export function UsersPage({ store, user }) {
  const [role, setRole] = useState('all')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(null)
  const users = store.users
  const count = (r) => users.filter((u) => u.role === r).length
  const shown = users.filter((u) => (role === 'all' || u.role === role) && match(u, q))
  const admins = count('admin')
  const remove = async (u) => { setBusy(u.id); await store.actions.deleteUser(u); setBusy(null); setConfirm(null) }
  return (
    <>
      <PageHead title="Members" text="Everyone who has joined the network. Deleting an account also removes its listings and releases any pickups it was part of.">
        <button className="btn btn-primary" disabled={admins >= MAX_ADMINS} title={admins >= MAX_ADMINS ? 'Delete an administrator to add another' : undefined} onClick={() => setAdding(true)}><ShieldPlus size={18} /> Add administrator <span className="btn-count">{admins}/{MAX_ADMINS}</span></button>
      </PageHead>
      <div className="toolbar-line">
        <Segmented label="Filter by role" value={role} onChange={setRole} options={[['all', 'All', users.length], ['donor', 'Donors', count('donor')], ['ngo', 'NGOs', count('ngo')], ['volunteer', 'Volunteers', count('volunteer')], ['admin', 'Admins', admins]]} />
        <SearchBox value={q} onChange={setQ} placeholder="Search by name or email" />
      </div>
      {shown.length === 0 ? <div className="card"><Empty icon={Users} title="No members found" text="Try a different filter or search." /></div> : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td><div className="who"><Avatar name={u.name} /><span><b>{u.organization_name || u.name}{u.id === user.id && <em className="you">You</em>}</b><small>{u.organization_name ? `${u.name} · ` : ''}{u.email}</small></span></div></td>
                  <td><span className={`role-pill role-${u.role}`}>{pretty(u.role)}</span></td>
                  <td>{u.role === 'ngo' ? <span className={`tag ${u.is_verified ? 'tag-completed' : 'tag-claimed'}`}>{u.is_verified ? 'Verified' : 'Waiting'}</span> : <span className="faint">Active</span>}</td>
                  <td className="faint">{shortDate(u.created_at || new Date())}</td>
                  <td className="td-actions">
                    {u.id === user.id ? null : confirm === u.id ? (
                      <span className="inline-confirm"><span className="faint">Delete {u.name}?</span><button className="btn btn-danger btn-sm" disabled={busy === u.id} onClick={() => remove(u)}>Delete</button><button className="btn btn-quiet btn-sm" onClick={() => setConfirm(null)}>Keep</button></span>
                    ) : <button className="icon-btn danger" title={`Delete ${u.name}`} aria-label={`Delete ${u.name}`} onClick={() => setConfirm(u.id)}><Trash2 size={17} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddAdmin store={store} onClose={() => setAdding(false)} />}
    </>
  )
}

export function Audit({ store }) {
  const logs = store.audit
  return (
    <>
      <PageHead title="Audit trail" text="A record of important actions across the network." />
      {logs.length === 0 ? <div className="card"><Empty icon={ScrollText} title="No activity yet" text="Actions like listings, reservations and verifications are recorded here." /></div> : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>Activity</th><th>By</th><th>Reference</th><th>When</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td><b>{pretty(l.action.replaceAll('.', ' '))}</b></td>
                  <td>{l.actor_name || <span className="faint">System</span>}</td>
                  <td className="faint">{l.entity_type ? `${pretty(l.entity_type)} #${l.entity_id}` : '—'}</td>
                  <td className="faint">{dateTime(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

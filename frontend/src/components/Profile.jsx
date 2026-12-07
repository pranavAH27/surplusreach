import React, { useState } from 'react'
import { Save } from 'lucide-react'
import { AddressInput, Modal } from './ui'

export default function Profile({ user, maps, onSave, onClose }) {
  const [f, setF] = useState({ name: user.name || '', organization_name: user.organization_name || '', phone: user.phone || '', address: user.address || '', lat: user.lat ?? null, lng: user.lng ?? null })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const labelFor = user.role === 'ngo' ? 'Organisation name' : 'Business name'
  const addressLabel = user.role === 'ngo' ? 'Drop-off address' : user.role === 'donor' ? 'Usual pickup address' : 'Home area'
  const submit = async (e) => {
    e.preventDefault(); setBusy(true)
    const body = { name: f.name.trim(), phone: f.phone.trim() || null, address: f.address.trim() || null, lat: f.lat, lng: f.lng, ...(user.role === 'volunteer' || user.role === 'admin' ? {} : { organization_name: f.organization_name.trim() || null }) }
    const ok = await onSave(body)
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal title="Your profile" subtitle={`${user.email} · ${user.role === 'ngo' ? 'NGO' : user.role[0].toUpperCase() + user.role.slice(1)}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="field-label">Your name</span><input required minLength={2} value={f.name} onChange={set('name')} /></label>
        {(user.role === 'ngo' || user.role === 'donor') && <label className="field"><span className="field-label">{labelFor}</span><input value={f.organization_name} onChange={set('organization_name')} /></label>}
        <label className="field"><span className="field-label">Phone <em>optional</em></span><input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></label>
        {user.role !== 'admin' && (
          <div className="field">
            <label className="field-label" htmlFor="paddr">{addressLabel}</label>
            <AddressInput id="paddr" maps={maps} value={f.address} resolved={f.lat != null} placeholder="Start typing your address" onText={(v) => setF((x) => ({ ...x, address: v, lat: null, lng: null }))} onPick={(r) => setF((x) => ({ ...x, address: r.address, lat: r.lat, lng: r.lng }))} />
          </div>
        )}
        <div className="modal-actions"><button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}><Save size={17} />{busy ? 'Saving…' : 'Save profile'}</button></div>
      </form>
    </Modal>
  )
}

import React, { useState } from 'react'
import { Info, Plus, Save } from 'lucide-react'
import { AddressInput, Modal } from './ui'
import { istInputToISO, toLocalInput } from '../lib/format'
import { reverseGeocode } from '../lib/maps'

const UNITS = ['meals', 'kg', 'items', 'boxes', 'portions']
const QUICK = [['2 hours', 2], ['4 hours', 4], ['8 hours', 8], ['Tomorrow', 24]]

export default function ListingModal({ initial, user, maps, notify, onSave, onClose }) {
  const editing = Boolean(initial)
  const [f, setF] = useState(() => ({
    food_name: initial?.food_name || '', food_type: initial?.food_type || 'cooked meal', dietary_info: initial?.dietary_info || 'veg',
    quantity: initial?.quantity ?? '', unit: initial?.unit || 'meals', expiry_time: initial ? toLocalInput(new Date(initial.expiry_time)) : '',
    pickup_address: initial?.pickup_address || user.address || '', lat: initial?.lat ?? (initial ? null : user.lat ?? null), lng: initial?.lng ?? (initial ? null : user.lng ?? null), storage_notes: initial?.storage_notes || '',
  }))
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const minTime = toLocalInput(new Date(Date.now() + 60000))
  const addHours = (h) => setF({ ...f, expiry_time: toLocalInput(new Date(Date.now() + h * 3600000)) })

  const locate = () => {
    if (!navigator.geolocation) return notify('This browser cannot share your location.', 'error')
    if (maps !== 'ready') return notify('Turn on Google Maps to fill in your address automatically.', 'error')
    navigator.geolocation.getCurrentPosition(async (p) => {
      const { latitude: lat, longitude: lng } = p.coords
      try { setF((x) => ({ ...x, lat, lng })); const address = await reverseGeocode(lat, lng); setF((x) => ({ ...x, pickup_address: address, lat, lng })) } catch { notify('Could not find an address for your location. Type it in instead.', 'error') }
    }, () => notify('Location is blocked. Allow it in your browser, or type the address.', 'error'), { timeout: 10000 })
  }

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    const body = { food_name: f.food_name.trim(), food_type: f.food_type, dietary_info: f.dietary_info, quantity: Number(f.quantity), unit: f.unit, expiry_time: istInputToISO(f.expiry_time), pickup_address: f.pickup_address.trim(), lat: f.lat, lng: f.lng, storage_notes: f.storage_notes.trim() || null }
    const ok = await onSave(body)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal title={editing ? 'Edit donation' : 'Post surplus food'} subtitle={editing ? 'Changes are visible to NGOs straight away.' : 'Nearby NGOs see this as soon as you publish.'} onClose={onClose} wide>
      <form onSubmit={submit} className="form">
        <label className="field"><span className="field-label">What are you sharing?</span><input required minLength={2} value={f.food_name} onChange={set('food_name')} placeholder="e.g. Vegetable biryani and raita" autoFocus /></label>
        <div className="form-row">
          <label className="field"><span className="field-label">Food type</span><select value={f.food_type} onChange={set('food_type')}><option value="cooked meal">Cooked meal</option><option value="raw produce">Raw produce</option><option value="bakery">Bakery</option><option value="packaged">Packaged</option></select></label>
          <label className="field"><span className="field-label">Diet</span><select value={f.dietary_info} onChange={set('dietary_info')}><option value="veg">Vegetarian</option><option value="vegan">Vegan</option><option value="non-veg">Non-vegetarian</option></select></label>
        </div>
        <div className="form-row">
          <div className="field">
            <span className="field-label">Quantity</span>
            <div className="joined">
              <input type="number" required min="0.1" step="any" inputMode="decimal" aria-label="Quantity" value={f.quantity} onChange={set('quantity')} placeholder="e.g. 40" />
              <select aria-label="Unit" value={f.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
          </div>
          <div className="field">
            <label className="field-label field-label-inline" htmlFor="useby">Use by <em>IST</em></label>
            <input id="useby" type="datetime-local" required min={minTime} value={f.expiry_time} onChange={set('expiry_time')} />
            <div className="quick">{QUICK.map(([t, h]) => <button type="button" key={t} onClick={() => addHours(h)}>+{t}</button>)}</div>
          </div>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="addr">Pickup address</label>
          <AddressInput id="addr" required maps={maps} value={f.pickup_address} resolved={f.lat != null} placeholder="Start typing a street, area or landmark" onText={(v) => setF((x) => ({ ...x, pickup_address: v, lat: null, lng: null }))} onPick={(r) => setF((x) => ({ ...x, pickup_address: r.address, lat: r.lat, lng: r.lng }))} onLocate={locate} />
        </div>
        <label className="field"><span className="field-label">Storage and handover notes <em>optional</em></span><textarea rows={3} maxLength={2000} value={f.storage_notes} onChange={set('storage_notes')} placeholder="Temperature, packaging, allergens, who to ask for at the door" /></label>
        <div className="hint"><Info size={16} />The handover code is created when an NGO reserves your food. Safe-handling tips are general guidance, not a food-safety certification.</div>
        <div className="modal-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{editing ? <Save size={17} /> : <Plus size={17} />}{busy ? 'Saving…' : editing ? 'Save changes' : 'Publish donation'}</button>
        </div>
      </form>
    </Modal>
  )
}

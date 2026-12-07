import React, { useState } from 'react'
import { ArrowUpRight, Building2, Check, Clock, Inbox, KeyRound, MapPin, Navigation, ShieldCheck, Truck, Users } from 'lucide-react'
import { Empty, FoodTile, PageHead, Segmented, StatusTag, Tracker, TimeChip } from './ui'
import { formatKm, haversine, mapsDirections, placeOf, relTime } from '../lib/format'

function Stop({ kind, title, name, address }) {
  return (
    <div className={`stop stop-${kind}`}>
      <span className="stop-dot" />
      <div><small>{title}</small><b>{name}</b><span>{address || 'Address not provided yet'}</span></div>
    </div>
  )
}

function RouteLink({ claim, loc }) {
  const d = claim.donation
  const pickup = d.lat != null ? placeOf(d) : d.pickup_address
  const drop = claim.ngo_lat != null ? placeOf({ lat: claim.ngo_lat, lng: claim.ngo_lng }) : claim.ngo_address
  const toDrop = claim.status === 'in_transit' && drop
  const href = toDrop ? mapsDirections({ from: pickup, to: drop }) : mapsDirections({ from: loc, to: pickup })
  return <a className="btn btn-soft btn-sm" href={href} target="_blank" rel="noreferrer"><Navigation size={16} />{toDrop ? 'Directions to drop-off' : 'Directions to pickup'}<ArrowUpRight size={14} /></a>
}

export function PickupCard({ claim: c, user, store, loc }) {
  const d = c.donation
  const [code, setCode] = useState('')
  const [shown, setShown] = useState(null)
  const [vol, setVol] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const role = user.role
  const between = haversine(placeOf(d), c.ngo_lat != null ? { lat: c.ngo_lat, lng: c.ngo_lng } : null)
  const live = ['claimed', 'assigned', 'in_transit'].includes(c.status)
  const wrap = async (fn) => { setBusy(true); try { await fn() } finally { setBusy(false) } }

  return (
    <article className={`pickup ${c.status === 'completed' ? 'is-done' : ''}`}>
      <header className="pickup-head">
        <FoodTile type={d.food_type} />
        <div className="pickup-title"><h3>{d.food_name}</h3><p>{d.quantity} {d.unit}{role !== 'donor' ? ` from ${d.donor_name || 'a local donor'}` : c.ngo_name ? ` for ${c.ngo_name}` : ''}</p></div>
        <div className="pickup-chips"><StatusTag status={c.status} />{live && <TimeChip iso={d.expiry_time} />}</div>
      </header>
      <Tracker status={c.status} />
      <div className="stops">
        <Stop kind="pickup" title="Pick up" name={d.donor_name || 'Donor'} address={d.pickup_address} />
        <Stop kind="drop" title="Drop off" name={c.ngo_name || 'Receiving NGO'} address={c.ngo_address} />
      </div>
      <div className="pickup-meta">
        {between != null && <span><MapPin size={15} />{formatKm(between)} between stops</span>}
        {c.volunteer_name && <span><Truck size={15} />{c.volunteer_name}</span>}
        <span><Clock size={15} />{c.status === 'completed' && c.delivered_at ? `Delivered ${relTime(c.delivered_at)}` : `Reserved ${relTime(c.claimed_at)}`}</span>
        {live && <RouteLink claim={c} loc={loc} />}
      </div>

      {role === 'donor' && live && (
        <div className="action-box">
          <KeyRound size={18} />
          <div><b>Handover code</b><small>Give this to the volunteer only when they arrive.</small></div>
          {shown ? <code className="code">{shown}</code> : <button className="btn btn-soft btn-sm" onClick={async () => setShown(await store.actions.revealCode(c))}><ShieldCheck size={16} />Show code</button>}
        </div>
      )}

      {role === 'ngo' && ['claimed', 'assigned'].includes(c.status) && (
        <div className="action-box wrap">
          {!c.volunteer_id ? (
            <>
              <Users size={18} />
              <div><b>Choose a volunteer</b><small>Or leave it open and any volunteer can accept it.</small></div>
              <select value={vol} onChange={(e) => setVol(e.target.value)} aria-label="Volunteer"><option value="">Select volunteer</option>{store.volunteers.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
              <button className="btn btn-primary btn-sm" disabled={!vol || busy} onClick={() => wrap(() => store.actions.assignVolunteer(c, Number(vol)))}>Assign</button>
            </>
          ) : <><Check size={18} /><div><b>{c.volunteer_name} will collect this</b><small>You will be notified at pickup and delivery.</small></div></>}
          {confirmCancel ? (
            <span className="inline-confirm"><span className="faint">Cancel reservation?</span><button className="btn btn-danger btn-sm" disabled={busy} onClick={() => wrap(() => store.actions.cancelClaim(c))}>Yes, cancel</button><button className="btn btn-quiet btn-sm" onClick={() => setConfirmCancel(false)}>Keep</button></span>
          ) : <button className="btn btn-quiet btn-sm push" onClick={() => setConfirmCancel(true)}>Cancel reservation</button>}
        </div>
      )}

      {role === 'volunteer' && ['assigned', 'claimed'].includes(c.status) && (
        <form className="action-box wrap" onSubmit={(e) => { e.preventDefault(); wrap(() => store.actions.verifyPickup(c, code)) }}>
          <KeyRound size={18} />
          <div><b>Enter the donor's code</b><small>{user.demo ? `Preview tip: the code is ${d.pickup_code}.` : 'Ask the donor for the 6-digit handover code.'}</small></div>
          <input className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{4,6}" placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Handover code" />
          <button className="btn btn-primary btn-sm" disabled={code.length < 4 || busy}><ShieldCheck size={16} />Verify pickup</button>
        </form>
      )}
      {role === 'volunteer' && c.status === 'in_transit' && (
        <div className="action-box">
          <Building2 size={18} /><div><b>On the way to {c.ngo_name || 'the NGO'}</b><small>Confirm once the food has been handed over.</small></div>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => wrap(() => store.actions.confirmDelivery(c))}><Check size={16} />Confirm drop-off</button>
        </div>
      )}
    </article>
  )
}

export default function Pickups({ user, store, loc }) {
  const [tab, setTab] = useState('active')
  const all = store.claims
  const active = all.filter((c) => ['claimed', 'assigned', 'in_transit'].includes(c.status))
  const done = all.filter((c) => c.status === 'completed')
  const shown = tab === 'active' ? active : tab === 'done' ? done : all
  const volunteer = user.role === 'volunteer'
  return (
    <>
      <PageHead title={volunteer ? 'My pickups' : 'Pickups'} text={volunteer ? 'Collect with a handover code, then confirm the drop-off.' : 'Follow each donation from reservation to delivery.'} />
      <Segmented label="Filter pickups" value={tab} onChange={setTab} options={[['active', 'In progress', active.length], ['done', 'Delivered', done.length], ['all', 'All', all.length]]} />
      {shown.length === 0 ? (
        <div className="card"><Empty icon={Truck} title={tab === 'done' ? 'No deliveries yet' : 'No pickups in progress'} text={volunteer ? 'Accept a task and it will show up here.' : user.role === 'ngo' ? 'Reserve food from Find food and track it here.' : 'When an NGO reserves your food, you will track it here.'} /></div>
      ) : <div className="stack">{shown.map((c) => <PickupCard key={c.id} claim={c} user={user} store={store} loc={loc} />)}</div>}
    </>
  )
}

export function Tasks({ user, store, loc }) {
  const [busy, setBusy] = useState(null)
  const tasks = store.openTasks.map((c) => ({ ...c, dist: haversine(loc, placeOf(c.donation)) })).sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9))
  return (
    <>
      <PageHead title="Open tasks" text="Reserved food that still needs a volunteer. Accept one to add it to your pickups." />
      {tasks.length === 0 ? <div className="card"><Empty icon={Inbox} title="No open tasks right now" text="New pickups appear here as soon as an NGO reserves food." /></div> : (
        <div className="stack">
          {tasks.map((c) => (
            <article key={c.id} className="pickup">
              <header className="pickup-head">
                <FoodTile type={c.donation.food_type} />
                <div className="pickup-title"><h3>{c.donation.food_name}</h3><p>{c.donation.quantity} {c.donation.unit} from {c.donation.donor_name || 'a local donor'}</p></div>
                <div className="pickup-chips"><TimeChip iso={c.donation.expiry_time} /></div>
              </header>
              <div className="stops">
                <Stop kind="pickup" title="Pick up" name={c.donation.donor_name || 'Donor'} address={c.donation.pickup_address} />
                <Stop kind="drop" title="Drop off" name={c.ngo_name || 'Receiving NGO'} address={c.ngo_address} />
              </div>
              <div className="pickup-meta">
                {c.dist != null && <span><MapPin size={15} />{formatKm(c.dist)} from you</span>}
                <RouteLink claim={c} loc={loc} />
                <button className="btn btn-primary btn-sm push" disabled={busy === c.id} onClick={async () => { setBusy(c.id); await store.actions.acceptTask(c); setBusy(null) }}><Check size={16} />Accept pickup</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  )
}

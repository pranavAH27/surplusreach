import React, { useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Clock, LocateFixed, MapPin, Navigation, Package, Route, Search, ShieldAlert, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import MapView from './MapView'
import { DietBadge, Empty, FoodTile, Notice, PageHead, TimeChip } from './ui'
import { formatKm, haversine, isUrgent, mapsDirections, msLeft, placeOf, pretty, timeLeft } from '../lib/format'

const SORTS = [['match', 'Best match'], ['nearest', 'Nearest'], ['expiry', 'Expiring soonest']]

/** Transparent matching: every point of the score is explained on the card. */
function score(d, dist) {
  const reasons = []
  let s = 0
  const hours = msLeft(d.expiry_time) / 3600000
  if (dist != null) { s += Math.max(0, 40 - dist * 2.5); if (dist < 3) reasons.push('Close to you') }
  if (hours > 0.75 && hours < 3) { s += 30; reasons.push('Use soon') } else if (hours >= 3) s += Math.max(0, 15 - hours / 2)
  if (Number(d.quantity) >= 30) { s += 10; reasons.push('Large batch') }
  return { s, reasons }
}

export default function Discover({ user, store, maps, loc, geo, notify }) {
  const [filters, setFilters] = useState({ q: '', diet: 'all', type: 'all', urgent: false, sort: 'match', radius: 0 })
  const [selected, setSelected] = useState(null)
  const [routeInfo, setRouteInfo] = useState(null)
  const [showRoute, setShowRoute] = useState(false)
  const [busy, setBusy] = useState(null)
  const canReserve = user.role === 'ngo' && user.is_verified

  const rows = useMemo(() => store.donations
    .filter((d) => d.status === 'available' && msLeft(d.expiry_time) > 0)
    .map((d) => { const dist = haversine(loc, placeOf(d)); return { ...d, dist, ...score(d, dist) } })
    .filter((d) => (filters.diet === 'all' || d.dietary_info === filters.diet) && (filters.type === 'all' || d.food_type === filters.type) && (!filters.urgent || isUrgent(d.expiry_time, 3)) && (!filters.radius || d.dist == null || d.dist <= filters.radius) && (!filters.q || `${d.food_name} ${d.pickup_address} ${d.donor_name || ''}`.toLowerCase().includes(filters.q.toLowerCase())))
    .sort((a, b) => filters.sort === 'nearest' ? (a.dist ?? 1e9) - (b.dist ?? 1e9) : filters.sort === 'expiry' ? new Date(a.expiry_time) - new Date(b.expiry_time) : b.s - a.s), [store.donations, filters, loc])

  const pins = useMemo(() => rows.filter((d) => d.lat != null).map((d, i) => ({ id: d.id, lat: d.lat, lng: d.lng, label: i + 1, kind: isUrgent(d.expiry_time) ? 'urgent' : 'available', food_name: d.food_name, donor_name: d.donor_name || 'Local donor', pickup_address: d.pickup_address })), [rows])
  const sel = rows.find((d) => d.id === selected) || null
  const index = (id) => pins.findIndex((p) => p.id === id) + 1
  const route = showRoute && sel && loc && sel.lat != null ? { from: loc, to: placeOf(sel) } : null
  const set = (patch) => setFilters({ ...filters, ...patch })
  const pick = (id) => { setSelected(id); setShowRoute(false); setRouteInfo(null) }

  const reserve = async (d) => { setBusy(d.id); await store.actions.reserve(d); setBusy(null); if (selected === d.id) setSelected(null) }

  return (
    <>
      <PageHead title="Find food nearby" text="Reserve surplus food from local donors before it expires.">
        <span className="count-pill"><i />{rows.length} available now</span>
      </PageHead>

      {user.role === 'ngo' && !user.is_verified && <Notice tone="warn" icon={ShieldAlert}><b>Verification pending.</b> You can browse, but reserving unlocks after an administrator verifies your organisation.</Notice>}

      <div className="find">
        <div className="find-list">
          <div className="toolbar">
            <label className="search"><Search size={18} /><input type="search" placeholder="Search food, donor or area" value={filters.q} onChange={(e) => set({ q: e.target.value })} aria-label="Search donations" />{filters.q && <button className="icon-btn" aria-label="Clear search" onClick={() => set({ q: '' })}><X size={16} /></button>}</label>
            <div className="toolbar-row">
              <label className="select"><SlidersHorizontal size={15} /><select value={filters.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort by">{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select><ChevronDown size={15} /></label>
              <label className="select"><select value={filters.type} onChange={(e) => set({ type: e.target.value })} aria-label="Food type"><option value="all">All food types</option><option value="cooked meal">Cooked meals</option><option value="raw produce">Raw produce</option><option value="bakery">Bakery</option><option value="packaged">Packaged</option></select><ChevronDown size={15} /></label>
              <label className="select"><select value={filters.diet} onChange={(e) => set({ diet: e.target.value })} aria-label="Dietary preference"><option value="all">Any diet</option><option value="veg">Vegetarian</option><option value="vegan">Vegan</option><option value="non-veg">Non-veg</option></select><ChevronDown size={15} /></label>
              {loc && <label className="select"><select value={filters.radius} onChange={(e) => set({ radius: Number(e.target.value) })} aria-label="Distance"><option value={0}>Any distance</option><option value={3}>Within 3 km</option><option value={5}>Within 5 km</option><option value={10}>Within 10 km</option></select><ChevronDown size={15} /></label>}
              <button className={`chip ${filters.urgent ? 'on' : ''}`} aria-pressed={filters.urgent} onClick={() => set({ urgent: !filters.urgent })}><Clock size={15} />Expiring soon</button>
            </div>
            {!geo.live && <button className="locate" onClick={geo.request} disabled={geo.state === 'asking'}><LocateFixed size={17} /><span><b>{geo.state === 'asking' ? 'Finding you…' : 'Use my location'}</b><small>{geo.state === 'denied' ? 'Location is blocked. Allow it in your browser to see distances.' : 'See distances and the nearest food first.'}</small></span></button>}
          </div>

          {rows.length === 0 ? (
            <Empty icon={Package} title="No food matches right now" text="Try clearing a filter. New donations appear here as soon as donors post them." action={<button className="btn btn-soft" onClick={() => setFilters({ q: '', diet: 'all', type: 'all', urgent: false, sort: 'match', radius: 0 })}>Clear filters</button>} />
          ) : (
            <div className="cards">
              {rows.map((d) => (
                <article key={d.id} className={`dcard ${selected === d.id ? 'selected' : ''}`} onClick={() => pick(d.id)}>
                  <div className={`dcard-top ${d.food_type.replace(' ', '-')}`}>
                    <FoodTile type={d.food_type} size="lg" />
                    {index(d.id) > 0 && <span className="pin-no">{index(d.id)}</span>}
                    <TimeChip iso={d.expiry_time} />
                  </div>
                  <div className="dcard-body">
                    <div className="dcard-meta"><span className="donor"><Check size={13} strokeWidth={3} />{d.donor_name || 'Local donor'}</span><DietBadge diet={d.dietary_info} /></div>
                    <h3>{d.food_name}</h3>
                    <ul className="facts">
                      <li><Package size={16} />{d.quantity} {d.unit}<span className="faint">{pretty(d.food_type)}</span></li>
                      <li><MapPin size={16} />{d.pickup_address.split(',').slice(0, 2).join(',')}{d.dist != null && <b className="dist">{formatKm(d.dist)}</b>}</li>
                    </ul>
                    {filters.sort === 'match' && d.reasons.length > 0 && <div className="reasons"><Sparkles size={14} />{d.reasons.join(', ')}</div>}
                    <button className="btn btn-primary btn-block" disabled={!canReserve || busy === d.id} title={!canReserve ? (user.role === 'ngo' ? 'Available after verification' : 'Only verified NGOs can reserve food') : undefined} onClick={(e) => { e.stopPropagation(); reserve(d) }}>
                      {busy === d.id ? 'Reserving…' : 'Reserve this food'}<ArrowRight size={17} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <aside className="find-map">
          <div className="card map-card">
            <MapView status={maps} items={pins} selectedId={selected} onSelect={pick} me={loc} route={route} onRouteInfo={setRouteInfo} height={380} />
            {sel ? (
              <div className="map-detail">
                <div className="map-detail-head"><FoodTile type={sel.food_type} size="sm" /><div><b>{sel.food_name}</b><small>{sel.donor_name || 'Local donor'} · {timeLeft(sel.expiry_time)}</small></div><button className="icon-btn" aria-label="Close details" onClick={() => pick(null)}><X size={17} /></button></div>
                <p className="map-address"><MapPin size={15} />{sel.pickup_address}</p>
                {sel.storage_notes && <p className="map-notes">{sel.storage_notes}</p>}
                {route && routeInfo && <p className="route-info"><Route size={16} />{formatKm(routeInfo.km)}{routeInfo.mins != null ? `, about ${routeInfo.mins} min by road` : ' in a straight line'}</p>}
                <div className="map-detail-actions">
                  {loc && sel.lat != null && <button className="btn btn-soft btn-sm" onClick={() => setShowRoute(!showRoute)}><Route size={16} />{showRoute ? 'Hide route' : 'Show route'}</button>}
                  <a className="btn btn-soft btn-sm" target="_blank" rel="noreferrer" href={mapsDirections({ from: loc, to: sel.lat != null ? placeOf(sel) : sel.pickup_address })}><Navigation size={16} />Open in Maps</a>
                </div>
              </div>
            ) : <p className="map-hint"><MapPin size={16} />Select a card or pin to see its address and route.</p>}
          </div>
        </aside>
      </div>
    </>
  )
}

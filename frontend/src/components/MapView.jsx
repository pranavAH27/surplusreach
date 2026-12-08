import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Map as MapIcon, Search, X } from 'lucide-react'
import { DEFAULT_CENTER, newSessionToken, resolvePlacePrediction, suggestPlaces } from '../lib/maps'
import { haversine } from '../lib/format'

const MAP_STYLE = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', stylers: [{ color: '#cfe4ea' }] },
  { featureType: 'landscape', stylers: [{ color: '#f1f4ee' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
]
const COLORS = { available: '#17794f', urgent: '#d9534f', selected: '#0f3b2b', pickup: '#17794f', drop: '#f0a32a' }

/**
 * items: [{id, lat, lng, label, kind}]  kind: 'available' | 'urgent' | 'pickup' | 'drop'
 * route: {from, to} draws the way between two points (Directions if available, straight line otherwise)
 */
export default function MapView({ status, items, selectedId, onSelect, me, route, onRouteInfo, height = 420 }) {
  const live = status === 'ready'
  const box = useRef(null)
  const map = useRef(null)
  const overlays = useRef([])
  const routeLayer = useRef([])
  const placeMarker = useRef(null)
  const placeInfo = useRef(null)
  const sessionToken = useRef(null)
  const skipSearch = useRef(false)
  const [placeQuery, setPlaceQuery] = useState('')
  const [placeType, setPlaceType] = useState('all')
  const [suggestions, setSuggestions] = useState([])
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [searchError, setSearchError] = useState(false)
  const [selectingPlace, setSelectingPlace] = useState(false)

  const hidePlaceInfo = () => {
    placeInfo.current?.close()
    placeMarker.current?.setMap(null)
    placeMarker.current = null
  }

  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false
      setSuggestions([]); setSearchError(false)
      return
    }
    if (!live || placeQuery.trim().length < 3) {
      setSuggestions([]); setActiveSuggestion(-1); setSearchError(false)
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        sessionToken.current ||= await newSessionToken()
        const bounds = map.current?.getBounds()?.toJSON()
        const includedPrimaryTypes = placeType === 'address'
          ? ['street_address', 'route', 'postal_code', 'premise', 'subpremise']
          : placeType === 'business' ? ['establishment'] : undefined
        const results = await suggestPlaces(placeQuery.trim(), sessionToken.current, {
          includedPrimaryTypes,
          locationRestriction: bounds,
        })
        if (!cancelled) { setSuggestions(results); setActiveSuggestion(-1); setSearchError(false) }
      } catch {
        if (!cancelled) { setSuggestions([]); setSearchError(true) }
      }
    }, 260)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [live, placeQuery, placeType])

  const selectPlace = async (suggestion) => {
    if (!map.current || selectingPlace) return
    setSelectingPlace(true)
    setSuggestions([])
    setSearchError(false)
    try {
      const place = await resolvePlacePrediction(suggestion.prediction)
      if (!place.location) throw new Error('missing location')
      const g = window.google.maps
      const position = place.location.toJSON()
      map.current.setCenter(position)
      if (place.viewport) map.current.fitBounds(place.viewport)
      else map.current.setZoom(16)

      hidePlaceInfo()
      placeMarker.current = new g.Marker({ position, map: map.current, title: place.name, zIndex: 40 })
      if (!placeInfo.current) placeInfo.current = new g.InfoWindow()
      const content = document.createElement('div')
      content.className = 'map-place-info'
      const name = document.createElement('b'); name.textContent = place.name
      const address = document.createElement('span'); address.textContent = place.address
      content.append(name, address)
      placeInfo.current.setContent(content)
      placeInfo.current.open({ map: map.current, anchor: placeMarker.current, shouldFocus: false })
      skipSearch.current = true
      setPlaceQuery(place.name)
      sessionToken.current = null
    } catch {
      setSearchError(true)
    } finally {
      setSelectingPlace(false)
    }
  }

  const handlePlaceKeyDown = (event) => {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault(); setActiveSuggestion((i) => (i + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault(); setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1))
    } else if (event.key === 'Enter' && activeSuggestion >= 0) {
      event.preventDefault(); selectPlace(suggestions[activeSuggestion])
    } else if (event.key === 'Escape') setSuggestions([])
  }

  useEffect(() => {
    if (!live || !box.current || map.current) return
    const g = window.google.maps
    map.current = new g.Map(box.current, { center: me || DEFAULT_CENTER, zoom: 12, disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'cooperative', styles: MAP_STYLE })
  }, [live, me])

  // markers
  useEffect(() => {
    if (!live || !map.current) return
    const g = window.google.maps
    overlays.current.forEach((m) => m.setMap(null))
    overlays.current = []
    const bounds = new g.LatLngBounds()
    items.forEach((it) => {
      const pos = { lat: Number(it.lat), lng: Number(it.lng) }
      const sel = it.id === selectedId
      const m = new g.Marker({
        position: pos, map: map.current, zIndex: sel ? 20 : 1,
        label: { text: String(it.label ?? ''), color: '#fff', fontWeight: '700', fontSize: '12px' },
        icon: { path: g.SymbolPath.CIRCLE, scale: sel ? 17 : 14, fillColor: sel ? COLORS.selected : COLORS[it.kind] || COLORS.available, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 },
      })
      if (onSelect) m.addListener('click', () => { hidePlaceInfo(); onSelect(it.id) })
      overlays.current.push(m); bounds.extend(pos)
    })
    if (me) {
      overlays.current.push(new g.Marker({ position: me, map: map.current, zIndex: 30, title: 'You are here', icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: '#2f7fc1', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } }))
      bounds.extend(me)
    }
    if (!route && items.length + (me ? 1 : 0) > 1) map.current.fitBounds(bounds, 48)
    else if (!route && items.length === 1) { map.current.setCenter({ lat: Number(items[0].lat), lng: Number(items[0].lng) }); map.current.setZoom(14) }
  }, [live, items, selectedId, me, route])

  // route
  useEffect(() => {
    if (!live || !map.current) return
    const g = window.google.maps
    routeLayer.current.forEach((l) => l.setMap(null))
    routeLayer.current = []
    if (!route) return
    const straight = () => {
      const line = new g.Polyline({ path: [route.from, route.to], map: map.current, strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: '#17794f', scale: 3 }, offset: '0', repeat: '14px' }] })
      routeLayer.current.push(line)
      const b = new g.LatLngBounds(); b.extend(route.from); b.extend(route.to); map.current.fitBounds(b, 56)
      onRouteInfo?.({ km: haversine(route.from, route.to), mins: null, approx: true })
    }
    let cancelled = false
    try {
      new g.DirectionsService().route({ origin: route.from, destination: route.to, travelMode: 'DRIVING' }, (res, st) => {
        if (cancelled) return
        if (st !== 'OK') return straight()
        const r = new g.DirectionsRenderer({ map: map.current, directions: res, suppressMarkers: true, polylineOptions: { strokeColor: '#17794f', strokeWeight: 5, strokeOpacity: 0.9 } })
        routeLayer.current.push(r)
        const leg = res.routes[0].legs[0]
        onRouteInfo?.({ km: leg.distance.value / 1000, mins: Math.round(leg.duration.value / 60), approx: false })
      })
    } catch { straight() }
    return () => { cancelled = true }
  }, [live, route])

  // fallback projection (no API key / key rejected): pins placed by real coordinates on a neutral canvas
  const proj = useMemo(() => {
    if (live) return null
    const pts = [...items.map((i) => ({ lat: Number(i.lat), lng: Number(i.lng) })), ...(me ? [me] : []), ...(route ? [route.from, route.to] : [])]
    const src = pts.length ? pts : [DEFAULT_CENTER]
    const lats = src.map((p) => p.lat), lngs = src.map((p) => p.lng)
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs)
    const spanLat = Math.max(maxLat - minLat, 0.01), spanLng = Math.max(maxLng - minLng, 0.01)
    return (p) => ({ x: 10 + ((p.lng - minLng) / spanLng) * 80, y: 90 - ((p.lat - minLat) / spanLat) * 80 })
  }, [live, items, me, route])

  return (
    <div className="map" style={{ height }}>
      {live ? <>
        <div ref={box} className="map-canvas" />
        <div className="map-place-search">
          <label className="map-place-search-input">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              role="combobox"
              value={placeQuery}
              onChange={(event) => { skipSearch.current = false; setPlaceQuery(event.target.value); setSearchError(false); if (!event.target.value) hidePlaceInfo() }}
              onKeyDown={handlePlaceKeyDown}
              placeholder="Search places on map"
              aria-label="Search places within the visible map area"
              aria-controls="map-place-suggestions"
              aria-activedescendant={activeSuggestion >= 0 ? `map-place-option-${activeSuggestion}` : undefined}
              aria-autocomplete="list"
              aria-expanded={suggestions.length > 0}
            />
            {placeQuery && <button type="button" className="icon-btn" aria-label="Clear place search" onClick={() => { setPlaceQuery(''); setSuggestions([]); hidePlaceInfo(); sessionToken.current = null }}><X size={15} /></button>}
          </label>
          <fieldset className="map-place-types" aria-label="Place type">
            <label><input type="radio" name="map-place-type" checked={placeType === 'all'} onChange={() => setPlaceType('all')} />All</label>
            <label><input type="radio" name="map-place-type" checked={placeType === 'address'} onChange={() => setPlaceType('address')} />Addresses</label>
            <label><input type="radio" name="map-place-type" checked={placeType === 'business'} onChange={() => setPlaceType('business')} />Businesses</label>
          </fieldset>
          {suggestions.length > 0 && <ul className="map-place-suggestions" id="map-place-suggestions" role="listbox">
            {suggestions.map((suggestion, index) => (
              <li key={`${suggestion.text}-${index}`} id={`map-place-option-${index}`} role="option" aria-selected={activeSuggestion === index} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveSuggestion(index)} onClick={() => selectPlace(suggestion)}>
                {suggestion.text}
              </li>
            ))}
          </ul>}
          {searchError && <p className="map-place-error">No results or Places API unavailable. Check the map key and Places API access.</p>}
          <small>Search is limited to the visible map area.</small>
        </div>
      </> : (
        <div className="map-fallback" role="img" aria-label="Schematic map of pickup locations">
          <svg className="map-grid" aria-hidden="true"><defs><pattern id="g" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="currentColor" strokeWidth="1" /></pattern></defs><rect width="100%" height="100%" fill="url(#g)" /></svg>
          {route && proj && (() => { const a = proj(route.from), b = proj(route.to); return <svg className="map-route" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} /></svg> })()}
          {proj && items.map((it) => { const p = proj(it); return <button key={it.id} className={`pin pin-${it.kind || 'available'} ${it.id === selectedId ? 'sel' : ''}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} onClick={() => onSelect?.(it.id)} aria-label={`Location ${it.label}`}>{it.label}</button> })}
          {proj && me && <span className="pin-me" style={{ left: `${proj(me).x}%`, top: `${proj(me).y}%` }} title="You are here" />}
          <div className="map-note"><MapIcon size={14} />{status === 'error' ? 'Google Maps could not load. Check the API key and enabled APIs.' : 'Schematic view. Add a Google Maps key to see streets and routes.'}</div>
        </div>
      )}
    </div>
  )
}

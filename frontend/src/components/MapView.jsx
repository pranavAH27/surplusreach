import React, { useEffect, useMemo, useRef } from 'react'
import { Map as MapIcon } from 'lucide-react'
import { DEFAULT_CENTER } from '../lib/maps'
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
      if (onSelect) m.addListener('click', () => onSelect(it.id))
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
      {live ? <div ref={box} className="map-canvas" /> : (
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

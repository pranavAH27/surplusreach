import React, { useEffect, useMemo, useState } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import { Map as MapIcon, Search, X } from 'lucide-react'
import { DEFAULT_CENTER, geocodeAddress, getRoadRoute, resolvePlacePrediction, suggestPlaces } from '../lib/maps'
import { haversine } from '../lib/format'

const COLORS = { available: '#17794f', urgent: '#d9534f', selected: '#0f3b2b', pickup: '#17794f', drop: '#f0a32a' }

const pinIcon = (label, color, selected = false) => L.divIcon({
  className: 'leaflet-pin-wrap',
  html: `<span class="leaflet-pin${selected ? ' leaflet-pin-selected' : ''}" style="--pin-color:${color}">${label ?? ''}</span>`,
  iconSize: selected ? [40, 40] : [32, 32],
  iconAnchor: selected ? [20, 20] : [16, 16],
  popupAnchor: [0, -16],
})
const meIcon = L.divIcon({ className: 'leaflet-me-wrap', html: '<span class="leaflet-me-pin"></span>', iconSize: [20, 20], iconAnchor: [10, 10] })
const placeIcon = L.divIcon({ className: 'leaflet-place-wrap', html: '<span class="leaflet-place-pin"></span>', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] })

function ViewportTracker({ onChange }) {
  const map = useMap()
  const publish = () => {
    const b = map.getBounds(), c = map.getCenter()
    onChange({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), center: { lat: c.lat, lng: c.lng, zoom: map.getZoom() } })
  }
  useMapEvents({ moveend: publish, zoomend: publish })
  useEffect(publish, [map])
  return null
}

function FitMap({ items, me, route, routeCoordinates, selectedId }) {
  const map = useMap()
  useEffect(() => {
    if (route && routeCoordinates?.length > 1) {
      map.fitBounds(routeCoordinates, { padding: [42, 42], maxZoom: 15 })
      return
    }
    if (route) {
      map.fitBounds([route.from, route.to], { padding: [42, 42], maxZoom: 15 })
      return
    }
    const points = [...items.filter((item) => Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))).map((item) => [Number(item.lat), Number(item.lng)]), ...(me ? [[me.lat, me.lng]] : [])]
    if (points.length > 1) map.fitBounds(points, { padding: [42, 42], maxZoom: 14 })
    else if (points.length === 1) map.setView(points[0], selectedId ? 14 : 12)
  }, [map, items, me, route?.from?.lat, route?.from?.lng, route?.to?.lat, route?.to?.lng, routeCoordinates, selectedId])
  return null
}

/** OSM map with searchable places, donation markers and OSRM road routes. */
export default function MapView({ status, items, selectedId, onSelect, me, route, onRouteInfo, height = 420 }) {
  const [placeQuery, setPlaceQuery] = useState('')
  const [placeType, setPlaceType] = useState('all')
  const [suggestions, setSuggestions] = useState([])
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [searchError, setSearchError] = useState(false)
  const [selectingPlace, setSelectingPlace] = useState(false)
  const [place, setPlace] = useState(null)
  const [viewport, setViewport] = useState(null)
  const [routeData, setRouteData] = useState(null)
  const [routeApprox, setRouteApprox] = useState(false)

  useEffect(() => {
    if (!route) { setRouteData(null); setRouteApprox(false); onRouteInfo?.(null); return undefined }
    const controller = new AbortController()
    setRouteData(null); setRouteApprox(false)
    getRoadRoute(route.from, route.to, { signal: controller.signal }).then((data) => {
      setRouteData(data); onRouteInfo?.({ km: data.km, mins: data.mins, approx: false })
    }).catch(() => {
      if (controller.signal.aborted) return
      const data = { coordinates: [[route.from.lat, route.from.lng], [route.to.lat, route.to.lng]], km: haversine(route.from, route.to), mins: null }
      setRouteData(data); setRouteApprox(true); onRouteInfo?.({ km: data.km, mins: null, approx: true })
    })
    return () => controller.abort()
  }, [route?.from?.lat, route?.from?.lng, route?.to?.lat, route?.to?.lng])

  useEffect(() => {
    if (!placeQuery.trim() || placeQuery.trim().length < 3) {
      setSuggestions([]); setActiveSuggestion(-1); setSearchError(false)
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const typeFilter = placeType === 'address' ? ['address'] : placeType === 'business' ? ['establishment'] : undefined
        const results = await suggestPlaces(placeQuery.trim(), null, { includedPrimaryTypes: typeFilter, locationRestriction: viewport, center: viewport?.center })
        if (!cancelled) { setSuggestions(results); setActiveSuggestion(-1); setSearchError(false) }
      } catch {
        if (!cancelled) { setSuggestions([]); setSearchError(true) }
      }
    }, 750)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [placeQuery, placeType, viewport])

  const selectPlace = async (suggestion) => {
    if (selectingPlace) return
    setSelectingPlace(true); setSuggestions([]); setSearchError(false)
    try {
      const result = await resolvePlacePrediction(suggestion.prediction)
      const position = [result.location.lat, result.location.lng]
      setPlace({ ...result, position })
      setPlaceQuery(result.name)
      window.dispatchEvent(new CustomEvent('sr-map-focus', { detail: { position, zoom: 16 } }))
    } catch { setSearchError(true) }
    finally { setSelectingPlace(false) }
  }

  const searchAddress = async () => {
    if (selectingPlace || placeQuery.trim().length < 4) return
    setSelectingPlace(true); setSuggestions([]); setSearchError(false)
    try {
      const result = await geocodeAddress(placeQuery.trim())
      const position = [result.lat, result.lng]
      setPlace({ name: result.address.split(',')[0], address: result.address, position })
      window.dispatchEvent(new CustomEvent('sr-map-focus', { detail: { position, zoom: 16 } }))
    } catch { setSearchError(true) }
    finally { setSelectingPlace(false) }
  }

  const handlePlaceKeyDown = (event) => {
    if (event.key === 'ArrowDown' && suggestions.length) { event.preventDefault(); setActiveSuggestion((i) => (i + 1) % suggestions.length) }
    else if (event.key === 'ArrowUp' && suggestions.length) { event.preventDefault(); setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); activeSuggestion >= 0 ? selectPlace(suggestions[activeSuggestion]) : searchAddress() }
    else if (event.key === 'Escape') setSuggestions([])
  }

  const markers = useMemo(() => items.filter((it) => Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng))), [items])
  const center = me ? [me.lat, me.lng] : markers.length ? [Number(markers[0].lat), Number(markers[0].lng)] : [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng]

  return (
    <div className="map" style={{ height }}>
      <MapContainer className="map-canvas" center={center} zoom={12} scrollWheelZoom={false} zoomControl={false}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        <ZoomControl position="bottomright" />
        <ViewportTracker onChange={setViewport} />
        <FitMap items={markers} me={me} route={route} routeCoordinates={routeData?.coordinates} selectedId={selectedId} />
        {markers.map((item) => <Marker key={item.id} position={[Number(item.lat), Number(item.lng)]} icon={pinIcon(item.label, item.id === selectedId ? COLORS.selected : COLORS[item.kind] || COLORS.available, item.id === selectedId)} eventHandlers={onSelect ? { click: () => { setPlace(null); onSelect(item.id) } } : undefined}>
          {(item.food_name || item.donor_name) && <Popup><div className="map-marker-popup"><b>{item.food_name || 'Food donation'}</b><span>{item.donor_name}</span>{item.pickup_address && <small>{item.pickup_address}</small>}</div></Popup>}
        </Marker>)}
        {me && <Marker position={[me.lat, me.lng]} icon={meIcon} title="You are here"><Popup>You are here</Popup></Marker>}
        {place && <Marker position={place.position} icon={placeIcon}><Popup><div className="map-place-info"><b>{place.name}</b><span>{place.address}</span></div></Popup></Marker>}
        {routeData?.coordinates?.length > 1 && <Polyline positions={routeData.coordinates} pathOptions={{ color: '#17794f', weight: 5, opacity: 0.9, dashArray: routeApprox ? '8 8' : undefined }} />}
        <MapFocusListener />
      </MapContainer>
      <div className="map-place-search">
        <label className="map-place-search-input">
          <Search size={17} aria-hidden="true" />
          <input type="search" role="combobox" value={placeQuery} onChange={(event) => { setPlaceQuery(event.target.value); setSearchError(false); if (!event.target.value) setPlace(null) }} onKeyDown={handlePlaceKeyDown} placeholder="Search places on map" aria-label="Search places within the visible map area" aria-controls="map-place-suggestions" aria-activedescendant={activeSuggestion >= 0 ? `map-place-option-${activeSuggestion}` : undefined} aria-autocomplete="list" aria-expanded={suggestions.length > 0} />
          {placeQuery && <button type="button" className="icon-btn" aria-label="Clear place search" onClick={() => { setPlaceQuery(''); setSuggestions([]); setPlace(null) }}><X size={15} /></button>}
        </label>
        <fieldset className="map-place-types" aria-label="Place type">
          <label><input type="radio" name="map-place-type" checked={placeType === 'all'} onChange={() => setPlaceType('all')} />All</label>
          <label><input type="radio" name="map-place-type" checked={placeType === 'address'} onChange={() => setPlaceType('address')} />Addresses</label>
          <label><input type="radio" name="map-place-type" checked={placeType === 'business'} onChange={() => setPlaceType('business')} />Businesses</label>
        </fieldset>
        {suggestions.length > 0 && <ul className="map-place-suggestions" id="map-place-suggestions" role="listbox">{suggestions.map((suggestion, index) => <li key={`${suggestion.text}-${index}`} id={`map-place-option-${index}`} role="option" aria-selected={activeSuggestion === index} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveSuggestion(index)} onClick={() => selectPlace(suggestion)}>{suggestion.text}</li>)}</ul>}
        {searchError && <p className="map-place-error">Place search is temporarily unavailable. Please try again.</p>}
        <small>Search uses OpenStreetMap place data.</small>
      </div>
    </div>
  )
}

function MapFocusListener() {
  const map = useMap()
  useEffect(() => {
    const focus = (event) => map.flyTo(event.detail.position, event.detail.zoom, { duration: 0.6 })
    window.addEventListener('sr-map-focus', focus)
    return () => window.removeEventListener('sr-map-focus', focus)
  }, [map])
  return null
}

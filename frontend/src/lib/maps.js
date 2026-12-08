import { useState } from 'react'

export const DEFAULT_CENTER = { lat: 12.9716, lng: 77.5946 } // Bengaluru

const PHOTON_URL = 'https://photon.komoot.io/api/'
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org'
const NOMINATIM_MIN_INTERVAL = 1100
const photonCache = new Map()
const nominatimCache = new Map()
let lastNominatimRequest = 0
let nominatimQueue = Promise.resolve()

/** Leaflet is local; OSM tiles and geocoders are loaded on demand without a browser API key. */
export function useOpenStreetMap() {
  const [status] = useState('ready')
  return status
}

function featureToResult(feature) {
  const [lng, lat] = feature.geometry.coordinates
  const p = feature.properties || {}
  const address = [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street, p.postcode, p.city || p.town || p.village, p.state, p.country]
    .filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join(', ')
  return {
    text: [p.name, address].filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join(', ') || p.label || `${lat}, ${lng}`,
    prediction: { ...p, lat: Number(lat), lng: Number(lng), address },
  }
}

/** Photon supports search-as-you-type; public Nominatim explicitly disallows autocomplete requests. */
export async function suggestAddresses(input, _sessionToken, { type, center, bounds } = {}) {
  const params = new URLSearchParams({ q: input, limit: '6', lang: 'en' })
  if (center?.lat != null && center?.lng != null) {
    params.set('lat', String(center.lat)); params.set('lon', String(center.lng))
  }
  if (center?.zoom != null) params.set('zoom', String(center.zoom))
  if (bounds) params.set('bbox', [bounds.west, bounds.south, bounds.east, bounds.north].join(','))
  if (type === 'address') { params.append('layer', 'house'); params.append('layer', 'street') }
  if (type === 'business') params.append('layer', 'venue')
  const url = `${PHOTON_URL}?${params}`
  if (photonCache.has(url)) return photonCache.get(url)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Address search failed (${response.status})`)
  const data = await response.json()
  const results = (data.features || []).map(featureToResult)
  photonCache.set(url, results)
  if (photonCache.size > 200) photonCache.delete(photonCache.keys().next().value)
  return results
}

export async function suggestPlaces(input, _sessionToken, { includedPrimaryTypes, locationRestriction, center } = {}) {
  const type = includedPrimaryTypes?.includes('establishment') ? 'business' : includedPrimaryTypes ? 'address' : 'all'
  return suggestAddresses(input, null, { type, center, bounds: locationRestriction })
}

export async function resolvePrediction(prediction) {
  return { address: prediction.address || prediction.label || prediction.text || '', lat: Number(prediction.lat), lng: Number(prediction.lng) }
}

export async function resolvePlacePrediction(prediction) {
  return {
    name: prediction.name || prediction.label || prediction.text || 'Selected location',
    address: prediction.address || prediction.label || prediction.text || '',
    location: { lat: Number(prediction.lat), lng: Number(prediction.lng) },
    viewport: null,
  }
}

async function nominatimRequest(kind, params) {
  const key = `${kind}:${new URLSearchParams(params)}`
  if (nominatimCache.has(key)) return nominatimCache.get(key)
  const run = async () => {
    const delay = Math.max(0, NOMINATIM_MIN_INTERVAL - (Date.now() - lastNominatimRequest))
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    lastNominatimRequest = Date.now()
    const response = await fetch(`${NOMINATIM_URL}/${kind}?${new URLSearchParams(params)}`, {
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`Nominatim lookup failed (${response.status})`)
    const data = await response.json()
    nominatimCache.set(key, data)
    if (nominatimCache.size > 200) nominatimCache.delete(nominatimCache.keys().next().value)
    return data
  }
  const request = nominatimQueue.then(run, run)
  nominatimQueue = request.catch(() => {})
  return request
}

/** Explicit address lookup, throttled and cached to comply with the public Nominatim service policy. */
export async function geocodeAddress(address) {
  const results = await nominatimRequest('search', { q: address, format: 'jsonv2', addressdetails: '1', limit: '1' })
  if (!results.length) throw new Error('Address not found')
  const result = results[0]
  return { address: result.display_name, lat: Number(result.lat), lng: Number(result.lon) }
}

export async function reverseGeocode(lat, lng) {
  const result = await nominatimRequest('reverse', { lat: String(lat), lon: String(lng), format: 'jsonv2', addressdetails: '1' })
  if (!result?.display_name) throw new Error('Address not found')
  return result.display_name
}

const routeCache = new Map()
export async function getRoadRoute(from, to, { signal } = {}) {
  const key = `${from.lat},${from.lng};${to.lat},${to.lng}`
  if (routeCache.has(key)) return routeCache.get(key)
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`
  const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`, { signal })
  if (!response.ok) throw new Error(`Route lookup failed (${response.status})`)
  const data = await response.json()
  if (data.code !== 'Ok' || !data.routes?.length) throw new Error(data.message || 'No road route found')
  const route = {
    coordinates: data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    km: data.routes[0].distance / 1000,
    mins: Math.round(data.routes[0].duration / 60),
  }
  routeCache.set(key, route)
  if (routeCache.size > 100) routeCache.delete(routeCache.keys().next().value)
  return route
}

export function useUserLocation(profile) {
  const [loc, setLoc] = useState(() => { try { return JSON.parse(sessionStorage.getItem('sr_loc')) } catch { return null } })
  const [state, setState] = useState('idle') // idle | asking | denied | unsupported
  const request = () => {
    if (!navigator.geolocation) { setState('unsupported'); return }
    setState('asking')
    navigator.geolocation.getCurrentPosition(
      (p) => { const l = { lat: p.coords.latitude, lng: p.coords.longitude }; setLoc(l); sessionStorage.setItem('sr_loc', JSON.stringify(l)); setState('idle') },
      () => setState('denied'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    )
  }
  const profileLoc = profile?.lat != null && profile?.lng != null ? { lat: Number(profile.lat), lng: Number(profile.lng) } : null
  return { loc: loc || profileLoc, live: Boolean(loc), state, request }
}

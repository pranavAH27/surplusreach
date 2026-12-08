import { useEffect, useState } from 'react'

export const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
export const DEFAULT_CENTER = { lat: 12.9716, lng: 77.5946 } // Bengaluru

let loader
// Google calls this when the key is rejected (wrong key, restricted referrer, API not enabled, billing off)
window.gm_authFailure = () => window.dispatchEvent(new Event('sr-maps-auth-failure'))
export function loadMaps() {
  if (!MAPS_KEY) return Promise.reject(new Error('no-key'))
  if (window.google?.maps) return Promise.resolve(window.google.maps)
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      window.__srMapsReady = () => resolve(window.google.maps)
      const s = document.createElement('script')
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(MAPS_KEY)}&libraries=places&v=weekly&callback=__srMapsReady`
      s.async = true
      s.onerror = () => { loader = null; reject(new Error('network')) }
      document.head.appendChild(s)
    })
  }
  return loader
}

/** status: 'nokey' | 'loading' | 'ready' | 'error' */
export function useGoogleMaps() {
  const [status, setStatus] = useState(MAPS_KEY ? (window.google?.maps ? 'ready' : 'loading') : 'nokey')
  useEffect(() => {
    if (!MAPS_KEY) return
    let live = true
    loadMaps().then(() => live && setStatus('ready')).catch(() => live && setStatus('error'))
    const onAuthFail = () => live && setStatus('error')
    window.addEventListener('sr-maps-auth-failure', onAuthFail)
    return () => { live = false; window.removeEventListener('sr-maps-auth-failure', onAuthFail) }
  }, [])
  return status
}

/** Address suggestions via the Places API (New). Throws if the API is unavailable so callers can degrade quietly. */
export async function suggestAddresses(input, sessionToken) {
  const { AutocompleteSuggestion } = await window.google.maps.importLibrary('places')
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input, sessionToken })
  return suggestions.filter((s) => s.placePrediction).slice(0, 5).map((s) => ({ text: s.placePrediction.text.text, prediction: s.placePrediction }))
}

/** Type-ahead suggestions restricted to the current map viewport and optional place type. */
export async function suggestPlaces(input, sessionToken, { includedPrimaryTypes, locationRestriction } = {}) {
  const { AutocompleteSuggestion } = await window.google.maps.importLibrary('places')
  const request = { input, sessionToken }
  if (includedPrimaryTypes?.length) request.includedPrimaryTypes = includedPrimaryTypes
  if (locationRestriction) request.locationRestriction = locationRestriction
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
  return suggestions.filter((s) => s.placePrediction).slice(0, 5).map((s) => ({
    text: s.placePrediction.text.text,
    prediction: s.placePrediction,
  }))
}

export async function resolvePlacePrediction(prediction) {
  const place = prediction.toPlace()
  await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'viewport'] })
  return {
    name: place.displayName || prediction.text.text,
    address: place.formattedAddress || '',
    location: place.location,
    viewport: place.viewport,
  }
}

export async function resolvePrediction(prediction) {
  const place = prediction.toPlace()
  await place.fetchFields({ fields: ['formattedAddress', 'location'] })
  return { address: place.formattedAddress, lat: place.location.lat(), lng: place.location.lng() }
}
export async function newSessionToken() {
  const { AutocompleteSessionToken } = await window.google.maps.importLibrary('places')
  return new AutocompleteSessionToken()
}
export function geocodeAddress(address) {
  return new Promise((resolve, reject) => {
    new window.google.maps.Geocoder().geocode({ address }, (results, status) => {
      if (status === 'OK' && results[0]) { const l = results[0].geometry.location; resolve({ address: results[0].formatted_address, lat: l.lat(), lng: l.lng() }) }
      else reject(new Error(status))
    })
  })
}
export function reverseGeocode(lat, lng) {
  return new Promise((resolve, reject) => {
    new window.google.maps.Geocoder().geocode({ location: { lat, lng } }, (results, status) => {
      if (status === 'OK' && results[0]) resolve(results[0].formatted_address)
      else reject(new Error(status))
    })
  })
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

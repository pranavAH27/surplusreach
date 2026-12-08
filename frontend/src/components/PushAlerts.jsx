import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import { api } from '../lib/api'

function decodeApplicationKey(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
}

export default function PushAlerts({ notify }) {
  const [setup, setSetup] = useState('checking')
  const [enabled, setEnabled] = useState(false)
  const [registration, setRegistration] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const initialize = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setSetup('unsupported')
        return
      }
      const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
      if (appleMobile && !installed) {
        setSetup('ios-install')
        return
      }
      const config = await api('/push/public-key')
      if (!config.enabled || !config.public_key) {
        setSetup('not-configured')
        return
      }
      const serviceWorker = await navigator.serviceWorker.register('/sw.js')
      const subscription = await serviceWorker.pushManager.getSubscription()
      if (subscription) await api('/push/subscriptions', { method: 'POST', body: subscription.toJSON() })
      if (cancelled) return
      setRegistration(serviceWorker)
      setEnabled(Boolean(subscription))
      setSetup('ready')
    }
    initialize().catch(() => { if (!cancelled) setSetup('error') })
    return () => { cancelled = true }
  }, [])

  const toggle = async () => {
    if (!registration || busy) return
    setBusy(true)
    try {
      const existing = await registration.pushManager.getSubscription()
      if (existing) {
        await api('/push/subscriptions', { method: 'DELETE', body: { endpoint: existing.endpoint } })
        await existing.unsubscribe()
        setEnabled(false)
        notify('Phone alerts disabled on this device.')
        return
      }

      if (Notification.permission === 'denied') {
        throw new Error('Notifications are blocked by your browser. Allow them in this site’s settings, then try again.')
      }
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Allow notifications to receive new donation alerts on this device.')

      const { public_key: applicationServerKey } = await api('/push/public-key')
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeApplicationKey(applicationServerKey),
      })
      await api('/push/subscriptions', { method: 'POST', body: subscription.toJSON() })
      setEnabled(true)
      notify('Phone alerts enabled on this device.')
    } catch (error) {
      notify(error.message || 'Could not set up phone alerts. Please try again.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const unavailable = setup === 'not-configured'
  const waitingForInstall = setup === 'ios-install'
  const unsupported = setup === 'unsupported' || setup === 'error'
  return (
    <button
      className="btn btn-soft btn-sm push-alerts"
      type="button"
      onClick={toggle}
      disabled={setup !== 'ready' || unavailable || waitingForInstall || unsupported || busy}
      title={unavailable ? 'The administrator must configure web push keys in Render.' : waitingForInstall ? 'On iPhone or iPad, use Share → Add to Home Screen, then open SurplusReach from its new icon.' : unsupported ? 'This browser does not support web push notifications.' : 'Show new donation alerts on this device.'}
      aria-label={enabled ? 'Disable phone alerts' : 'Enable phone alerts'}
    >
      <BellRing size={16} />
      <span>{unavailable ? 'Phone alerts unavailable' : waitingForInstall ? 'Add to Home Screen first' : unsupported ? 'Alerts unsupported here' : enabled ? 'Phone alerts on' : busy ? 'Please wait…' : 'Enable phone alerts'}</span>
    </button>
  )
}

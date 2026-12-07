import React, { useEffect, useRef, useState } from 'react'
import { Check, CheckCircle2, ChevronRight, CircleAlert, Clock, Info, LocateFixed, MapPin, X } from 'lucide-react'
import { DIET, foodEmoji, foodTone, initials, isUrgent, statusLabel, timeLeft } from '../lib/format'
import { geocodeAddress, newSessionToken, resolvePrediction, suggestAddresses } from '../lib/maps'

export function Toasts({ items, dismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          {t.type === 'error' ? <CircleAlert size={18} /> : <CheckCircle2 size={18} />}
          <span>{t.message}</span>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} /></button>
        </div>
      ))}
    </div>
  )
}

export function Modal({ title, subtitle, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const Avatar = ({ name, size = 36, tone }) => <span className={`avatar ${tone || ''}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(name)}</span>

export const StatusTag = ({ status }) => <span className={`tag tag-${status}`}>{statusLabel(status)}</span>

export const DietBadge = ({ diet }) => <span className={`diet diet-${diet}`}><i />{DIET[diet] || diet}</span>

export const TimeChip = ({ iso, done }) => {
  const urgent = isUrgent(iso)
  return <span className={`time-chip ${urgent && !done ? 'urgent' : ''}`}><Clock size={13} />{timeLeft(iso)}</span>
}

export const FoodTile = ({ type, size = 'md' }) => <span className={`food-tile food-${size} ${foodTone(type)}`} aria-hidden="true">{foodEmoji(type)}</span>

export function Metric({ label, value, unit, icon: Icon, tone = 'green', change, hint }) {
  return (
    <div className="metric">
      <div className="metric-top"><span className={`metric-icon tone-${tone}`}><Icon size={18} /></span><span className="metric-label">{label}</span></div>
      <div className="metric-value">{value}{unit && <small>{unit}</small>}</div>
      <div className="metric-foot">
        {change != null && <span className={`delta ${change >= 0 ? 'up' : 'down'}`}>{change >= 0 ? '+' : ''}{change}%</span>}
        <span>{hint}</span>
      </div>
    </div>
  )
}

export function Empty({ icon: Icon, title, text, action }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon size={26} /></span>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {action}
    </div>
  )
}

export function Notice({ tone = 'info', icon: Icon = Info, children, action }) {
  return <div className={`notice notice-${tone}`}><Icon size={18} /><div>{children}</div>{action}</div>
}

export function PageHead({ title, text, children }) {
  return <div className="page-head"><div><h1>{title}</h1>{text && <p>{text}</p>}</div>{children && <div className="page-head-actions">{children}</div>}</div>
}

export const Segmented = ({ options, value, onChange, label }) => (
  <div className="segmented" role="tablist" aria-label={label}>
    {options.map(([id, text, count]) => (
      <button key={id} role="tab" aria-selected={value === id} className={value === id ? 'on' : ''} onClick={() => onChange(id)}>{text}{count != null && <em>{count}</em>}</button>
    ))}
  </div>
)

const STEPS = ['Reserved', 'Volunteer', 'Collected', 'Delivered']
const STEP_AT = { claimed: 0, assigned: 1, in_transit: 2, completed: 3 }
export function Tracker({ status }) {
  if (status === 'cancelled') return <div className="tracker-cancelled">Reservation cancelled</div>
  const at = STEP_AT[status] ?? 0
  return (
    <ol className="tracker" aria-label="Pickup progress">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at || status === 'completed' ? 'done' : i === at ? 'now' : ''}>
          <span className="tracker-dot">{i < at || status === 'completed' ? <Check size={12} strokeWidth={3} /> : null}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  )
}

export function BarChart({ data, field, unit }) {
  const max = Math.max(...data.map((d) => d[field]), 1)
  const total = data.reduce((s, d) => s + d[field], 0)
  return (
    <div className="chart" role="img" aria-label={`${field} per day, total ${total} ${unit}`}>
      <div className="chart-bars">
        {data.map((d, i) => (
          <div key={d.date} className="chart-col" title={`${d.label}: ${d[field]} ${unit}`}>
            <span className="chart-val">{d[field] > 0 ? d[field] : ''}</span>
            <span className={`chart-bar ${i === data.length - 1 ? 'today' : ''}`} style={{ height: `${Math.max((d[field] / max) * 100, d[field] > 0 ? 6 : 2)}%` }} />
            <span className="chart-day">{d.label}</span>
          </div>
        ))}
      </div>
      {total === 0 && <div className="chart-empty">Deliveries will appear here once food reaches its destination.</div>}
    </div>
  )
}

export function Donut({ parts, centerLabel }) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  const r = 44, c = 2 * Math.PI * r
  let offset = 0
  return (
    <div className="donut-wrap">
      <div className="donut">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={r} className="donut-track" />
          {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
            const len = (p.value / total) * c
            const el = <circle key={p.label} cx="60" cy="60" r={r} stroke={p.color} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} className="donut-seg" />
            offset += len
            return el
          })}
        </svg>
        <div className="donut-center"><b>{total}</b><span>{centerLabel}</span></div>
      </div>
      <ul className="legend">{parts.map((p) => <li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value}</b></li>)}</ul>
    </div>
  )
}

/** Address field with Google Places suggestions. Works as a plain text field when Maps is unavailable. */
export function AddressInput({ value, resolved, onText, onPick, maps, placeholder, required, id, onLocate }) {
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const token = useRef(null)
  const timer = useRef(null)
  const broken = useRef(false)

  useEffect(() => { if (maps === 'ready') newSessionToken().then((t) => { token.current = t }).catch(() => { broken.current = true }) }, [maps])

  const onInput = (e) => {
    const v = e.target.value
    onText(v)
    clearTimeout(timer.current)
    if (maps !== 'ready' || broken.current || v.trim().length < 3) { setItems([]); return }
    timer.current = setTimeout(async () => {
      try { setItems(await suggestAddresses(v, token.current)); setOpen(true) } catch { broken.current = true; setItems([]) }
    }, 250)
  }
  const choose = async (item) => {
    setOpen(false); setItems([])
    try { const r = await resolvePrediction(item.prediction); token.current = await newSessionToken(); onPick(r) } catch { onText(item.text) }
  }
  const onBlur = () => {
    setTimeout(() => setOpen(false), 150)
    if (maps === 'ready' && value && value.trim().length > 4 && !resolved) geocodeAddress(value).then((r) => onPick({ ...r, address: value })).catch(() => {})
  }
  return (
    <div className="address">
      <div className="address-field">
        <MapPin size={17} />
        <input id={id} required={required} value={value} placeholder={placeholder} onChange={onInput} onBlur={onBlur} onFocus={() => items.length && setOpen(true)} autoComplete="off" role="combobox" aria-expanded={open} />
        {onLocate && <button type="button" className="icon-btn" title="Use my current location" aria-label="Use my current location" onClick={onLocate}><LocateFixed size={17} /></button>}
        {resolved && <span className="address-ok" title="Location pinned on the map"><Check size={15} strokeWidth={3} /></span>}
      </div>
      {open && items.length > 0 && (
        <ul className="suggest" role="listbox">
          {items.map((it) => <li key={it.text}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(it)}><MapPin size={15} />{it.text}<ChevronRight size={14} /></button></li>)}
        </ul>
      )}
    </div>
  )
}

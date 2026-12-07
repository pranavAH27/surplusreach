import React, { useEffect, useRef, useState } from 'react'
import { RotateCcw, Send, ShieldCheck, Sparkles, X } from 'lucide-react'
import { api } from '../lib/api'
import { firstName } from '../lib/format'

const SUGGESTIONS = {
  donor: ['How long can cooked rice stay out?', 'How should I pack hot food for pickup?', 'What allergen details should I share?'],
  ngo: ['How do I keep cooked food safe in transit?', 'What should I check when receiving food?', 'Help me plan a pickup route'],
  volunteer: ['What should I carry for a food pickup?', 'How do I keep hot and cold food safe?', 'What if the code does not match?'],
  admin: ['What should I check before verifying an NGO?', 'How is meals served estimated?', 'Which food types are riskiest?'],
}

/** Offline tips, used in preview mode or when the Gemini key is not configured. */
function offlineAnswer(q) {
  const t = q.toLowerCase()
  if (/(rice|cooked|out|room temp|how long)/.test(t)) return 'Cooked food should not sit between 5°C and 60°C for more than 2 hours (1 hour if it is hotter than 32°C outside). Cooked rice is a common culprit, so cool it fast and keep it covered. When unsure, throw it out.'
  if (/(pack|transport|carry|insulat|cold|hot)/.test(t)) return 'Keep hot food at 60°C or above and cold food at 5°C or below.\n- Use insulated boxes or bags.\n- Keep raw and cooked food apart.\n- Use clean, lidded, food-grade containers.\n- Go straight from pickup to drop-off.'
  if (/(allerg|nut|gluten|label)/.test(t)) return 'Share the main allergens (nuts, dairy, gluten, eggs, soy, fish and shellfish), the preparation time and a clear use-by time in your listing notes. Receivers rely on these details.'
  if (/(route|plan|map)/.test(t)) return 'Check pickup and drop-off addresses first, then open directions from the pickup card. Collect the food as close to your departure time as you can, and avoid stops between pickup and drop-off.'
  if (/(code|match)/.test(t)) return 'Ask the donor to open their pickup card and show the 6-digit handover code. If it still fails, contact the NGO to confirm you are assigned to this pickup. After several wrong tries the code locks for a few minutes.'
  return 'I can help with food safety, packing, pickup routes and how SurplusReach works. This is general guidance, so always follow your local food-safety rules.'
}

// Minimal, safe formatting: **bold**, "- " bullet lines and line breaks. Everything else stays plain text.
function Rich({ text }) {
  const blocks = []
  let list = []
  const flush = () => { if (list.length) { blocks.push(<ul key={`l${blocks.length}`}>{list.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>); list = [] } }
  text.split('\n').forEach((line, i) => {
    const m = line.match(/^\s*[-*•]\s+(.*)/)
    if (m) list.push(m[1]); else { flush(); if (line.trim()) blocks.push(<p key={i}>{inline(line)}</p>) }
  })
  flush()
  return <>{blocks}</>
}
const inline = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part))

export default function Chat({ user, onClose }) {
  const greet = { role: 'assistant', content: `Hi ${firstName(user.name)}! I can help with food safety, packing, pickups and using SurplusReach. What would you like to know?` }
  const [messages, setMessages] = useState([greet])
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(Boolean(user.demo))
  const [providers, setProviders] = useState([])
  const [choice, setChoice] = useState('auto')
  const [last, setLast] = useState(null)
  const end = useRef(null)

  useEffect(() => {
    if (user.demo) return
    api('/assistant/providers').then((d) => { setProviders(d.providers); if (!d.providers.length) setOffline(true) }).catch(() => {})
    api('/assistant/history').then((h) => h.length && setMessages([greet, ...h])).catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, busy])

  async function send(text) {
    const q = (text ?? value).trim()
    if (!q || busy) return
    setValue('')
    setMessages((m) => [...m, { role: 'user', content: q }])
    setBusy(true)
    try {
      if (user.demo) throw Object.assign(new Error('demo'), { status: 503 })
      const d = await api('/assistant/chat', { method: 'POST', body: { message: q, provider: choice === 'auto' ? undefined : choice } })
      setOffline(false); setLast(providers.find((p) => p.id === d.provider)?.label || d.provider)
      setMessages((m) => [...m, { role: 'assistant', content: d.reply }])
    } catch (e) {
      if (e.status === 503 || e.status === 0) { setOffline(true); setMessages((m) => [...m, { role: 'assistant', content: offlineAnswer(q), offline: true }]) }
      else setMessages((m) => [...m, { role: 'assistant', content: e.message, error: true }])
    } finally { setBusy(false) }
  }
  const reset = async () => { if (!user.demo) await api('/assistant/history', { method: 'DELETE' }).catch(() => {}); setMessages([greet]) }

  return (
    <div className="backdrop drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="SurplusReach assistant">
        <header className="drawer-head">
          <span className="chat-logo"><Sparkles size={20} /></span>
          <div><b>SurplusReach assistant</b><small>{offline ? 'Basic tips (no AI assistant connected)' : last ? `Answered by ${last}` : providers.length ? 'Free AI assistants ready' : 'Ask me anything'}</small></div>
          <button className="icon-btn" title="Start over" aria-label="Start a new conversation" onClick={reset}><RotateCcw size={17} /></button>
          <button className="icon-btn" aria-label="Close assistant" onClick={onClose}><X size={20} /></button>
        </header>
        {providers.length > 1 && (
          <label className="provider-pick"><span>Assistant</span>
            <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Choose assistant"><option value="auto">Automatic (falls back if one is busy)</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          </label>
        )}
        <div className="chat-scroll">
          {messages.map((m, i) => (
            <div key={i} className={`msg msg-${m.role} ${m.error ? 'msg-error' : ''}`}>
              <div className="bubble"><Rich text={m.content} />{m.offline && <small className="bubble-note">General tips. Connect an AI assistant for tailored answers.</small>}</div>
            </div>
          ))}
          {busy && <div className="msg msg-assistant"><div className="bubble typing" aria-label="Assistant is typing"><i /><i /><i /></div></div>}
          {messages.length === 1 && (
            <div className="suggest-chips">{(SUGGESTIONS[user.role] || SUGGESTIONS.ngo).map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          )}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
          <textarea rows={1} value={value} maxLength={4000} placeholder="Ask about food safety or pickups" onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} aria-label="Message" />
          <button className="send" disabled={!value.trim() || busy} aria-label="Send message"><Send size={18} /></button>
        </form>
        <p className="chat-note"><ShieldCheck size={14} />AI answers are general guidance, not a food-safety certification. Follow local rules.</p>
      </aside>
    </div>
  )
}

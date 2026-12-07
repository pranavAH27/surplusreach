import React, { useState } from 'react'
import { ArrowRight, Building2, Eye, EyeOff, HandHeart, Mail, MailCheck, ShieldCheck, Soup, Truck } from 'lucide-react'
import Brand from './Brand'
import { api } from '../lib/api'
import { DEMO_USERS } from '../lib/demoData'
import { fbCurrentToken, fbGoogle, fbReset, fbResendVerification, fbSignIn, fbSignUp, firebaseEnabled, firebaseMessage } from '../lib/firebase'

const ROLES = [
  { id: 'donor', icon: Soup, title: 'Food donor', text: 'Restaurant, hotel, caterer or shop with surplus food' },
  { id: 'ngo', icon: Building2, title: 'NGO or food bank', text: 'We feed people and collect donations' },
  { id: 'volunteer', icon: Truck, title: 'Volunteer', text: 'I can collect and deliver food' },
]
const JOURNEY = [
  ['🍲', 'Listed', 'A hotel posts 42 surplus meals with a use-by time'],
  ['🤝', 'Reserved', 'A verified NGO nearby claims the batch'],
  ['🛵', 'Collected', 'A volunteer picks up using a handover code'],
  ['🥣', 'Delivered', 'Dinner is served and the impact is recorded'],
]
const LEGACY_FALLBACK = ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password']

function RolePicker({ role, setRole }) {
  return (
    <div className="role-grid" role="radiogroup" aria-label="I am joining as">
      {ROLES.map(({ id, icon: Icon, title, text }) => (
        <button type="button" key={id} role="radio" aria-checked={role === id} className={`role-card ${role === id ? 'on' : ''}`} onClick={() => setRole(id)}>
          <span className="role-icon"><Icon size={20} /></span>
          <span><b>{title}</b><small>{text}</small></span>
        </button>
      ))}
    </div>
  )
}

const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.4-4.8 7.1l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.4z" /><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" /></svg>
)

export default function Auth({ onSession, notify }) {
  const [mode, setMode] = useState('login') // login | register | reset | verify | role
  const [role, setRole] = useState('ngo')
  const [form, setForm] = useState({ name: '', organization_name: '', email: '', password: '' })
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [pending, setPending] = useState(null) // { idToken } waiting for the person to choose a role
  const [preview, setPreview] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const go = (m) => { setMode(m); setError(''); setInfo('') }

  async function exchange(idToken, extra = {}) {
    try {
      const d = await api('/auth/firebase', { method: 'POST', auth: false, body: { id_token: idToken, ...extra } })
      onSession(d.user, d.access_token)
    } catch (e) {
      if (e.status === 428) { setPending({ idToken }); go('role'); return }
      throw e
    }
  }
  const wrap = (fn) => async (e) => {
    e?.preventDefault()
    setBusy(true); setError(''); setInfo('')
    try { await fn() } catch (err) { const m = err.code ? firebaseMessage(err) : err.message; if (m) setError(m) } finally { setBusy(false) }
  }
  const profile = () => ({ role, name: form.name || undefined, organization_name: role === 'volunteer' ? undefined : form.organization_name || undefined })

  const legacyLogin = async () => {
    const d = await api('/auth/login', { method: 'POST', auth: false, body: { email: form.email, password: form.password } })
    onSession(d.user, d.access_token)
  }

  const submitLogin = wrap(async () => {
    if (!firebaseEnabled) return legacyLogin()
    try {
      const u = await fbSignIn(form.email, form.password)
      if (!u.emailVerified) { go('verify'); setInfo(`Verify ${form.email} to continue. We can resend the link.`); return }
      await exchange(await u.getIdToken())
    } catch (e) {
      if (e.code && LEGACY_FALLBACK.includes(e.code)) {
        try { return await legacyLogin() } catch { throw e }
      }
      throw e
    }
  })

  const submitRegister = wrap(async () => {
    if (!firebaseEnabled) {
      const d = await api('/auth/register', { method: 'POST', auth: false, body: { name: form.name, email: form.email, password: form.password, role, organization_name: role === 'volunteer' ? undefined : form.organization_name || undefined } })
      return onSession(d.user, d.access_token)
    }
    await fbSignUp(form.email, form.password, form.name)
    go('verify'); setInfo(`We sent a verification link to ${form.email}.`)
  })

  const submitVerified = wrap(async () => {
    const t = await fbCurrentToken()
    if (!t) { go('login'); setError('Your session expired. Sign in again.'); return }
    if (!t.verified) { setError('Not verified yet. Open the link in your email (check spam too), then try again.'); return }
    await exchange(t.token, profile())
  })

  const google = wrap(async () => {
    const u = await fbGoogle()
    await exchange(await u.getIdToken(), mode === 'register' ? profile() : {})
  })

  const submitRole = wrap(async () => { await exchange(pending.idToken, profile()) })

  const submitReset = wrap(async () => { await fbReset(form.email); setInfo('If that email has an account, a reset link is on its way.') })

  const resend = wrap(async () => { await fbResendVerification(); setInfo('Verification link sent again.') })

  const openPreview = (r) => { onSession(DEMO_USERS[r], null); notify('Preview workspace opened. Changes stay in this browser tab.') }

  const head = {
    login: ['Welcome back', 'Sign in to your SurplusReach workspace.'],
    register: ['Join the network', 'Create an account in under a minute.'],
    reset: ['Reset your password', 'Enter your email and we will send a reset link.'],
    verify: ['Check your inbox', 'One quick step before you get started.'],
    role: ['One last thing', 'Tell us how you will use SurplusReach.'],
  }[mode]

  return (
    <div className="auth">
      <aside className="auth-hero">
        <Brand light />
        <div className="auth-pitch">
          <h1>Good food has a&nbsp;next&nbsp;stop.</h1>
          <p>SurplusReach connects restaurants, NGOs and volunteers so surplus meals reach people the same day, with every handover tracked.</p>
          <ol className="journey">
            {JOURNEY.map(([emoji, title, text]) => (
              <li key={title}><span className="journey-icon">{emoji}</span><span><b>{title}</b><small>{text}</small></span></li>
            ))}
          </ol>
        </div>
        <div className="auth-foot"><HandHeart size={16} /> Supporting UN Sustainable Development Goals 2, 12 and 17</div>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          <div className="auth-mobile-brand"><Brand /></div>
          <h2>{head[0]}</h2>
          <p className="auth-sub">{head[1]}</p>

          {error && <div className="form-error" role="alert">{error}</div>}
          {info && <div className="form-info" role="status"><MailCheck size={16} />{info}</div>}

          {mode === 'verify' ? (
            <form onSubmit={submitVerified}>
              <p className="auth-body">Open the verification link we emailed you, then come back and continue. Verified emails keep every account on the network genuine.</p>
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Checking…' : 'I have verified my email'} <ArrowRight size={17} /></button>
              <button type="button" className="btn btn-quiet btn-block" onClick={resend} disabled={busy}>Send the link again</button>
              <button type="button" className="link-btn" onClick={() => go('login')}>Back to sign in</button>
            </form>
          ) : mode === 'role' ? (
            <form onSubmit={submitRole}>
              <RolePicker role={role} setRole={setRole} />
              {role !== 'volunteer' && <Field label={role === 'ngo' ? 'Organisation name' : 'Business name'}><input required value={form.organization_name} onChange={set('organization_name')} placeholder={role === 'ngo' ? 'e.g. Second Harvest Collective' : 'e.g. Juniper & Co.'} /></Field>}
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Please wait…' : 'Continue'} <ArrowRight size={17} /></button>
              <button type="button" className="link-btn" onClick={() => go('login')}>Use a different account</button>
            </form>
          ) : mode === 'reset' ? (
            firebaseEnabled ? (
              <form onSubmit={submitReset}>
                <Field label="Email address"><input type="email" required autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@organisation.org" /></Field>
                <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
                <button type="button" className="link-btn" onClick={() => go('login')}>Back to sign in</button>
              </form>
            ) : (
              <div>
                <p className="auth-body">Password reset by email needs Firebase Authentication, which is not set up on this server yet. Ask your SurplusReach administrator to reset your password.</p>
                <button type="button" className="link-btn" onClick={() => go('login')}>Back to sign in</button>
              </div>
            )
          ) : (
            <>
              {firebaseEnabled && (
                <>
                  <button type="button" className="btn btn-google btn-block" onClick={google} disabled={busy}><GoogleG /> Continue with Google</button>
                  <div className="divider"><span>or use email</span></div>
                </>
              )}
              <form onSubmit={mode === 'login' ? submitLogin : submitRegister}>
                {mode === 'register' && (
                  <>
                    <RolePicker role={role} setRole={setRole} />
                    {role === 'ngo' && <p className="hint"><ShieldCheck size={15} /> NGO accounts are reviewed by an administrator before they can reserve food.</p>}
                    <Field label="Your name"><input required minLength={2} autoComplete="name" value={form.name} onChange={set('name')} placeholder="e.g. Asha Menon" /></Field>
                    {role !== 'volunteer' && <Field label={role === 'ngo' ? 'Organisation name' : 'Business name'}><input required value={form.organization_name} onChange={set('organization_name')} placeholder={role === 'ngo' ? 'e.g. Second Harvest Collective' : 'e.g. Juniper & Co.'} /></Field>}
                  </>
                )}
                <Field label="Email address"><span className="input-icon"><Mail size={17} /><input type="email" required autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@organisation.org" /></span></Field>
                <Field label="Password" aside={mode === 'login' && <button type="button" className="link-btn inline" onClick={() => go('reset')}>Forgot password?</button>}>
                  <span className="input-icon">
                    <input type={show ? 'text' : 'password'} required minLength={mode === 'register' ? 8 : 1} maxLength={72} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} />
                    <button type="button" className="icon-btn eye" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                  </span>
                </Field>
                <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={17} /></button>
              </form>
              <p className="auth-switch">
                {mode === 'login' ? <>New here? <button className="link-btn inline" onClick={() => go('register')}>Create an account</button></> : <>Already registered? <button className="link-btn inline" onClick={() => go('login')}>Sign in</button></>}
              </p>
              {mode === 'login' && (
                <div className="preview">
                  <button type="button" className="preview-toggle" aria-expanded={preview} onClick={() => setPreview(!preview)}>Just looking around? Open a preview workspace</button>
                  {preview && (
                    <div className="preview-grid">
                      {[['donor', 'Donor'], ['ngo', 'NGO'], ['volunteer', 'Volunteer'], ['admin', 'Admin']].map(([id, label]) => <button key={id} type="button" onClick={() => openPreview(id)}>{label}</button>)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function Field({ label, aside, children }) {
  return <label className="field"><span className="field-label">{label}{aside}</span>{children}</label>
}

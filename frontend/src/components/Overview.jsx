import React, { useState } from 'react'
import { ArrowRight, Building2, CheckCircle2, Inbox, Leaf, MapPin, Package, Plus, Search, Truck, UtensilsCrossed, Users } from 'lucide-react'
import { BarChart, Donut, DietBadge, Empty, FoodTile, Metric, Notice, PageHead, Segmented, StatusTag, TimeChip } from './ui'
import { firstName, greeting, num, pct, todayLabel } from '../lib/format'

const COPY = {
  donor: 'Here is how your surplus food is moving.',
  ngo: 'Here is what is happening across your pickups today.',
  volunteer: 'Reserved food is waiting for someone to collect it.',
  admin: 'A look at activity and impact across the network.',
}

function Attention({ items }) {
  if (!items.length) return <Empty icon={CheckCircle2} title="You are all caught up" text="Nothing needs your attention right now." />
  return (
    <ul className="attention">
      {items.map((a) => (
        <li key={a.key}>
          <span className={`attn-icon tone-${a.tone || 'green'}`}><a.icon size={18} /></span>
          <span className="attn-text"><b>{a.title}</b><small>{a.text}</small></span>
          <button className="btn btn-soft btn-sm" onClick={a.onClick}>{a.cta}<ArrowRight size={15} /></button>
        </li>
      ))}
    </ul>
  )
}

export default function Overview({ user, store, setTab, openListing, openProfile }) {
  const { stats, donations, claims, openTasks } = store
  const [metric, setMetric] = useState('meals')
  const role = user.role
  const s = stats || { kg_rescued: 0, meals: 0, completed: 0, active_pickups: 0, active_listings: 0, partners: 0, week_kg: 0, week_meals: 0, prev_week_kg: 0, prev_week_meals: 0, series: [], donations: {}, claims: {} }
  const available = donations.filter((d) => d.status === 'available')

  const attention = []
  if (role === 'donor') {
    claims.filter((c) => c.status === 'claimed').forEach((c) => attention.push({ key: `c${c.id}`, icon: Package, tone: 'amber', title: `${c.ngo_name || 'An NGO'} reserved "${c.donation.food_name}"`, text: 'Reveal the handover code when the volunteer arrives.', cta: 'View code', onClick: () => setTab('pickups') }))
    if (!donations.some((d) => d.status === 'available')) attention.push({ key: 'post', icon: Plus, title: 'No food listed right now', text: 'Post surplus as soon as you know about it, so NGOs can plan.', cta: 'Post food', onClick: openListing })
  }
  if (role === 'ngo') {
    claims.filter((c) => c.status === 'claimed').forEach((c) => attention.push({ key: `c${c.id}`, icon: Users, tone: 'amber', title: `"${c.donation.food_name}" needs a volunteer`, text: 'Assign one, or wait for a volunteer to accept it.', cta: 'Assign', onClick: () => setTab('pickups') }))
    available.filter((d) => d.expiry_time && new Date(d.expiry_time) - Date.now() < 2 * 3600000).slice(0, 2).forEach((d) => attention.push({ key: `u${d.id}`, icon: UtensilsCrossed, tone: 'coral', title: `${d.food_name} expires soon`, text: `${d.quantity} ${d.unit} from ${d.donor_name || 'a local donor'}.`, cta: 'Reserve', onClick: () => setTab('find') }))
  }
  if (role === 'volunteer') {
    claims.filter((c) => ['assigned', 'in_transit'].includes(c.status)).forEach((c) => attention.push({ key: `c${c.id}`, icon: Truck, tone: c.status === 'in_transit' ? 'sky' : 'amber', title: c.status === 'in_transit' ? `Deliver "${c.donation.food_name}"` : `Collect "${c.donation.food_name}"`, text: c.status === 'in_transit' ? `Drop off at ${c.ngo_name || 'the NGO'}.` : `Pickup at ${c.donation.pickup_address.split(',')[0]}.`, cta: 'Open', onClick: () => setTab('pickups') }))
    if (openTasks.length) attention.push({ key: 'open', icon: Inbox, tone: 'green', title: `${openTasks.length} pickup${openTasks.length > 1 ? 's' : ''} need a volunteer`, text: 'Accept one that works for your route.', cta: 'See tasks', onClick: () => setTab('tasks') })
  }
  if (role === 'admin') {
    if (s.pending_ngos) attention.push({ key: 'ngos', icon: Building2, tone: 'amber', title: `${s.pending_ngos} organisation${s.pending_ngos > 1 ? 's' : ''} awaiting verification`, text: 'NGOs cannot reserve food until you verify them.', cta: 'Review', onClick: () => setTab('verification') })
  }
  if (role !== 'admin' && role !== 'volunteer' && !user.address && !user.demo) attention.push({ key: 'addr', icon: MapPin, tone: 'sky', title: 'Add your address', text: role === 'ngo' ? 'Volunteers need your drop-off point, and you get distances to donations.' : 'Volunteers and NGOs see where to collect from.', cta: 'Add address', onClick: openProfile })

  const parts = role === 'ngo' || role === 'volunteer'
    ? [{ label: 'Waiting for volunteer', value: s.claims.claimed || 0, color: '#f0a32a' }, { label: 'Volunteer assigned', value: s.claims.assigned || 0, color: '#2f7fc1' }, { label: 'On the way', value: s.claims.in_transit || 0, color: '#7c5cc4' }, { label: 'Delivered', value: s.claims.completed || 0, color: '#17794f' }]
    : [{ label: 'Available', value: s.donations.available || 0, color: '#17794f' }, { label: 'Reserved', value: s.donations.claimed || 0, color: '#f0a32a' }, { label: 'On the way', value: s.donations.in_transit || 0, color: '#7c5cc4' }, { label: 'Delivered', value: s.donations.completed || 0, color: '#2f7fc1' }, { label: 'Expired', value: s.donations.expired || 0, color: '#b9c4bd' }]

  const latest = role === 'donor' ? donations.slice(0, 4) : role === 'volunteer' ? openTasks.slice(0, 4).map((c) => ({ ...c.donation, _claim: true })) : available.slice(0, 4)
  const latestTitle = role === 'donor' ? 'Your latest listings' : role === 'volunteer' ? 'Open pickups' : 'Fresh donations'
  const viewAll = role === 'donor' ? 'listings' : role === 'volunteer' ? 'tasks' : role === 'ngo' ? 'find' : 'donations'

  return (
    <>
      <PageHead title={`${greeting()}, ${firstName(user.name)}`} text={`${todayLabel()}. ${COPY[role]}`}>
        {role === 'donor' && <button className="btn btn-primary" onClick={openListing}><Plus size={18} /> Post surplus food</button>}
        {role === 'ngo' && <button className="btn btn-primary" onClick={() => setTab('find')}><Search size={18} /> Find food</button>}
        {role === 'volunteer' && <button className="btn btn-primary" onClick={() => setTab('tasks')}><Inbox size={18} /> Open tasks</button>}
      </PageHead>

      {role === 'ngo' && !user.is_verified && <Notice tone="warn" icon={Building2}><b>Verification pending.</b> An administrator will review your organisation soon. You can browse food now and reserve it once you are verified.</Notice>}

      <section className="metrics">
        <Metric label="Food rescued" value={num(s.kg_rescued)} unit="kg" icon={Leaf} change={pct(s.week_kg, s.prev_week_kg)} hint="vs previous 7 days" />
        <Metric label="Meals served" value={num(s.meals)} icon={UtensilsCrossed} tone="amber" change={pct(s.week_meals, s.prev_week_meals)} hint="vs previous 7 days" />
        <Metric label={role === 'donor' ? 'Live listings' : 'Active pickups'} value={num(role === 'donor' ? s.active_listings : s.active_pickups)} icon={role === 'donor' ? Package : Truck} tone="sky" hint={role === 'donor' ? 'Available to NGOs now' : 'Reserved, assigned or on the way'} />
        <Metric label={role === 'admin' ? 'Members' : role === 'donor' ? 'NGOs helped' : 'Donors worked with'} value={num(s.partners)} icon={Users} tone="violet" hint={role === 'admin' ? 'Donors, NGOs and volunteers' : 'Across all deliveries'} />
      </section>

      <section className="grid-2">
        <div className="card">
          <div className="card-head">
            <div><h2>Last 7 days</h2><p>Delivered {metric === 'meals' ? 'meals' : 'food in kg'}{role === 'admin' ? ' across the network' : ''}</p></div>
            <Segmented label="Chart measure" value={metric} onChange={setMetric} options={[['meals', 'Meals'], ['kg', 'Kilograms']]} />
          </div>
          <BarChart data={s.series} field={metric} unit={metric === 'meals' ? 'meals' : 'kg'} />
        </div>
        <div className="card">
          <div className="card-head"><div><h2>{role === 'ngo' || role === 'volunteer' ? 'Pickup status' : 'Donation status'}</h2><p>{role === 'admin' ? 'All listings on the network' : 'Everything in one view'}</p></div></div>
          <Donut parts={parts} centerLabel={role === 'ngo' || role === 'volunteer' ? 'pickups' : 'listings'} />
        </div>
      </section>

      <section className="grid-2 grid-2-even">
        <div className="card">
          <div className="card-head"><div><h2>Needs your attention</h2><p>The next best actions</p></div></div>
          <Attention items={attention.slice(0, 4)} />
        </div>
        <div className="card">
          <div className="card-head"><div><h2>{latestTitle}</h2></div><button className="link-btn inline" onClick={() => setTab(viewAll)}>View all <ArrowRight size={15} /></button></div>
          {latest.length === 0 ? <Empty icon={Package} title="Nothing here yet" text={role === 'donor' ? 'Post your first donation to get started.' : 'New items will show up here.'} /> : (
            <ul className="mini-list">
              {latest.map((d) => (
                <li key={d.id}>
                  <FoodTile type={d.food_type} size="sm" />
                  <span className="mini-text"><b>{d.food_name}</b><small>{d.quantity} {d.unit}{role !== 'donor' && d.donor_name ? ` from ${d.donor_name}` : ''}</small></span>
                  {role === 'donor' ? <StatusTag status={d.status} /> : <TimeChip iso={d.expiry_time} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  )
}

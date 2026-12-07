import React, { useState } from 'react'
import { Package, Pencil, Plus, Trash2 } from 'lucide-react'
import { DietBadge, Empty, FoodTile, PageHead, Segmented, StatusTag, TimeChip } from './ui'
import { shortDate } from '../lib/format'

const TABS = [
  ['all', 'All', () => true],
  ['available', 'Available', (d) => d.status === 'available'],
  ['active', 'In progress', (d) => ['claimed', 'in_transit'].includes(d.status)],
  ['completed', 'Delivered', (d) => d.status === 'completed'],
  ['expired', 'Expired', (d) => d.status === 'expired'],
]

export default function Listings({ store, user, onCreate, onEdit, admin }) {
  const [tab, setTab] = useState('all')
  const [confirm, setConfirm] = useState(null)
  const rows = store.donations
  const shown = rows.filter(TABS.find((t) => t[0] === tab)[2])

  const remove = async (d) => { await store.actions.deleteDonation(d.id); setConfirm(null) }

  return (
    <>
      <PageHead title={admin ? 'All donations' : 'Your listings'} text={admin ? 'Every listing on the network, read only.' : 'Post surplus food and follow it until it is delivered.'}>
        {!admin && <button className="btn btn-primary" onClick={onCreate}><Plus size={18} /> Post surplus food</button>}
      </PageHead>
      <Segmented label="Filter listings" value={tab} onChange={setTab} options={TABS.map(([id, text, fn]) => [id, text, rows.filter(fn).length])} />
      {shown.length === 0 ? (
        <div className="card">
          <Empty icon={Package} title={rows.length ? 'Nothing in this view' : 'No listings yet'} text={rows.length ? 'Try another filter.' : 'Post your first donation and nearby NGOs will see it right away.'} action={!admin && !rows.length && <button className="btn btn-primary" onClick={onCreate}><Plus size={18} /> Post surplus food</button>} />
        </div>
      ) : (
        <ul className="rows">
          {shown.map((d) => (
            <li key={d.id} className="row-card">
              <FoodTile type={d.food_type} />
              <div className="row-main">
                <b>{d.food_name}</b>
                <small>{admin && d.donor_name ? `${d.donor_name} · ` : ''}{d.quantity} {d.unit} · Posted {shortDate(d.created_at)}</small>
                <small className="row-addr">{d.pickup_address}</small>
              </div>
              <div className="row-side"><DietBadge diet={d.dietary_info} /><StatusTag status={d.status} />{['available', 'claimed'].includes(d.status) && <TimeChip iso={d.expiry_time} />}</div>
              {!admin && (
                <div className="row-actions">
                  {confirm === d.id ? (
                    <>
                      <span className="faint">Remove this listing?</span>
                      <button className="btn btn-danger btn-sm" onClick={() => remove(d)}>Remove</button>
                      <button className="btn btn-quiet btn-sm" onClick={() => setConfirm(null)}>Keep</button>
                    </>
                  ) : (
                    <>
                      {d.status === 'available' && <button className="icon-btn" title="Edit listing" aria-label={`Edit ${d.food_name}`} onClick={() => onEdit(d)}><Pencil size={17} /></button>}
                      {['available', 'expired'].includes(d.status) && <button className="icon-btn danger" title="Remove listing" aria-label={`Remove ${d.food_name}`} onClick={() => setConfirm(d.id)}><Trash2 size={17} /></button>}
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

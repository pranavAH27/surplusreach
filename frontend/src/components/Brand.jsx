import React from 'react'

export const Mark = ({ size = 36 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="currentColor" opacity="0" />
    <path d="M44 14C26 14 16 24 16 38c0 4 1 8 3 11 3-12 10-19 20-24-8 7-13 14-15 25 2 1 5 1 7 1 14 0 19-12 19-27 0-4 0-8-1-10z" fill="#f4b33d" />
  </svg>
)

export default function Brand({ light }) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''}`}>
      <span className="brand-mark"><Mark size={30} /></span>
      <span className="brand-name">Surplus<b>Reach</b></span>
    </div>
  )
}

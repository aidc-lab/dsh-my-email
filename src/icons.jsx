import React from 'react'

const P = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></>,
  mailOpen: <><path d="M3.5 10.5 12 4l8.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19Z" /><path d="m4 10.5 8 5.5 8-5.5" /></>,
  inbox: <><path d="M4 5.5h16v13H4z" /><path d="M4 13h4l1.5 2h5L16 13h4" /></>,
  focus: <><path d="M12 3.5 14 9l5.5 2-5.5 2-2 5.5-2-5.5L4.5 11 10 9Z" /><path d="M19 4v3M17.5 5.5h3" /></>,
  reply: <><path d="M9 7 4 12l5 5" /><path d="M4 12h10a6 6 0 0 1 6 6v1" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.8v.2" /></>,
  star: <path d="m12 3.8 2.6 5.3 5.9.8-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.9l5.9-.8Z" />,
  sent: <><path d="M21 3.5 10.5 14" /><path d="M21 3.5 14.5 21l-4-7.5L3 9.5Z" /></>,
  pencil: <><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17Z" /><path d="m14 7 3 3" /></>,
  archive: <><rect x="3.5" y="4.5" width="17" height="4" rx="1" /><path d="M5 8.5v10A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-10" /><path d="M9.5 12.5h5" /></>,
  trash: <><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-12" /><path d="M10 11v5.5M14 11v5.5" /></>,
  tag: <><path d="M3.8 12.4V4.5a.7.7 0 0 1 .7-.7h7.9l8 8-8.6 8.6Z" /><circle cx="8" cy="8" r="1.2" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.5 4.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-3.5L4 9" /><path d="M4 4.5V9h4.5" /><path d="M4 13a8 8 0 0 0 14.5 3.5L20 15" /><path d="M20 19.5V15h-4.5" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.4 1a7 7 0 0 0-2.1-1.2L14 3h-4l-.4 2.7a7 7 0 0 0-2.1 1.2l-2.4-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 2.1 1.2L10 21h4l.4-2.7a7 7 0 0 0 2.1-1.2l2.4 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z" /></>,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  more: <><circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  shield: <><path d="M12 3 5 6v5.5c0 4.2 2.8 7.6 7 9.5 4.2-1.9 7-5.3 7-9.5V6Z" /><path d="m9 12 2 2 4-4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4" /></>,
  sunset: <><path d="M4 17h16M7 20h10" /><path d="M7.5 14a4.5 4.5 0 0 1 9 0" /><path d="M12 4v3M5 8l1.7 1.7M19 8l-1.7 1.7" /></>,
  moon: <path d="M20 14.5A8.2 8.2 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />,
  sparkles: <><path d="M11 3.5 12.8 8 17 9.8 12.8 11.6 11 16l-1.8-4.4L5 9.8 9.2 8Z" fill="currentColor" stroke="none" /><path d="M18.5 13.5 19.5 16l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1Z" fill="currentColor" stroke="none" /></>,
  send: <><path d="M21 3.5 10.5 14" /><path d="M21 3.5 14.5 21l-4-7.5L3 9.5Z" /></>,
  paperclip: <path d="m20 11.5-8.3 8.3a5 5 0 0 1-7-7L13 4.5a3.4 3.4 0 0 1 4.8 4.8l-8.3 8.2a1.7 1.7 0 0 1-2.4-2.4l7.6-7.5" />,
  download: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M4.5 19.5h15" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 6.5" />,
  alert: <><path d="M12 4 21 20H3Z" /><path d="M12 10v4.5M12 17.2v.2" /></>,
  undo: <><path d="M9 8 4 12l5 4" /><path d="M4 12h9.5a6 6 0 0 1 6 6v.5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  sidebar: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9 4.5v15" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  arrowLeft: <><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></>,
  arrowUp: <><path d="M12 19V5" /><path d="m6 11 6-6 6 6" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  bot: <><rect x="4" y="7.5" width="16" height="11.5" rx="3" /><path d="M12 4v3.5M9 12.5v.3M15 12.5v.3M9.5 15.5h5" /></>,
  external: <><path d="M13 5h6v6M19 5l-8 8" /><path d="M10 6H6a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 6 19h10a1.5 1.5 0 0 0 1.5-1.5V14" /></>,
  folder: <path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />,
  filter: <path d="M4 5h16l-6 7.2V19l-4-2v-4.8Z" />,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.5 6.2A9.7 9.7 0 0 1 12 6c5 0 8.5 6 8.5 6a15 15 0 0 1-2.6 3.3M6.2 7.6A15 15 0 0 0 3.5 12s3.5 6 8.5 6a9 9 0 0 0 3.2-.6" /><path d="M9.8 9.8a3 3 0 0 0 4.4 4.4" /></>,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.4" /><path d="m5 17 4.5-4 3.5 3 2.5-2 3.5 3" /></>,
  replyAll: <><path d="m7 7-4 4 4 4M3 11h9a6 6 0 0 1 6 6" /><path d="m12 7-4 4 4 4M8 11h8a5 5 0 0 1 5 5" /></>,
}

export function Icon({ name, size = 18, strokeWidth = 1.7, filled = false, className = '', style, ...rest }) {
  const content = P[name] || P.mail
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={style}
      {...rest}
    >
      {content}
    </svg>
  )
}

export function MailLogo({ size = 34 }) {
  const gradientId = `me-logo-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="5" y1="3" x2="35" y2="38" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7FAED0" />
          <stop offset="0.55" stopColor="#4B81A9" />
          <stop offset="1" stopColor="#2C5A7D" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="37" height="37" rx="11.5" fill={`url(#${gradientId})`} />
      <rect x="2" y="2" width="36" height="36" rx="11" stroke="rgba(255, 255, 255, 0.24)" strokeWidth="1" />
      <rect x="8.5" y="12" width="23" height="16.5" rx="4" stroke="#FFFFFF" strokeWidth="1.9" />
      <path d="m9.5 14.5 10.5 8 10.5-8" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m29 6.6.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9Z" fill="#F3D3AE" />
    </svg>
  )
}

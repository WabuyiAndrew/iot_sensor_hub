export default function PlatformMark({ size = 22, strokeWidth = 1.8 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      focusable="false"
    >
      <path
        d="M12 12 5.2 5.2M12 12l6.8-6.8M12 12v7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={strokeWidth}
      />
      <circle cx="5" cy="5" r="2" fill="var(--industrial-yellow, #f4d84f)" />
      <circle cx="19" cy="5" r="2" fill="var(--industrial-yellow, #f4d84f)" />
      <circle cx="12" cy="20" r="2" fill="var(--industrial-yellow, #f4d84f)" />
      <rect x="9" y="9" width="6" height="6" rx="1.8" fill="currentColor" />
    </svg>
  )
}

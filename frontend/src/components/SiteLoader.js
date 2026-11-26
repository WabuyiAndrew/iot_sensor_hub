import PlatformMark from "./PlatformMark"
import "./SiteLoader.css"

export default function SiteLoader({
  message = "Loading...",
  caption = "Preparing your workspace",
  variant = "default",
  children,
}) {
  return (
    <div className={`site-loader site-loader--${variant}`} role="status" aria-live="polite" aria-busy="true">
      <div className="site-loader-card">
        <span className="site-loader-mark" aria-hidden="true">
          <PlatformMark size={28} strokeWidth={1.8} />
          <span className="site-loader-ring" />
        </span>
        <span className="site-loader-kicker">CONNECTED IOT PLATFORM</span>
        <span className="site-loader-message">{message}</span>
        <span className="site-loader-caption">{caption}</span>
        {children && <div className="site-loader-status">{children}</div>}
      </div>
    </div>
  )
}

import { useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { ArrowRight, Menu, X } from "lucide-react"
import "./LandingPage.css"
import PlatformMark from "./PlatformMark"

export function PublicSiteHeader() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const sectionLink = (section) => (pathname === "/" ? `#${section}` : `/#${section}`)

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="site-brand" aria-label="bonaa home">
          <span className="site-brand-mark"><PlatformMark size={23} /></span>
          <span>bonaa<small>CONNECTED IOT PLATFORM</small></span>
        </Link>
        <button
          className="site-menu-button"
          onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
          aria-label={isMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMenuOpen}
        >
          {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <nav className={`site-nav ${isMenuOpen ? "open" : ""}`} aria-label="Main navigation">
          <Link to={sectionLink("platform")} onClick={() => setIsMenuOpen(false)}>Platform</Link>
          <Link to={sectionLink("workflow")} onClick={() => setIsMenuOpen(false)}>How it works</Link>
          <Link to="/blog" onClick={() => setIsMenuOpen(false)}>Insights</Link>
          <Link to={sectionLink("contact")} onClick={() => setIsMenuOpen(false)}>Contact</Link>
          <Link to="/login" className="site-nav-cta" onClick={() => setIsMenuOpen(false)}>
            Sign in <ArrowRight size={15} />
          </Link>
        </nav>
      </div>
    </header>
  )
}

export function PublicSiteFooter() {
  const { pathname } = useLocation()
  const contactLink = pathname === "/" ? "#contact" : "/#contact"

  return (
    <footer className="site-footer">
      <div className="site-container">
        <Link to="/" className="site-brand">
          <span className="site-brand-mark"><PlatformMark size={21} /></span>
          <span>bonaa<small>CONNECTED IOT PLATFORM</small></span>
        </Link>
        <span>Connected operations, made clearer.</span>
        <div>
          <Link to="/blog">Insights</Link>
          <Link to="/login">Sign in</Link>
          <Link to={contactLink}>Contact</Link>
        </div>
        <a
          className="site-footer-powered"
          href="https://www.elgonnova.online/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Powered by Elgonnova
        </a>
        <small>&copy; {new Date().getFullYear()} bonaa</small>
      </div>
    </footer>
  )
}

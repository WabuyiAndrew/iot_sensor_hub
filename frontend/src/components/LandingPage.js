import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Activity, ArrowRight, Bell, Gauge, HardDrive, Mail, MapPin } from "lucide-react"
import axios from "axios"
import { PublicSiteFooter, PublicSiteHeader } from "./PublicSiteChrome"
import "./LandingPage.css"

const baseUrl = process.env.REACT_APP_BASE_URL || "http://localhost:5001"

export default function LandingPage() {
  const [posts, setPosts] = useState([])
  const [form, setForm] = useState({ name: "", email: "", subject: "", message: "" })
  const [status, setStatus] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    axios.get(`${baseUrl}/api/blog?limit=3&featured=true`)
      .then(({ data }) => { if (data.success) setPosts(data.data || []) })
      .catch(() => setPosts([]))
  }, [])

  useEffect(() => {
    const page = document.querySelector(".site-page")
    const revealItems = document.querySelectorAll("[data-reveal]")
    page?.classList.add("site-reveals-ready")
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      revealItems.forEach((item) => item.classList.add("is-visible"))
      return undefined
    }
    if (!("IntersectionObserver" in window)) {
      revealItems.forEach((item) => item.classList.add("is-visible"))
      return undefined
    }

    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible")
          currentObserver.unobserve(entry.target)
        }
      })
    }, { threshold: 0.14, rootMargin: "0px 0px -36px 0px" })

    revealItems.forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [posts.length])

  async function submitContact(event) {
    event.preventDefault()
    setSubmitting(true)
    setStatus("")
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      if (!response.ok) throw new Error("Contact request failed")
      setStatus("success")
      setForm({ name: "", email: "", subject: "", message: "" })
    } catch {
      setStatus("error")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="site-page">
      <PublicSiteHeader />
      <main>
        <section className="site-hero" id="platform">
          <div className="site-hero-ornament site-ornament-one" />
          <div className="site-hero-ornament site-ornament-two" />
          <div className="site-container site-hero-grid">
            <div className="site-hero-copy" data-reveal="left">
              <div className="site-kicker"><span /> CONNECTED SENSOR OPERATIONS</div>
              <h1>Every sensor.<br /><em>In context.</em></h1>
              <p>One clear view of connected devices, live readings, and field activity. Monitor any sensor type, understand what needs attention, and act while it still matters.</p>
              <div className="site-hero-actions"><Link to="/login" className="site-button site-button-yellow">Open your workspace <ArrowRight size={17} /></Link><a href="#workflow" className="site-button site-button-outline">Explore the platform</a></div>
              <div className="site-hero-note"><span className="site-note-icon"><Activity size={15} /></span><span>A flexible workspace for teams monitoring sensors across sites and industries.</span></div>
            </div>
            <div className="site-preview-wrap" data-reveal="right">
              <div className="site-preview-label"><span className="site-live-dot" /> INTERFACE PREVIEW <span>ILLUSTRATIVE</span></div>
              <div className="site-preview">
                <div className="site-preview-top"><div><span className="site-preview-overline">ASSET OVERVIEW</span><strong>Sensor network</strong></div><span className="site-demo-pill"><i /> Live system</span></div>
                <div className="site-preview-statgrid"><div><span>MONITORED ASSETS</span><strong>24</strong><small>Tank inventory</small></div><div><span>ONLINE SENSORS</span><strong>18</strong><small>Connection status</small></div><div><span>OPEN ALERTS</span><strong>03</strong><small>Needs review</small></div></div>
                <div className="site-preview-chart"><div className="site-chart-heading"><span>Sensor history</span><span>Telemetry view</span></div><svg viewBox="0 0 560 135" role="img" aria-label="Illustrative sensor history chart"><path d="M0 109H560M0 72H560M0 35H560" stroke="#293039" strokeDasharray="3 6" /><path d="M0 95 C35 92 43 55 75 61 S117 101 144 79 S184 35 211 49 S246 83 272 69 S315 38 337 48 S375 91 404 73 S439 33 462 46 S505 96 530 62 S546 42 560 34" fill="none" stroke="#f1d64b" strokeWidth="3" /><path d="M0 113 C34 110 62 104 87 107 S136 88 165 95 S205 112 238 96 S286 85 315 92 S367 112 398 99 S455 76 486 88 S535 105 560 79" fill="none" stroke="#e3562f" strokeWidth="2" /><circle cx="560" cy="34" r="4" fill="#f1d64b" /></svg><div className="site-chart-legend"><span><i />Level readings</span><span><i className="orange" />Sensor activity</span></div></div>
                <div className="site-preview-foot"><span><MapPin size={13} /> Site view</span><span>Device details <ArrowRight size={13} /></span></div>
              </div>
              <div className="site-preview-caption">A unified operational view with clear device health and actionable alerts.</div>
            </div>
          </div>
        </section>
        <section className="site-workflow" id="workflow"><div className="site-container"><div className="site-section-heading" data-reveal><div className="site-kicker dark-kicker">FROM SIGNAL TO ACTION</div><h2>Keep the whole operation in view.</h2><p>Bring field equipment and sensor data together in a workflow your team can use every day.</p></div><div className="site-workflow-grid"><article data-reveal style={{ "--reveal-delay": "0ms" }}><span className="site-step">01</span><div className="site-feature-icon"><HardDrive size={20} /></div><h3>Connect your devices</h3><p>Keep sensors and equipment organized with a clear inventory and device level detail.</p></article><article data-reveal style={{ "--reveal-delay": "100ms" }}><span className="site-step">02</span><div className="site-feature-icon"><Activity size={20} /></div><h3>Understand the signal</h3><p>Review readings, recent activity, and last seen information with the context operators need.</p></article><article data-reveal style={{ "--reveal-delay": "200ms" }}><span className="site-step">03</span><div className="site-feature-icon"><Bell size={20} /></div><h3>Respond with confidence</h3><p>Bring alerts, maps, asset monitoring, and team access into one operations workspace.</p></article></div></div></section>
        <section className="site-platform"><div className="site-container site-platform-grid" data-reveal><div><div className="site-kicker">A FLEXIBLE IOT WORKSPACE</div><h2>Designed around what your team needs to know next.</h2><p>Monitor any supported sensor type, from fleet level health to an individual device, without losing context. Keep device access, alert review, and live status close together.</p><Link to="/login" className="site-text-link">Go to your workspace <ArrowRight size={16} /></Link></div><div className="site-capabilities"><div><span><Gauge size={18} /></span><strong>Fleet visibility</strong><small>Online, offline, and last signal</small></div><div><span><Activity size={18} /></span><strong>Flexible telemetry</strong><small>Readings across sensor types</small></div><div><span><Bell size={18} /></span><strong>Alert response</strong><small>Prioritize events that need action</small></div><div><span><MapPin size={18} /></span><strong>Field context</strong><small>Location and device drill down</small></div></div></div></section>
        <section className="site-insights"><div className="site-container"><div className="site-insights-heading" data-reveal><div><div className="site-kicker">FIELD NOTES</div><h2>Ideas for better operations.</h2></div><Link to="/blog" className="site-text-link">All insights <ArrowRight size={16} /></Link></div><div className="site-post-grid">{posts.length ? posts.slice(0, 3).map((post, index) => <Link className="site-post-card" data-reveal key={post._id || post.slug} style={{ "--reveal-delay": `${index * 100}ms` }} to={`/blog/${post.slug}`}><span>{post.category || "INSIGHT"}</span><h3>{post.title}</h3><p>{post.excerpt}</p><small>Read article <ArrowRight size={14} /></small></Link>) : <div className="site-post-empty">New field notes are on the way. <Link to="/blog">Browse insights <ArrowRight size={14} /></Link></div>}</div></div></section>
        <section className="site-contact" id="contact"><div className="site-container site-contact-grid" data-reveal><div><div className="site-kicker">TALK WITH OUR TEAM</div><h2>Make your connected operation easier to see.</h2><p>Tell us what you monitor and where your team needs better visibility.</p><div className="site-contact-aside"><span><Mail size={16} /></span><div><strong>Have a question?</strong><small>Send a note and we’ll get back to you.</small></div></div></div><form className="site-contact-form" onSubmit={submitContact}>{status === "success" && <div className="site-form-success">Thanks. Your message has been sent.</div>}{status === "error" && <div className="site-form-error">We couldn’t send that message. Please try again.</div>}<label>Your name<input name="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Name" /></label><label>Email address<input name="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required placeholder="you@company.com" /></label><label>Topic<input name="subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required placeholder="What can we help with?" /></label><label>What would you like to discuss?<textarea name="message" rows="4" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required placeholder="Tell us about your monitoring goals." /></label><button className="site-button site-button-orange" type="submit" disabled={submitting}>{submitting ? "Sending…" : "Send message"} <ArrowRight size={16} /></button></form></div></section>
      </main>
      <PublicSiteFooter />
    </div>
  )
}

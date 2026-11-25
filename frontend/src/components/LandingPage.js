"use client"
import { useState, useEffect } from "react"
import { Link } from "react-router-dom"
import { Activity, ArrowRight, Bell, Droplets, Gauge, HardDrive, Mail, MapPin, Menu, X } from "lucide-react"
import axios from "axios"
import "./LandingPage.css"

const baseurl = process.env.REACT_APP_BASE_URL || "http://localhost:5000"

const LandingPage = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  // Blog posts state
  const [blogPosts, setBlogPosts] = useState([])
  const [blogLoading, setBlogLoading] = useState(true)

  // Fetch blog posts
  useEffect(() => {
    const fetchBlogPosts = async () => {
      try {
        setBlogLoading(true)
        const response = await axios.get(`${baseurl}/api/blog?limit=3&featured=true`)

        if (response.data.success) {
          setBlogPosts(response.data.data)
        }
      } catch (error) {
        console.error("Failed to fetch blog posts:", error)
        // Fallback to empty array if fetch fails
        setBlogPosts([])
      } finally {
        setBlogLoading(false)
      }
    }

    fetchBlogPosts()
  }, [])

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
  })

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitStatus, setSubmitStatus] = useState(null)

  const handleInputChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setIsSubmitting(true)
    setSubmitStatus(null)

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      })

      if (response.ok) {
        setSubmitStatus("success")
        setFormData({ name: "", email: "", subject: "", message: "" })
      } else {
        setSubmitStatus("error")
      }
    } catch (error) {
      setSubmitStatus("error")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="site-page">
      <header className="site-header"><div className="site-header-inner">
        <Link to="/" className="site-brand" aria-label="2tume home"><span className="site-brand-mark"><Droplets size={21} /></span><span>2tume<small>WATER INTELLIGENCE</small></span></Link>
        <button className="site-menu-button" onClick={() => setIsMenuOpen(!isMenuOpen)} aria-label="Toggle menu">{isMenuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        <nav className={`site-nav ${isMenuOpen ? 'open' : ''}`}><a href="#platform" onClick={() => setIsMenuOpen(false)}>Platform</a><a href="#workflow" onClick={() => setIsMenuOpen(false)}>How it works</a><Link to="/blog" onClick={() => setIsMenuOpen(false)}>Insights</Link><a href="#contact" onClick={() => setIsMenuOpen(false)}>Contact</a><Link to="/login" className="site-nav-cta" onClick={() => setIsMenuOpen(false)}>Sign in <ArrowRight size={15} /></Link></nav>
      </div></header>
      <main>
        <section className="site-hero" id="platform"><div className="site-hero-ornament site-ornament-one"/><div className="site-hero-ornament site-ornament-two"/><div className="site-container site-hero-grid">
          <div className="site-hero-copy"><div className="site-kicker"><span/> WATER ASSET OPERATIONS</div><h1>Water assets.<br/><em>Under control.</em></h1><p>One clear view of tanks, connected sensors, and field activity. Know what needs attention and act while it still matters.</p><div className="site-hero-actions"><Link to="/login" className="site-button site-button-yellow">Open your workspace <ArrowRight size={17}/></Link><a href="#workflow" className="site-button site-button-outline">Explore the platform</a></div><div className="site-hero-note"><span className="site-note-icon"><Activity size={15}/></span><span>Built for teams responsible for reliable water storage and monitoring.</span></div></div>
          <div className="site-preview-wrap"><div className="site-preview-label"><span className="site-live-dot"/> INTERFACE PREVIEW <span>ILLUSTRATIVE</span></div><div className="site-preview"><div className="site-preview-top"><div><span className="site-preview-overline">ASSET OVERVIEW</span><strong>Water network</strong></div><span className="site-demo-pill"><i/> Live system</span></div><div className="site-preview-statgrid"><div><span>MONITORED ASSETS</span><strong>—</strong><small>Tank inventory</small></div><div><span>ONLINE SENSORS</span><strong>—</strong><small>Connection status</small></div><div><span>OPEN ALERTS</span><strong>—</strong><small>Needs review</small></div></div><div className="site-preview-chart"><div className="site-chart-heading"><span>Sensor history</span><span>Telemetry view</span></div><svg viewBox="0 0 560 135" role="img" aria-label="Illustrative sensor history chart"><path d="M0 109H560M0 72H560M0 35H560" stroke="#293039" strokeDasharray="3 6"/><path d="M0 95 C35 92 43 55 75 61 S117 101 144 79 S184 35 211 49 S246 83 272 69 S315 38 337 48 S375 91 404 73 S439 33 462 46 S505 96 530 62 S546 42 560 34" fill="none" stroke="#f1d64b" strokeWidth="3"/><path d="M0 113 C34 110 62 104 87 107 S136 88 165 95 S205 112 238 96 S286 85 315 92 S367 112 398 99 S455 76 486 88 S535 105 560 79" fill="none" stroke="#e3562f" strokeWidth="2" opacity=".9"/><circle cx="560" cy="34" r="4" fill="#f1d64b"/></svg><div className="site-chart-legend"><span><i className="yellow"/>Level readings</span><span><i className="orange"/>Sensor activity</span></div></div><div className="site-preview-foot"><span><MapPin size={13}/> Site view</span><span>Device details <ArrowRight size={13}/></span></div></div><div className="site-preview-caption">A unified operational view with clear device health and actionable alerts.</div></div>
        </div></section>
        <section className="site-workflow" id="workflow"><div className="site-container"><div className="site-section-heading"><div className="site-kicker dark-kicker">FROM SIGNAL TO ACTION</div><h2>Keep the whole operation in view.</h2><p>Bring field equipment and sensor data together in a workflow your team can use every day.</p></div><div className="site-workflow-grid"><article><span className="site-step">01</span><div className="site-feature-icon"><HardDrive size={20}/></div><h3>Connect your devices</h3><p>Keep your registered sensors and equipment organized with a clear inventory and device-level detail.</p></article><article><span className="site-step">02</span><div className="site-feature-icon"><Activity size={20}/></div><h3>Understand the signal</h3><p>Review available readings, recent activity, and last-seen information with the context operators need.</p></article><article><span className="site-step">03</span><div className="site-feature-icon"><Bell size={20}/></div><h3>Respond with confidence</h3><p>Bring alerts, maps, tank monitoring, and team access into the same operations workspace.</p></article></div></div></section>
        <section className="site-platform"><div className="site-container site-platform-grid"><div><div className="site-kicker">AN OPERATIONS WORKSPACE</div><h2>Designed around what your team needs to know next.</h2><p>Move from fleet-level health to an individual sensor or tank without losing context. The workspace keeps device access, alert review, and live status close together.</p><Link to="/login" className="site-text-link">Go to your workspace <ArrowRight size={16}/></Link></div><div className="site-capabilities"><div><span><Gauge size={18}/></span><strong>Fleet visibility</strong><small>Online, offline, and last signal</small></div><div><span><Droplets size={18}/></span><strong>Tank monitoring</strong><small>Storage assets and sensor detail</small></div><div><span><Bell size={18}/></span><strong>Alert response</strong><small>Prioritize events that need action</small></div><div><span><MapPin size={18}/></span><strong>Field context</strong><small>Location and device drill-down</small></div></div></div></section>
        <section className="site-insights" id="insights"><div className="site-container"><div className="site-insights-heading"><div><div className="site-kicker">FIELD NOTES</div><h2>Ideas for better operations.</h2></div><Link to="/blog" className="site-text-link">All insights <ArrowRight size={16}/></Link></div><div className="site-post-grid">{blogLoading ? <div className="site-post-empty">Loading recent articles…</div> : blogPosts.length ? blogPosts.slice(0,3).map(post => <Link className="site-post-card" to={`/blog/${post.slug}`} key={post._id || post.slug}><span>{post.category || 'INSIGHT'}</span><h3>{post.title}</h3><p>{post.excerpt}</p><small>Read article <ArrowRight size={14}/></small></Link>) : <div className="site-post-empty">New field notes are on the way. <Link to="/blog">Browse the knowledge base <ArrowRight size={14}/></Link></div>}</div></div></section>
        <section className="site-contact" id="contact"><div className="site-container site-contact-grid"><div><div className="site-kicker">TALK WITH OUR TEAM</div><h2>Let’s make your water operation easier to see.</h2><p>Tell us what you monitor and where your team needs better visibility.</p><div className="site-contact-aside"><span><Mail size={16}/></span><div><strong>Have a question?</strong><small>Send a note and we’ll get back to you.</small></div></div></div><form className="site-contact-form" onSubmit={handleSubmit}>{submitStatus === 'success' && <div className="site-form-success">Thanks. Your message has been sent.</div>}{submitStatus === 'error' && <div className="site-form-error">We couldn’t send that message. Please try again.</div>}<label>Your name<input name="name" value={formData.name} onChange={handleInputChange} required placeholder="Name"/></label><label>Email address<input name="email" type="email" value={formData.email} onChange={handleInputChange} required placeholder="you@company.com"/></label><label>Topic<input name="subject" value={formData.subject} onChange={handleInputChange} required placeholder="What can we help with?"/></label><label>What would you like to discuss?<textarea name="message" rows="4" value={formData.message} onChange={handleInputChange} required placeholder="Tell us about your devices, tanks, or monitoring goals."/></label><button className="site-button site-button-orange" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Sending…' : 'Send message'} <ArrowRight size={16}/></button></form></div></section>
      </main>
      <footer className="site-footer"><div className="site-container"><Link to="/" className="site-brand"><span className="site-brand-mark"><Droplets size={19}/></span><span>2tume<small>WATER INTELLIGENCE</small></span></Link><span>Water operations, made clearer.</span><div><Link to="/blog">Insights</Link><Link to="/login">Sign in</Link><a href="#contact">Contact</a></div><small>© {new Date().getFullYear()} 2tume</small></div></footer>
    </div>
  );
}

export default LandingPage

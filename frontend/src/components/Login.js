import { useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { ArrowLeft, ArrowRight, CheckCircle, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react"
import axios from "axios"
import { toast } from "react-hot-toast"
import { useAuth } from "../contexts/AuthContext"
import PlatformMark from "./PlatformMark"
import "./Login.css"
import { API_ORIGIN } from "../config/api"

export default function Login() {
  const [formData, setFormData] = useState({ emailid: "", password: "" })
  const [forgotEmail, setForgotEmail] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [forgotPasswordStatus, setForgotPasswordStatus] = useState(null)
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const handleInputChange = ({ target: { name, value } }) => {
    setFormData((current) => ({ ...current, [name]: value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isLoading) return
    setIsLoading(true)

    try {
      const { data } = await axios.post(
        `${API_ORIGIN}/api/users/login`,
        { ...formData, rememberMe },
        { withCredentials: true, headers: { "Content-Type": "application/json", Accept: "application/json" } },
      )

      if (!data?.success || !data.token) {
        throw new Error(data?.message || "Sign in failed. Check your details and try again.")
      }

      login(data.token, rememberMe, data.user)
      toast.success("Signed in successfully.")
      const destination = location.state?.from?.pathname || (data.user?.role === "admin" ? "/dashboard" : "/my-dashboard")
      navigate(destination, { replace: true })
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Unable to sign in. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }

  const handleForgotPassword = async (event) => {
    event.preventDefault()
    if (isLoading) return
    setIsLoading(true)
    setForgotPasswordStatus(null)

    try {
      const { data } = await axios.post(
        `${API_ORIGIN}/api/users/forgot-password`,
        { email: forgotEmail },
        { withCredentials: true, headers: { "Content-Type": "application/json", Accept: "application/json" } },
      )
      if (!data?.success) throw new Error(data?.message || "Unable to send a reset link.")
      setForgotPasswordStatus("success")
      toast.success("Password reset link sent. Check your email.")
    } catch (error) {
      setForgotPasswordStatus("error")
      toast.error(error.response?.data?.message || error.message || "Unable to send a reset link.")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro" aria-label="2tume connected operations">
        <Link to="/" className="auth-brand"><span><PlatformMark size={23} /></span><strong>2tume<small>CONNECTED IOT PLATFORM</small></strong></Link>
        <div className="auth-intro-copy">
          <div className="auth-eyebrow"><i /> CONNECTED OPERATIONS</div>
          <h1>Connected assets.<br /><em>In clear view.</em></h1>
          <p>Bring sensor data, device health, alerts, and field context together in one operational workspace.</p>
          <div className="auth-assurance"><ShieldCheck size={17} /><span>Secure, role-based workspace access</span></div>
        </div>
        <div className="auth-intro-footer">DEVICE HEALTH <i /> SENSOR DATA <i /> ALERT RESPONSE</div>
      </section>

      <section className="auth-main">
        <div className="auth-card">
          <Link to="/" className="auth-home-link"><ArrowLeft size={15} /> Back to home</Link>
          <div className="auth-heading">
            <div className="auth-mark"><PlatformMark size={23} /></div>
            <div className="auth-kicker">2TUME WORKSPACE</div>
            <h2>{showForgotPassword ? "Reset your password" : "Welcome back"}</h2>
            <p>{showForgotPassword ? "Enter your account email and we’ll send you a reset link." : "Sign in to your connected operations workspace."}</p>
          </div>

          {showForgotPassword ? (
            <form className="auth-form" onSubmit={handleForgotPassword}>
              <label className="auth-field"><span>Email address</span><span className="auth-input"><Mail size={17} /><input autoComplete="email" type="email" name="email" placeholder="you@company.com" value={forgotEmail} onChange={(event) => setForgotEmail(event.target.value)} required /></span></label>
              {forgotPasswordStatus === "success" && <div className="auth-status success"><CheckCircle size={16} /> Reset link sent. Check your inbox.</div>}
              {forgotPasswordStatus === "error" && <div className="auth-status error">We couldn’t send the link. Please try again.</div>}
              <button className="auth-submit" type="submit" disabled={isLoading}>{isLoading ? <><Loader2 size={16} className="auth-spin" /> Sending link…</> : <>Send reset link <ArrowRight size={16} /></>}</button>
              <button className="auth-back-button" type="button" onClick={() => { setShowForgotPassword(false); setForgotPasswordStatus(null) }}>Return to sign in</button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={handleSubmit}>
              <label className="auth-field"><span>Email address</span><span className="auth-input"><Mail size={17} /><input autoComplete="username" type="email" name="emailid" placeholder="you@company.com" value={formData.emailid} onChange={handleInputChange} required /></span></label>
              <label className="auth-field"><span>Password</span><span className="auth-input"><Lock size={17} /><input autoComplete="current-password" type={showPassword ? "text" : "password"} name="password" placeholder="Enter your password" value={formData.password} onChange={handleInputChange} required /><button type="button" className="auth-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
              <div className="auth-options"><label className="auth-remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} /> Remember me</label><button type="button" className="auth-forgot" onClick={() => setShowForgotPassword(true)}>Forgot password?</button></div>
              <button className="auth-submit" type="submit" disabled={isLoading}>{isLoading ? <><Loader2 size={16} className="auth-spin" /> Signing in…</> : <>Sign in <ArrowRight size={16} /></>}</button>
            </form>
          )}
          <div className="auth-card-footer"><ShieldCheck size={14} /><span>Your account access is protected and scoped to your role.</span></div>
        </div>
        <footer className="auth-footer"><span>© {new Date().getFullYear()} 2tume</span><span>Connected operations, made clearer.</span></footer>
      </section>
    </main>
  )
}

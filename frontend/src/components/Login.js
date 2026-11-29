import { useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react"
import axios from "axios"
import { toast } from "react-hot-toast"
import { useAuth } from "../contexts/AuthContext"
import PlatformMark from "./PlatformMark"
import "./Login.css"
import { API_ORIGIN } from "../config/api"
import { getUserFacingError } from "../lib/userFacingErrors"

export default function Login() {
  const [formData, setFormData] = useState({ emailid: "", password: "" })
  const [forgotEmail, setForgotEmail] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [loginError, setLoginError] = useState("")
  const [isSlowSignIn, setIsSlowSignIn] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [forgotPasswordStatus, setForgotPasswordStatus] = useState(null)
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const handleInputChange = ({ target: { name, value } }) => {
    setFormData((current) => ({ ...current, [name]: value }))
    setLoginError("")
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isLoading) return
    setIsLoading(true)
    setLoginError("")
    setIsSlowSignIn(false)
    const slowSignInTimer = setTimeout(() => setIsSlowSignIn(true), 1500)

    try {
      const { data } = await axios.post(
        `${API_ORIGIN}/api/users/login`,
        { ...formData, rememberMe },
        { withCredentials: true, timeout: 45000, headers: { "Content-Type": "application/json", Accept: "application/json" } },
      )

      if (!data?.success || !data.user) {
        setLoginError(data?.message || "We couldn’t sign you in. Check your details and try again.")
        return
      }

      login(null, rememberMe, data.user, data.sessionExpiresAt, data.sessionIdleTimeoutMinutes)
      toast.success("Signed in successfully.")
      const destination = location.state?.from?.pathname || (data.user?.role === "admin" ? "/dashboard" : "/my-dashboard")
      navigate(destination, { replace: true })
    } catch (error) {
      setLoginError(getUserFacingError(error, "login"))
    } finally {
      clearTimeout(slowSignInTimer)
      setIsLoading(false)
      setIsSlowSignIn(false)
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
    } catch (error) {
      setForgotPasswordStatus("error")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro" aria-label="bonaa connected operations">
        <Link to="/" className="auth-brand"><span><PlatformMark size={23} /></span><strong>bonaa<small>CONNECTED IOT PLATFORM</small></strong></Link>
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
            <div className="auth-kicker">bonaa WORKSPACE</div>
            <h2>{showForgotPassword ? "Reset your password" : "Welcome back"}</h2>
            <p>{showForgotPassword ? "Enter your email address. If it matches an account, reset instructions may arrive by email." : "Sign in to your connected operations workspace."}</p>
          </div>

          {showForgotPassword ? (
            <form className="auth-form" onSubmit={handleForgotPassword}>
              <label className="auth-field"><span>Email address</span><span className="auth-input"><Mail size={17} /><input autoComplete="email" type="email" name="email" placeholder="you@company.com" value={forgotEmail} onChange={(event) => setForgotEmail(event.target.value)} required /></span></label>
              {forgotPasswordStatus === "success" && <div className="auth-status success" role="status"><CheckCircle size={16} /><span>We received your request. If an account matches that address, reset instructions may arrive by email. Check your inbox and spam folder; contact your administrator if nothing arrives in a few minutes.</span></div>}
              {forgotPasswordStatus === "error" && <div className="auth-status error" role="alert">We couldn’t process the request. Please try again shortly or contact your administrator.</div>}
              <button className="auth-submit" type="submit" disabled={isLoading}>{isLoading ? <><Loader2 size={16} className="auth-spin" /> Sending link…</> : <>Send reset link <ArrowRight size={16} /></>}</button>
              <button className="auth-back-button" type="button" onClick={() => { setShowForgotPassword(false); setForgotPasswordStatus(null) }}>Return to sign in</button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={handleSubmit}>
              <label className="auth-field"><span>Email address</span><span className="auth-input"><Mail size={17} /><input autoComplete="username" type="email" name="emailid" placeholder="you@company.com" value={formData.emailid} onChange={handleInputChange} required aria-invalid={!!loginError} aria-describedby={loginError ? "login-error" : undefined} /></span></label>
              <label className="auth-field"><span>Password</span><span className="auth-input"><Lock size={17} /><input autoComplete="current-password" type={showPassword ? "text" : "password"} name="password" placeholder="Enter your password" value={formData.password} onChange={handleInputChange} required aria-invalid={!!loginError} aria-describedby={loginError ? "login-error" : undefined} /><button type="button" className="auth-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
              {loginError && <div id="login-error" className="auth-status error" role="alert"><AlertCircle size={16} /><span>{loginError}</span></div>}
              {isLoading && isSlowSignIn && <div className="auth-status pending" role="status">Securely checking your sign-in. The service may be waking up.</div>}
              <div className="auth-options"><label className="auth-remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} /> Remember me</label><button type="button" className="auth-forgot" onClick={() => setShowForgotPassword(true)}>Forgot password?</button></div>
              <button className="auth-submit" type="submit" disabled={isLoading}>{isLoading ? <><Loader2 size={16} className="auth-spin" /> Signing in…</> : <>Sign in <ArrowRight size={16} /></>}</button>
            </form>
          )}
          <div className="auth-card-footer"><ShieldCheck size={14} /><span>Your account access is protected and scoped to your role.</span></div>
        </div>
        <footer className="auth-footer"><span>© {new Date().getFullYear()} bonaa</span><span>Connected operations, made clearer.</span></footer>
      </section>
    </main>
  )
}

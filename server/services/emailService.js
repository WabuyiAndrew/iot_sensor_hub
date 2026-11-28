const nodemailer = require("nodemailer")

const createSmtpTransporter = () => nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: Number(process.env.SMTP_PORT) || 587,
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
})

const sendPlatformEmail = async ({ to, subject, html, text, replyTo }) => {
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL,
          to: [to],
          subject,
          html,
          ...(text ? { text } : {}),
          ...(replyTo ? { reply_to: replyTo } : {}),
        }),
        signal: controller.signal,
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        const error = new Error("Email provider rejected the request")
        error.status = response.status
        error.providerCode = typeof result.name === "string" ? result.name : "PROVIDER_REJECTED"
        error.providerMessage = typeof result.message === "string" ? result.message.slice(0, 500) : null
        throw error
      }
      return { id: result.id || null }
    } finally {
      clearTimeout(timeout)
    }
  }

  if (process.env.NODE_ENV === "production") {
    const error = new Error("Email provider is not configured")
    error.providerCode = "EMAIL_NOT_CONFIGURED"
    throw error
  }

  const from = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER
  return createSmtpTransporter().sendMail({ from, to, subject, html, text, replyTo })
}

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[character]))

module.exports = { sendPlatformEmail, escapeHtml }

const asyncHandler = require("../middleware/asyncHandler")
const { ErrorResponse } = require("../utils/errorResponse")
const { sendPlatformEmail, escapeHtml } = require("../services/emailService")

const submitContactRequest = asyncHandler(async (req, res, next) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : ""
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : ""
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : ""
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : ""
  const recipient = process.env.CONTACT_RECIPIENT_EMAIL?.trim()

  if (!name || !email || !subject || !message) {
    return next(new ErrorResponse("Complete each field before sending your message.", 400, "CONTACT_FIELDS_REQUIRED"))
  }
  if (name.length > 120 || subject.length > 180 || message.length > 5000 || email.length > 254) {
    return next(new ErrorResponse("One or more fields exceed the allowed length.", 400, "CONTACT_FIELD_TOO_LONG"))
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\r\n]/.test(subject)) {
    return next(new ErrorResponse("Enter a valid email address and subject.", 400, "CONTACT_INVALID_INPUT"))
  }
  if (!recipient) {
    return next(new ErrorResponse("The contact form is temporarily unavailable.", 503, "CONTACT_NOT_CONFIGURED"))
  }

  const safeName = escapeHtml(name)
  const safeEmail = escapeHtml(email)
  const safeSubject = escapeHtml(subject)
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, "<br>")
  await sendPlatformEmail({
    to: recipient,
    replyTo: email,
    subject: `Website contact: ${subject}`,
    text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
    html: `<h2>Website contact request</h2><p><strong>Name:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Subject:</strong> ${safeSubject}</p><p>${safeMessage}</p>`,
  })

  res.status(200).json({ success: true, message: "Your message has been sent." })
})

module.exports = { submitContactRequest }

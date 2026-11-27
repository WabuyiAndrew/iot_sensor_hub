const messageFromResponse = (error) => {
  const data = error?.response?.data || error?.data
  return typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : null
}

const withReference = (message, error) => {
  const requestId = error?.response?.data?.requestId || error?.data?.requestId
  return requestId ? `${message} If this continues, contact support and share reference ${requestId}.` : message
}

export const getUserFacingError = (error, context = "general") => {
  const status = error?.response?.status ?? error?.status

  if (context === "login" && status === 401) {
    return "The email address or password isn’t correct. Check both and try again."
  }

  if (status === 400 || status === 422) {
    return messageFromResponse(error) || "Please check the information and try again."
  }
  if (status === 401) return "Your sign-in has expired. Please sign in again."
  if (status === 403) return "You don’t have permission to do that. Contact your administrator if you think you should."
  if (status === 404) return "We couldn’t find that item. Refresh the page and try again."
  if (status === 409) return "This item already exists or has changed. Refresh the page and try again."
  if (status === 423) return "Sign-in is temporarily unavailable for this account. Please wait and try again."
  if (status === 429) return "There have been too many attempts. Please wait a few minutes and try again."
  if (status === 501) return "This action isn’t available yet. Please contact your administrator."
  if (status === 503 || status === 502 || status === 504) {
    return withReference("The service is temporarily unavailable. Please try again shortly.", error)
  }
  if (status >= 500) return withReference("Something went wrong on our side. Please try again shortly.", error)

  if (error?.code === "ECONNABORTED") {
    return "The request took longer than expected. The service may be waking up. Please try again shortly."
  }
  if (!error?.response) {
    return "We couldn’t connect to the service. Check your internet connection and try again."
  }

  return messageFromResponse(error) || "We couldn’t complete that request. Please try again."
}

import PlatformMark from "../PlatformMark"

const ErrorFallback = ({ error, resetErrorBoundary }) => {
  return (
    <main className="app-error-screen" role="alert">
      <section className="app-error-card">
        <div className="app-error-mark" aria-hidden="true">
          <PlatformMark size={30} />
        </div>
        <h1>This page couldn’t be displayed</h1>
        <p>
          Something unexpected happened. You can try again, or return to the
          platform home page.
        </p>

        {process.env.NODE_ENV === "development" && (
          <details>
            <summary>Error details (development)</summary>
            <pre>{error?.message}</pre>
          </details>
        )}

        <div className="app-error-actions">
          <button type="button" onClick={resetErrorBoundary}>Try again</button>
          <button type="button" onClick={() => window.location.assign("/")}>Go home</button>
        </div>
      </section>
    </main>
  )
}

export default ErrorFallback

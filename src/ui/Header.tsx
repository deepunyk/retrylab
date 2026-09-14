export function Header() {
  return (
    <header className="masthead">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="7" className="brand-tile" />
          <path d="M6 22h4l2-12 3 16 2.5-9 2 5H26" className="brand-wave" />
        </svg>
        <h1>Retrylab</h1>
      </div>
      <p className="pitch">Pick a retry policy with evidence.</p>
      <p className="explain">
        Many clients send jobs to one API with limited capacity and an optional rate limit. After an outage or under throttling, the clients&apos; retry
        policy decides whether the API recovers in seconds or stays buried under its own retries: set up two policies below and watch both runs side by side.
      </p>
    </header>
  );
}

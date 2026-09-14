export function Footer() {
  return (
    <footer className="footer">
      <p>
        Retrylab runs a seeded discrete-event simulation in your browser. Numbers are from a model, not a benchmark: use them to compare policies, not
        to size a fleet.
      </p>
      <nav>
        <a href="https://github.com/deepunyk/retrylab">Source on GitHub</a>
        <a href="https://www.deepaknayak.online/blog/retrylab-retry-storms">Write-up: retry storms</a>
      </nav>
    </footer>
  );
}

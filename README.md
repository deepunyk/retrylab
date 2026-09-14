# Retrylab

Pick a retry policy with evidence. Retrylab simulates many clients calling a capacity-limited, rate-limited API through an outage or a throttling period, and shows side by side whether the API recovers or stays buried under its own retries.

**Try it:** https://deepunyk.github.io/retrylab/ · **Write-up:** https://www.deepaknayak.online/blog/retrylab-retry-storms

![Exponential backoff vs full jitter with a 10% retry budget through a 20 s outage](docs/compare.png)

## What it models

- Poisson job arrivals from many clients; a server with a fixed number of workers, a bounded queue (503 when full), an optional shared token-bucket rate limit (429 + Retry-After) and an optional outage window.
- Client policies: none, immediate, fixed, exponential, full jitter, decorrelated jitter; max attempts, per-attempt timeout, honoring Retry-After, and a retry budget (retries capped at a fraction of first attempts over a sliding 10 s window).
- Timed-out requests keep running on the server. That wasted work is what turns an outage into a metastable failure.

## What the benchmark shows

`npm run bench` (10 seeds per row) on a server at ~70% load with a 20 s outage, 2 s client timeout, 8 attempts:

| Client | Amplification | Recovery after outage | Completed | Server time wasted on abandoned requests |
| --- | --- | --- | --- | --- |
| Exponential backoff | 5.86x | never | 28% | 74% |
| Full jitter | 5.95x | never | 29% | 74% |
| Full jitter + 10% retry budget | 1.02x | 0.3 s | 83% | 0% |
| Full jitter, 5 s timeout | 2.11x | 13 s | 89% | 0% |

Backoff and jitter spread retries out but don't reduce how many there are. What decides recovery is whether a full server queue drains within the client timeout, and whether something caps total retries. Full tables, including Retry-After under a sustained rate limit, are in `scripts/bench-results.json`.

## Develop

```sh
npm install
npm run dev     # http://localhost:5173/retrylab/
npm test        # engine tests
npm run bench   # benchmark tables (~90 s)
```

React 19 + Vite, simulation in a Web Worker, hand-drawn SVG charts, no server. Deployed to GitHub Pages on push to `main`.

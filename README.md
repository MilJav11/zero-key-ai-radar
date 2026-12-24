# Zero-Key AI Radar

[![CI](https://github.com/MilJav11/zero-key-ai-radar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MilJav11/zero-key-ai-radar/actions/workflows/ci.yml)

A one-page dashboard of AI news and new GitHub repositories. It is a static site: no server, no accounts, no API keys. Your browser calls the public APIs directly.

**Live:** https://zero-key-ai-radar.vercel.app

![Screenshot of the dashboard](docs/screenshot.png)

## What it does

- **AI Radar:** 5 Hacker News stories about AI and LLMs from the last 7 days with over 50 points, ordered by score. It uses the [HN Algolia search API](https://hn.algolia.com/api), keeps only titles with words such as "AI", "LLM" or "OpenAI", and removes duplicates.
- **GitHub Trends:** the 5 most starred repositories created in the last 7 days.
- **Persistent Vault:** save links from either list. They are kept in your browser's `localStorage`.
- **Page Reader (Jina):** converts a web page to plain text using [Jina Reader](https://jina.ai/reader/). It does no AI analysis. The URL you enter is sent to Jina.

The footer shows the state of each source: OK, empty, rate limited or error.

## Run it locally

There is no build step. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Test

You need Node.js 24 and Python 3.

```bash
npm ci
```

```bash
npx playwright install chromium
```

```bash
npm test
```

```bash
npm run typecheck
```

The tests use Playwright. Every network call is mocked, including the Tailwind CDN, so they need no internet connection and no keys. A request that is not mocked fails the test.

## Security

An earlier version inserted data from GitHub, Hacker News and the Vault into the page as HTML, so a crafted description or title could run scripts in your browser (XSS). All such data is now inserted as text, links must be `http` or `https`, and regression tests in [`tests/xss.spec.ts`](tests/xss.spec.ts) cover it.

## Limitations

- **Rate limits.** Without keys, every source limits how often you can call it. GitHub allows 10 searches per minute per IP address; after that the page says so and you have to wait.
- **Tailwind comes from a CDN.** If the CDN is unreachable, the page loads without styling.
- **The Vault lives only in this browser.** It is not synced or backed up, and clearing site data deletes it.
- **The AI filter reads titles only.** It can miss AI stories that use other words and can include unrelated ones, such as a person named Claude.
- **GitHub Trends is not GitHub's Trending page.** It only looks at repositories created in the last 7 days.
- **Page Reader shows the first 2,500 characters** and depends on Jina being able to read the page.

## License

[MIT](LICENSE)

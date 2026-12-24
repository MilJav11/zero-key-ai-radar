# Zero-Key AI Radar

[![CI](https://github.com/MilJav11/zero-key-ai-radar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MilJav11/zero-key-ai-radar/actions/workflows/ci.yml)

A two-minute morning-coffee page: a few fast-rising GitHub repositories and a few AI stories, with the obvious junk left out. It is a static site: no server, no accounts, no API keys. Your browser calls the public APIs directly.

**Live:** https://zero-key-ai-radar.vercel.app

![Screenshot of the page](docs/screenshot.png)

*The real page with invented sample data.*

## What it does

- **GitHub Trends:** 10 repositories, each with a line saying why it is there: stars per day (an estimate), license, last push and language. Filter by AI, Dev tools or Security & testing.
- **AI Radar:** 5 Hacker News stories about AI from the last 7 days, using the [HN Algolia search API](https://hn.algolia.com/api).
- **New:** marks items that were not shown on your previous visit. Loading the page again within 30 minutes counts as the same visit.
- **Hide:** removes an item for good, and the next one moves up. Undo brings back hidden items, the last one first.
- **Persistent Vault:** save links from either list.
- **Page Reader (Jina):** converts a web page to plain text using [Jina Reader](https://jina.ai/reader/). It does no AI analysis. The URL you enter is sent to Jina.

Results are cached for 3 hours, and each list shows the age of its data. **Refresh** fetches again. If that fails, the old results stay and the page says so. The Vault, hidden items, "new" marks and the cache are kept in your browser's `localStorage`; if it is full or blocked, the page still works and warns that it is not saving.

The footer shows the state of each source: OK, cached, empty, rate limited or error.

## How the ranking works

The rules are short, pure functions in [`ranking.js`](ranking.js).

**Repositories**

1. Candidates were created in the last 90 days, pushed in the last 7 and have at least 100 stars. GitHub cannot sort by stars per day, so the page takes the top 100 by total stars among those, plus the top 100 among those created in the last 14 days.
2. Left out: forks, archived repositories, no detected license, no detected language, and names, descriptions or topics that point to piracy or DRM bypass, airdrop farming, game cheats or adult image generators.
3. Ranked by stars divided by age in days (at least 3 days).
4. Each warning sign cuts the score to a quarter: under 2 forks per 100 stars, a list or prompt collection, crypto wording. Two signs remove the repository.

A missing description is not a reason to drop a repository: some large official releases have none.

**News**

1. Titles must mention AI, an LLM or a well-known AI company or model. "Ask HN" and "Tell HN" threads are left out.
2. Highest score first, one story per topic: the same link or title, two shared words, or one company and a shared word or version number.
3. At most 2 stories per company. Product names and company domains count, so "Claude" is Anthropic.

## What the ranking cannot do

- **Stars per day is a lifetime average**, not this week's growth. An 80-day-old project that was popular long ago can still rank high.
- **It does not see everything.** An older repository outside the top 100 by total stars is never considered.
- **Stars can be bought.** The forks check only catches crude cases.
- **The word lists are hand-made and mostly English.** Some junk gets through and some good projects are wrongly dropped. Real research code without a license is dropped, and so are projects that are only documentation.
- **A finished release drops out** after 7 days without a push, however popular it is.
- **Topic matching is by shared words.** Two stories about the same event in different words both get through, and two different stories can be merged.
- **The company cap does not judge content.** It limits one company to 2 stories, but those 2 can still be about a controversy.
- **Topic filters are loose keyword matches** on the name, description and tags. A project tagged with an AI tool shows under AI even if AI is not its subject.
- **Small topics can show fewer than 10** repositories.
- **"New" means "not shown on your previous visit"**, not "recently created". An older item that moves into view after you hide something or pick a topic is marked too.
- The rules were chosen and tuned on one day of data (24 December 2026).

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

An earlier version inserted data from GitHub, Hacker News and the Vault into the page as HTML, so a crafted description or title could run scripts in your browser (XSS). All such data, including what is read back from `localStorage`, is now inserted as text, links must be `http` or `https`, and regression tests in [`tests/xss.spec.ts`](tests/xss.spec.ts) cover it.

## Limitations

- **Rate limits.** Without keys, every source limits how often you can call it. GitHub allows 10 searches per minute per IP address, and each refresh uses 2.
- **No automatic refresh** in a tab you leave open. The age keeps counting; press Refresh or reload.
- **Tailwind comes from a CDN.** If the CDN is unreachable, the page loads without styling.
- **Nothing is synced or backed up.** Clearing site data deletes the Vault and the hidden items.
- **Page Reader shows the first 2,500 characters** and depends on Jina being able to read the page.

## License

[MIT](LICENSE)

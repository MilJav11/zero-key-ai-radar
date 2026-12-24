import type { Page } from '@playwright/test';
import { test, expect, json, mockGitHub, mockHackerNews, repo, GITHUB, HN } from './fixtures';

const repoLinks = (page: Page) => page.locator('#git-list li a');
const storyLinks = (page: Page) => page.locator('#hn-list li a');
const row = (page: Page, text: string) => page.locator('#git-list li', { hasText: text });
const footer = (page: Page) => page.locator('#footer-status');
const many = (count: number) =>
  Array.from({ length: count }, (_, i) => repo(`octo/repo${i + 1}`, { stargazers_count: 5000 - i }));

function countRequests(page: Page) {
  const seen = { github: 0, hn: 0 };
  page.on('request', request => {
    if (GITHUB.test(request.url())) seen.github++;
    if (HN.test(request.url())) seen.hn++;
  });
  return seen;
}

test('each repository says why it is here', async ({ page }) => {
  await mockGitHub(page, [
    repo('octo/demo'),
    repo('octo/custom', { license: { spdx_id: 'NOASSERTION' }, language: 'Go', stargazers_count: 200, forks_count: 1 }),
  ]);
  await page.goto('/index.html');

  await expect(row(page, 'octo/demo').locator('.why'))
    .toHaveText('~100 stars/day (estimate) · MIT · pushed 24 h ago · Rust');
  await expect(row(page, 'octo/custom').locator('.why'))
    .toHaveText('~20 stars/day (estimate) · custom license · pushed 24 h ago · Go · ranked lower: very few forks for its stars');
});

test('the topic filter picks from the whole pool', async ({ page }) => {
  await mockGitHub(page, [
    ...many(12),
    repo('octo/scanner', { description: 'Security scanner', stargazers_count: 200 }),
    repo('octo/agent', { description: 'An LLM agent', stargazers_count: 300 }),
  ]);
  await page.goto('/index.html');
  const pick = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(repoLinks(page)).toHaveCount(10);
  await expect(pick('All')).toHaveAttribute('aria-pressed', 'true');

  await pick('Security & testing').click();
  await expect(repoLinks(page)).toHaveText(['octo/scanner']);
  await expect(pick('Security & testing')).toHaveAttribute('aria-pressed', 'true');
  await pick('AI').click();
  await expect(repoLinks(page)).toHaveText(['octo/agent']);
  await pick('Dev tools').click();
  await expect(page.locator('#git-list')).toContainText('No repositories in this topic');
  await pick('All').click();
  await expect(repoLinks(page)).toHaveCount(10);
});

test('a hidden item stays hidden, the next one moves up, and undo brings it back', async ({ page }) => {
  await mockGitHub(page, many(11));
  await mockHackerNews(page, [
    { id: 1, title: 'Claude pricing changes AI', url: 'https://example.com/1', score: 90 },
    { id: 2, title: 'Anthropic opens an AI office', url: 'https://example.com/2', score: 80 },
    { id: 3, title: 'Anthropic sued over AI scraping', url: 'https://example.com/3', score: 70 },
  ]);
  await page.goto('/index.html');
  const bar = page.locator('#hidden-bar');
  await expect(bar).toBeHidden();
  await expect(storyLinks(page)).toHaveCount(2);

  await row(page, 'octo/repo1').first().locator('.hide-btn').click();
  await page.locator('#hn-list li', { hasText: 'Claude pricing' }).locator('.hide-btn').click();
  await page.reload();

  await expect(repoLinks(page)).toHaveText(Array.from({ length: 10 }, (_, i) => `octo/repo${i + 2}`));
  await expect(storyLinks(page)).toHaveText(['Anthropic opens an AI office', 'Anthropic sued over AI scraping']);
  await expect(bar).toContainText('Hidden: 2');
  await expect(bar).toContainText('Claude pricing changes AI');

  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(storyLinks(page)).toHaveText(['Claude pricing changes AI', 'Anthropic opens an AI office']);
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(repoLinks(page).first()).toHaveText('octo/repo1');
  await expect(bar).toBeHidden();
});

test('"new" marks what was not there on the previous visit', async ({ page }) => {
  await page.clock.install();
  await page.goto('/index.html');
  await expect(row(page, 'octo/demo')).toBeVisible();
  await expect(page.locator('.badge-new')).toHaveCount(0);

  await mockGitHub(page, [repo('octo/demo'), repo('octo/fresh')]);
  await mockHackerNews(page, [
    { id: 1, title: 'New AI model released', url: 'https://example.com/ai', score: 120 },
    { id: 2, title: 'A fresh LLM paper', url: 'https://example.com/paper', score: 60 },
  ]);
  await page.clock.fastForward('04:00:00');
  await page.reload();
  await expect(row(page, 'octo/fresh').locator('.badge-new')).toHaveText('new');
  await expect(row(page, 'octo/demo').locator('.badge-new')).toHaveCount(0);
  const newStory = page.locator('#hn-list li', { hasText: 'A fresh LLM paper' }).locator('.badge-new');
  await expect(newStory).toHaveText('new');
  await expect(page.locator('#hn-list .badge-new')).toHaveCount(1);

  // A reload a moment later is the same visit, so the mark stays.
  await page.clock.fastForward('05:00');
  await page.reload();
  await expect(row(page, 'octo/fresh').locator('.badge-new')).toHaveText('new');

  await page.clock.fastForward('01:00:00');
  await page.reload();
  await expect(row(page, 'octo/fresh')).toBeVisible();
  await expect(page.locator('.badge-new')).toHaveCount(0);
});

test('results are cached for 3 hours and show their age', async ({ page }) => {
  await page.clock.install();
  const requests = countRequests(page);
  await page.goto('/index.html');
  await expect(footer(page)).toContainText('GitHub: OK');
  await expect(page.locator('#git-age')).toHaveText('Updated just now');
  expect(requests).toEqual({ github: 2, hn: 1 });

  await page.clock.fastForward('02:00:00');
  await page.reload();
  await expect(repoLinks(page)).toHaveText(['octo/demo']);
  await expect(page.locator('#git-age')).toHaveText('Updated 2 h ago');
  await expect(footer(page)).toContainText('GitHub: cached');
  await expect(footer(page)).toContainText('Hacker News: cached');
  expect(requests).toEqual({ github: 2, hn: 1 });

  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#git-age')).toHaveText('Updated just now');
  await expect(footer(page)).toContainText('GitHub: OK');
  expect(requests).toEqual({ github: 4, hn: 2 });

  await page.clock.fastForward('03:01:00');
  await page.reload();
  await expect(footer(page)).toContainText('GitHub: OK');
  expect(requests).toEqual({ github: 6, hn: 3 });
});

test('the age keeps counting in a tab left open', async ({ page }) => {
  await page.clock.install();
  await page.goto('/index.html');
  await expect(page.locator('#hn-age')).toHaveText('Updated just now');

  await page.clock.fastForward('10:00');
  await expect(page.locator('#hn-age')).toHaveText('Updated 10 min ago');
});

for (const how of ['the Refresh button', 'an expired cache']) {
  test(`a failed refresh from ${how} keeps the old data and says so`, async ({ page }) => {
    await page.clock.install();
    await page.goto('/index.html');
    await expect(footer(page)).toContainText('GitHub: OK');

    await page.route(GITHUB, route => json(route, {}, 403));
    await page.route(HN, route => route.abort());
    await page.clock.fastForward('04:00:00');
    if (how === 'an expired cache') await page.reload();
    else await page.getByRole('button', { name: 'Refresh' }).click();

    await expect(page.locator('#git-notice')).toContainText('rate limit');
    await expect(page.locator('#git-notice')).toContainText('Showing the last saved results');
    await expect(page.locator('#hn-notice')).toContainText('Hacker News request failed');
    await expect(repoLinks(page)).toHaveText(['octo/demo']);
    await expect(storyLinks(page)).toHaveText(['New AI model released']);
    await expect(page.locator('#git-age')).toHaveText('Updated 4 h ago');
    await expect(footer(page)).toContainText('GitHub: rate limited');
    await expect(footer(page)).toContainText('Hacker News: error');
  });
}

for (const [kind, value] of [
  ['invalid JSON', '{oops'],
  ['the wrong shape', '{"at":1,"items":"x"}'],
  ['junk items', `{"at":${Date.now()},"items":[null,7,{"name":"x"}]}`],
  ['a date in the future', `{"at":${Date.now() + 864e5},"items":[]}`],
]) {
  test(`a cache holding ${kind} is ignored`, async ({ page }) => {
    await page.addInitScript(raw => {
      for (const key of ['radar.cache.git.v1', 'radar.cache.hn.v1', 'radar.seen.v1', 'radar.hidden.v1']) {
        localStorage.setItem(key, raw);
      }
    }, value);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html');

    await expect(repoLinks(page)).toHaveText(['octo/demo']);
    await expect(storyLinks(page)).toHaveText(['New AI model released']);
    expect(errors).toEqual([]);
  });
}

for (const [kind, breakStorage] of [
  ['full', () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }],
  ['blocked', () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } });
  }],
] as const) {
  test(`a ${kind} localStorage does not break the page`, async ({ page }) => {
    await page.addInitScript(breakStorage);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html');

    await expect(repoLinks(page)).toHaveText(['octo/demo']);
    await expect(storyLinks(page)).toHaveText(['New AI model released']);
    await expect(page.locator('#storage-notice')).toContainText('not saving');

    await page.locator('#git-list .save-btn').click();
    await expect(page.locator('#vault-list a')).toHaveText('octo/demo');
    await page.locator('#git-list .hide-btn').click();
    await expect(repoLinks(page)).toHaveCount(0);
    await page.locator('#hidden-bar').getByRole('button', { name: 'Undo' }).click();
    await expect(repoLinks(page)).toHaveText(['octo/demo']);
    expect(errors).toEqual([]);
  });
}

test('working storage shows no warning', async ({ page }) => {
  await page.goto('/index.html');
  await expect(repoLinks(page)).toHaveText(['octo/demo']);
  await expect(page.locator('#storage-notice')).toBeHidden();
});

import type { Locator, Page } from '@playwright/test';
import { test, expect, mockGitHub, mockHackerNews, repo, JINA } from './fixtures';

// If any of these strings is ever parsed as HTML, onerror sets window.__xss.
const payload = (name: string) => `<img src=x onerror="window.__xss='${name}'">`;
const itemPage = (id: number) => `https://news.ycombinator.com/item?id=${id}`;

async function expectInert(page: Page, box: Locator, ...literals: string[]) {
  for (const literal of literals) await expect.soft(box).toContainText(literal);
  await expect.soft(page.locator('img')).toHaveCount(0);
  expect.soft(await page.evaluate(() => (window as any).__xss), 'injected script ran').toBeUndefined();
  await expect.soft(page.locator('a[href^="javascript:" i], a[href^="data:" i]')).toHaveCount(0);
}

async function seedVault(page: Page, raw: string) {
  await page.goto('/index.html');
  await page.evaluate(value => localStorage.setItem('aiVault', value), raw);
  await page.reload();
}

test('GitHub data is shown as text, never as HTML', async ({ page }) => {
  await mockGitHub(page, [
    repo(`octo/${payload('git-name')}`, {
      description: payload('git-desc'), language: payload('git-language'), license: { spdx_id: payload('git-license') },
    }),
    repo('octo/bad-link', { html_url: "javascript:window.__xss='git-url'", description: null }),
    repo('octo/quote', { html_url: `https://github.com/"${payload('git-href')}` }),
  ]);
  await page.goto('/index.html');

  await expectInert(page, page.locator('#git-list'),
    payload('git-name'), payload('git-desc'), payload('git-language'), payload('git-license'), 'octo/bad-link');
  await expect(page.locator('#git-list a', { hasText: 'octo/bad-link' })).toHaveCount(0);
});

test('Hacker News data is shown as text, never as HTML', async ({ page }) => {
  await mockHackerNews(page, [
    { id: 11, title: `AI ${payload('hn-title')}`, url: 'https://example.com/a', score: 30 },
    { id: 12, title: 'AI script link', url: "javascript:window.__xss='hn-url'", score: 20 },
    { id: 13, title: 'AI quote link', url: `https://example.com/"${payload('hn-href')}`, score: payload('hn-score') as any },
  ]);
  await page.goto('/index.html');

  await expectInert(page, page.locator('#hn-list'), payload('hn-title'), 'AI script link');
  await expect(page.locator('#hn-list a', { hasText: 'AI script link' })).toHaveAttribute('href', itemPage(12));
});

for (const [kind, title] of [
  ['raw markup', `AI ${payload('saved-raw')}`],
  ['entity-encoded markup', `AI &lt;img src=x onerror="window.__xss='saved-entity'"&gt;`],
]) {
  test(`a saved title with ${kind} stays text in the Vault, also after reload`, async ({ page }) => {
    await mockHackerNews(page, [{ id: 21, title, url: 'https://example.com/s', score: 5 }]);
    await page.goto('/index.html');
    await page.locator('#hn-list .save-btn').click();
    await expectInert(page, page.locator('#vault-list'));

    await page.reload();
    await expect.soft(page.locator('#vault-list a')).toHaveText(title);
    await expectInert(page, page.locator('#vault-list'));
  });
}

test('malicious entries already in localStorage are shown as text and can be deleted', async ({ page }) => {
  await seedVault(page, JSON.stringify([
    { title: payload('v-title'), url: 'https://example.com/1', source: 'HN' },
    { title: 'bad source', url: 'https://example.com/2', source: payload('v-source') },
    { title: 'script link', url: "javascript:window.__xss='v-url'", source: 'WEB' },
    { title: 'data link', url: 'data:text/html,<script>alert(1)</script>', source: 'WEB' },
    { title: 'attribute breakout', url: `https://example.com/"${payload('v-href')}`, source: 'GIT' },
  ]));
  const vault = page.locator('#vault-list');

  await expectInert(page, vault, payload('v-title'), payload('v-source'), 'script link', 'data link');
  await expect(vault.locator('a')).toHaveCount(3);

  for (let left = 5; left > 0; left--) {
    await expect(vault.locator('.del-btn')).toHaveCount(left);
    await vault.locator('.del-btn').first().click();
  }
  await expect(vault).toContainText('Vault is empty.');
});

for (const [kind, raw] of [
  ['invalid JSON', '{oops'],
  ['an object', '{"a":1}'],
  ['a string', '"hello"'],
  ['junk entries', '[null,5,"x",{"url":7,"title":"x"}]'],
]) {
  test(`a Vault holding ${kind} does not break the page`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await seedVault(page, raw);

    await expect.soft(page.locator('#vault-list')).toContainText('Vault is empty.');
    await expect.soft(page.locator('#git-list')).toContainText('octo/demo');
    await expect.soft(page.locator('#hn-list')).toContainText('New AI model released');
    await page.locator('#hn-list .save-btn').click();
    await expect.soft(page.locator('#vault-list a')).toHaveText('New AI model released');
    expect(errors).toEqual([]);
  });
}

test('a tampered cache and hidden list are shown as text', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#git-list')).toContainText('octo/demo');
  await page.evaluate(([name, language, license, title, label, link]) => {
    const now = Date.now();
    localStorage.setItem('radar.cache.git.v1', JSON.stringify({ at: now, items: [{
      name, url: link, description: name, language, license, createdAt: now - 864e5, pushedAt: now,
      stars: 500, forks: 50, topics: [], fork: false, archived: false,
    }] }));
    localStorage.setItem('radar.cache.hn.v1', JSON.stringify({ at: now, items: [
      { id: '1', title, url: 'https://example.com/a', points: 90 },
      { id: '2', title: 'AI script link', url: link, points: 80 },
    ] }));
    localStorage.setItem('radar.hidden.v1', JSON.stringify([{ key: 'repo:x/y', label }]));
  }, [payload('c-name'), payload('c-language'), payload('c-license'), `AI ${payload('c-title')}`,
      payload('c-label'), "javascript:window.__xss='c-url'"]);
  await page.reload();

  await expectInert(page, page.locator('#git-list'), payload('c-name'), payload('c-language'), payload('c-license'));
  await expectInert(page, page.locator('#hn-list'), payload('c-title'));
  await expect(page.locator('#hn-list')).not.toContainText('AI script link');
  await expectInert(page, page.locator('#hidden-bar'), payload('c-label'));
});

test('a reader error message is shown as text', async ({ page }) => {
  await page.addInitScript(message => {
    const realFetch = window.fetch;
    window.fetch = (input, init) => String(input).startsWith('https://r.jina.ai/')
      ? Promise.reject(new Error(message))
      : realFetch(input, init);
  }, payload('scrape-error'));
  await page.route(JINA, route => route.abort());
  await page.goto('/index.html');

  await page.locator('#live-url').fill('https://example.com');
  await page.locator('#live-url + button').click();

  await expectInert(page, page.locator('#scrape-result'), payload('scrape-error'));
});

test('every external link opens with rel="noopener noreferrer"', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('#git-list .save-btn').click();
  await expect(page.locator('#vault-list a')).toHaveCount(1);

  const links = page.locator('a[target="_blank"]');
  await expect(links).toHaveCount(3);
  for (const link of await links.all()) {
    await expect.soft(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
});

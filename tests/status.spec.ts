import type { Page } from '@playwright/test';
import { test, expect, json, GITHUB, HN, JINA } from './fixtures';

const footer = (page: Page) => page.locator('#footer-status');

async function read(page: Page, status: number, body: string) {
  await page.route(JINA, route => route.fulfill({
    status, body, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' },
  }));
  await page.goto('/index.html');
  await page.locator('#live-url').fill('https://example.com');
  await page.locator('#live-url + button').click();
}

test('the footer reports each source and Jina is not contacted on load', async ({ page }) => {
  await page.goto('/index.html');

  await expect(footer(page)).toContainText('Hacker News: OK');
  await expect(footer(page)).toContainText('GitHub: OK');
  await expect(footer(page)).toContainText('Jina: not used yet');
  await expect(page.locator('body')).not.toContainText('All Systems Operational');
});

for (const status of [403, 429]) {
  test(`GitHub HTTP ${status} is reported as a rate limit`, async ({ page }) => {
    await page.route(GITHUB, route => json(route, { message: 'API rate limit exceeded' }, status));
    await page.goto('/index.html');

    await expect(page.locator('#git-list')).toContainText(`GitHub refused the request (HTTP ${status})`);
    await expect(page.locator('#git-list')).toContainText('rate limit');
    await expect(footer(page)).toContainText('GitHub: rate limited');
    await expect(footer(page)).toContainText('Hacker News: OK');
  });
}

for (const [name, url, list, label] of [
  ['GitHub', GITHUB, '#git-list', 'GitHub'],
  ['Hacker News', HN, '#hn-list', 'Hacker News'],
] as const) {
  // Each body would look like a valid empty answer if the status were ignored.
  test(`${name} HTTP 500 is an error, not an empty list`, async ({ page }) => {
    await page.route(url, route => json(route, { items: [], hits: [] }, 500));
    await page.goto('/index.html');

    await expect(page.locator(list)).toContainText(`${name} request failed (HTTP 500)`);
    await expect(footer(page)).toContainText(`${label}: error`);
  });

  test(`${name} network failure and unexpected data are errors`, async ({ page }) => {
    await page.route(url, route => route.abort());
    await page.goto('/index.html');
    await expect(page.locator(list)).toContainText(`${name} request failed`);
    await expect(footer(page)).toContainText(`${label}: error`);

    await page.route(url, route => json(route, { unexpected: true }));
    await page.reload();
    await expect(page.locator(list)).toContainText(`${name} request failed`);
    await expect(footer(page)).toContainText(`${label}: error`);
  });
}

test('empty results are stated in both lists', async ({ page }) => {
  await page.route(GITHUB, route => json(route, { items: [] }));
  await page.route(HN, route => json(route, { hits: [] }));
  await page.goto('/index.html');

  await expect(page.locator('#git-list')).toContainText('No repositories pass the filters');
  await expect(page.locator('#hn-list')).toContainText('No AI stories found');
  await expect(footer(page)).toContainText('GitHub: empty');
  await expect(footer(page)).toContainText('Hacker News: empty');
});

for (const [status, body, shown, state] of [
  [200, 'Plain page text', 'Plain page text', 'OK'],
  [200, '', 'Jina returned no text', 'empty'],
  [429, 'slow down', 'rate limit', 'rate limited'],
  [500, 'boom', 'HTTP 500', 'error'],
] as const) {
  test(`reader answer ${status} "${body}" sets Jina to ${state}`, async ({ page }) => {
    await read(page, status, body);

    await expect(page.locator('#scrape-result')).toContainText(shown);
    await expect(footer(page)).toContainText(`Jina: ${state}`);
  });
}

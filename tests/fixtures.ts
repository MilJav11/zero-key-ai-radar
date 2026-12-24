import { test as base, expect, type Page, type Route } from '@playwright/test';

export const HN = /^https:\/\/hacker-news\.firebaseio\.com\//;
export const GITHUB = /^https:\/\/api\.github\.com\/search\/repositories/;
export const JINA = /^https:\/\/r\.jina\.ai\//;

export interface Story { id: number; title: string; url?: string; score: number }
export interface Repo { full_name: string; html_url: string; description: string | null }

export function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(body),
  });
}

export async function mockHackerNews(page: Page, stories: Story[]) {
  await page.route(HN, route => {
    const item = /\/item\/(\d+)\.json$/.exec(route.request().url());
    return json(route, item ? stories.find(s => s.id === Number(item[1])) : stories.map(s => s.id));
  });
}

export async function mockGitHub(page: Page, repos: Repo[]) {
  await page.route(GITHUB, route => json(route, { items: repos }));
}

export const defaultStories: Story[] = [
  { id: 1, title: 'New AI model released', url: 'https://example.com/ai', score: 120 },
];

export const defaultRepos: Repo[] = [
  { full_name: 'octo/demo', html_url: 'https://github.com/octo/demo', description: 'A demo repository' },
];

// No test may reach the internet: anything that is not the local server or an
// explicit mock is aborted and fails the test.
export const test = base.extend<{ network: void }>({
  network: [async ({ context }, use) => {
    const unmocked: string[] = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1') return route.continue();
      unmocked.push(url.href);
      return route.abort();
    });
    await context.route(/^https:\/\/cdn\.tailwindcss\.com\//, route =>
      route.fulfill({ contentType: 'application/javascript', body: '' }));
    await context.route(HN, route => {
      const item = /\/item\/1\.json$/.test(route.request().url());
      return json(route, item ? defaultStories[0] : [1]);
    });
    await context.route(GITHUB, route => json(route, { items: defaultRepos }));
    await use();
    expect(unmocked, 'unmocked network requests').toEqual([]);
  }, { auto: true }],
});

export { expect };

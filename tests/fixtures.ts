import { test as base, expect, type Page, type Route } from '@playwright/test';

export const HN = /^https:\/\/hn\.algolia\.com\/api\/v1\/search\?/;
export const GITHUB = /^https:\/\/api\.github\.com\/search\/repositories/;
export const JINA = /^https:\/\/r\.jina\.ai\//;

export interface Story { id: number; title: string; url?: string; score: number }
export type Repo = ReturnType<typeof repo>;

// A GitHub search item that passes every filter; override what a test is about.
export function repo(full_name: string, over: Record<string, unknown> = {}) {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  return {
    full_name,
    html_url: `https://github.com/${full_name}`,
    description: 'A demo repository' as string | null,
    language: 'Rust' as string | null,
    license: { spdx_id: 'MIT' } as { spdx_id: string } | null,
    created_at: daysAgo(10),
    pushed_at: daysAgo(1),
    stargazers_count: 1000,
    forks_count: 80,
    topics: [] as string[],
    ...over,
  };
}

export function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(body),
  });
}

const algolia = (stories: Story[]) => ({
  hits: stories.map(s => ({ objectID: String(s.id), title: s.title, url: s.url, points: s.score })),
});

export async function mockHackerNews(page: Page, stories: Story[]) {
  await page.route(HN, route => json(route, algolia(stories)));
}

export async function mockGitHub(page: Page, repos: Repo[]) {
  await page.route(GITHUB, route => json(route, { items: repos }));
}

export const defaultStories: Story[] = [
  { id: 1, title: 'New AI model released', url: 'https://example.com/ai', score: 120 },
];

export const defaultRepos: Repo[] = [repo('octo/demo')];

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
    await context.route(HN, route => json(route, algolia(defaultStories)));
    await context.route(GITHUB, route => json(route, { items: defaultRepos }));
    await use();
    expect(unmocked, 'unmocked network requests').toEqual([]);
  }, { auto: true }],
});

export { expect };

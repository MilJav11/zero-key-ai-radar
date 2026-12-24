import { test, expect, mockGitHub, mockHackerNews, repo, type Story } from './fixtures';

const story = (id: number, title: string, score = 10, url = `https://example.com/${id}`): Story =>
  ({ id, title, url, score });

// Algolia returns hits by relevance, not by score. The points floor keeps the
// result small enough to fit in one response, so sorting it by score is exact.
test('AI Radar asks HN Algolia for every popular story from the last 7 days', async ({ page }) => {
  const request = page.waitForRequest(/hn\.algolia\.com\/api\/v1\/search\?/);
  await page.goto('/index.html');
  const params = new URL((await request).url()).searchParams;

  expect(params.get('tags')).toBe('story');
  expect(params.get('hitsPerPage')).toBe('500');
  const filters = /^created_at_i>(\d+),points>50$/.exec(params.get('numericFilters') ?? '');
  expect(filters, 'numericFilters has a time window and a points floor').not.toBeNull();
  const weekAgo = Date.now() / 1000 - 7 * 24 * 60 * 60;
  expect(Math.abs(Number(filters![1]) - weekAgo)).toBeLessThan(60);
  await expect(page.locator('body')).toContainText('over 50 points');
});

test('AI Radar keeps only titles that mention AI as a whole word', async ({ page }) => {
  const wanted = ['AI is here', 'OpenAI ships a thing', 'GPT4 tips', 'My LLM tool', 'What A.I. changes', 'Claude, explained'];
  const unwanted = ['Air Force shoots down a drone', 'A new email client', 'Paint your terminal', 'Maintaining Linux'];
  // Unwanted stories get the higher scores, so a missing filter cannot hide behind the limit.
  await mockHackerNews(page, [
    ...unwanted.map((title, i) => story(i + 1, title, 500)),
    ...wanted.slice(0, 5).map((title, i) => story(i + 20, title, 50 - i)),
  ]);
  await page.goto('/index.html');
  await expect(page.locator('#hn-list li a')).toHaveText(wanted.slice(0, 5));

  await mockHackerNews(page, [story(1, wanted[5])]);
  // Without this the page would show the cached answer.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#hn-list li a')).toHaveText([wanted[5]]);
});

test('AI Radar drops duplicates by link and by title, keeping the best score', async ({ page }) => {
  await mockHackerNews(page, [
    story(1, 'AI repost', 5, 'https://www.example.com/post/'),
    story(2, 'AI original', 90, 'https://example.com/post'),
    story(3, 'Same AI news', 40, 'https://one.example/a'),
    story(4, '  same ai   NEWS ', 30, 'https://two.example/b'),
    story(5, 'AI page one', 20, 'https://example.com/view?id=1'),
    story(6, 'AI page two', 10, 'https://example.com/view?id=2'),
  ]);
  await page.goto('/index.html');

  await expect(page.locator('#hn-list li a')).toHaveText(['AI original', 'Same AI news', 'AI page one', 'AI page two']);
});

test('a story without a url links to its Hacker News page', async ({ page }) => {
  await mockHackerNews(page, [{ id: 777, title: 'Launch HN: an AI notebook', score: 3 }]);
  await page.goto('/index.html');

  await expect(page.locator('#hn-list li a'))
    .toHaveAttribute('href', 'https://news.ycombinator.com/item?id=777');
});

test('AI Radar shows 5 stories by score and GitHub 10 repositories by stars per day', async ({ page }) => {
  await mockHackerNews(page, Array.from({ length: 8 }, (_, i) => story(i + 1, `AI story ${i + 1}`, i + 1)));
  await mockGitHub(page, Array.from({ length: 12 }, (_, i) => repo(`octo/repo${i + 1}`, { stargazers_count: 1000 + i })));
  await page.goto('/index.html');

  await expect(page.locator('#hn-list li a')).toHaveText([8, 7, 6, 5, 4].map(n => `AI story ${n}`));
  await expect(page.locator('#git-list li a'))
    .toHaveText([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(n => `octo/repo${n}`));
});

test('GitHub is asked for active repositories of the last 90 and 14 days', async ({ page }) => {
  const queries: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname === 'api.github.com') queries.push(url.searchParams.get('q')!);
  });
  await page.goto('/index.html');
  await expect(page.locator('#git-list')).toContainText('octo/demo');

  const day = (ago: number) => new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // GitHub compares whole days, so the query includes the boundary day and the
  // rules cut to the exact hour.
  expect(queries).toEqual([90, 14].map(days => `created:>=${day(days)} pushed:>=${day(7)} stars:>=100`));
});

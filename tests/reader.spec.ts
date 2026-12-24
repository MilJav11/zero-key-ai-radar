import { test, expect, JINA } from './fixtures';

test('the reader is named for what it does and says where the URL goes', async ({ page }) => {
  await page.goto('/index.html');

  await expect(page.getByRole('heading', { name: 'Page Reader (Jina)' })).toBeVisible();
  await expect(page.locator('body')).toContainText('The URL you enter is sent to Jina');
  await expect(page.locator('body')).toContainText('no AI analysis');
  await expect(page.locator('body')).not.toContainText(/scraper|analyze|extraction/i);
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /scraping/i);
});

test('only http and https URLs are sent to Jina', async ({ page }) => {
  const sent: string[] = [];
  await page.route(JINA, route => {
    sent.push(route.request().url());
    return route.fulfill({ body: 'ok', headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/index.html');
  const input = page.locator('#live-url');
  const read = page.getByRole('button', { name: 'Read page' });
  const output = page.locator('#scrape-result');

  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://example.com', 'example.com', 'not a url']) {
    await input.fill(bad);
    await read.click();
    await expect(output).toContainText('Enter a full URL starting with http:// or https://');
  }
  await expect(page.locator('#footer-status')).toContainText('Jina: not used yet');
  expect(sent).toEqual([]);

  await input.fill('  https://example.com/page  ');
  await read.click();
  await expect(output).toHaveText('ok');
  expect(sent).toEqual(['https://r.jina.ai/https://example.com/page']);
});

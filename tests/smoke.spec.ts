import { test, expect } from './fixtures';

test('page loads, shows both lists and keeps a saved link', async ({ page }) => {
  await page.goto('/index.html');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Executive AI Briefing');
  await expect(page.locator('#hn-list')).toContainText('New AI model released');
  await expect(page.locator('#git-list')).toContainText('octo/demo');
  await expect(page.locator('#vault-list')).toContainText('Vault is empty.');

  await page.locator('#hn-list .save-btn').click();
  await page.reload();
  await expect(page.locator('#vault-list a')).toHaveText('New AI model released');

  await page.locator('#vault-list .del-btn').click();
  await expect(page.locator('#vault-list')).toContainText('Vault is empty.');
});

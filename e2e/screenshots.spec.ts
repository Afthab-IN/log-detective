import { test, type Page } from '@playwright/test';

// Writes the README screenshots. Run with `pnpm screenshots`.
const out = (name: string) => `docs/screenshots/${name}.png`;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function settle(page: Page) {
  await page.locator('main h1').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}

test('case board', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.getByRole('button', { name: 'Got it, hide this' }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: out('case-board') });
});

test('case file with the evidence timeline', async ({ page }) => {
  await page.goto('/alerts');
  await settle(page);
  await page.getByRole('link', { name: 'MFA fatigue, push denials then an approval' }).click();
  await settle(page);
  await page
    .getByText(/MFA request timed out|MFA denied/)
    .first()
    .waitFor();
  await page.locator('.crumbs').evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 16);
  });
  await page.screenshot({ path: out('case-file') });
});

test('search with histogram and facets', async ({ page }) => {
  await page.goto('/search?q=' + encodeURIComponent('source:signin result:failure'));
  await settle(page);
  await page.getByRole('heading', { name: /events matched/ }).waitFor();
  await page.locator('.query-bar').evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 24);
  });
  await page.screenshot({ path: out('search') });
});

test('rule editor with a dry run', async ({ page }) => {
  await page.goto('/rules/LD-004');
  await settle(page);
  await page.getByRole('button', { name: 'Test against the logs' }).click();
  await page.getByText(/from \d+ hits?/).waitFor();
  await page.locator('.crumbs').evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 16);
  });
  await page.screenshot({ path: out('rule-editor') });
});

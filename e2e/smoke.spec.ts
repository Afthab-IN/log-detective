import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Every test runs against `vite preview`, which serves the same headers as vercel.json,
// so the app (and its Web Worker) is exercised under the production Content Security Policy.
// Any console error, page error or CSP violation fails the test.

type Watched = Page & { __errors: string[] };

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  (page as Watched).__errors = errors;
});

test.afterEach(async ({ page }) => {
  expect((page as Watched).__errors).toEqual([]);
});

const lead = (page: Page) => page.locator('main h1').first();

test('case board leads with the open cases and explains itself', async ({ page }) => {
  await page.goto('/');
  await expect(lead(page)).toHaveText('17 open cases. Four are critical');
  await expect(page.getByText(/19,548 log events from five sources/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Casebook: 0 of 6 cases cracked' })).toBeVisible();

  await page.getByRole('button', { name: 'Got it, hide this' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  // The choice is written to IndexedDB in the background; give the write a moment to commit.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(lead(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  await page.getByRole('button', { name: 'What is this?' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();

  await page.getByRole('button', { name: 'Reveal all six' }).click();
  await expect(page.getByRole('heading', { name: 'The two in the morning spray' })).toBeVisible();
});

test('alert queue filters by severity and exports CSV', async ({ page }) => {
  await page.goto('/alerts');
  await expect(page.getByText('Showing 17 of 18 alerts')).toBeVisible();
  await page.getByLabel('Severity').selectOption('critical');
  await expect(page.getByText('Showing 4 of 18 alerts')).toBeVisible();
  await expect(page).toHaveURL(/severity=critical/);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^cedarline-alerts-\d{4}-\d{2}-\d{2}\.csv$/);

  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByLabel('Severity').selectOption('');
  await expect(page.getByText('Showing 18 of 18 alerts')).toBeVisible();
  await page.getByLabel('Find').fill('Gregory');
  await expect(page.getByRole('link', { name: 'Leaver downloading files in bulk' })).toBeVisible();
  // Gregory was also one of the 46 accounts in the spray, so those alerts match too.
  await expect(page.getByText('Showing 4 of 18 alerts')).toBeVisible();
});

test('closing a case needs a resolution and a note, then cracks the story', async ({ page }) => {
  await page.goto('/alerts');
  await page.getByRole('link', { name: 'Phishing link click followed by a forwarding rule' }).click();
  await expect(lead(page)).toHaveText('Phishing link click followed by a forwarding rule');

  // The evidence comes from the worker.
  const timeline = page.getByRole('region', { name: 'Evidence timeline' });
  await expect(timeline.getByText(/Clicked https:\/\/northgate-billing-portal\.example/)).toBeVisible();
  await expect(timeline.getByText(/forwarding to ap-archive@quickmail-relay\.example/)).toBeVisible();
  await timeline.getByLabel('Show activity two hours either side').check();
  await expect(timeline.getByText(/surrounding events/)).toBeVisible();

  await page.getByRole('button', { name: 'Close the case' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose a resolution before closing');
  await page.getByLabel('True positive').check();
  await page.getByRole('button', { name: 'Close the case' }).click();
  await expect(page.getByRole('alert')).toContainText('Write a closing note');

  await page
    .getByLabel('Case note')
    .fill('Called Tomás. He clicked the link. Rule removed, sessions revoked.');
  await page.getByRole('button', { name: 'Close the case' }).click();
  await expect(page.getByLabel('Closed as True positive')).toHaveText('Confirmed');
  await expect(page.getByText('Mei Okafor closed the case as true positive')).toBeVisible();
  await expect(page.getByText('Rule removed, sessions revoked.', { exact: false })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Closed as True positive')).toBeVisible();
  await page.getByRole('link', { name: 'Log Detective, case board' }).click();
  await expect(page.getByRole('heading', { name: 'Casebook: 1 of 6 cases cracked' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The remittance advice that was not' })).toBeVisible();
});

test('escalating needs a note and assigns the analyst', async ({ page }) => {
  await page.goto('/alerts?q=Gregory');
  await page.getByRole('link', { name: 'Leaver downloading files in bulk' }).click();
  await page.getByLabel('Acting as').selectOption('Noor Haddad');
  await page.getByRole('button', { name: 'Escalate' }).click();
  await expect(page.getByRole('alert')).toContainText('Say why you are escalating');
  await page.getByLabel('Case note').fill('612 files on his last afternoon. HR and legal informed.');
  await page.getByRole('button', { name: 'Escalate' }).click();
  await expect(page.getByLabel('Assignee')).toHaveValue('Noor Haddad');
  await expect(page.getByRole('region', { name: 'Triage' }).getByText('Escalated').first()).toBeVisible();
});

test('search runs in the worker, explains mistakes and filters from facets', async ({ page }) => {
  await page.goto('/search');
  await expect(page.getByRole('heading', { name: /19,548 events matched/ })).toBeVisible();

  await page.getByLabel('Query').fill('usr:therrera');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('alert')).toContainText("Unknown field 'usr'. Did you mean 'user'?");

  await page.getByLabel('Query').fill('source:signin ip_class:hosting result:success');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('heading', { name: /events? matched/ })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: 'Hosting networks' }).click();
  await expect(page).toHaveURL(/q=ip_class%3Ahosting/);
  await page
    .getByRole('complementary', { name: 'Top values' })
    .getByRole('button', { name: /^NL\b/ })
    .click();
  await expect(page.getByLabel('Query')).toHaveValue('ip_class:hosting country:NL');
  await expect(page.getByRole('heading', { name: /^73 events matched/ })).toBeVisible();

  await page.getByRole('button', { name: 'Wed 16', exact: true }).click();
  await expect(page).toHaveURL(/from=\d+&to=\d+/);
  await page.getByRole('button', { name: 'Whole fortnight' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^cedarline-logs-.*\.csv$/);
});

test('editing a rule changes the alerts, and reset puts it back', async ({ page }) => {
  await page.goto('/rules/LD-009');
  const src = page.getByLabel('Rule', { exact: true });
  const original = await src.inputValue();
  await src.fill(original.replace('offhours:true', 'offhours:true not ticket:*'));
  await page.getByRole('button', { name: 'Test against the logs' }).click();
  await expect(page.getByText(/1 alert\s+from 1 hit/)).toBeVisible();
  await page.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByText('Saved LD-009. The alert queue has been updated.')).toBeVisible();

  await page.goto('/alerts?status=all&rule=LD-009');
  await expect(page.getByText('Showing 1 of 17 alerts')).toBeVisible();
  await expect(page.getByRole('link', { name: 'svc-reporting' }).first()).toBeVisible();

  await page.goto('/rules');
  await expect(page.getByText('Edited')).toBeVisible();

  // A broken rule cannot be saved.
  await page.goto('/rules/LD-009');
  await src.fill('id: LD-009\ntitle: Broken\nseverity: urgent');
  await expect(page.getByText(/Severity is one of low, medium, high, critical/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save rule' })).toBeDisabled();
  await page.getByRole('button', { name: 'Discard changes' }).click();

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Click again to reset' }).click();
  await expect(page.getByText(/Demo data reset/)).toBeVisible();
  await page.goto('/rules');
  await expect(lead(page)).toBeVisible();
  await expect(page.getByText('Edited')).toHaveCount(0);
});

test('a new custom rule can be created, disabled and deleted', async ({ page }) => {
  await page.goto('/rules');
  await page.getByRole('link', { name: 'New rule' }).click();
  await expect(lead(page)).toHaveText('New rule');
  await page
    .getByLabel('Rule', { exact: true })
    .fill(
      'id: LD-013\ntitle: Sign-in from Singapore\nseverity: medium\nattack: T1078\nmatch: source:signin city:Singapore',
    );
  await page.getByRole('button', { name: 'Create rule' }).click();
  await expect(lead(page)).toHaveText('Edit LD-013');
  await page.goto('/rules');
  await expect(page.getByRole('link', { name: /LD-013 Sign-in from Singapore/ })).toBeVisible();
  await page.getByRole('button', { name: 'Disable LD-013' }).click();
  await expect(page.getByRole('button', { name: 'Enable LD-013' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('link', { name: /LD-013 Sign-in from Singapore/ }).click();
  await page.getByRole('button', { name: 'Delete rule' }).click();
  await page.getByRole('button', { name: 'Click again to delete' }).click();
  await expect(lead(page)).toHaveText('Detection rules');
  await expect(page.getByRole('link', { name: /LD-013/ })).toHaveCount(0);
});

test('entity pages show what the logs say about an address and a person', async ({ page }) => {
  await page.goto('/entities');
  await page.getByRole('link', { name: '203.0.113.77' }).first().click();
  await expect(lead(page)).toHaveText('203.0.113.77');
  await expect(page.getByText('Amsterdam, NL. Kestrel VPS, hosting network.')).toBeVisible();
  await expect(page.getByText('46 accounts')).toBeVisible();
  await page.getByRole('link', { name: 'Dana Whitfield' }).first().click();
  await expect(lead(page)).toHaveText('Dana Whitfield');
  await expect(page.getByRole('link', { name: 'Successful sign-in after a password spray' })).toBeVisible();

  await page.goto('/entities');
  await page.getByLabel('Filter').fill('Leaver');
  await expect(page.getByText(/^1 of \d+ accounts$/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Gregory Hale' }).last()).toBeVisible();
});

test('the case report prints without controls', async ({ page }) => {
  await page.goto('/alerts?q=Gregory');
  await page.getByRole('link', { name: 'Leaver downloading files in bulk' }).click();
  await expect(lead(page)).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(page.getByRole('button', { name: /Print case report/ })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Close the case' })).toBeHidden();
  await expect(lead(page)).toHaveText('Leaver downloading files in bulk');
  await expect(page.getByRole('heading', { name: 'Evidence timeline' })).toBeVisible();
});

test('unknown routes, cases and rules show a friendly page', async ({ page }) => {
  await page.goto('/no-such-place');
  await expect(lead(page)).toHaveText('This page is not in the case files');
  await page.getByRole('link', { name: 'Back to the case board' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/alerts/AL-NOPE00');
  await expect(lead(page)).toHaveText('No case with the ID AL-NOPE00');
  await page.goto('/rules/LD-999');
  await expect(lead(page)).toHaveText('No rule with the ID LD-999');
});

test('keyboard users can skip to the content and see where focus is', async ({ page }) => {
  await page.goto('/');
  await expect(lead(page)).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  const outline = await skip.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  for (const path of [
    '/',
    '/alerts',
    '/search',
    '/rules',
    '/rules/LD-003',
    '/rules/new',
    '/entities',
    '/entities/ip/203.0.113.77',
    '/entities/user/therrera@cedarlinehealth.example',
  ]) {
    test(`no sideways page scroll on ${path}`, async ({ page }) => {
      await page.goto(path);
      await lead(page).waitFor();
      await page.waitForTimeout(300);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(375);
    });
  }

  test('no sideways page scroll on a case file', async ({ page }) => {
    await page.goto('/alerts');
    await page.getByRole('link', { name: 'MFA fatigue, push denials then an approval' }).click();
    await expect(page.getByRole('heading', { name: 'Evidence timeline' })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(375);
  });
});

test('the preview server sends the production CSP and the app runs under it', async ({ page }) => {
  const res = await page.goto('/');
  const headers = res?.headers() ?? {};
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).toContain("worker-src 'self'");
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  await expect(lead(page)).toBeVisible();
  for (const path of ['/alerts', '/search', '/rules/LD-001', '/entities/ip/203.0.113.77']) {
    await page.goto(path);
    await expect(lead(page)).toBeVisible();
  }
});

test('built HTML has no inline scripts or styles, so the strict CSP holds', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)];
  expect(inline).toEqual([]);
  expect(html).not.toMatch(/\sstyle="/);
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const csp = vercel.headers[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("worker-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
  expect(csp).toContain("frame-ancestors 'none'");
});

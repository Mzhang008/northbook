// Browser end-to-end checks for the acceptance scenarios, driven through the real UI.
// Usage: npm run build && npx vite preview --port 4173 & node e2e/scenarios.mjs
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
await ctx.route(/frankfurter/, (r) => r.abort());
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/frankfurter|net::/.test(m.text()) && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(e.message));
const step = (s) => console.log('·', s);
const dialog = () => page.getByRole('dialog');

await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.getByText('Revenue vs. expenses').waitFor();

// ── Scenario 1 ──
step('Scenario 1: EUR client, invoice with discount + tax, partial payment at another rate');
await page.goto(BASE + '/clients');
await page.getByRole('button', { name: 'New client' }).click();
await page.locator('#c-name').fill('Berliner Studio');
await page.locator('#c-country').selectOption('DE');
assert.equal(await page.locator('#c-currency').inputValue(), 'EUR');
await dialog().getByRole('button', { name: 'Add client' }).click();
await page.getByText('Client added').waitFor();

await page.goto(BASE + '/invoices/new');
await page.locator('#inv-client').selectOption({ label: 'Berliner Studio (EUR)' });
assert.equal(await page.locator('#inv-currency').inputValue(), 'EUR');
await page.locator('#line-0-desc').fill('Brand strategy workshop');
await page.locator('#line-0-qty').fill('20');
await page.locator('#line-0-rate').fill('100');
await page.getByRole('checkbox').filter({ has: page.locator('xpath=..') }).first().waitFor();
await page.locator('label', { hasText: 'VAT DE 19%' }).getByRole('checkbox').click();
await page.locator('#inv-disc-kind').selectOption('percent');
await page.locator('#inv-disc').fill('10');
await page.getByRole('button', { name: 'Save & mark sent' }).click();
await page.waitForURL(/\/invoices\/[^/]+$/);
const body1 = await page.locator('main').innerText();
assert.match(body1, /€2,142\.00/, 'total €2,142 (2,000 − 10% + 19% VAT)');
assert.match(body1, /−€200\.00/, 'invoice discount shown');
assert.match(body1, /€342\.00/, 'VAT 19% on €1,800');

await page.getByRole('button', { name: 'Record payment' }).first().click();
await page.locator('#p-amount').fill('1000');
const invRate = Number(await page.locator('#p-rate').inputValue());
await page.locator('#p-rate').fill(String((invRate * 1.03).toFixed(6)));
await dialog().getByRole('button', { name: 'Record payment' }).click();
await page.getByText('Payment recorded').waitFor();
const body2 = await page.locator('main').innerText();
assert.match(body2, /Partially paid/);
assert.match(body2, /€1,142\.00/, 'balance after partial payment');
assert.match(body2, /\+\$\d+\.\d\d/, 'positive FX gain shown with sign');
await page.getByRole('link', { name: 'Berliner Studio' }).click();
await page.getByText('Outstanding balance').waitFor();
assert.match(await page.locator('main').innerText(), /€1,142\.00/, 'client balance');

// ── Scenario 2 ──
step('Scenario 2: $49/month subscription renews into an expense and the burn');
await page.goto(BASE + '/subscriptions');
const burnBefore = await page.locator('text=Monthly burn').locator('..').innerText();
await page.getByRole('button', { name: 'New subscription' }).click();
await page.locator('#s-name').fill('Pixel Studio Pro');
await page.locator('#s-cost').fill('49');
await dialog().getByRole('button', { name: 'Add subscription' }).click();
await page.getByText('Subscription added').waitFor();
await page.reload({ waitUntil: 'networkidle' }); // app load runs the recurring job
await page.getByText('Monthly burn').waitFor();
const burnAfter = await page.locator('text=Monthly burn').locator('..').innerText();
const num = (s) => Number(s.replace(/[^0-9.]/g, ''));
assert.equal(Math.round((num(burnAfter) - num(burnBefore)) * 100), 4900, `burn +$49 (${burnBefore} → ${burnAfter})`);
await page.goto(BASE + '/expenses');
await page.getByPlaceholder('Search vendor, notes, category…').fill('Pixel Studio Pro');
assert.equal(await page.locator('tbody tr').count(), 1, 'exactly one renewal expense');
await page.reload({ waitUntil: 'networkidle' });
await page.getByPlaceholder('Search vendor, notes, category…').fill('Pixel Studio Pro');
assert.equal(await page.locator('tbody tr').count(), 1, 'still one after another app load');

// ── Scenario 3 (overdue) is visible in seeded data ──
step('Scenario 3: overdue invoices are flagged, aged and notified');
await page.goto(BASE + '/invoices?status=overdue');
await page.locator('tbody tr').first().waitFor();
assert.ok((await page.locator('tbody tr').count()) > 0);
await page.getByRole('button', { name: /^Notifications/ }).click();
const pop = page.locator('[data-radix-popper-content-wrapper]', { hasText: 'Notifications' });
await pop.waitFor();
assert.match(await pop.innerText(), /overdue/i);
await page.keyboard.press('Escape');
await page.goto(BASE + '/reports?tab=aging');
await page.locator('table').first().waitFor();
assert.match(await page.locator('table').innerText(), /INV-/);

// ── Scenario 4 ──
step('Scenario 4: $10,000 savings goal due end of next year');
await page.goto(BASE + '/goals');
await page.getByRole('button', { name: 'New goal' }).click();
await page.locator('#g-name').fill('House deposit');
await page.locator('#g-target').fill('10000');
await dialog().getByRole('button', { name: 'Create goal' }).click();
await page.getByText('Goal created').waitFor();
const card = page.locator('[id^="goal-"]', { hasText: 'House deposit' });
const t = await card.innerText();
assert.match(t, /On track/);
assert.match(t, /0%/);
assert.match(t, /Needs progress first/);
const days = Math.round((Date.parse(`${new Date().getFullYear() + 1}-12-31`) - Date.parse(new Date().toISOString().slice(0, 10))) / 86400000);
const expected = (10000 / Math.max(1, days / (365.25 / 12))).toFixed(2);
assert.ok(t.includes(`$${Number(expected).toLocaleString('en-US', { minimumFractionDigits: 2 })}`), `needed per month ≈ $${expected}: ${t}`);

// ── Scenario 5 ──
step('Scenario 5: JSON backup → clear all → restore');
const snapshot = async () => {
  await page.goto(BASE + '/settings?tab=data');
  return page.evaluate(async () => {
    const req = indexedDB.open('northbook');
    const dbh = await new Promise((res) => (req.onsuccess = () => res(req.result)));
    const out = {};
    for (const name of dbh.objectStoreNames) {
      if (name === 'attachments') continue;
      out[name] = await new Promise((res) => {
        const r = dbh.transaction(name).objectStore(name).getAll();
        r.onsuccess = () => res(r.result);
      });
    }
    dbh.close();
    return out;
  });
};
const before = await snapshot();
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
const file = '/tmp/northbook-e2e-backup.json';
await dl.saveAs(file);
await page.getByRole('button', { name: 'Clear all data' }).click();
await page.locator('#clear-confirm').fill('DELETE');
await page.getByRole('button', { name: 'Delete everything' }).click();
await page.getByText('All data cleared').waitFor();
await page.goto(BASE + '/invoices');
await page.getByText('No invoices yet').waitFor();
await page.goto(BASE + '/settings?tab=data');
await page.locator('input[aria-label="Backup file"]').setInputFiles(file);
await page.getByRole('button', { name: 'Replace and restore' }).click();
await page.getByText('Backup restored').waitFor();
const after = await snapshot();
for (const k of Object.keys(before)) {
  if (k === 'settings') continue; // rates.lastSync is bookkeeping
  assert.deepEqual(after[k], before[k], `table ${k} restored exactly`);
}
fs.unlinkSync(file);

await browser.close();
if (problems.length) {
  console.log('Console problems:\n' + problems.join('\n'));
  process.exit(1);
}
console.log('all scenarios passed');

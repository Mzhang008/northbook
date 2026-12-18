// Visits every page in a real browser and fails on console errors/warnings or unhandled rejections.
// Usage: npm run build && npx vite preview --port 4173 & node e2e/smoke.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const shots = process.env.SHOTS_DIR;
const routes = ['/', '/clients', '/clients/client-4', '/invoices', '/invoices/new', '/expenses', '/expenses?tab=budgets', '/subscriptions', '/goals', '/reports', '/reports?tab=aging', '/reports?tab=tax', '/settings', '/settings?tab=currency', '/settings?tab=data', '/nope'];

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const problems = [];
for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(/frankfurter/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      const t = m.text();
      if (/frankfurter|ERR_FAILED|net::/.test(t)) return; // rate API blocked in this sandbox on purpose
      problems.push(`[${label}] ${page.url()} console.${m.type()}: ${t}`);
    }
  });
  page.on('pageerror', (e) => problems.push(`[${label}] ${page.url()} pageerror: ${e.message}`));
  for (const r of routes) {
    await page.goto(BASE + r, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    if (shots) await page.screenshot({ path: `${shots}/${label}${r.replace(/[^a-z0-9]+/gi, '_')}.jpg`, type: 'jpeg', quality: 70, fullPage: label === 'desktop' });
  }
  // open an invoice detail
  await page.goto(BASE + '/invoices', { waitUntil: 'networkidle' });
  await ctx.close();
}
await browser.close();
if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
console.log('smoke ok');

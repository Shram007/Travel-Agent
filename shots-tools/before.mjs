import { chromium } from '@playwright/test';
import fs from 'node:fs';
fs.mkdirSync('shots/before', { recursive: true });
const b = await chromium.launch();
for (const [n, o] of [['laptop', { viewport: { width: 1440, height: 900 } }], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
  const p = await (await b.newContext(o)).newPage();
  const log = [];
  p.on('console', m => log.push(m.type() + ' ' + m.text())); p.on('pageerror', e => log.push('ERR ' + e.message));
  const shot = f => p.screenshot({ path: `shots/before/${f}-${n}.png` });
  await p.goto('http://localhost:4173'); await p.waitForTimeout(4000); await shot('1-home');
  await p.getByRole('button', { name: 'Plan a 7-day solo trip to Japan' }).click(); await p.waitForTimeout(3000); await shot('2-ask');
  await p.locator('button', { hasText: 'Atlas AI' }).first().click(); await p.waitForTimeout(1200); await shot('3-map');
  await p.getByRole('button', { name: 'build', exact: true }).click({ timeout: 4000 }).catch(e => log.push('click ' + e.message.slice(0, 200))); await p.waitForTimeout(900); await shot('4-build');
  fs.writeFileSync(`shots/before/log-${n}.txt`, log.join('\n'));
}
await b.close();

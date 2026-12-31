import { chromium, devices } from '@playwright/test';
import fs from 'node:fs';
fs.mkdirSync('shots/after', { recursive: true });
const b = await chromium.launch();
const run = async ([n, o, phone]) => {
  const p = await (await b.newContext(o)).newPage();
  p.on('pageerror', e => console.log(n, 'ERR', e.message));
  p.on('console', m => m.type() === 'error' && console.log(n, m.text()));
  const shot = f => p.screenshot({ path: `shots/after/${f}-${n}.png` });
  await p.goto('http://localhost:4199'); await p.waitForTimeout(2500); await shot('1-home');
  await p.getByRole('button', { name: 'Beach destinations in Europe under $3000' }).click();
  await p.waitForTimeout(700); await shot('2-working');
  await p.getByText('1 of 3').waitFor(); await p.waitForTimeout(3300); await shot('3-tour');
  await p.getByRole('button', { name: 'Stop tour' }).click(); await p.waitForTimeout(900); await shot('4-suggestions');
  if (phone) { await p.getByRole('button', { name: 'Open the chat' }).click(); }
  await p.getByTestId('receipt').getByRole('button').click(); await p.waitForTimeout(500); await shot('5-steps');
  if (phone) { await p.getByRole('button', { name: 'Hide the chat' }).click(); }
  const sug = p.getByRole('group', { name: 'Suggested destinations' });
  for (const c of ['Dubrovnik', 'Barcelona']) {
    await sug.getByRole('button', { name: c }).click(); await p.waitForTimeout(1600);
    if (c === 'Dubrovnik') await shot('6-details');
    await p.getByRole('button', { name: 'Add to Trip' }).click(); await p.getByRole('button', { name: `Close ${c}` }).click(); await p.waitForTimeout(400);
  }
  await p.getByRole('button', { name: 'Reset view' }).click(); await p.waitForTimeout(700);
  await p.getByRole('button', { name: 'flight', exact: true }).click(); await p.waitForTimeout(900); await shot('7-itinerary');
  await p.getByRole('button', { name: 'Close itinerary' }).click();
  await p.getByRole('button', { name: /^Cost log/ }).click(); await p.waitForTimeout(700); await shot('8-costs');
  await p.getByRole('button', { name: 'Close cost log' }).click();
  await p.getByRole('button', { name: 'Trip settings' }).click(); await p.waitForTimeout(700); await shot('9-settings');
};
await Promise.all([['laptop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['iPhone 14'], defaultBrowserType: undefined }, true]].map(a => run(a).catch(e => console.log(a[0], 'FAILED', e.message.slice(0, 600)))));
await b.close();

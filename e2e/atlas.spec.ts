import { expect, test, type Page } from '@playwright/test';

const isPhone = (page: Page) => page.viewportSize()!.width < 1024;
const chat = (page: Page) => page.getByRole('region', { name: 'Chat with Atlas' });
const suggestions = (page: Page) => page.getByRole('group', { name: 'Suggested destinations' });

/** Fails the test on any script error or failed download from this site. */
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => expect(e.message, 'script error').toBe(''));
  page.on('response', (r) => {
    if (r.url().startsWith('http://localhost') && !r.url().includes('/api/')) {
      expect(r.status(), r.url()).toBeLessThan(400);
    }
  });
  await page.goto('./');
  // The first page of a run can wait on a browser that is still starting up.
  await expect(page.getByText('Charting the world...')).toBeHidden({ timeout: 20_000 });
});

async function ask(page: Page, text: string) {
  await page.getByLabel('Message to Atlas').fill(text);
  await page.getByLabel('Message to Atlas').press('Enter');
}

async function openChat(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Open the chat' }).click();
}

async function endTour(page: Page) {
  await page.getByRole('button', { name: 'Stop tour' }).click();
  await expect(suggestions(page)).toBeVisible();
}

test('a visitor goes from a question to a priced itinerary', async ({ page }) => {
  await expect(chat(page)).toContainText('No AI model is called');
  await page.getByRole('button', { name: 'Beach destinations in Europe under $3000' }).click();

  // The guide tours the map, one place at a time
  await expect(page.getByText('Atlas · Touring')).toBeVisible();
  await page.getByRole('button', { name: 'Next stop' }).click();
  await expect(page.getByText('2 of 3')).toBeVisible();
  await endTour(page);
  await expect(suggestions(page).getByRole('button')).toHaveCount(3);

  // Each suggestion can be opened and added
  for (const name of ['Dubrovnik', 'Lisbon']) {
    await suggestions(page).getByRole('button', { name }).click();
    const details = page.getByRole('dialog', { name });
    await expect(details).toContainText('Not a real quote');
    await expect(details).toContainText('Places to See');
    await details.getByRole('button', { name: 'Add to Trip' }).click();
    await details.getByRole('button', { name: `Close ${name}` }).click();
  }

  await page.getByRole('button', { name: 'Itinerary, 2' }).click();
  const itinerary = page.getByRole('dialog', { name: 'Itinerary' });
  await expect(itinerary).toContainText('2 Stops');
  await expect(itinerary.getByTestId('route-cost')).toContainText('under your budget');
  await itinerary.getByRole('button', { name: 'Remove Lisbon' }).click();
  await expect(itinerary).toContainText('1 Stop');
});

test('a reply shows its steps, and the cost log prices it on every model', async ({ page }) => {
  await ask(page, 'Plan a 7-day solo trip to Japan');
  await endTour(page);
  await openChat(page);

  const receipt = chat(page).getByTestId('receipt');
  await expect(receipt).toContainText('Gemini 2.5 Pro');
  await receipt.getByRole('button').click();
  await expect(receipt).toContainText('Ran 6 searches at the same time');
  await expect(receipt).toContainText('Things to do, hotels and flights for Kyoto');
  await expect(chat(page)).toContainText('Trip settings now: 7 days');

  await page.getByLabel('Model', { exact: true }).selectOption({ label: 'Qwen3.8 Flash (GMI Cloud)' });
  await ask(page, 'Best things to do in Lisbon');
  await expect(chat(page).getByTestId('receipt')).toHaveCount(2);
  if (isPhone(page)) await page.getByRole('button', { name: 'Hide the chat' }).click();

  await page.getByRole('button', { name: 'Cost log, 2' }).click();
  const log = page.getByRole('dialog', { name: 'Cost log' });
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await expect(log.getByRole('listitem').nth(1)).toContainText('Qwen3.8 Flash');
  await expect(log).toContainText('Same tokens, other models');
  await expect(log).toContainText('Sample requests cost nothing');
});

test('live mode explains itself when no server is there', async ({ page }) => {
  await page.getByRole('button', { name: 'Live models' }).click();
  await expect(chat(page)).toContainText('No server with API keys behind this page');
  await expect(page.getByRole('button', { name: 'Sample', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('live mode uses the server when it has keys', async ({ page }) => {
  const sent: any[] = [];
  await page.route('**/api/health', (r) =>
    r.fulfill({ json: { status: 'ok', search: true, models: [{ id: 'gemini-2.5-pro', ready: false }, { id: 'Qwen/Qwen3.8-Flash', ready: true }] } })
  );
  await page.route('**/api/chat', (r) => {
    sent.push(r.request().postDataJSON());
    if (sent.length > 1) return r.fulfill({ status: 502, json: { error: 'GMI Cloud is rate limiting this server.' } });
    return r.fulfill({
      json: {
        answer: { assistantResponse: 'Try **Rome**.', suggestedDestinationIds: [], suggestedPrices: {}, updatedParams: {}, tourScript: [] },
        steps: [{ kind: 'tools', calls: [{ label: 'Hotels in Rome', ok: true }], searches: 1, ms: 1200 }, { kind: 'answer' }],
        sources: [{ title: 'Rome guide', url: 'https://example.com/rome' }],
        cost: { model: 'Qwen/Qwen3.8-Flash', modelCalls: 2, promptTokens: 4000, completionTokens: 300, searches: 1, modelUsd: 0.000781, searchUsd: 0.007, totalUsd: 0.007781, estimated: false },
      },
    });
  });

  await page.getByRole('button', { name: 'Live models' }).click();
  await expect(chat(page)).toContainText('Live replies through this server');
  await ask(page, 'Where next?');
  const receipt = chat(page).getByTestId('receipt');
  await expect(receipt).toContainText('$0.0078');
  await receipt.getByRole('button').click();
  await expect(receipt).toContainText('Ran 1 search in 1.2s');
  await expect(receipt.getByRole('link', { name: 'Rome guide' })).toHaveAttribute('href', 'https://example.com/rome');
  expect(sent[0]).toMatchObject({ message: 'Where next?', model: 'Qwen/Qwen3.8-Flash', params: { origin: 'New York' } });

  await ask(page, 'And after that?');
  await expect(chat(page)).toContainText('GMI Cloud is rate limiting this server.');
});

test('the guide on the map answers about where it stands', async ({ page }) => {
  await ask(page, 'two weeks in Rome from London for $900');
  await expect(page.getByText('Atlas · Touring')).toBeVisible();
  await endTour(page);
  await page.getByRole('button', { name: 'Chat with the Atlas guide here' }).dispatchEvent('click');
  const guide = page.getByRole('dialog', { name: 'Atlas guide' });
  await expect(guide).toContainText('Rome, Italy');
  await guide.getByRole('button', { name: 'Best things to do in Rome' }).click();
  await expect(guide).toContainText('Colosseum');
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
});

test('trip settings change the plan, and an unknown city is called out', async ({ page }) => {
  if (isPhone(page)) await page.getByRole('button', { name: 'Hide the chat' }).click();
  await page.getByRole('button', { name: 'Trip settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Trip settings' });
  await settings.getByLabel('Origin City').fill('Raleigh');
  await expect(settings).toContainText(`Atlas can't place "Raleigh"`);
  await settings.getByLabel('Origin City').fill('London');
  await expect(settings).not.toContainText("can't place");
  await settings.getByRole('button', { name: '14d' }).click();
  await settings.getByRole('button', { name: 'Close trip settings' }).click();
  await openChat(page);
  await ask(page, 'romantic cities');
  await endTour(page);
  await openChat(page);
  await expect(chat(page)).toContainText('for 14 days from London');
});

test('nothing runs off the side of the screen', async ({ page }) => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  const box = (await chat(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
});

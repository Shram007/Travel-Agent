import assert from 'node:assert/strict';
import { test } from 'node:test';

import { costOfCall, formatUsd } from '../shared/cost.js';
import { distanceKm, findOrigin, ORIGIN_CITIES } from '../shared/geo.js';
import { findModel, MODELS } from '../shared/models.js';
import { cleanParams, parseAnswer, parseToolCalls } from '../shared/parse.js';
import { sampleRouteCost, splitDays } from '../shared/sample/estimates.js';
import { isGoodSeason } from '../shared/seasons.js';
import { destinations } from '../src/data/destinations.js';
import { answer } from './helpers.js';

const usage = (promptTokens: number, completionTokens: number) => ({ promptTokens, completionTokens, estimated: false });

test('drops made-up places, extra suggestions and prices nobody asked for', () => {
  const parsed = parseAnswer(
    answer({
      suggestedDestinationIds: ['lisbon', 'atlantis', 'lisbon', 'rome', 'paris', 'tokyo', 'bali'],
      suggestedPrices: { lisbon: 549.6, rome: '600', paris: -5, atlantis: 10 },
      tourScript: [{ destinationId: 'atlantis', narration: 'Wet.' }, { destinationId: 'rome' }, { destinationId: 'rome', narration: 'Old.' }],
    })
  )!;
  assert.deepEqual(parsed.suggestedDestinationIds, ['lisbon', 'rome', 'paris', 'tokyo']);
  assert.deepEqual(parsed.suggestedPrices, { lisbon: 550 });
  assert.deepEqual(parsed.tourScript, [{ destinationId: 'rome', narration: 'Old.' }]);
});

test('reads an answer wrapped in fences or chatter, and refuses anything else', () => {
  assert.ok(parseAnswer('Sure!\n```json\n' + answer() + '\n```'));
  assert.equal(parseAnswer('no json'), undefined);
  assert.equal(parseAnswer('{"assistantResponse": ""}'), undefined);
  assert.equal(parseAnswer('{broken'), undefined);
});

test('only sensible trip settings get through', () => {
  assert.deepEqual(cleanParams({ budget: -5, duration: 400, season: 'monsoon', origin: ' ' }), {});
  assert.deepEqual(cleanParams({ budget: 2500.4, duration: 7, season: 'fall', origin: 'London', admin: true }), {
    budget: 2500, duration: 7, season: 'fall', origin: 'London',
  });
  assert.deepEqual(cleanParams('nope'), {});
});

test('counts tool calls that cannot be read', () => {
  const { calls, broken } = parseToolCalls('```tool_call\n{oops}\n```\n```tool_call\n{"name":"search_hotels","args":{}}\n```\n```tool_call\n{"name":1}\n```');
  assert.equal(calls.length, 1);
  assert.equal(broken, 2);
});

test('prices a call, and charges more for very long Gemini prompts', () => {
  const gemini = findModel('gemini-2.5-pro')!;
  assert.equal(costOfCall(gemini, usage(1_000, 1_000)), 0.01125);
  assert.equal(costOfCall(gemini, usage(300_000, 1_000)), 0.765);
  assert.equal(findModel('gpt-imaginary'), undefined);
  assert.equal(new Set(MODELS.map((m) => m.id)).size, 4);
});

test('formats small amounts so they stay readable', () => {
  assert.deepEqual([0, 0.00001, 0.00091, 0.0312, 2.5].map(formatUsd), ['$0', '<$0.0001', '$0.0009', '$0.031', '$2.50']);
});

test('places an origin only when it knows it', () => {
  assert.equal(findOrigin('new york city'), 'New York');
  assert.equal(findOrigin('san f'), 'San Francisco');
  assert.equal(findOrigin('Raleigh'), undefined);
  assert.equal(findOrigin(''), undefined);
  assert.ok(Math.abs(distanceKm(ORIGIN_CITIES['New York'], ORIGIN_CITIES.London) - 5570) < 30);
});

test('reads the season notes in the destination data', () => {
  assert.equal(isGoodSeason('October – April', 'winter'), true);
  assert.equal(isGoodSeason('October – April', 'summer'), false);
  assert.equal(isGoodSeason('December – February (Summer)', 'summer'), false); // a southern summer
  assert.equal(isGoodSeason('Spring & Fall', 'fall'), true);
  assert.equal(isGoodSeason('Year-round (February – April driest)', 'summer'), true);
  assert.equal(isGoodSeason('Spring & Fall', 'year-round'), true);
});

test('splits days and prices a route there and back', () => {
  assert.deepEqual(splitDays(10, 3), [4, 3, 3]);
  assert.deepEqual(splitDays(2, 3), [1, 1, 1]);
  assert.deepEqual(splitDays(5, 0), []);
  const rome = destinations.find((d) => d.id === 'rome')!;
  const one = sampleRouteCost('New York', [rome], [10], 'moderate');
  assert.equal(one.ground, 1500);
  assert.equal(one.total, one.flights + one.ground);
  assert.deepEqual(sampleRouteCost('New York', [], [], 'moderate'), { flights: 0, ground: 0, total: 0 });
});

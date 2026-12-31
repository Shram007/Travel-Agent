import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runAgent } from '../shared/agent.js';
import { MODELS } from '../shared/models.js';
import { createSampleModel, planSample } from '../shared/sample/sampleModel.js';
import { createSampleSearch } from '../shared/sample/sampleSearch.js';
import { understand } from '../shared/sample/understand.js';
import { destinations } from '../src/data/destinations.js';
import { LOCAL_PLACES } from '../src/data/localPlaces.js';
import { request } from './helpers.js';

const find = (id: string) => destinations.find((d) => d.id === id)!;
const picks = (message: string, params = {}) => {
  const req = request(message);
  return planSample({ ...req, params: { ...req.params, ...params } }).answer;
};

test('the sample run goes through the real loop', async () => {
  const req = request('Beach destinations in Europe under $3000');
  const run = await runAgent(req, { model: MODELS[0], complete: createSampleModel(req), search: createSampleSearch() });
  assert.deepEqual(run.steps.map((s) => s.kind), ['tools', 'answer']);
  assert.equal(run.cost.searches, 9); // three places, three searches each
  assert.equal(run.cost.searchUsd, 0);
  assert.equal(run.cost.estimated, true);
  assert.ok(run.cost.totalUsd > 0);
  assert.equal(run.answer.suggestedDestinationIds.length, 3);
  for (const id of run.answer.suggestedDestinationIds) assert.equal(find(id).region, 'Europe');
});

test('every opening suggestion leads somewhere', () => {
  for (const message of ['Plan a 7-day solo trip to Japan', 'Best destinations for adventure travel', 'Romantic cities for a honeymoon']) {
    assert.ok(picks(message).suggestedDestinationIds.length >= 2, message);
  }
  assert.deepEqual(picks('Plan a 7-day solo trip to Japan').suggestedDestinationIds.map((id) => find(id).country), ['Japan', 'Japan']);
});

test('says so when nothing fits the budget', () => {
  const answer = picks('two weeks in Rome from London for $900');
  assert.match(answer.assistantResponse, /Nothing here fits \$900 for 14 days from London/);
  assert.deepEqual(answer.updatedParams, { budget: 900, duration: 14, origin: 'London' });
});

test('admits what it does not know', () => {
  assert.match(picks('Trip to Iceland').assistantResponse, /Iceland isn't one of the \d+ places I know/);
  assert.match(picks('hello').assistantResponse, /follows rules/);
  assert.deepEqual(picks('hello').suggestedDestinationIds, []);
});

test('answers about the place on screen without moving the map', () => {
  const { answer, calls } = planSample(request('Local food I must try', { viewingId: 'lisbon' }));
  assert.match(answer.assistantResponse, /Lisbon/);
  assert.deepEqual(answer.suggestedDestinationIds, []);
  assert.equal(calls.length, 1);
});

test('does not send people to the city they start from', () => {
  assert.ok(!picks('cities with great food', { origin: 'Paris' }).suggestedDestinationIds.includes('paris'));
});

test('reads money, time, season and origin', () => {
  const read = (m: string) => understand(m).updatedParams;
  assert.deepEqual(read('under 3k from Chicago in October'), { budget: 3000, season: 'fall', origin: 'Chicago' });
  assert.deepEqual(read('a long weekend for $1,200'), { budget: 1200, duration: 4 });
  assert.deepEqual(read('3 weeks somewhere warm this winter'), { duration: 21, season: 'winter' });
  assert.deepEqual(read('it may rain'), {});
  assert.deepEqual(read('under 10 days'), { duration: 10 });
  assert.deepEqual(understand('from London to Rome').places.map((p) => p.id), ['rome']);
});

test('the destination data is sound', () => {
  assert.equal(new Set(destinations.map((d) => d.id)).size, destinations.length);
  for (const id of Object.keys(LOCAL_PLACES)) assert.ok(find(id), id);
  for (const d of destinations) {
    assert.ok(Math.abs(d.latitude) <= 90 && Math.abs(d.longitude) <= 180, d.id);
    assert.ok(d.avgDailyBudget.budget <= d.avgDailyBudget.moderate && d.avgDailyBudget.moderate <= d.avgDailyBudget.luxury, d.id);
  }
});

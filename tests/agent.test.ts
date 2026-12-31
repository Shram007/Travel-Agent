import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_MODEL_CALLS, runAgent } from '../shared/agent.js';
import { findModel } from '../shared/models.js';
import type { AgentStep } from '../shared/types.js';
import { answer, request, scriptedModel, searchesThatMustOverlap, toolCall } from './helpers.js';

const model = findModel('deepseek-ai/DeepSeek-V4-Flash')!;
const LISBON = { origin: 'New York', city: 'Lisbon', country: 'Portugal' };

test('calls a tool, reads the result, then answers', async () => {
  const llm = scriptedModel(toolCall('research_trip', LISBON), answer());
  const steps: AgentStep[] = [];
  const run = await runAgent(request('Somewhere sunny'), {
    model,
    complete: llm.complete,
    search: searchesThatMustOverlap(3), // destinations, hotels and flights have to run together
    onStep: (s) => steps.push(s),
  });

  assert.deepEqual(run.answer.suggestedDestinationIds, ['lisbon']);
  assert.deepEqual(steps.map((s) => s.kind), ['tools', 'answer']);
  assert.deepEqual(run.steps, steps);
  const observation = llm.seen[1].at(-1)!;
  assert.equal(observation.role, 'user');
  for (const word of ['[Tool Results]', 'activities', 'hotels', 'flights']) assert.ok(observation.content.includes(word), word);
  assert.equal(run.sources.length, 3);
});

test('several tool calls in one turn run at the same time', async () => {
  const text = [toolCall('search_hotels', LISBON), toolCall('search_flights', LISBON), toolCall('search_travel_context', { query: 'visa' })].join('\n');
  const llm = scriptedModel(text, answer());
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(3) });
  assert.equal(run.cost.searches, 3);
});

test('adds up every model call and search', async () => {
  const llm = scriptedModel(toolCall('research_trip', LISBON), answer());
  const { cost } = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(3) });
  assert.equal(cost.modelCalls, 2);
  assert.equal(cost.promptTokens, 2000);
  assert.equal(cost.completionTokens, 200);
  assert.ok(Math.abs(cost.modelUsd - (2000 * 0.14 + 200 * 0.28) / 1e6) < 1e-12);
  assert.ok(Math.abs(cost.searchUsd - 0.015) < 1e-12);
  assert.ok(Math.abs(cost.totalUsd - cost.modelUsd - cost.searchUsd) < 1e-12);
  assert.equal(cost.estimated, false);
});

test('a bad tool call becomes an error the model can fix', async () => {
  const llm = scriptedModel(
    toolCall('book_flight', LISBON) + toolCall('search_hotels', { city: 'Lisbon' }),
    answer()
  );
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(1) });
  const observation = llm.seen[1].at(-1)!.content;
  assert.match(observation, /no tool called "book_flight"/);
  assert.match(observation, /search_hotels needs "country"/);
  assert.equal(run.cost.searches, 0);
  assert.ok(run.steps[0].kind === 'tools' && run.steps[0].calls.every((c) => !c.ok));
});

test('asks again when the reply is not the JSON it needs', async () => {
  const llm = scriptedModel('Lisbon is lovely.', answer());
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(1) });
  assert.deepEqual(run.steps.map((s) => s.kind), ['retry', 'answer']);
  assert.deepEqual(run.answer.suggestedDestinationIds, ['lisbon']);
  assert.match(llm.seen[1].at(-1)!.content, /\[Format error\]/);
});

test('stops after the limit when a model never stops asking for tools', async () => {
  const llm = scriptedModel(toolCall('search_travel_context', { query: 'more' }));
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(1) });
  assert.equal(llm.seen.length, MAX_MODEL_CALLS);
  assert.match(llm.seen.at(-1)!.at(-1)!.content, /No more tool calls/);
  assert.match(run.answer.assistantResponse, /could not put together a reliable answer/);
  assert.deepEqual(run.answer.suggestedDestinationIds, []);
});

test('keeps plain words when a model never manages the format', async () => {
  const llm = scriptedModel('Lisbon is lovely.');
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(1) });
  assert.equal(run.answer.assistantResponse, 'Lisbon is lovely.');
});

test('ignores the thinking of a reasoning model', async () => {
  const llm = scriptedModel(`<think>Maybe ${toolCall('search_hotels', LISBON)} {"assistantResponse": "no"}</think>\n${answer()}`);
  const run = await runAgent(request('x'), { model, complete: llm.complete, search: searchesThatMustOverlap(1) });
  assert.equal(run.cost.searches, 0);
  assert.equal(run.answer.assistantResponse, 'Go to **Lisbon**.');
});

test('a failing search does not sink the request', async () => {
  const llm = scriptedModel(toolCall('search_hotels', LISBON), answer());
  const search = searchesThatMustOverlap(1);
  search.hotels = async () => {
    throw new Error('the search service returned an error (500).');
  };
  const run = await runAgent(request('x'), { model, complete: llm.complete, search });
  assert.match(llm.seen[1].at(-1)!.content, /Error: the search service returned an error/);
  assert.deepEqual(run.answer.suggestedDestinationIds, ['lisbon']);
});

test('tells the model the trip settings and the place on screen', async () => {
  const llm = scriptedModel(answer());
  await runAgent(request('What to eat?', { viewingId: 'rome', history: [{ role: 'user', content: 'Hi' }] }), {
    model,
    complete: llm.complete,
    search: searchesThatMustOverlap(1),
  });
  const [system, history, user] = llm.seen[0];
  assert.match(system.content, /research_trip/);
  assert.equal(history.content, 'Hi');
  assert.match(user.content, /origin="New York", budget=\$3000/);
  assert.match(user.content, /looking at Rome, Italy/);
});

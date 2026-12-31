/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The ReAct loop (https://arxiv.org/abs/2210.03629): the model reasons, asks
 * for tools, reads what they return, and repeats until it can answer.
 *
 * The loop knows nothing about where models or searches live. The server runs
 * it with a real provider and Exa; the demo runs the same code in the browser
 * with a scripted model and sample searches.
 */

import { CostMeter } from './cost.js';
import type { ModelInfo } from './models.js';
import { parseAnswer, parseToolCalls, stripThinking } from './parse.js';
import { buildUserMessage, SYSTEM_PROMPT } from './prompt.js';
import { describeCall, dispatchTool, type SearchBackend } from './tools.js';
import type { AgentRequest, AgentRun, AgentStep, SourceLink, TokenUsage } from './types.js';

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type Complete = (messages: ModelMessage[]) => Promise<{ text: string; usage: TokenUsage }>;

export interface AgentDeps {
  model: ModelInfo;
  complete: Complete;
  search: SearchBackend;
  onStep?: (step: AgentStep) => void;
}

/** Limits that keep one request from running away with time or money. */
export const MAX_MODEL_CALLS = 4;
export const MAX_CALLS_PER_TURN = 6;
export const MAX_HISTORY = 12;
const MAX_SOURCES = 8;

export async function runAgent(req: AgentRequest, deps: AgentDeps): Promise<AgentRun> {
  const meter = new CostMeter(deps.model);
  const steps: AgentStep[] = [];
  const sources = new Map<string, SourceLink>();
  const record = (step: AgentStep) => {
    steps.push(step);
    deps.onStep?.(step);
  };

  const messages: ModelMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...req.history.slice(-MAX_HISTORY).map(({ role, content }) => ({ role, content })),
    { role: 'user', content: buildUserMessage(req) },
  ];

  let lastText = '';
  for (let turn = 1; turn <= MAX_MODEL_CALLS; turn++) {
    const { text: raw, usage } = await deps.complete(messages);
    meter.addCall(usage);
    lastText = stripThinking(raw);
    messages.push({ role: 'assistant', content: lastText });

    const mustAnswerNext = turn === MAX_MODEL_CALLS - 1;
    const { calls, broken } = parseToolCalls(lastText);

    if (calls.length > 0) {
      if (turn === MAX_MODEL_CALLS) break; // out of turns, still asking for tools
      const started = Date.now();
      const outcomes = await Promise.all(
        calls.slice(0, MAX_CALLS_PER_TURN).map((call) => dispatchTool(call, deps.search))
      );
      const searches = outcomes.reduce((sum, o) => sum + o.searches, 0);
      meter.addSearches(searches, outcomes.reduce((sum, o) => sum + o.costUsd, 0));
      for (const s of outcomes.flatMap((o) => o.sources)) if (s.url) sources.set(s.url, s);
      record({
        kind: 'tools',
        calls: outcomes.map((o) => ({ label: describeCall(o.call), ok: o.ok })),
        searches,
        ms: Date.now() - started,
      });
      messages.push({
        role: 'user',
        content: [
          '[Tool Results]',
          ...outcomes.map((o) => `## ${o.call.name} ${JSON.stringify(o.call.args)}\n${o.text}`),
          ...(mustAnswerNext ? ['No more tool calls are allowed. Give the final answer now.'] : []),
        ].join('\n\n'),
      });
      continue;
    }

    const answer = parseAnswer(lastText);
    if (answer) {
      record({ kind: 'answer' });
      return { answer, steps, sources: [...sources.values()].slice(0, MAX_SOURCES), cost: meter.total() };
    }

    if (turn < MAX_MODEL_CALLS) {
      const reason = broken > 0 ? 'The tool call was not valid JSON.' : 'The reply was not the JSON object asked for.';
      record({ kind: 'retry', reason });
      messages.push({ role: 'user', content: `[Format error] ${reason} Send it again in the right format, with nothing else.` });
    }
  }

  // Never got a structured answer. Show plain words if there are any, and suggest nothing.
  const plain = /```|^\s*[{[]/.test(lastText) ? '' : lastText;
  record({ kind: 'answer' });
  return {
    answer: {
      assistantResponse:
        plain || 'I looked into that but could not put together a reliable answer. Try asking in a different way, or pick another model.',
      suggestedDestinationIds: [],
      suggestedPrices: {},
      updatedParams: {},
      tourScript: [],
    },
    steps,
    sources: [...sources.values()].slice(0, MAX_SOURCES),
    cost: meter.total(),
  };
}

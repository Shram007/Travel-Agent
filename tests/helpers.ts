import type { Complete, ModelMessage } from '../shared/agent.js';
import type { SearchBackend } from '../shared/tools.js';
import type { AgentRequest } from '../shared/types.js';

export const request = (message: string, extra: Partial<AgentRequest> = {}): AgentRequest => ({
  message,
  history: [],
  params: { origin: 'New York', budget: 3000, duration: 10, season: 'summer' },
  ...extra,
});

export const toolCall = (name: string, args: Record<string, unknown>) =>
  `\`\`\`tool_call\n${JSON.stringify({ name, args })}\n\`\`\``;

export const answer = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    assistantResponse: 'Go to **Lisbon**.',
    suggestedDestinationIds: ['lisbon'],
    suggestedPrices: { lisbon: 550 },
    updatedParams: {},
    tourScript: [{ destinationId: 'lisbon', narration: 'Trams and tiles.' }],
    ...extra,
  });

/** A model that replies with the given texts in turn and remembers what it was sent. */
export function scriptedModel(...replies: string[]) {
  const seen: ModelMessage[][] = [];
  const complete: Complete = async (messages) => {
    seen.push(messages.map((m) => ({ ...m })));
    const text = replies[Math.min(seen.length, replies.length) - 1];
    return { text, usage: { promptTokens: 1000, completionTokens: 100, estimated: false } };
  };
  return { complete, seen };
}

/** Searches that finish only once `expected` of them are running, so a test hangs unless they overlap. */
export function searchesThatMustOverlap(expected: number) {
  let running = 0;
  let release: () => void;
  const allStarted = new Promise<void>((resolve) => (release = resolve));
  const search = (label: string) => async () => {
    if (++running === expected) release();
    await allStarted;
    return { highlights: [label], sources: [{ title: label, url: `https://example.com/${label}` }], costUsd: 0.005 };
  };
  const backend: SearchBackend = {
    activities: search('activities'),
    hotels: search('hotels'),
    flights: search('flights'),
    general: search('general'),
  };
  return backend;
}

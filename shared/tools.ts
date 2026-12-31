/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Every tool the agent can call, and the router that runs them. The searches
 * behind the tools are swappable: Exa on the server, sample data in the demo.
 */

import type { SearchResult, ToolCall, ToolOutcome } from './types.js';

export interface SearchBackend {
  activities(city: string, country: string): Promise<SearchResult>;
  hotels(city: string, country: string): Promise<SearchResult>;
  flights(origin: string, city: string, country: string): Promise<SearchResult>;
  general(query: string): Promise<SearchResult>;
}

interface ToolSpec {
  name: string;
  description: string;
  /** Argument name -> what it means. All are required strings. */
  args: Record<string, string>;
  run(args: Record<string, string>, search: SearchBackend): Promise<{ title: string; result: SearchResult }[]>;
  label(args: Record<string, string>): string;
}

const PLACE = { city: 'City name', country: 'Country name' };

export const TOOLS: readonly ToolSpec[] = [
  {
    name: 'search_destination',
    description: 'Things to do, food and seasonal notes for one destination.',
    args: PLACE,
    label: (a) => `Things to do in ${a.city}`,
    run: async (a, s) => [{ title: 'Things to do', result: await s.activities(a.city, a.country) }],
  },
  {
    name: 'search_hotels',
    description: 'Where to stay in one destination, with price levels.',
    args: PLACE,
    label: (a) => `Hotels in ${a.city}`,
    run: async (a, s) => [{ title: 'Hotels', result: await s.hotels(a.city, a.country) }],
  },
  {
    name: 'search_flights',
    description: 'Flight times and fares from an origin city to one destination.',
    args: { origin: 'City the trip starts from', ...PLACE },
    label: (a) => `Flights from ${a.origin} to ${a.city}`,
    run: async (a, s) => [{ title: 'Flights', result: await s.flights(a.origin, a.city, a.country) }],
  },
  {
    name: 'research_trip',
    description: 'Things to do, hotels and flights for one destination, all searched at the same time.',
    args: { origin: 'City the trip starts from', ...PLACE },
    label: (a) => `Things to do, hotels and flights for ${a.city}`,
    run: async (a, s) => {
      const [activities, hotels, flights] = await Promise.all([
        s.activities(a.city, a.country),
        s.hotels(a.city, a.country),
        s.flights(a.origin, a.city, a.country),
      ]);
      return [
        { title: 'Things to do', result: activities },
        { title: 'Hotels', result: hotels },
        { title: 'Flights', result: flights },
      ];
    },
  },
  {
    name: 'search_travel_context',
    description: 'Anything else about travel: visas, weather, events, getting around.',
    args: { query: 'What to search for' },
    label: (a) => `Search: ${a.query}`,
    run: async (a, s) => [{ title: 'Results', result: await s.general(a.query) }],
  },
];

const MAX_ARG_LENGTH = 200;

function failed(call: ToolCall, message: string): ToolOutcome {
  return { call, text: `Error: ${message}`, ok: false, searches: 0, costUsd: 0, sources: [] };
}

/** Runs one tool call. A bad call becomes an error the model can read, never a throw. */
export async function dispatchTool(call: ToolCall, search: SearchBackend): Promise<ToolOutcome> {
  const tool = TOOLS.find((t) => t.name === call.name);
  if (!tool) {
    return failed(call, `there is no tool called "${call.name}". Use one of: ${TOOLS.map((t) => t.name).join(', ')}.`);
  }

  const args: Record<string, string> = {};
  for (const name of Object.keys(tool.args)) {
    const value = call.args?.[name];
    if (typeof value !== 'string' || !value.trim()) {
      return failed(call, `${tool.name} needs "${name}".`);
    }
    args[name] = value.trim().slice(0, MAX_ARG_LENGTH);
  }

  try {
    const sections = await tool.run(args, search);
    const text = sections
      .map(({ title, result }) =>
        [`${title}:`, ...(result.highlights.length ? result.highlights.map((h) => `- ${h}`) : ['- Nothing found.'])].join('\n')
      )
      .join('\n');
    return {
      call: { name: call.name, args },
      text,
      ok: true,
      searches: sections.length,
      costUsd: sections.reduce((sum, s) => sum + (s.result.costUsd ?? 0), 0),
      sources: sections.flatMap((s) => s.result.sources),
    };
  } catch (error) {
    return failed(call, error instanceof Error ? error.message : 'the search failed.');
  }
}

/** A short plain description of a call, for the interface. */
export function describeCall(call: ToolCall): string {
  const tool = TOOLS.find((t) => t.name === call.name);
  const args = Object.fromEntries(
    Object.entries(call.args ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : ''])
  );
  const complete = tool && Object.keys(tool.args).every((name) => args[name]);
  return complete ? tool.label(args) : `Unusable tool call: ${call.name}`;
}

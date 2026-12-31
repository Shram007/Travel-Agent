/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Turns raw model text into tool calls or a checked answer. Nothing a model
 * writes reaches the map without passing through here.
 */

import { destinations } from '../src/data/destinations.js';
import { SEASONS } from './types.js';
import type { AtlasAnswer, ToolCall, TourStop, TripParams } from './types.js';

const KNOWN_IDS = new Set(destinations.map((d) => d.id));
export const MAX_SUGGESTIONS = 4;

/** Reasoning models put their thinking in the reply. Only what follows it counts. */
export function stripThinking(raw: string): string {
  const end = raw.lastIndexOf('</think>');
  return (end === -1 ? raw : raw.slice(end + '</think>'.length)).trim();
}

export interface ParsedCalls {
  calls: ToolCall[];
  /** Blocks that looked like tool calls but could not be read */
  broken: number;
}

export function parseToolCalls(text: string): ParsedCalls {
  const calls: ToolCall[] = [];
  let broken = 0;
  for (const [, body] of text.matchAll(/```tool_call\s*([\s\S]*?)```/g)) {
    try {
      const parsed: unknown = JSON.parse(body.trim());
      for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
        const { name, args } = (item ?? {}) as { name?: unknown; args?: unknown };
        if (typeof name === 'string' && args && typeof args === 'object') {
          calls.push({ name, args: args as Record<string, unknown> });
        } else {
          broken++;
        }
      }
    } catch {
      broken++;
    }
  }
  return { calls, broken };
}

/** Keeps only trip settings that make sense. Used on model output and on requests. */
export function cleanParams(value: unknown): Partial<TripParams> {
  if (!value || typeof value !== 'object') return {};
  const v = value as Record<string, unknown>;
  const out: Partial<TripParams> = {};
  if (typeof v.origin === 'string' && v.origin.trim()) out.origin = v.origin.trim().slice(0, 60);
  if (typeof v.budget === 'number' && v.budget >= 100 && v.budget <= 1_000_000) out.budget = Math.round(v.budget);
  if (typeof v.duration === 'number' && v.duration >= 1 && v.duration <= 90) out.duration = Math.round(v.duration);
  if ((SEASONS as readonly unknown[]).includes(v.season)) out.season = v.season as string;
  return out;
}

/** Returns undefined when the text holds no readable JSON object. */
export function parseAnswer(text: string): AtlasAnswer | undefined {
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first === -1 || last < first) return undefined;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(first, last + 1));
  } catch {
    return undefined;
  }

  const reply = parsed.assistantResponse;
  if (typeof reply !== 'string' || !reply.trim()) return undefined;

  const ids = Array.isArray(parsed.suggestedDestinationIds) ? parsed.suggestedDestinationIds : [];
  const suggestedDestinationIds = [...new Set(ids)]
    .filter((id): id is string => typeof id === 'string' && KNOWN_IDS.has(id))
    .slice(0, MAX_SUGGESTIONS);

  const prices = (parsed.suggestedPrices ?? {}) as Record<string, unknown>;
  const suggestedPrices: Record<string, number> = {};
  for (const id of suggestedDestinationIds) {
    const price = prices[id];
    if (typeof price === 'number' && Number.isFinite(price) && price > 0) suggestedPrices[id] = Math.round(price);
  }

  const script = Array.isArray(parsed.tourScript) ? (parsed.tourScript as Partial<TourStop>[]) : [];
  return {
    assistantResponse: reply.trim(),
    suggestedDestinationIds,
    suggestedPrices,
    updatedParams: cleanParams(parsed.updatedParams),
    tourScript: script.filter(
      (s): s is TourStop =>
        !!s &&
        typeof s.destinationId === 'string' &&
        suggestedDestinationIds.includes(s.destinationId) &&
        typeof s.narration === 'string'
    ),
  };
}

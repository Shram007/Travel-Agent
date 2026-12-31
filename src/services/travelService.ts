/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { runAgent } from '../../shared/agent';
import { DEFAULT_MODEL_ID, findModel } from '../../shared/models';
import { createSampleModel } from '../../shared/sample/sampleModel';
import { createSampleSearch } from '../../shared/sample/sampleSearch';
import type { AgentRequest, AgentRun, AgentStep, AtlasAnswer, TourStop, TripParams } from '../../shared/types';

export type { AgentRun, AgentStep, TourStop, TripParams };
export type AIResponse = AtlasAnswer;

/** `sample` runs in the browser with scripted replies. `live` asks the server. */
export type AtlasMode = 'sample' | 'live';

export interface AtlasSettings {
  mode: AtlasMode;
  modelId: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  /** How the reply was made and what it cost */
  run?: AgentRun;
  /** Trip settings this reply changed, in words */
  updates?: string;
  isError?: boolean;
}

export interface ServerStatus {
  search: boolean;
  readyModels: string[];
}

// Long enough to see each step happen, short enough not to get in the way.
const SAMPLE_MODEL_DELAY_MS = 450;
const SAMPLE_SEARCH_DELAY_MS = 550;

export async function askAtlas(
  req: AgentRequest,
  settings: AtlasSettings,
  onStep?: (step: AgentStep) => void
): Promise<AgentRun> {
  const model = findModel(settings.modelId) ?? findModel(DEFAULT_MODEL_ID)!;

  if (settings.mode === 'sample') {
    return runAgent(req, {
      model,
      complete: createSampleModel(req, SAMPLE_MODEL_DELAY_MS),
      search: createSampleSearch(SAMPLE_SEARCH_DELAY_MS),
      onStep,
    });
  }

  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...req, model: model.id }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.answer) {
    throw new Error(body?.error ?? 'The Atlas server could not be reached. Sample mode still works.');
  }
  return body as AgentRun;
}

/** Asks whether a server with keys is behind this page. Undefined when there is none. */
export async function fetchServerStatus(): Promise<ServerStatus | undefined> {
  try {
    const response = await fetch('/api/health');
    const body = await response.json();
    if (!response.ok || !Array.isArray(body?.models)) return undefined;
    return {
      search: body.search === true,
      readyModels: body.models.filter((m: { ready?: boolean }) => m.ready).map((m: { id: string }) => m.id),
    };
  } catch {
    return undefined;
  }
}

/** History in the shape the agent takes, without failed replies. */
export function toHistory(messages: ChatMessage[]) {
  return messages.filter((m) => !m.isError).map(({ role, content }) => ({ role, content }));
}

export function getQuickSuggestions(): string[] {
  return [
    'Beach destinations in Europe under $3000',
    'Plan a 7-day solo trip to Japan',
    'Best destinations for adventure travel',
    'Romantic cities for a honeymoon',
  ];
}

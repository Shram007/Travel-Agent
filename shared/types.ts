/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const SEASONS = ['spring', 'summer', 'fall', 'winter', 'year-round'] as const;
export type TripSeason = (typeof SEASONS)[number];

export interface TripParams {
  origin: string;
  budget: number;
  duration: number;
  season: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface TourStop {
  destinationId: string;
  narration: string;
}

/** The structured answer every model has to produce. */
export interface AtlasAnswer {
  assistantResponse: string;
  suggestedDestinationIds: string[];
  /** destinationId -> estimated round-trip fare in USD */
  suggestedPrices: Record<string, number>;
  updatedParams: Partial<TripParams>;
  tourScript: TourStop[];
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  /** true when the numbers come from a characters-per-token estimate, not from the provider */
  estimated: boolean;
}

export interface SourceLink {
  title: string;
  url: string;
}

export interface SearchResult {
  highlights: string[];
  sources: SourceLink[];
  /** What the search provider says it charged, when it says so */
  costUsd?: number;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ToolOutcome {
  call: ToolCall;
  /** Text handed back to the model */
  text: string;
  ok: boolean;
  /** How many searches this one tool call ran */
  searches: number;
  costUsd: number;
  sources: SourceLink[];
}

/** One turn of the loop, in the shape the interface shows it. */
export type AgentStep =
  | { kind: 'tools'; calls: { label: string; ok: boolean }[]; searches: number; ms: number }
  | { kind: 'retry'; reason: string }
  | { kind: 'answer' };

/** What one request cost. */
export interface RequestCost {
  model: string;
  modelCalls: number;
  promptTokens: number;
  completionTokens: number;
  searches: number;
  modelUsd: number;
  searchUsd: number;
  totalUsd: number;
  estimated: boolean;
}

export interface AgentRun {
  answer: AtlasAnswer;
  steps: AgentStep[];
  sources: SourceLink[];
  cost: RequestCost;
}

export interface AgentRequest {
  message: string;
  history: ChatTurn[];
  params: TripParams;
  /** Set when the question comes from the guide standing on a destination */
  viewingId?: string;
}

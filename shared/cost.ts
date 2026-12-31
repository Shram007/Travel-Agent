/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ModelInfo } from './models.js';
import type { RequestCost, TokenUsage } from './types.js';

/** USD for one model call. */
export function costOfCall(model: ModelInfo, usage: TokenUsage): number {
  const long = model.longPrompt && usage.promptTokens > model.longPrompt.overTokens;
  const input = long ? model.longPrompt!.inputPerM : model.inputPerM;
  const output = long ? model.longPrompt!.outputPerM : model.outputPerM;
  return (usage.promptTokens * input + usage.completionTokens * output) / 1_000_000;
}

/** Adds up every model call and search that one request made. */
export class CostMeter {
  private calls: TokenUsage[] = [];
  private searches = 0;
  private searchUsd = 0;

  private readonly model: ModelInfo;

  constructor(model: ModelInfo) {
    this.model = model;
  }

  addCall(usage: TokenUsage): void {
    this.calls.push(usage);
  }

  addSearches(count: number, usd: number): void {
    this.searches += count;
    this.searchUsd += usd;
  }

  total(): RequestCost {
    const modelUsd = this.calls.reduce((sum, u) => sum + costOfCall(this.model, u), 0);
    return {
      model: this.model.id,
      modelCalls: this.calls.length,
      promptTokens: this.calls.reduce((sum, u) => sum + u.promptTokens, 0),
      completionTokens: this.calls.reduce((sum, u) => sum + u.completionTokens, 0),
      searches: this.searches,
      modelUsd,
      searchUsd: this.searchUsd,
      totalUsd: modelUsd + this.searchUsd,
      estimated: this.calls.some((u) => u.estimated),
    };
  }
}

/** Fractions of a cent matter here, so small amounts keep more digits. */
export function formatUsd(usd: number): string {
  if (usd === 0) return '$0';
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

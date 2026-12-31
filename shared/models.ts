/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The one list of models: the server routes by it, the interface shows it and
 * the cost log prices with it.
 */

export type ProviderId = 'gemini' | 'gmi';

export interface ModelInfo {
  id: string;
  label: string;
  provider: ProviderId;
  /** USD per million tokens. Output includes thinking tokens. */
  inputPerM: number;
  outputPerM: number;
  /** Some models charge more once the prompt passes a size */
  longPrompt?: { overTokens: number; inputPerM: number; outputPerM: number };
}

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  gemini: 'Google',
  gmi: 'GMI Cloud',
};

/**
 * List prices read from the providers' own pages on this date:
 * https://ai.google.dev/gemini-api/docs/pricing and https://console.gmicloud.ai
 * Promotional discounts are left out, so a real bill can be lower.
 */
export const PRICES_CHECKED_ON = '2026-12-31';

export const MODELS: readonly ModelInfo[] = [
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'gemini',
    inputPerM: 1.25,
    outputPerM: 10,
    longPrompt: { overTokens: 200_000, inputPerM: 2.5, outputPerM: 15 },
  },
  {
    id: 'deepseek-ai/DeepSeek-V4-Flash',
    label: 'DeepSeek V4 Flash',
    provider: 'gmi',
    inputPerM: 0.14,
    outputPerM: 0.28,
  },
  {
    id: 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B',
    label: 'DeepSeek R1 Distill Llama 70B',
    provider: 'gmi',
    inputPerM: 0.25,
    outputPerM: 0.75,
  },
  {
    id: 'Qwen/Qwen3.8-Flash',
    label: 'Qwen3.8 Flash',
    provider: 'gmi',
    inputPerM: 0.16,
    outputPerM: 0.47,
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;

export function findModel(id: unknown): ModelInfo | undefined {
  return MODELS.find((m) => m.id === id);
}

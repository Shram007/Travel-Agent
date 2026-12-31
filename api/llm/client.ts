/**
 * api/llm/client.ts
 * One client for every model. Google and GMI Cloud both speak the OpenAI chat
 * completions format, so a provider is just an address, a key and small quirks.
 */

import type { Complete } from '../../shared/agent.js';
import { PROVIDER_LABEL, type ModelInfo, type ProviderId } from '../../shared/models.js';

interface Provider {
  baseUrl: string;
  keyName: string;
  placeholder: string;
  extraBody?: Record<string, unknown>;
}

const PROVIDERS: Record<ProviderId, Provider> = {
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyName: 'GEMINI_API_KEY',
    placeholder: 'MY_GEMINI_API_KEY',
    extraBody: { reasoning_effort: 'low' }, // Gemini 2.5 Pro always thinks; keep it short
  },
  gmi: {
    baseUrl: 'https://api.gmi-serving.com/v1',
    keyName: 'GMI_CLOUD_API_KEY',
    placeholder: 'YOUR_GMI_CLOUD_API_KEY',
  },
};

const TIMEOUT_MS = 45_000;
const MAX_OUTPUT_TOKENS = 4096;

/** An error that is safe to show to the person using the app. */
export class ProviderError extends Error {}

function keyFor(provider: ProviderId): string | undefined {
  const { keyName, placeholder } = PROVIDERS[provider];
  const key = process.env[keyName]?.trim();
  return key && key !== placeholder ? key : undefined;
}

export function isConfigured(provider: ProviderId): boolean {
  return keyFor(provider) !== undefined;
}

function explain(status: number, model: ModelInfo): string {
  const provider = PROVIDER_LABEL[model.provider];
  if (status === 401 || status === 403) return `${provider} rejected the server's API key.`;
  if (status === 404) return `${provider} no longer serves ${model.label}. Pick another model.`;
  if (status === 429) return `${provider} is rate limiting this server. Try again in a minute, or pick another model.`;
  return `${provider} could not answer (error ${status}). Try again, or pick another model.`;
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

export function createCompletion(model: ModelInfo, fetcher: typeof fetch = fetch): Complete {
  const provider = PROVIDERS[model.provider];

  return async (messages) => {
    const key = keyFor(model.provider);
    if (!key) throw new ProviderError(`${model.label} needs ${provider.keyName} on the server.`);

    let response: Response;
    try {
      response = await fetcher(`${provider.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: model.id,
          messages,
          temperature: 0.7,
          max_tokens: MAX_OUTPUT_TOKENS,
          ...provider.extraBody,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ProviderError(`${PROVIDER_LABEL[model.provider]} did not answer in time. Try again, or pick another model.`);
    }

    if (!response.ok) {
      console.error(`${model.id} returned ${response.status}`);
      throw new ProviderError(explain(response.status, model));
    }

    const data = (await response.json()) as ChatCompletion;
    const promptTokens = data.usage?.prompt_tokens ?? 0;
    // Some providers count thinking tokens only in the total, and they are billed as output.
    const completionTokens = Math.max(
      data.usage?.completion_tokens ?? 0,
      (data.usage?.total_tokens ?? 0) - promptTokens
    );
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      usage: { promptTokens, completionTokens, estimated: false },
    };
  };
}

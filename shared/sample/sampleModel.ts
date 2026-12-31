/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A scripted stand-in for the language model. It speaks the same protocol as a
 * real one (tool calls first, then the JSON answer), so the demo exercises the
 * real loop, router, parser and cost meter. It does not write like a model and
 * gives the same reply whichever model is selected.
 */

import { destinations, type Destination } from '../../src/data/destinations.js';
import { LOCAL_PLACES } from '../../src/data/localPlaces.js';
import type { Complete } from '../agent.js';
import { DEFAULT_ORIGIN, findOrigin } from '../geo.js';
import { isGoodSeason } from '../seasons.js';
import type { AgentRequest, AtlasAnswer, ToolCall, TripParams } from '../types.js';
import { sampleFare, sampleFlightHours, sampleTripCost, type DailyLevel } from './estimates.js';
import { understand, type Understood } from './understand.js';

const PICKS = 3;
/** The usual rule of thumb for English text. */
export const CHARS_PER_TOKEN = 4;

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

interface Pick {
  dest: Destination;
  level: DailyLevel;
  cost: number;
  fits: boolean;
}

function price(dest: Destination, origin: string, params: TripParams, u: Understood): Pick {
  const levels: DailyLevel[] = u.wantsLuxury ? ['luxury', 'moderate', 'budget'] : u.wantsCheap ? ['budget'] : ['moderate', 'budget'];
  for (const level of levels) {
    const cost = sampleTripCost(origin, dest, params.duration, level);
    if (cost <= params.budget) return { dest, level, cost, fits: true };
  }
  const level = levels[levels.length - 1];
  return { dest, level, cost: sampleTripCost(origin, dest, params.duration, level), fits: false };
}

function choose(u: Understood, origin: string, params: TripParams): Pick[] {
  const home = destinations.find((d) => d.name.toLowerCase() === origin.toLowerCase());
  const pool = (u.places.length ? u.places : destinations.filter((d) => !u.region || u.region.matches(d))).filter((d) => d !== home);

  const scored = pool
    .map((dest) => {
      const pick = price(dest, origin, params, u);
      const themeHits = u.themes.reduce((sum, t) => sum + Math.min(3, dest.tags.filter((tag) => t.tags.includes(tag)).length), 0);
      const score =
        themeHits * 4 +
        (pick.fits ? 6 : 0) +
        (isGoodSeason(dest.bestSeason, params.season) ? 3 : 0) +
        (u.wantsCheap ? (120 - dest.avgDailyBudget.budget) / 15 : 0) +
        (u.wantsLuxury && dest.estimatedBudgetLevel === 'luxury' ? 5 : 0);
      return { pick, score, themeHits };
    })
    // Someone who asks for beaches should not be shown a place without one.
    .filter((s) => u.places.length > 0 || u.themes.length === 0 || s.themeHits > 0)
    .sort((a, b) => b.score - a.score || a.pick.cost - b.pick.cost);

  // Without a region or place, spread the picks over the world.
  if (!u.places.length && !u.region) {
    const seen = new Set<string>();
    scored.sort((a, b) => Number(a.pick.fits ? 0 : 1) - Number(b.pick.fits ? 0 : 1));
    const spread = scored.filter(({ pick }) => !seen.has(pick.dest.region) && seen.add(pick.dest.region));
    return spread.slice(0, PICKS).map((s) => s.pick);
  }
  return scored.slice(0, PICKS).map((s) => s.pick);
}

const LEVEL_WORDS: Record<DailyLevel, string> = {
  budget: 'on a budget',
  moderate: 'mid-range',
  luxury: 'in luxury',
};

function narrate({ dest, level, cost, fits }: Pick, origin: string, params: TripParams): string {
  const sights = (LOCAL_PLACES[dest.id] ?? []).slice(0, 2).map((p) => p.name);
  const see = sights.length ? `Start with ${list(sights)}.` : `Come for the ${dest.tags[0]}.`;
  const season = isGoodSeason(dest.bestSeason, params.season)
    ? `${dest.bestSeason} is the best time, so ${params.season === 'year-round' ? 'you can plan around that' : `${params.season} works`}.`
    : `Best in ${dest.bestSeason}, so ${params.season} isn't ideal.`;
  const money = `About ${sampleFlightHours(origin, dest)} hours from ${origin}, and ${usd(cost)} for ${params.duration} days ${LEVEL_WORDS[level]}${fits ? '' : ', over your budget'}.`;
  return `${see} ${money} ${season}`;
}

function recommend(u: Understood, picks: Pick[], origin: string, params: TripParams): AtlasAnswer {
  const names = picks.map((p) => `**${p.dest.name}**`);
  const themes = list(u.themes.map((t) => t.name));
  const where = u.places.length ? '' : u.region ? ` in ${u.region.label}` : '';
  const what = themes ? ` for ${themes}` : '';
  const fitting = picks.filter((p) => p.fits);

  const opening = u.unknownPlace
    ? `${u.unknownPlace} isn't one of the ${destinations.length} places I know, so here is the closest I have${what}: ${list(names)}.`
    : `${picks.length === 1 ? 'My pick' : 'My picks'}${where}${what}: ${list(names)}.`;
  const terms = `${usd(params.budget)} for ${params.duration} days from ${origin}`;
  const budgetLine =
    fitting.length === picks.length
      ? picks.length === 1
        ? `It fits ${terms}.`
        : `${picks.length === 2 ? 'Both' : 'All of them'} fit ${terms}.`
      : fitting.length === 0
        ? `Nothing here fits ${terms}. The cheapest is ${usd(Math.min(...picks.map((p) => p.cost)))}.`
        : `Only ${list(fitting.map((p) => p.dest.name))} ${fitting.length === 1 ? 'fits' : 'fit'} ${terms}.`;

  return {
    assistantResponse: `${opening} ${budgetLine}`,
    suggestedDestinationIds: picks.map((p) => p.dest.id),
    suggestedPrices: Object.fromEntries(picks.map((p) => [p.dest.id, sampleFare(origin, p.dest)])),
    updatedParams: u.updatedParams,
    tourScript: picks.map((p) => ({ destinationId: p.dest.id, narration: narrate(p, origin, params) })),
  };
}

function answerAbout(dest: Destination, u: Understood, origin: string): AtlasAnswer {
  const sights = LOCAL_PLACES[dest.id] ?? [];
  const food = sights.filter((p) => p.type === 'food').map((p) => p.name);
  const name = `**${dest.name}**`;
  const replies: Record<NonNullable<Understood['topic']>, string> = {
    flights: `${name} is about ${sampleFlightHours(origin, dest)} hours from ${origin}. The sample round-trip fare is ${usd(sampleFare(origin, dest))}.`,
    hotels: `In ${name}, a day including a bed runs about ${usd(dest.avgDailyBudget.budget)} on a budget, ${usd(dest.avgDailyBudget.moderate)} mid-range and ${usd(dest.avgDailyBudget.luxury)} in luxury.`,
    food: food.length
      ? `For food in ${name}, head to ${list(food)}.`
      : `My sample records don't name places to eat in ${name}. A live model would search for them.`,
    season: `The best time for ${name} is ${dest.bestSeason}.`,
    transport: `My sample records don't cover getting around ${name}. A live model would search for it.`,
    activities: sights.length
      ? `In ${name}, start with ${list(sights.slice(0, 4).map((p) => p.name))}.`
      : `${name} is known for ${list(dest.tags.slice(0, 3))}.`,
  };
  return {
    assistantResponse: replies[u.topic ?? 'activities'],
    suggestedDestinationIds: [],
    suggestedPrices: {},
    updatedParams: u.updatedParams,
    tourScript: [],
  };
}

const talk = (assistantResponse: string, updatedParams: Partial<TripParams> = {}): AtlasAnswer => ({
  assistantResponse,
  suggestedDestinationIds: [],
  suggestedPrices: {},
  updatedParams,
  tourScript: [],
});

/** What the script will do for a request: which tools it calls, then what it says. */
export function planSample(req: AgentRequest): { calls: ToolCall[]; answer: AtlasAnswer } {
  const u = understand(req.message);
  const params = { ...req.params, ...u.updatedParams };
  const origin = findOrigin(params.origin) ?? DEFAULT_ORIGIN;
  const viewing = destinations.find((d) => d.id === req.viewingId);

  const about = viewing && u.places.length === 0 ? viewing : u.places.length === 1 && u.topic && !u.updatedParams.duration ? u.places[0] : undefined;
  if (about) {
    const place = { city: about.name, country: about.country };
    const call: ToolCall =
      u.topic === 'flights'
        ? { name: 'search_flights', args: { origin, ...place } }
        : u.topic === 'hotels'
          ? { name: 'search_hotels', args: place }
          : { name: 'search_destination', args: place };
    return { calls: [call], answer: answerAbout(about, u, origin) };
  }

  const hasTripDetail = Object.keys(u.updatedParams).length > 0;
  const hasIntent = u.places.length > 0 || !!u.region || u.themes.length > 0 || u.wantsCheap || u.wantsLuxury || hasTripDetail;
  if (!hasIntent) {
    return {
      calls: [],
      answer: talk(
        u.unknownPlace
          ? `${u.unknownPlace} isn't one of the ${destinations.length} places I know. Try a region or a theme, like beaches in Europe.`
          : 'This demo follows rules, so I only pick up places, themes, budget, length, season and where you leave from. Try "Beach destinations in Europe under $3000".'
      ),
    };
  }

  const picks = choose(u, origin, params);
  if (picks.length === 0) {
    return { calls: [], answer: talk('None of my destinations match all of that. Try a wider region or a different theme.', u.updatedParams) };
  }
  return {
    calls: picks.map(({ dest }) => ({
      name: 'research_trip',
      args: { origin, city: dest.name, country: dest.country },
    })),
    answer: recommend(u, picks, origin, params),
  };
}

export function createSampleModel(req: AgentRequest, delayMs = 0): Complete {
  const { calls, answer } = planSample(req);
  let turn = 0;
  return async (messages) => {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const text =
      turn++ === 0 && calls.length > 0
        ? calls.map((c) => `\`\`\`tool_call\n${JSON.stringify(c)}\n\`\`\``).join('\n')
        : JSON.stringify(answer);
    const promptChars = messages.reduce((sum, m) => sum + m.content.length, 0);
    return {
      text,
      usage: {
        promptTokens: Math.ceil(promptChars / CHARS_PER_TOKEN),
        completionTokens: Math.ceil(text.length / CHARS_PER_TOKEN),
        estimated: true,
      },
    };
  };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Reads a travel request with plain rules. This is what stands in for a
 * language model in the demo, so it only knows places, themes, money, length,
 * season and origin, and it says so when it finds none of them.
 */

import { destinations, type Destination, type Region } from '../../src/data/destinations.js';
import { findOrigin, ORIGIN_CITIES } from '../geo.js';
import { seasonOfMonth } from '../seasons.js';
import type { TripParams } from '../types.js';

const REGION_WORDS: [RegExp, (d: Destination) => boolean, string][] = [
  [/\b(south[- ]?east asia)\b/i, (d) => ['Thailand', 'Indonesia', 'Singapore', 'Vietnam'].includes(d.country), 'Southeast Asia'],
  [/\b(middle east)\b/i, (d) => ['Turkey', 'Jordan', 'UAE', 'United Arab Emirates', 'Egypt'].includes(d.country), 'the Middle East'],
  [/\b(south america|latin america)\b/i, (d) => d.region === 'Americas' && d.latitude < 24, 'Latin America'],
  [/\b(north america)\b/i, (d) => d.region === 'Americas' && d.latitude > 15, 'North America'],
  [/\beurop(e|ean)\b/i, (d) => d.region === ('Europe' as Region), 'Europe'],
  [/\basian?\b/i, (d) => d.region === 'Asia', 'Asia'],
  [/\bafrican?\b/i, (d) => d.region === 'Africa', 'Africa'],
  [/\bamericas\b/i, (d) => d.region === 'Americas', 'the Americas'],
  [/\b(oceania|south pacific)\b/i, (d) => d.region === 'Oceania', 'Oceania'],
];

const THEMES: { name: string; words: RegExp; tags: string[] }[] = [
  { name: 'beaches', words: /\b(beach(es)?|coast(al)?|seaside|island(s)?|snorkel\w*|diving|surf\w*)\b/i, tags: ['beach', 'beaches', 'islands', 'coral reefs', 'surf', 'surfing', 'coastal', 'snorkeling', 'diving', 'Adriatic', 'ocean'] },
  { name: 'adventure', words: /\b(adventur\w*|hik(e|es|ing)|trek\w*|outdoors?|bungee|raft\w*|climb\w*)\b/i, tags: ['adventure', 'hiking', 'trekking', 'bungee', 'rafting', 'kayaking', 'outdoors', 'mountains', 'skiing'] },
  { name: 'romance', words: /\b(romantic|romance|honeymoon|anniversary|couples?)\b/i, tags: ['romance', 'romantic', 'sunsets', 'wine', 'views', 'seclusion', 'riads'] },
  { name: 'food', words: /\b(food(ie)?|eat(ing)?|restaurants?|cuisine|street food|culinary)\b/i, tags: ['food', 'street food', 'spice', 'coffee', 'wine', 'markets'] },
  { name: 'history', words: /\b(histor(y|ic|ical)|ancient|ruins?|archaeolog\w*|castles?|pyramids?)\b/i, tags: ['history', 'ancient', 'ruins', 'archaeology', 'medieval', 'castle', 'pyramids', 'antiquity', 'Inca', 'Byzantine', 'imperial'] },
  { name: 'art and culture', words: /\b(art|arts|museums?|cultur\w*|music|theat(er|re))\b/i, tags: ['art', 'arts', 'museums', 'culture', 'murals', 'music', 'Broadway', 'festivals'] },
  { name: 'wildlife and nature', words: /\b(safari|wildlife|animals?|nature|scenery|waterfalls?)\b/i, tags: ['safari', 'wildlife', 'nature', 'Big Five', 'migration', 'penguins', 'waterfalls', 'wilderness', 'fjords', 'glaciers', 'scenery'] },
  { name: 'nightlife', words: /\b(nightlife|part(y|ies|ying)|clubs?|bars?)\b/i, tags: ['nightlife', 'ruin bars', 'beer', 'samba', 'salsa'] },
  { name: 'winter sports', words: /\b(ski(ing)?|snow\w*)\b/i, tags: ['skiing'] },
  { name: 'shopping', words: /\b(shop(ping)?|fashion|markets?|bazaar)\b/i, tags: ['shopping', 'fashion', 'bazaar', 'souks', 'markets', 'design'] },
  { name: 'quiet', words: /\b(relax\w*|quiet|peaceful|wellness|yoga|spa)\b/i, tags: ['relaxation', 'yoga', 'spirituality', 'zen', 'baths', 'seclusion', 'gardens'] },
];

const WORD_NUMBERS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4 };

export interface Understood {
  places: Destination[];
  region?: { label: string; matches: (d: Destination) => boolean };
  themes: { name: string; tags: string[] }[];
  wantsCheap: boolean;
  wantsLuxury: boolean;
  /** A place that was asked for and isn't one of Atlas's destinations */
  unknownPlace?: string;
  updatedParams: Partial<TripParams>;
  topic?: 'flights' | 'hotels' | 'food' | 'season' | 'transport' | 'activities';
}

function readBudget(text: string): number | undefined {
  const m =
    text.match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?\b/i) ??
    text.match(/\b(?:under|below|budget(?: of)?|max(?:imum)?|less than)\s+(\d[\d,]*(?:\.\d+)?)\s?(k)?\b(?!\s*(?:days?|weeks?|hours?))/i) ??
    text.match(/\b(\d[\d,]*(?:\.\d+)?)\s?(k)?\s?(?:usd|dollars)\b/i);
  if (!m) return undefined;
  const value = Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
  return value >= 100 ? Math.round(value) : undefined;
}

function readDuration(text: string): number | undefined {
  const days = text.match(/\b(\d{1,2})[\s-]*(?:days?|nights?)\b/i);
  if (days) return Number(days[1]);
  const weeks = text.match(/\b(\d|a|one|two|three|four)[\s-]+weeks?\b/i);
  if (weeks) return (WORD_NUMBERS[weeks[1].toLowerCase()] ?? Number(weeks[1])) * 7;
  if (/\blong weekend\b/i.test(text)) return 4;
  if (/\bweekend\b/i.test(text)) return 3;
  return undefined;
}

function readSeason(text: string): string | undefined {
  const season = text.match(/\b(spring|summer|fall|autumn|winter)\b/i)?.[1].toLowerCase();
  if (season) return season === 'autumn' ? 'fall' : season;
  // "May" is only a month when it follows a preposition: "it may rain" is not.
  const month = text.match(/\b(january|february|march|april|june|july|august|september|october|november|december)\b/i)?.[1]
    ?? text.match(/\b(?:in|during|for|late|early|mid)[\s-]+(may)\b/i)?.[1];
  return month ? seasonOfMonth(month) : undefined;
}

function readOrigin(text: string): string | undefined {
  const m = text.match(/\b(?:from|leaving|departing|flying out of)\s+([a-z]+(?:\s[a-z]+)?)/i);
  if (!m) return undefined;
  const words = m[1].split(' ');
  return findOrigin(m[1]) ?? (words.length > 1 ? findOrigin(words[0]) : undefined);
}

function readTopic(text: string): Understood['topic'] {
  if (/\b(flights?|fly|airfare|airline|how far)\b/i.test(text)) return 'flights';
  if (/\b(hotels?|stay(ing)?|hostels?|accommodation|where to sleep)\b/i.test(text)) return 'hotels';
  if (/\b(food|eat|restaurants?|dish(es)?|try)\b/i.test(text)) return 'food';
  if (/\b(when|best time|season|weather|month)\b/i.test(text)) return 'season';
  if (/\b(get around|getting around|transport|metro|taxi|train)\b/i.test(text)) return 'transport';
  if (/\b(do|see|visit|activities|sights?|things)\b/i.test(text)) return 'activities';
  return undefined;
}

const COUNTRY_ALIASES: Record<string, RegExp> = {
  'United Kingdom': /\b(uk|britain|scotland|england)\b/i,
  Scotland: /\b(uk|britain|scotland)\b/i,
  'United States': /\b(usa|u\.s\.|america)\b/i,
  USA: /\b(usa|u\.s\.|united states|america)\b/i,
  UAE: /\b(uae|emirates)\b/i,
};

const NOT_PLACES = /^(January|February|March|April|May|June|July|August|September|October|November|December|Spring|Summer|Fall|Autumn|Winter|I|My|The|A|An|Asia|Europe|Africa|America|Americas|Oceania|North|South|East|West|Southeast|Middle|Latin)$/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function understand(message: string): Understood {
  const origin = readOrigin(message);
  // "from London to Rome": London is where they are, not where they want to go.
  const text = origin ? message.replace(new RegExp(`\\b(from|leaving|departing|flying out of)\\s+${origin}`, 'i'), '') : message;

  const byName = destinations.filter((d) => new RegExp(`\\b${escapeRegExp(d.name)}`, 'i').test(text));
  const byCountry = destinations.filter(
    (d) => new RegExp(`\\b${escapeRegExp(d.country)}\\b`, 'i').test(text) || COUNTRY_ALIASES[d.country]?.test(text)
  );
  const places = byName.length > 0 ? byName : byCountry;

  const regionRow = REGION_WORDS.find(([words]) => words.test(text));

  let unknownPlace: string | undefined;
  if (places.length === 0) {
    const m = text.match(/\b(?:to|in|visit|around)\s+((?:[A-Z][\p{L}]+)(?:\s[A-Z][\p{L}]+)?)/u);
    if (m && !NOT_PLACES.test(m[1].split(' ')[0])) unknownPlace = m[1];
  }

  const updatedParams: Partial<TripParams> = {};
  const budget = readBudget(text);
  const duration = readDuration(text);
  const season = readSeason(text);
  if (budget) updatedParams.budget = budget;
  if (duration) updatedParams.duration = duration;
  if (season) updatedParams.season = season;
  if (origin && origin in ORIGIN_CITIES) updatedParams.origin = origin;

  return {
    places,
    region: regionRow && { label: regionRow[2], matches: regionRow[1] },
    themes: THEMES.filter((t) => t.words.test(text)),
    wantsCheap: /\b(cheap\w*|affordable|low[- ]cost|budget[- ](?:travel|trip|friendly)|on a budget|backpack\w*)\b/i.test(text),
    wantsLuxury: /\b(luxur\w*|splurge|five[- ]star|5[- ]star)\b/i.test(text),
    unknownPlace,
    updatedParams,
    topic: readTopic(text),
  };
}

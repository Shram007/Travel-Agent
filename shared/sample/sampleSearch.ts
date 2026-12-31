/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Stands in for Exa in the demo. Answers come from Atlas's own destination
 * records, so they carry no web sources and cost nothing.
 */

import { destinations, type Destination } from '../../src/data/destinations.js';
import { LOCAL_PLACES } from '../../src/data/localPlaces.js';
import type { SearchBackend } from '../tools.js';
import type { SearchResult } from '../types.js';
import { sampleFare, sampleFlightHours } from './estimates.js';

function find(city: string): Destination | undefined {
  return destinations.find((d) => d.name.toLowerCase() === city.toLowerCase());
}

const found = (...highlights: string[]): SearchResult => ({ highlights, sources: [] });

export function createSampleSearch(delayMs = 0): SearchBackend {
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, delayMs));

  return {
    async activities(city) {
      await wait();
      const dest = find(city);
      if (!dest) return found();
      const places = (LOCAL_PLACES[dest.id] ?? []).map((p) => p.name);
      return found(
        ...(places.length ? [`Places to see: ${places.join(', ')}.`] : []),
        `Known for: ${dest.tags.join(', ')}.`,
        `Best season: ${dest.bestSeason}.`
      );
    },
    async hotels(city) {
      await wait();
      const dest = find(city);
      if (!dest) return found();
      const { budget, moderate, luxury } = dest.avgDailyBudget;
      return found(`Daily spend including a bed: about $${budget} on a budget, $${moderate} mid-range, $${luxury} luxury.`);
    },
    async flights(origin, city) {
      await wait();
      const dest = find(city);
      if (!dest) return found();
      return found(`Round trip from ${origin}: $${sampleFare(origin, dest)} (sample fare), about ${sampleFlightHours(origin, dest)} hours each way.`);
    },
    async general() {
      await wait();
      return found();
    },
  };
}

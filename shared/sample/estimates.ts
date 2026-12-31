/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Made-up numbers for the demo. Fares come from distance alone and are not
 * quotes from anyone; the interface labels them as sample fares.
 */

import type { Destination } from '../../src/data/destinations.js';
import { DEFAULT_ORIGIN, distanceKm, originCoords } from '../geo.js';

function roundTripFare(km: number): number {
  return km < 150 ? 0 : Math.round((90 + 0.085 * km) / 10) * 10;
}

export function sampleFare(origin: string, dest: Destination): number {
  const km = distanceKm(originCoords(origin), [dest.longitude, dest.latitude]);
  return roundTripFare(km);
}

export function sampleFlightHours(origin: string, dest: Destination): number {
  if (origin === DEFAULT_ORIGIN) return dest.flightHoursFromNY;
  const km = distanceKm(originCoords(origin), [dest.longitude, dest.latitude]);
  return Math.max(1, Math.round((0.6 + km / 850) * 2) / 2);
}

export type DailyLevel = 'budget' | 'moderate' | 'luxury';

/** Fare plus days on the ground, for one person. */
export function sampleTripCost(origin: string, dest: Destination, days: number, level: DailyLevel): number {
  return sampleFare(origin, dest) + dest.avgDailyBudget[level] * days;
}

/** Splits a trip over its stops. Every stop gets at least one day; spare days go to the first ones. */
export function splitDays(duration: number, stops: number): number[] {
  if (stops <= 0) return [];
  const base = Math.max(1, Math.floor(duration / stops));
  const spare = Math.max(0, duration - base * stops);
  return Array.from({ length: stops }, (_, i) => base + (i < spare ? 1 : 0));
}

/** One-way fares from home, stop to stop, and back, plus the days on the ground. */
export function sampleRouteCost(
  origin: string,
  stops: Destination[],
  days: number[],
  level: DailyLevel
): { flights: number; ground: number; total: number } {
  if (stops.length === 0) return { flights: 0, ground: 0, total: 0 };
  const points = [originCoords(origin), ...stops.map((d): [number, number] => [d.longitude, d.latitude]), originCoords(origin)];
  let flights = 0;
  for (let i = 1; i < points.length; i++) flights += roundTripFare(distanceKm(points[i - 1], points[i])) / 2;
  const ground = stops.reduce((sum, d, i) => sum + d.avgDailyBudget[level] * (days[i] ?? 0), 0);
  flights = Math.round(flights);
  return { flights, ground, total: flights + ground };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type LonLat = [number, number];

/** Cities a trip can start from: [longitude, latitude]. */
export const ORIGIN_CITIES: Record<string, LonLat> = {
  'New York': [-74.006, 40.7128],
  'San Francisco': [-122.4194, 37.7749],
  'San Jose': [-121.8863, 37.3382],
  'Los Angeles': [-118.2437, 34.0522],
  Chicago: [-87.6298, 41.8781],
  Miami: [-80.1918, 25.7617],
  Seattle: [-122.3321, 47.6062],
  Boston: [-71.0589, 42.3601],
  Denver: [-104.9903, 39.7392],
  Toronto: [-79.3832, 43.6532],
  London: [-0.1276, 51.5074],
  Paris: [2.3522, 48.8566],
  Amsterdam: [4.9041, 52.3676],
  Berlin: [13.405, 52.52],
  Madrid: [-3.7038, 40.4168],
  Rome: [12.4964, 41.9028],
  Dubai: [55.2708, 25.2048],
  Singapore: [103.8198, 1.3521],
  Tokyo: [139.6917, 35.6895],
  Sydney: [151.2093, -33.8688],
  'Hong Kong': [114.1694, 22.3193],
  Mumbai: [72.8777, 19.076],
  Delhi: [77.209, 28.6139],
  Bangkok: [100.5018, 13.7563],
};

export const DEFAULT_ORIGIN = 'New York';

/** The known city that `origin` names, or undefined when Atlas can't place it. */
export function findOrigin(origin: string): string | undefined {
  const key = origin.toLowerCase().trim();
  if (key.length < 3) return undefined;
  const names = Object.keys(ORIGIN_CITIES);
  return (
    names.find((n) => n.toLowerCase() === key) ??
    names.find((n) => new RegExp(`\\b${n}\\b`, 'i').test(origin)) ??
    names.find((n) => n.toLowerCase().startsWith(key))
  );
}

export function originCoords(origin: string): LonLat {
  return ORIGIN_CITIES[findOrigin(origin) ?? DEFAULT_ORIGIN];
}

/** Great-circle distance in km. */
export function distanceKm(a: LonLat, b: LonLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

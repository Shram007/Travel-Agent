/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Northern-hemisphere names, which is what the season picker means. */
const SEASON_MONTHS: Record<string, number[]> = {
  spring: [2, 3, 4],
  summer: [5, 6, 7],
  fall: [8, 9, 10],
  winter: [11, 0, 1],
};

export function seasonOfMonth(name: string): string | undefined {
  const month = MONTHS.indexOf(name.toLowerCase());
  return Object.keys(SEASON_MONTHS).find((s) => SEASON_MONTHS[s].includes(month));
}

/** Months (0-11) in a "best season" note such as "October – April" or "Spring & Fall". */
export function bestMonths(note: string): Set<number> {
  const text = note.toLowerCase();
  if (text.includes('year-round')) return new Set(MONTHS.keys());

  const months = new Set<number>();
  const name = MONTHS.join('|');
  // Months win over season words: "December – February (Summer)" is a southern summer.
  for (const m of text.matchAll(new RegExp(`(${name})(?:\\s*(?:–|-|to)\\s*(${name}))?`, 'g'))) {
    const from = MONTHS.indexOf(m[1]);
    const to = m[2] ? MONTHS.indexOf(m[2]) : from;
    for (let i = from; ; i = (i + 1) % 12) {
      months.add(i);
      if (i === to) break;
    }
  }
  const hasRange = new RegExp(`(${name})\\s*(–|-|to)`).test(text);
  if (hasRange) return months;
  for (const [season, list] of Object.entries(SEASON_MONTHS)) {
    if (text.includes(season)) list.forEach((i) => months.add(i));
  }
  return months;
}

/** True when at least two of the season's three months are good ones. */
export function isGoodSeason(note: string, season: string): boolean {
  const wanted = SEASON_MONTHS[season];
  if (!wanted) return true;
  const good = bestMonths(note);
  return wanted.filter((m) => good.has(m)).length >= 2;
}

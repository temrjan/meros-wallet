/**
 * Day groups for transaction lists: `Today`, `Yesterday`, `Earlier`, by the
 * device's local calendar date (not UTC), so an entry made just after local
 * midnight is never filed under yesterday.
 */

export type DayGroupLabel = 'Today' | 'Yesterday' | 'Earlier';

export interface DayGroup<T> {
  readonly label: DayGroupLabel;
  readonly entries: readonly T[];
}

/** How many entries the `Activity` segment of the wallet home screen shows. */
export const ACTIVITY_PREVIEW_LIMIT = 6;

const GROUP_ORDER: readonly DayGroupLabel[] = ['Today', 'Yesterday', 'Earlier'];

/**
 * The group of an entry stamped `timestampSec` (unix seconds) as seen at
 * `now`. A timestamp after `now` (clock skew) reads as `Today`.
 */
export function dayGroupLabel(timestampSec: bigint, now: Date): DayGroupLabel {
  const ms = Number(timestampSec) * 1000;
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  // The Date constructor normalises day 0 to the last day of the previous
  // month, and local midnight absorbs any daylight-saving shift.
  const yesterdayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  ).getTime();
  if (ms >= todayStart) return 'Today';
  if (ms >= yesterdayStart) return 'Yesterday';
  return 'Earlier';
}

/**
 * Group `entries` by local calendar day. The first `limit` entries of the
 * input are kept (all of them when `limit` is omitted); groups come in the
 * order `Today`, `Yesterday`, `Earlier`, each keeps the input order, and
 * empty groups are left out.
 */
export function groupByDay<T extends { readonly timestamp: bigint }>(
  entries: readonly T[],
  now: Date,
  limit?: number,
): DayGroup<T>[] {
  const kept = limit === undefined ? entries : entries.slice(0, limit);
  const buckets = new Map<DayGroupLabel, T[]>(
    GROUP_ORDER.map((label) => [label, []]),
  );
  for (const entry of kept) {
    buckets.get(dayGroupLabel(entry.timestamp, now))?.push(entry);
  }
  return GROUP_ORDER.flatMap((label) => {
    const grouped = buckets.get(label) ?? [];
    return grouped.length > 0 ? [{ label, entries: grouped }] : [];
  });
}

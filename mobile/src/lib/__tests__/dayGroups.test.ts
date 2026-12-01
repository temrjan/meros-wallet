/**
 * @jest-environment ./jest.time-zone-env.js
 * @jest-environment-options {"timeZone": "Asia/Tashkent"}
 */

/*
 * dayGroups — local-calendar `Today` / `Yesterday` / `Earlier` grouping.
 *
 * The time zone is pinned to `Asia/Tashkent` (UTC+5, no daylight saving)
 * by the docblock above, so the result does not depend on the machine.
 * Entries close to local midnight fall on a different UTC date, so
 * grouping by UTC would fail these cases.
 */

import { ACTIVITY_PREVIEW_LIMIT, dayGroupLabel, groupByDay } from '../dayGroups';

/** Unix seconds of a wall-clock time in Tashkent (UTC+5). */
function tashkent(iso: string): bigint {
  return BigInt(Date.parse(`${iso}+05:00`) / 1000);
}

// 1 December 2026, 00:20 in Tashkent = 30 November, 19:20 UTC.
const NOW = new Date(Date.parse('2026-12-01T00:20:00+05:00'));

interface Entry {
  readonly id: string;
  readonly timestamp: bigint;
}

function entry(id: string, iso: string): Entry {
  return { id, timestamp: tashkent(iso) };
}

describe('dayGroups', () => {
  it('runs in the pinned time zone', () => {
    expect(NOW.getTimezoneOffset()).toBe(-300);
  });

  it.each([
    ['just after local midnight', '2026-12-01T00:05:00', 'Today'],
    ['the start of today', '2026-12-01T00:00:00', 'Today'],
    ['just before local midnight', '2026-11-30T23:50:00', 'Yesterday'],
    ['the start of yesterday', '2026-11-30T00:00:00', 'Yesterday'],
    ['one second before yesterday', '2026-11-29T23:59:59', 'Earlier'],
    ['a week earlier', '2026-11-24T12:00:00', 'Earlier'],
    ['a future timestamp (clock skew)', '2026-12-01T09:00:00', 'Today'],
  ] as const)('%s (%s) is %s', (_name, iso, expected) => {
    expect(dayGroupLabel(tashkent(iso), NOW)).toBe(expected);
  });

  it('crosses a month boundary for yesterday', () => {
    expect(dayGroupLabel(tashkent('2026-11-30T12:00:00'), NOW)).toBe(
      'Yesterday',
    );
  });

  it('keeps the first entries up to the preview limit, grouped in day order', () => {
    const input = [
      entry('pending', '2026-12-01T00:15:00'),
      entry('a', '2026-12-01T00:01:00'),
      entry('b', '2026-11-30T23:59:00'),
      entry('c', '2026-11-30T08:00:00'),
      entry('d', '2026-11-29T22:00:00'),
      entry('e', '2026-11-20T10:00:00'),
      entry('f', '2026-11-19T10:00:00'),
      entry('g', '2026-11-18T10:00:00'),
    ];

    const groups = groupByDay(input, NOW, ACTIVITY_PREVIEW_LIMIT);

    expect(
      groups.map((g) => [g.label, g.entries.map((e) => e.id)]),
    ).toEqual([
      ['Today', ['pending', 'a']],
      ['Yesterday', ['b', 'c']],
      ['Earlier', ['d', 'e']],
    ]);
    expect(groups.flatMap((g) => g.entries)).toHaveLength(6);
  });

  it('keeps input order inside a group and leaves out empty groups', () => {
    // A pending entry broadcast before midnight is listed first by the
    // store; it still joins Yesterday, after Today's group.
    const input = [
      entry('pending-yesterday', '2026-11-30T23:55:00'),
      entry('today', '2026-12-01T00:10:00'),
      entry('earlier', '2026-11-25T10:00:00'),
    ];
    expect(
      groupByDay(input, NOW).map((g) => [g.label, g.entries.map((e) => e.id)]),
    ).toEqual([
      ['Today', ['today']],
      ['Yesterday', ['pending-yesterday']],
      ['Earlier', ['earlier']],
    ]);
    expect(groupByDay([entry('x', '2026-11-01T10:00:00')], NOW).map((g) => g.label))
      .toEqual(['Earlier']);
  });

  it('keeps every entry when no limit is given', () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      entry(`e${i}`, '2026-11-20T10:00:00'),
    );
    expect(groupByDay(many, NOW)[0]?.entries).toHaveLength(9);
  });
});

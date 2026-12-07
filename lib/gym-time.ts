/**
 * Calendar dates in the gym's own timezone.
 *
 * The server runs in UTC and staff browsers may not, so "today", payment
 * dates and per-day charts all go through these helpers to agree on one day.
 * Africa/Lagos is a fixed UTC+1 with no daylight saving. Override with
 * NEXT_PUBLIC_GYM_TIME_ZONE (an IANA name such as "Europe/London").
 */
export const GYM_TIME_ZONE = process.env.NEXT_PUBLIC_GYM_TIME_ZONE || 'Africa/Lagos';

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: GYM_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: GYM_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** The gym-local calendar date of an instant, as YYYY-MM-DD. */
export function gymDateKey(date: Date = new Date()): string {
  return dateKeyFormatter.format(date);
}

/** Add whole days to a YYYY-MM-DD date key. */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Offset of the gym timezone from UTC at the given instant, in ms. */
function gymOffsetMs(instant: number): number {
  const parts = Object.fromEntries(
    partsFormatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant gym-local midnight starts on a YYYY-MM-DD date, as an ISO string. */
export function gymDayStartIso(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day);
  return new Date(utcMidnight - gymOffsetMs(utcMidnight)).toISOString();
}

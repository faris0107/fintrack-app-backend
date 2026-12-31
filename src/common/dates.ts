/**
 * Adds whole months, clamping to the last day of short months. `anchorDay` is the day the
 * series normally falls on, so Jan 31 -> Feb 28 -> Mar 31 instead of drifting.
 */
export function addMonthsUtc(date: Date, months: number, anchorDay = date.getUTCDate()): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(anchorDay, lastDay));
  return next;
}

/** Converts a wall-clock hour on a calendar day in an IANA timezone to an instant. */
export function zonedHourToUtc(day: Date, hour: number, timeZone: string): Date {
  const wall = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour);
  const offsetAt = (instant: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - instant;
  };
  // The second pass corrects the offset when a daylight-saving change falls in between
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess));
}

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** Calendar year, month (1-12) and day of an instant in an IANA timezone. */
export function zonedDate(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Calendar day of an instant in an IANA timezone, as YYYY-MM-DD. */
export function zonedDay(date: Date, timeZone: string): string {
  const { year, month, day } = zonedDate(date, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** First and last instant of `months` calendar months in an IANA timezone. `month` may run past 1-12. */
export function monthRange(year: number, month: number, timeZone: string, months = 1) {
  const startOf = (m: number) => zonedHourToUtc(new Date(Date.UTC(year, m - 1, 1)), 0, timeZone);
  return { start: startOf(month), end: new Date(startOf(month + months).getTime() - 1) };
}
